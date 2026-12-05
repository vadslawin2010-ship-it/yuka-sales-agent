import "dotenv/config";
import { readFileSync } from "node:fs";
import OpenAI from "openai";
const c = new OpenAI({ baseURL: process.env.LLM_BASE_URL, apiKey: process.env.LLM_API_KEY });
const data = readFileSync(process.argv[2]!).toString("base64");
for (const model of process.argv.slice(3)) {
  const t0 = Date.now();
  try {
    const r = await c.chat.completions.create({ model, messages: [{ role: "user", content: [
      { type: "text", text: "Расшифруй голосовое сообщение дословно, верни только текст." },
      { type: "input_audio", input_audio: { data, format: "wav" } },
    ] as any }] });
    console.log(model, Date.now() - t0, "ms →", r.choices[0]?.message.content?.slice(0, 150));
  } catch (e: any) { console.log(model, "ERR", String(e.message).slice(0, 120)); }
}
