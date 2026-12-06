import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { db, getConversation, history, newId, now, setConversation } from "./db/db.js";
import { bus, emit } from "./events.js";
import type { YooKassaMcp } from "./mcp/yookassa.js";
import { getOrder, getQuote, type OrderRow } from "./payments/orders.js";
import { buildReceipt, rub } from "./payments/receipt.js";

/**
 * The owner's side. ЮKа never refunds on her own: she files a request, the owner gets a
 * Telegram message with a link to the admin page, sees the whole order there and decides.
 * Approve → code calls create_refund through YooKassa MCP (amount and payment id from the stored order).
 */

db.exec(`
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  order_id TEXT,
  kind TEXT NOT NULL,               -- refund | human
  reason TEXT NOT NULL,
  status TEXT NOT NULL,             -- open | refunded | declined | failed | closed
  refund_id TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);`);

export interface RequestRow {
  id: string;
  conversation_id: string;
  order_id: string | null;
  kind: "refund" | "human";
  reason: string;
  status: string;
  refund_id: string | null;
  created_at: number;
  decided_at: number | null;
}

export const getRequest = (id: string) => db.prepare("SELECT * FROM requests WHERE id = ?").get(id) as RequestRow | undefined;

/** Signed link token: the admin page opens only for the owner's link. */
export function adminToken(requestId: string): string {
  return createHmac("sha256", config.APP_SECRET || config.TELEGRAM_BOT_TOKEN || "dev").update(`admin:${requestId}`).digest("hex").slice(0, 32);
}
export function checkAdminToken(requestId: string, token: string): boolean {
  const a = Buffer.from(adminToken(requestId));
  const b = Buffer.from(String(token));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The latest paid order of a conversation: what a refund would apply to. */
function paidOrder(conversationId: string): OrderRow | undefined {
  return db.prepare("SELECT * FROM orders WHERE conversation_id = ? AND status IN ('paid','delivered') ORDER BY created_at DESC LIMIT 1").get(conversationId) as OrderRow | undefined;
}

export function fileRequest(conversationId: string, kind: "refund" | "human", reason: string): RequestRow {
  const open = db.prepare("SELECT * FROM requests WHERE conversation_id = ? AND kind = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1").get(conversationId, kind) as RequestRow | undefined;
  if (open) return open;
  const order = kind === "refund" ? paidOrder(conversationId) : undefined;
  const r: RequestRow = { id: newId(), conversation_id: conversationId, order_id: order?.id ?? null, kind, reason: reason.slice(0, 300), status: "open", refund_id: null, created_at: now(), decided_at: null };
  db.prepare("INSERT INTO requests (id, conversation_id, order_id, kind, reason, status, refund_id, created_at, decided_at) VALUES (@id, @conversation_id, @order_id, @kind, @reason, @status, @refund_id, @created_at, @decided_at)").run(r);
  emit({ conversationId, kind: "decision", text: kind === "refund" ? "Запрос на возврат — решает владелец" : "Передала разговор владельцу", data: { request_id: r.id, tool: kind === "refund" ? "request_refund" : "call_human" } });
  bus.emit("manager", r);
  return r;
}

/** Everything the owner needs to decide, on one page. */
export function requestView(id: string) {
  const r = getRequest(id);
  if (!r) return null;
  const order = r.order_id ? getOrder(r.order_id) : paidOrder(r.conversation_id);
  const quote = order ? getQuote(order.quote_id) : undefined;
  const conv = getConversation(r.conversation_id);
  const photos = (db.prepare("SELECT COUNT(*) n FROM photos WHERE conversation_id = ?").get(r.conversation_id) as { n: number }).n;
  return {
    id: r.id,
    kind: r.kind,
    reason: r.reason,
    status: r.status,
    created_at: r.created_at,
    decided_at: r.decided_at,
    channel: conv?.channel ?? null,
    order: order
      ? {
          id: order.id,
          title: quote?.title ?? "ролик",
          amount_rub: order.amount_rub,
          status: order.status,
          email: order.email.replace(/^(.).*@/, "$1***@"),
          payment_id: order.payment_id,
          receipt_fd: order.receipt_fd,
          video_url: order.video_url,
          paid_at: order.paid_at,
          delivered_at: order.delivered_at,
        }
      : null,
    photos,
    history: history(r.conversation_id, 30),
  };
}

export class Manager {
  constructor(private readonly mcp: YooKassaMcp) {}

  /** Owner's decision. Refund amount and payment id come from the stored order, never from text. */
  async decide(id: string, action: "refund" | "decline" | "close"): Promise<{ ok: boolean; status: string; hint?: string }> {
    const r = getRequest(id);
    if (!r) return { ok: false, status: "missing", hint: "Запрос не найден" };
    if (r.status !== "open") return { ok: true, status: r.status };
    const cid = r.conversation_id;
    const done = (status: string, refundId: string | null = null) => {
      db.prepare("UPDATE requests SET status = ?, refund_id = ?, decided_at = ? WHERE id = ?").run(status, refundId, now(), id);
      setConversation(cid, { mode: "bot" });
    };

    if (action === "refund") {
      const order = r.order_id ? getOrder(r.order_id) : undefined;
      if (!order?.payment_id) return { ok: false, status: "open", hint: "У разговора нет оплаченного заказа" };
      const quote = getQuote(order.quote_id);
      const started = now();
      try {
        const refund = await this.mcp.call<{ id: string; status: string }>("create_refund", {
          payment_id: order.payment_id,
          amount: { value: rub(order.amount_rub), currency: "RUB" },
          description: `Возврат по заказу Рилки: ${quote?.title ?? "ролик"}`.slice(0, 250),
          receipt: buildReceipt(order.email, [{ description: `Рилка: ${quote?.title ?? "ролик"}`, unitRub: order.amount_rub, quantity: 1 }]),
        });
        emit({ conversationId: cid, kind: "mcp", text: `Возврат ${order.amount_rub} ₽ оформлен в ЮKassa`, data: { tool: "create_refund", refund_status: refund.status }, ms: now() - started, status: "done" });
        db.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").run(order.id);
        done("refunded", refund.id);
        emit({ conversationId: cid, kind: "order", text: "Возврат оформлен", data: { order_id: order.id, amount_rub: order.amount_rub, refund_status: refund.status } });
        void this.watchRefund(cid, refund.id);
        return { ok: true, status: "refunded" };
      } catch (err) {
        console.error("[refund] create_refund failed:", String(err).slice(0, 300));
        emit({ conversationId: cid, kind: "mcp", text: "Возврат не прошёл", data: { tool: "create_refund" }, ms: now() - started, status: "fail" });
        return { ok: false, status: "open", hint: "ЮKassa не приняла возврат, попробуйте ещё раз" };
      }
    }
    done(action === "decline" ? "declined" : "closed");
    emit({ conversationId: cid, kind: "order", text: action === "decline" ? "В возврате отказано" : "Владелец ответил", data: { request_id: id } });
    return { ok: true, status: action === "decline" ? "declined" : "closed" };
  }

  /** The refund receipt (get_receipts by refund_id) and the final status (get_refund). */
  private async watchRefund(cid: string, refundId: string, attempt = 0): Promise<void> {
    try {
      const rf = await this.mcp.call<{ status: string }>("get_refund", { id: refundId });
      const rec = await this.mcp.call<{ items?: { status: string; fiscal_document_number?: string }[] }>("get_receipts", { refund_id: refundId });
      const fd = rec.items?.find((x) => x.status === "succeeded")?.fiscal_document_number;
      if (rf.status === "succeeded" && fd) {
        emit({ conversationId: cid, kind: "mcp", text: `Чек возврата зарегистрирован, ФД №${fd}`, data: { tool: "get_receipts" }, status: "done" });
        return;
      }
    } catch {
      /* retry */
    }
    if (attempt < 12) setTimeout(() => void this.watchRefund(cid, refundId, attempt + 1), 5_000);
  }

  /** Owner's day in numbers from YooKassa itself (get_payments): count and sum of succeeded payments today. */
  async daySummary() {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    try {
      const res = await this.mcp.call<{ items?: { status: string; amount?: { value: string } }[] }>("get_payments", { created_at_gte: since.toISOString(), limit: 100 });
      const ok = (res.items ?? []).filter((p) => p.status === "succeeded");
      return { payments: ok.length, sum_rub: Math.round(ok.reduce((s, p) => s + Number(p.amount?.value ?? 0), 0)) };
    } catch {
      return null;
    }
  }
}
