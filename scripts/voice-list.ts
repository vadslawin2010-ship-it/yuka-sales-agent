// Which voices the realtime model accepts (fresh session per voice): npx tsx scripts/voice-list.ts
import WebSocket from "ws";
import { config } from "../src/config.js";
const model = `gpt://${config.YANDEX_FOLDER_ID}/${config.YANDEX_REALTIME_MODEL}`;
const voices = ["sofia", "alena", "jane", "marina", "masha", "dasha", "julia", "lera", "kira", "yulia", "anna", "kate", "omazh", "elena", "katya", "alice", "alisa", "nastya", "vika", "polina"];
for (const voice of voices) {
  await new Promise<void>((resolve) => {
    const ws = new WebSocket(`wss://ai.api.cloud.yandex.net/v1/realtime/openai?model=${encodeURIComponent(model)}`, { headers: { Authorization: `Api-Key ${config.YANDEX_API_KEY}` } });
    let res = "";
    const end = () => { console.log(voice.padEnd(8), res || "нет ответа"); try { ws.close(); } catch {} resolve(); };
    const t = setTimeout(end, 6000);
    ws.on("open", () => ws.send(JSON.stringify({ type: "session.update", session: { type: "realtime", audio: { output: { voice } } } })));
    ws.on("message", (raw) => {
      const e = JSON.parse(String(raw));
      if (e.type === "session.updated" && e.session?.audio?.output?.voice === voice) { res = "✓"; clearTimeout(t); end(); }
      if (e.type === "error") { res = `✗ ${(e.error?.message ?? "").slice(0, 80)}`; clearTimeout(t); end(); }
    });
  });
}
process.exit(0);
