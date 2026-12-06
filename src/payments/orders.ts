import { db, newId, now } from "../db/db.js";
import { avatar, emit } from "../events.js";
import { YooKassaMcp, McpToolError } from "../mcp/yookassa.js";
import type { ShopBackend } from "../shop/backend.js";
import { buildReceipt, rub } from "./receipt.js";

export interface QuoteRow {
  id: string;
  conversation_id: string;
  kind: "spec" | "trend";
  ref: string;
  title: string;
  total_rub: number;
  lines: string;
  expires_at: number;
}

export interface OrderRow {
  id: string;
  conversation_id: string;
  quote_id: string;
  amount_rub: number;
  email: string;
  status: string;
  payment_id: string | null;
  confirmation_url: string | null;
  video_job: string | null;
  video_url: string | null;
  receipt_fd: string | null;
  reminded_at: number | null;
  created_at: number;
  paid_at?: number | null;
  delivered_at?: number | null;
}

type Payment = {
  id: string;
  status: "pending" | "waiting_for_capture" | "succeeded" | "canceled";
  amount?: { value: string };
  confirmation_url?: string;
  confirmation?: { confirmation_url?: string };
  cancellation_details?: { reason?: string };
};

const QUOTE_TTL_MS = 24 * 60 * 60_000;

export function saveQuote(q: Omit<QuoteRow, "id" | "expires_at">): QuoteRow {
  const row: QuoteRow = { ...q, id: newId(), expires_at: now() + QUOTE_TTL_MS };
  db.prepare(
    "INSERT INTO quotes (id, conversation_id, kind, ref, title, total_rub, lines, expires_at, created_at) VALUES (@id, @conversation_id, @kind, @ref, @title, @total_rub, @lines, @expires_at, " +
      now() +
      ")",
  ).run(row);
  return row;
}

export function getQuote(id: string): QuoteRow | undefined {
  return db.prepare("SELECT * FROM quotes WHERE id = ?").get(id) as QuoteRow | undefined;
}

export function getOrder(id: string): OrderRow | undefined {
  return db.prepare("SELECT * FROM orders WHERE id = ?").get(id) as OrderRow | undefined;
}

export class Payments {
  constructor(
    private readonly mcp: YooKassaMcp,
    private readonly shop: ShopBackend,
  ) {}

  /**
   * Creates (or returns the existing active) order for a quote and a YooKassa payment with receipt.
   * Amount comes ONLY from the stored quote, never from the model.
   */
  async checkout(conversationId: string, quoteId: string, email: string): Promise<{ ok: true; order: OrderRow } | { ok: false; hint: string }> {
    const quote = getQuote(quoteId);
    if (!quote || quote.conversation_id !== conversationId) {
      return { ok: false, hint: "Такого предложения нет в этом разговоре. Сначала посчитай цену через quote_video или quote_trend." };
    }
    if (quote.expires_at < now()) {
      return { ok: false, hint: "Предложение устарело. Пересчитай цену и покажи клиенту новую." };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return { ok: false, hint: "Нет корректной почты для чека. Спроси у клиента почту и вызови checkout снова." };
    }
    const existing = db
      .prepare("SELECT * FROM orders WHERE conversation_id = ? AND quote_id = ? AND status IN ('created','pending')")
      .get(conversationId, quoteId) as OrderRow | undefined;
    if (existing?.confirmation_url) return { ok: true, order: existing }; // idempotent: same link

    const orderId = existing?.id ?? newId();
    if (!existing) {
      db.prepare(
        "INSERT INTO orders (id, conversation_id, quote_id, amount_rub, email, status, created_at) VALUES (?, ?, ?, ?, ?, 'created', ?)",
      ).run(orderId, conversationId, quoteId, quote.total_rub, email, now());
    }
    emit({ conversationId, kind: "step", text: "Создаю платёж в ЮKassa", data: { tool: "create_payment", amount: quote.total_rub }, status: "running" });
    const started = now();
    try {
      const payment = await this.mcp.call<Payment>("create_payment", {
        amount: { value: rub(quote.total_rub), currency: "RUB" },
        description: `Рилка: ${quote.title}`.slice(0, 128),
        receipt: buildReceipt(email, [{ description: `Рилка: ${quote.title}`, unitRub: quote.total_rub, quantity: 1 }]),
      });
      const url = payment.confirmation_url ?? payment.confirmation?.confirmation_url ?? null;
      db.prepare("UPDATE orders SET status = 'pending', payment_id = ?, confirmation_url = ? WHERE id = ?").run(payment.id, url, orderId);
      emit({ conversationId, kind: "mcp", text: "Платёж создан", data: { tool: "create_payment", payment_id: payment.id, amount: quote.total_rub }, ms: now() - started, status: "done" });
      this.watch(orderId);
      return { ok: true, order: getOrder(orderId)! };
    } catch (err) {
      const detail = err instanceof McpToolError ? err.detail : String(err);
      emit({ conversationId, kind: "mcp", text: "ЮKassa не создала платёж", data: { tool: "create_payment", error: detail.slice(0, 300) }, ms: now() - started, status: "fail" });
      return { ok: false, hint: "Платёж не создался из-за технической ошибки. Извинись, предложи попробовать ещё раз через минуту или позвать человека." };
    }
  }

