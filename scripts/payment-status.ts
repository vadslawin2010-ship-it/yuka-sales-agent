// Prints the YooKassa status of the latest order's payment (read-only): npx tsx scripts/payment-status.ts
import { config, requireEnv } from "../src/config.js";
import { db } from "../src/db/db.js";
import { YooKassaMcp } from "../src/mcp/yookassa.js";
const o = db.prepare("SELECT id, payment_id, status FROM orders ORDER BY created_at DESC LIMIT 1").get() as { id: string; payment_id: string; status: string };
const mcp = new YooKassaMcp(config.YOOKASSA_MCP_URL, requireEnv("YOOKASSA_MCP_TOKEN"));
const p = await mcp.call<Record<string, unknown>>("get_payment", { id: o.payment_id });
console.log("order:", o.status, "| payment:", JSON.stringify({ status: p.status, paid: p.paid, amount: p.amount, captured_at: p.captured_at, cancellation: p.cancellation_details }));
process.exit(0);
