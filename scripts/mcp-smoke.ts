// Creates ONE test payment with a receipt in the hackathon test shop and prints id/status/link.
// Run only against the hackathon test shop.
import { randomUUID } from "node:crypto";
import { config, requireEnv } from "../src/config.js";
import { YooKassaMcp } from "../src/mcp/yookassa.js";
import { buildReceipt } from "../src/payments/receipt.js";

const mcp = new YooKassaMcp(config.YOOKASSA_MCP_URL, requireEnv("YOOKASSA_MCP_TOKEN"), (e) =>
  console.log(`[mcp] ${e.tool} ${e.ok ? "ok" : "fail"} ${e.ms}ms ${e.error ?? ""}`),
);
const items = [{ description: "Рилка: ролик «Новогодний тост»", unitRub: 290, quantity: 1 }];
const res = await mcp.call("create_payment", {
  amount: { value: "290.00", currency: "RUB" },
  description: "Рилка: ролик «Новогодний тост» (тест Юки)",
  confirmation: { type: "redirect", return_url: config.PUBLIC_BASE_URL },
  capture: true,
  metadata: { order_id: randomUUID(), source: "yuka-smoke" },
  receipt: buildReceipt("buyer@example.com", items),
});
console.log(JSON.stringify(res, null, 2));
process.exit(0);