  /** Polls get_payment: every 3 s for 10 min, then every 60 s up to 1 h. Delivery only after succeeded. */
  watch(orderId: string) {
    const startedAt = now();
    const tick = async () => {
      const order = getOrder(orderId);
      if (!order || !order.payment_id || order.status !== "pending") return;
      try {
        const p = await this.mcp.call<Payment>("get_payment", { id: order.payment_id });
        // The hackathon MCP has no metadata: the order is bound by payment_id stored on our side.
        if (p.status === "succeeded" && p.id === order.payment_id && Number(p.amount?.value) === order.amount_rub) {
          await this.onPaid(order);
          return;
        }
        if (p.status === "canceled") {
          db.prepare("UPDATE orders SET status = 'canceled' WHERE id = ?").run(orderId);
          emit({ conversationId: order.conversation_id, kind: "order", text: "Оплата не прошла", data: { order_id: orderId, reason: p.cancellation_details?.reason }, status: "fail" });
          return;
        }
      } catch (err) {
        // transient network errors are retried; a validation error would repeat forever, so make it visible
        console.error(`[payments] get_payment failed for order ${orderId}:`, String(err).slice(0, 300));
      }
      const age = now() - startedAt;
      if (age > 60 * 60_000) return;
      setTimeout(tick, age < 10 * 60_000 ? 3_000 : 60_000);
    };
    setTimeout(tick, 3_000);
  }

  private async onPaid(order: OrderRow) {
    const cid = order.conversation_id;
    db.prepare("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'pending'").run(now(), order.id);
    emit({ conversationId: cid, kind: "order", text: "Оплата прошла", data: { order_id: order.id, tool: "get_payment" }, status: "done" });
    avatar(cid, "happy");
    void this.fetchReceipt(order);
    const quote = getQuote(order.quote_id)!;
    const photoPaths = (db.prepare("SELECT path FROM photos WHERE conversation_id = ? ORDER BY created_at").all(cid) as { path: string }[]).map((r) => r.path);
    const job = await this.shop.startVideo({
      orderId: order.id,
      paymentId: order.payment_id!,
      trend: quote.kind === "trend" ? quote.ref : undefined,
      photoPaths,
    });
    db.prepare("UPDATE orders SET video_job = ? WHERE id = ?").run(job.id, order.id);
    emit({ conversationId: cid, kind: "step", text: "Запустила генерацию ролика в Рилке", data: { order_id: order.id }, status: "running" });
    this.watchVideo(order.id, job.id);
  }

  private async fetchReceipt(order: OrderRow, attempt = 0): Promise<void> {
    try {
      const r = await this.mcp.call<{ items?: { status: string; fiscal_document_number?: string }[] }>("get_receipts", { payment_id: order.payment_id });
      const rec = r.items?.[0];
      if (rec?.status === "succeeded") {
        db.prepare("UPDATE orders SET receipt_fd = ? WHERE id = ?").run(rec.fiscal_document_number ?? "", order.id);
        emit({ conversationId: order.conversation_id, kind: "mcp", text: `Чек зарегистрирован${rec.fiscal_document_number ? `, ФД №${rec.fiscal_document_number}` : ""}`, data: { tool: "get_receipts" }, status: "done" });
        return;
      }
    } catch {
      /* retry below */
    }
    if (attempt < 12) setTimeout(() => void this.fetchReceipt(order, attempt + 1), 5_000);
  }

  private watchVideo(orderId: string, jobId: string) {
    const tick = async () => {
      const order = getOrder(orderId);
      if (!order) return;
      const job = await this.shop.videoStatus(jobId).catch(() => null);
      if (job?.status === "done" && job.videoUrl) {
        db.prepare("UPDATE orders SET status = 'delivered', video_url = ?, delivered_at = ? WHERE id = ?").run(job.videoUrl, now(), orderId);
        emit({ conversationId: order.conversation_id, kind: "order", text: "Ролик готов", data: { order_id: orderId, video_url: job.videoUrl }, status: "done" });
        return;
      }
      if (job?.status === "failed") {
        db.prepare("UPDATE orders SET status = 'failed' WHERE id = ?").run(orderId);
        emit({ conversationId: order.conversation_id, kind: "order", text: "Ролик не получился", data: { order_id: orderId }, status: "fail" });
        return;
      }
      setTimeout(tick, 3_000);
    };
    setTimeout(tick, 3_000);
  }
}
