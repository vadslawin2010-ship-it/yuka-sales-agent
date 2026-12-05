import "dotenv/config";
import OpenAI from "openai";
const c = new OpenAI({ baseURL: process.env.LLM_BASE_URL, apiKey: process.env.LLM_API_KEY });
const t0 = Date.now();
const r = await c.chat.completions.create({ model: process.env.LLM_MODEL!, messages: [{ role: "user", content: "Покажи тренды" }],
  tools: [{ type: "function", function: { name: "get_catalog", description: "Список трендов", parameters: { type: "object", properties: {} } } }] });
console.log(Date.now() - t0, "ms", JSON.stringify(r.choices[0]?.message).slice(0, 300), r.usage);
