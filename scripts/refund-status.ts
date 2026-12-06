// Prints the status of the latest refund and its receipt (read-only): npx tsx scripts/refund-status.ts
import { config, requireEnv } from "../src/config.js";
import { db } from "../src/db/db.js";
import { YooKassaMcp } from "../src/mcp/yookassa.js";
import "../src/manager.js";
const r = db.prepare("SELECT refund_id FROM requests WHERE refund_id IS NOT NULL ORDER BY decided_at DESC LIMIT 1").get() as { refund_id: string } | undefined;
if (!r) { console.log("возвратов нет"); process.exit(0); }
const mcp = new YooKassaMcp(config.YOOKASSA_MCP_URL, requireEnv("YOOKASSA_MCP_TOKEN"));
const rf = await mcp.call<Record<string, unknown>>("get_refund", { id: r.refund_id });
const rec = await mcp.call<{ items?: Record<string, unknown>[] }>("get_receipts", { refund_id: r.refund_id });
console.log("refund:", JSON.stringify({ status: rf.status, amount: rf.amount }));
console.log("receipts:", JSON.stringify((rec.items ?? []).map((x) => ({ type: x.type, status: x.status, fd: x.fiscal_document_number }))));
process.exit(0);
