// Prints the tool list of the YooKassa MCP server (names + required params). No side effects.
import { config, requireEnv } from "../src/config.js";
import { YooKassaMcp } from "../src/mcp/yookassa.js";

const mcp = new YooKassaMcp(config.YOOKASSA_MCP_URL, requireEnv("YOOKASSA_MCP_TOKEN"));
const tools = await mcp.listTools();
console.log(`Инструментов: ${tools.length}`);
for (const t of tools) {
  const schema = t.inputSchema as { required?: string[]; properties?: Record<string, unknown> };
  console.log(`- ${t.name}: required=[${(schema.required ?? []).join(", ")}] props=[${Object.keys(schema.properties ?? {}).join(", ")}]`);
}
process.exit(0);
