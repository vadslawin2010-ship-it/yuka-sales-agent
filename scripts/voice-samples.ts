// Records short voice samples for choosing ЮKа's voice: npx tsx scripts/voice-samples.ts → samples/*.wav
import { mkdirSync, writeFileSync } from "node:fs";
import WebSocket from "ws";
import { config } from "../src/config.js";

const LINE = "Здравствуйте! Я ЮKа, очень рада вас слышать. Расскажите, о каком ролике мечтаете, — я помогу всё продумать.";
const RATE = 44100;
const variants: { file: string; model: string; voice: string; role?: string; speed: number }[] = [
  { file: "1-sofia-podderzhka", model: "speech-realtime-max-tts-live/latest", voice: "sofia", role: "support", speed: 1.05 },
  { file: "2-sofia-razgovornaya", model: "speech-realtime-max-tts-live/latest", voice: "sofia", role: "casual", speed: 1.05 },
  { file: "3-alena", model: "speech-realtime-deepseek-v4-flash", voice: "alena", role: "good", speed: 1.05 },
  { file: "4-jane", model: "speech-realtime-deepseek-v4-flash", voice: "jane", role: "good", speed: 1.05 },
  { file: "5-julia", model: "speech-realtime-deepseek-v4-flash", voice: "julia", speed: 1.05 },
];

function wav(pcm: Buffer) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

mkdirSync("samples", { recursive: true });
for (const v of variants) {
  await new Promise<void>((resolve) => {
    const model = `gpt://${config.YANDEX_FOLDER_ID}/${v.model}`;
    const ws = new WebSocket(`wss://ai.api.cloud.yandex.net/v1/realtime/openai?model=${encodeURIComponent(model)}`, { headers: { Authorization: `Api-Key ${config.YANDEX_API_KEY}` } });
    const chunks: Buffer[] = [];
    let err = "";
    const end = () => {
      const pcm = Buffer.concat(chunks);
      if (pcm.length) writeFileSync(`samples/${v.file}.wav`, wav(pcm.subarray(0, pcm.length - (pcm.length % 2))));
      console.log(v.file.padEnd(26), pcm.length ? `${(pcm.length / RATE / 2).toFixed(1)} с` : `нет звука ${err}`);
      try { ws.close(); } catch {}
      resolve();
    };
    const t = setTimeout(end, 25_000);
    ws.on("open", () => {
      const output: Record<string, unknown> = { format: { type: "audio/pcm", rate: RATE }, voice: v.voice, speed: v.speed };
      if (v.role) output.role = v.role;
      ws.send(JSON.stringify({ type: "session.update", session: { type: "realtime", instructions: "Ты озвучиваешь фразы. Произноси ровно то, что тебе прислали, ласково и тепло, без добавлений.", output_modalities: ["audio"], audio: { output } } }));
      ws.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: `Произнеси дословно: ${LINE}` }] } }));
      ws.send(JSON.stringify({ type: "response.create" }));
    });
    ws.on("message", (raw) => {
      const e = JSON.parse(String(raw));
      if (e.type === "response.output_audio.delta" && e.delta) chunks.push(Buffer.from(e.delta, "base64"));
      if (e.type === "error") err = (e.error?.message ?? "").slice(0, 100);
      if (e.type === "response.done") { clearTimeout(t); end(); }
    });
    ws.on("unexpected-response", (_q, r) => { err = `HTTP ${r.statusCode}`; clearTimeout(t); end(); });
  });
}
process.exit(0);
