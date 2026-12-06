// Probes the Yandex AI Studio Realtime API: connects, sends a text turn, logs event types and audio size.
// npx tsx scripts/realtime-check.ts   (needs YANDEX_API_KEY and YANDEX_FOLDER_ID in .env)
import WebSocket from "ws";
import { config } from "../src/config.js";

const paths = ["/v1/realtime/openai", "/v1/realtime"];
const model = `gpt://${config.YANDEX_FOLDER_ID}/${config.YANDEX_REALTIME_MODEL}`;

async function probe(path: string) {
  return new Promise<void>((resolve) => {
    const url = `wss://ai.api.cloud.yandex.net${path}?model=${encodeURIComponent(model)}`;
    const ws = new WebSocket(url, { headers: { Authorization: `Api-Key ${config.YANDEX_API_KEY}` } });
    const types = new Map<string, number>();
    let audioBytes = 0;
    let text = "";
    const t0 = Date.now();
    let firstAudio = 0;
    const done = (why: string) => {
      console.log(`${path}: ${why} · events ${JSON.stringify(Object.fromEntries(types))} · audio ${audioBytes} B · first audio ${firstAudio ? firstAudio - t0 : "-"} ms · text «${text.slice(0, 160)}»`);
      try { ws.close(); } catch { /* closed */ }
      resolve();
    };
    const timer = setTimeout(() => done("timeout"), 25_000);
    ws.on("open", () => {
      const session: Record<string, unknown> = {
        type: "realtime",
        instructions: "Ты ЮKа, ИИ-помощница Рилки. Отвечай по-русски, коротко и тепло.",
        output_modalities: ["audio"],
        audio: { input: { format: { type: "audio/pcm", rate: 44100 }, turn_detection: { type: "server_vad", silence_duration_ms: 700 } }, output: { format: { type: "audio/pcm", rate: 44100 } } },
      };
      if (config.YANDEX_REALTIME_AGENT_ID) session.prompt = { id: config.YANDEX_REALTIME_AGENT_ID };
      ws.send(JSON.stringify({ type: "session.update", session }));
      ws.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: "Привет! Расскажи в одной фразе, что ты умеешь." }] } }));
      ws.send(JSON.stringify({ type: "response.create" }));
    });
    ws.on("message", (raw) => {
      const e = JSON.parse(String(raw)) as { type: string; delta?: string; error?: unknown; session?: unknown };
      types.set(e.type, (types.get(e.type) ?? 0) + 1);
      if (e.type === "session.created" || e.type === "session.updated") console.log(e.type, JSON.stringify(e.session).slice(0, 600));
      if (e.type === "response.output_audio.delta" && e.delta) { audioBytes += Buffer.from(e.delta, "base64").length; firstAudio ||= Date.now(); }
      if (/transcript\.delta|output_text\.delta/.test(e.type) && e.delta) text += e.delta;
      if (e.type === "error") console.log("error:", JSON.stringify(e.error ?? e).slice(0, 400));
      if (e.type === "response.done") { clearTimeout(timer); done("ok"); }
    });
    ws.on("unexpected-response", (_req, res) => { clearTimeout(timer); done(`HTTP ${res.statusCode}`); });
    ws.on("error", (err) => { clearTimeout(timer); done(`error ${String(err).slice(0, 120)}`); });
  });
}

for (const p of paths) await probe(p);
process.exit(0);
