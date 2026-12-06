// End-to-end check of our voice bridge: opens a fresh conversation, says an idea as text,
// and logs what comes back (agent text, tool calls, audio bytes). Server must be running.
// npx tsx scripts/realtime-bridge-check.ts
import WebSocket from "ws";

const base = process.env.BASE ?? "http://localhost:8787";
const s = (await fetch(`${base}/api/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fresh: true }) }).then((r) => r.json())) as { conversationId: string };
const ws = new WebSocket(`${base.replace("http", "ws")}/api/realtime?c=${s.conversationId}`);
let audio = 0;
let step = 0;
let quiet: ReturnType<typeof setTimeout> | undefined;
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, ...a);
ws.on("message", (data, isBinary) => {
  if (isBinary) { audio += (data as Buffer).length; return; }
  const e = JSON.parse(String(data));
  if (e.type === "agent_delta") return;
  log(e.type, String(e.text ?? e.name ?? e.message ?? "").slice(0, 220), e.type === "agent_done" ? `(audio ${audio} B)` : "");
  const turns = ["Хочу короткий ролик, как я улыбаюсь на краю света", "Да, подтверждаю", "[система: клиент прислал фото для героя «Вы»: подходит. Фото всех героев есть, на экране уже поле для почты: попроси почту для чека одной фразой. Скажи это коротко и тепло.]", "Почта для чека: test@example.com"];
  // Next client line only after ЮKа has been quiet for 4 s (she may speak, call tools, speak again).
  if (e.type === "ready" || e.type === "agent_done" || e.type === "tool") {
    clearTimeout(quiet);
    quiet = setTimeout(() => { const t = turns[step++]; if (t) { log("client:", t); ws.send(JSON.stringify({ type: "say", text: t })); } else { log("done, audio bytes:", audio); process.exit(0); } }, e.type === "ready" ? 300 : 6000);
  }
});
ws.on("unexpected-response", (_q, r) => { log("HTTP", r.statusCode); process.exit(1); });
setTimeout(() => { log("done, audio bytes:", audio); process.exit(0); }, 80_000);
