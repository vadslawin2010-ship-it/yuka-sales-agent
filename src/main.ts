import { config } from "./config.js";
import { db } from "./db/db.js";
import { emit } from "./events.js";
import { YooKassaMcp } from "./mcp/yookassa.js";
import { Payments, type OrderRow } from "./payments/orders.js";
import { makeShopBackend } from "./shop/backend.js";
import { startServer } from "./server.js";
import { startTelegram } from "./telegram.js";
import { Manager } from "./manager.js";

const mcp = new YooKassaMcp(config.YOOKASSA_MCP_URL, config.YOOKASSA_MCP_TOKEN, (e) =>
  console.log(`[mcp] ${e.tool} ${e.ok ? "ok" : "FAIL"} ${e.ms}ms${e.error ? " " + e.error.slice(0, 200) : ""}`),
);
const shop = makeShopBackend();
const payments = new Payments(mcp, shop);
const manager = new Manager(mcp);
const makeCtx = (conversationId: string) => ({ conversationId, payments, shop });

// resume polling for payments that were pending when the process restarted
for (const o of db.prepare("SELECT * FROM orders WHERE status = 'pending'").all() as OrderRow[]) payments.watch(o.id);

// reminder: one gentle nudge for an unpaid link
setInterval(() => {
  const cutoff = Date.now() - config.REMINDER_MINUTES * 60_000;
  const due = db.prepare("SELECT * FROM orders WHERE status = 'pending' AND reminded_at IS NULL AND created_at < ?").all(cutoff) as OrderRow[];
  for (const o of due) {
    db.prepare("UPDATE orders SET reminded_at = ? WHERE id = ?").run(Date.now(), o.id);
    emit({ conversationId: o.conversation_id, kind: "order", text: "Напоминание об оплате", data: { order_id: o.id, url: o.confirmation_url, amount_rub: o.amount_rub } });
  }
}, 60_000);

await startServer(makeCtx, config.PORT, manager);
await startTelegram(manager);
console.log(`ЮKа слушает ${config.PUBLIC_BASE_URL} · видео: ${config.VIDEO_BACKEND} · MCP: ${config.YOOKASSA_MCP_TOKEN ? "токен есть" : "НЕТ ТОКЕНА"}`);
