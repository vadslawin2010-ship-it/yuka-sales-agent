// Which LiveTTS voices/roles the realtime model accepts: npx tsx scripts/voice-roles.ts
import WebSocket from "ws";
import { config } from "../src/config.js";
const model = `gpt://${config.YANDEX_FOLDER_ID}/${config.YANDEX_REALTIME_MODEL}`;
const tries: [string, string][] = [["sofia", "casual"], ["sofia", "friendly"], ["sofia", "good"], ["sofia", "neutral"], ["sofia", "warm"], ["sofia", "sweet"], ["sofia", "calm"], ["sofia", "happy"], ["sofia", "support"]];
for (const [voice, role] of tries) {
  await new Promise<void>((resolve) => {
    const ws = new WebSocket(`wss://ai.api.cloud.yandex.net/v1/realtime/openai?model=${encodeURIComponent(model)}`, { headers: { Authorization: `Api-Key ${config.YANDEX_API_KEY}` } });
    let res = "";
    const end = () => { console.log(voice, role, "→", res || "нет ответа"); try { ws.close(); } catch {} resolve(); };
    const t = setTimeout(end, 8000);
    ws.on("open", () => ws.send(JSON.stringify({ type: "session.update", session: { type: "realtime", audio: { output: { format: { type: "audio/pcm", rate: 44100 }, voice, role, speed: 0.95 } } } })));
    ws.on("message", (raw) => {
      const e = JSON.parse(String(raw));
      if (e.type === "session.updated" && e.session?.audio?.output?.voice === voice) { const o = e.session?.audio?.output; res = `принято: voice=${o?.voice} role=${o?.role} speed=${o?.speed}`; clearTimeout(t); end(); }
      if (e.type === "error") { res = `ошибка: ${(e.error?.message ?? "").slice(0, 120)}`; clearTimeout(t); end(); }
    });
  });
}
process.exit(0);
