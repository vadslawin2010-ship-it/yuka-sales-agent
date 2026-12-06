import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import WebSocket, { WebSocketServer } from "ws";
import { z } from "zod";
import { config } from "./config.js";
import { db, getConversation, history, now } from "./db/db.js";
import { avatar, emit } from "./events.js";
import { SYSTEM_PROMPT } from "./agent/prompt.js";
import { runTool, TOOLS, type ToolCtx } from "./agent/tools.js";

/**
 * Live voice mode through the Yandex AI Studio voice agent (Realtime API, speech in → speech out).
 * The browser talks to us; we hold the API key and bridge to Yandex. The agent calls ЮKа's tools
 * (director, price, payment, refund) through our code, so money rules stay in code, as in text chat.
 *
 * Browser → us: binary frames = PCM16 mono at RATE; text frames = small JSON commands.
 * Us → browser: binary frames = PCM16 mono at RATE (ЮKа's voice); text frames = JSON events.
 */
export const RATE = 44100;
const VOICE_TOOLS = ["draft_video_spec", "edit_screenplay", "confirm_video", "quote_video", "request_email", "checkout", "request_refund", "call_human"];
// She said she would do something but did not call a tool: code nudges her once.
const PROMISE = /(рассчита|посчита|прикин|напиш[уе] сценар|соберу|подготовлю|обновлю|поправлю|перепиш|запуска|покажу|оформлю)/i;
const ASKED_CONFIRM = /подтвержда|делаем\?|согласны|запускаем\?/i;
const YES = /^(да|ага|угу|конечно|подтвержда|делаем|давай|давайте|согласен|согласна|ок|окей|супер|отлично|запускай)/i;

/** Real words, not noise: at least a short word; «угу/ага/да» count only as an answer to a question. */
export function meaningful(text: string, answering: boolean): boolean {
  const letters = text.toLowerCase().replace(/[^\p{L}]+/gu, " ").trim();
  if (!letters) return false;
  if (/^(м+|э+|а+|ну|хм+|ой|ах)( (м+|э+|а+))*$/.test(letters)) return false;
  if (answering && /^(да|ага|угу|нет|ок)$/.test(letters)) return true;
  return letters.replace(/ /g, "").length >= 3;
}

export const realtimeConfigured = () => Boolean(config.YANDEX_API_KEY && config.YANDEX_FOLDER_ID);

function upstreamUrl() {
  const model = `gpt://${config.YANDEX_FOLDER_ID}/${config.YANDEX_REALTIME_MODEL}`;
  return `wss://ai.api.cloud.yandex.net/v1/realtime/openai?model=${encodeURIComponent(model)}`;
}

/** What the voice agent must know: ЮKа's rules, voice manners, and where this video stands now. */
function instructions(cid: string): string {
  const spec = db.prepare("SELECT id, spec FROM specs WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(cid) as { id: string; spec: string } | undefined;
  const quote = db.prepare("SELECT id, title, total_rub FROM quotes WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1").get(cid) as { id: string; title: string; total_rub: number } | undefined;
  const past = history(cid, 16).map((m) => `${m.who === "me" ? "Клиент" : "ЮKа"}: ${m.text}`).join("\n");
  const state = [
    spec ? `Текущий паспорт: spec_id ${spec.id}.` : "",
    quote ? `Текущая цена: «${quote.title}», ${quote.total_rub} ₽, quote_id ${quote.id}.` : "",
  ].filter(Boolean).join(" ");
  return `${SYSTEM_PROMPT}

СЕЙЧАС ГОЛОСОВОЙ РАЗГОВОР. Ты говоришь вслух — ласково и доброжелательно, как заботливый режиссёр, которому правда нравится идея клиента:
- коротко, 1–2 фразы, мягко и тепло, с улыбкой в голосе; хвали идею искренне: «ой, как красиво получится», «мне очень нравится», «давайте придумаем вместе»;
- никогда не начинай с «так», «ну», «итак»; не торопи и не дави; говори «вы», «пожалуйста», «спасибо»;
- как только понятно, кто в кадре и что происходит, СРАЗУ вызови draft_video_spec — он пишет сценарий и сразу считает цену; детали не уточняй, режиссёр продумает сам;
- обещаешь «посчитаю», «напишу» — в этом же ответе вызывай инструмент, иначе клиент ждёт впустую;
- после карточки: в двух фразах что получится, цена, «Подтверждаете?»; на «да» — сразу confirm_video; фото и почту до этого не проси;
- правки сюжета — edit_screenplay; инструмент вызывай сразу, без слов перед ним (пока он работает, клиент видит на экране, что ты собираешь ролик), а говори уже после — по его ответу;
- голосом обсуждаете только идею и сценарий; фото, почта, длительность, качество и оплата — на экране, кнопками, голосом — одна подсказка;
- цены называй только из ответа инструментов;
- порядок всегда: сценарий и цена → «Подтверждаете?» → фото всех героев (каждое фото проверяет система и пишет тебе заметку — скажи, подошло ли) → почта для чека (поле на экране) → оплата → ролик примерно через 5 минут; ничего сверх этого (скриншоты, превью, звонки) не обещай;
- когда клиент прислал почту — сразу вызови checkout с последним quote_id.
${state ? `\n${state}` : ""}${past ? `\n\nНедавний разговор (текстом):\n${past}` : ""}`;
}

function toolDefs() {
  return VOICE_TOOLS.filter((n) => TOOLS[n]).map((name) => {
    const t = TOOLS[name]!;
    const schema = z.toJSONSchema(t.params, { target: "draft-7" }) as Record<string, unknown>;
    delete schema.$schema;
    return { type: "function", name, description: t.description.slice(0, 1000), parameters: schema };
  });
}

function save(cid: string, role: "user" | "assistant", text: string) {
  if (!text.trim()) return;
  db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)").run(cid, role, JSON.stringify({ role, content: text.trim() }), now());
}

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;

/**
 * The conductor: code decides which step is mandatory now, so the voice model cannot skip or reorder steps.
 * Returns the tool to force, or null to let the model answer freely.
 */
export function mandatoryStep(cid: string, text: string): string | null {
  if (text.startsWith("[система")) return null;
  const quote = db.prepare("SELECT id FROM quotes WHERE conversation_id = ? AND kind = 'spec' ORDER BY created_at DESC LIMIT 1").get(cid) as { id: string } | undefined;
  if (EMAIL.test(text)) {
    const active = db.prepare("SELECT 1 FROM orders WHERE conversation_id = ? AND status IN ('pending','paid','delivered') LIMIT 1").get(cid);
    return quote && !active ? "checkout" : null;
  }
  // Only an idea starts the director: a question («а что рассказать?») gets an answer, not a screenplay.
  const words = text.trim().split(/\s+/).length;
  const question = /\?\s*$/.test(text.trim()) || /^(а\s+)?(что|как|какой|какая|какое|какие|зачем|почему|сколько|можно|где|когда|кто)(?=[\s,?!.]|$)/i.test(text.trim());
  if (!quote && words >= 4 && !question) return "draft_video_spec";
  return null;
}

/** One live session: browser socket ↔ Yandex socket. */
function bridge(client: WebSocket, cid: string, makeCtx: (id: string) => ToolCtx) {
  const send = (o: unknown) => client.readyState === WebSocket.OPEN && client.send(JSON.stringify(o));
  const up = new WebSocket(upstreamUrl(), { headers: { Authorization: `Api-Key ${config.YANDEX_API_KEY}` } });
  let ready = false;
  const queue: Buffer[] = [];
  let agentText = "";
  let toolInResponse = false;
  let askedConfirm = false;
  let responses = 0;
  let toolsSeen = 0;
  let nudged = 0;
  let dropCurrent = false; // the auto-answer is being replaced by a forced step: do not play it
  let forcedOnce = 0;
  /** Replace whatever the model started with a mandatory tool call. */
  const force = (name: string, cancelFirst: boolean) => {
    if (up.readyState !== WebSocket.OPEN) return;
    forcedOnce++;
    const mark = forcedOnce;
    const go = () => {
      if (mark !== forcedOnce || up.readyState !== WebSocket.OPEN) return;
      forcing = { name, tries: (forcing?.name === name ? forcing.tries : 0) + 1 };
      forcedOnce++;
      up.send(JSON.stringify({ type: "response.create", response: { tool_choice: { type: "function", name } } }));
    };
    if (cancelFirst) { dropCurrent = true; up.send(JSON.stringify({ type: "response.cancel" })); pendingGo = go; setTimeout(go, 700); }
    else go();
  };
  let pendingGo: (() => void) | null = null;
  let forcing: { name: string; tries: number } | null = null;
  /** A client turn (voice transcript or text from the screen): confirm by code, force a step, or let the model answer. */
  const onClientTurn = async (text: string, viaVoice: boolean) => {
    if (askedConfirm && YES.test(text.trim())) {
      askedConfirm = false;
      const q = db.prepare("SELECT id FROM quotes WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1").get(cid) as { id: string } | undefined;
      if (q) {
        const r = await runTool("confirm_video", JSON.stringify({ quote_id: q.id }), makeCtx(cid));
        if (r.ok && up.readyState === WebSocket.OPEN) {
          up.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: "[система: клиент подтвердил, плитки для фото уже на экране — confirm_video вызывать не нужно. Коротко попроси фото, назвав героев.]" }] } }));
          if (!viaVoice) up.send(JSON.stringify({ type: "response.create" }));
        }
        return true;
      }
    }
    const step = mandatoryStep(cid, text);
    if (step) { force(step, viaVoice); return true; }
    return false;
  };
  // Her answer to a spoken turn is held until we see real words in the transcript: noise and echo get no answer.
  let heard: "none" | "pending" | "ok" | "noise" = "none";
  let held: (Buffer | { delta: string })[] = [];
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    clearTimeout(holdTimer);
    if (heard === "pending") heard = "ok";
    for (const x of held.splice(0)) {
      if (Buffer.isBuffer(x)) { if (client.readyState === WebSocket.OPEN) client.send(x); }
      else send({ type: "agent_delta", delta: x.delta });
    }
  };

  up.on("open", () => {
    const session: Record<string, unknown> = {
      type: "realtime",
      instructions: instructions(cid),
      output_modalities: ["audio"],
      audio: {
        input: { format: { type: "audio/pcm", rate: RATE }, turn_detection: { type: "server_vad", threshold: 0.65, silence_duration_ms: 1500 } },
        // Voice of the AI Studio agent (София, LiveTTS, разговорная); our instructions and tools win over the agent's own prompt.
        output: { format: { type: "audio/pcm", rate: RATE }, voice: config.YANDEX_REALTIME_VOICE, role: config.YANDEX_REALTIME_ROLE, speed: config.YANDEX_REALTIME_SPEED },
      },
      tools: toolDefs(),
    };
    up.send(JSON.stringify({ type: "session.update", session }));
  });
  // «Ready» only after Yandex applied our instructions and tools: a turn sent earlier would miss them.
  const goLive = () => {
    if (ready) return;
    ready = true;
    for (const b of queue.splice(0)) up.send(JSON.stringify({ type: "input_audio_buffer.append", audio: b.toString("base64") }));
    send({ type: "ready", rate: RATE });
    emit({ conversationId: cid, kind: "step", text: "Голосовой агент Яндекса на связи", data: { tool: "realtime" }, status: "done" });
  };

  up.on("message", async (raw) => {
    let e: { type: string; session?: { instructions?: string; tools?: unknown[] }; delta?: string; transcript?: string; item?: { type?: string; name?: string; call_id?: string; arguments?: string }; error?: { message?: string } };
    try { e = JSON.parse(String(raw)); } catch { return; }
    switch (e.type) {
      case "session.updated":
        if ((e.session?.tools?.length ?? 0) > 0) goLive();
        break;
      case "response.output_audio.delta":
        if (!e.delta || heard === "noise" || dropCurrent) break;
        if (heard === "pending") held.push(Buffer.from(e.delta, "base64"));
        else if (client.readyState === WebSocket.OPEN) client.send(Buffer.from(e.delta, "base64"));
        break;
      case "response.created":
        responses++;
        break;
      case "input_audio_buffer.speech_started":
        send({ type: "speech_started" });
        avatar(cid, "listening");
        break;
      case "input_audio_buffer.speech_stopped":
        heard = "pending";
        held = [];
        clearTimeout(holdTimer);
        holdTimer = setTimeout(release, 3500); // no transcript at all: let the answer through
        send({ type: "speech_stopped" });
        avatar(cid, "thinking");
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (!meaningful(e.transcript ?? "", askedConfirm)) {
          // Noise, echo, «эм»: cancel whatever she started to say.
          heard = "noise";
          held = [];
          clearTimeout(holdTimer);
          if (up.readyState === WebSocket.OPEN) up.send(JSON.stringify({ type: "response.cancel" }));
          send({ type: "ignored" });
          break;
        }
        if (e.transcript) {
          save(cid, "user", e.transcript);
          send({ type: "user_text", text: e.transcript });
          const step = mandatoryStep(cid, e.transcript);
          if (step) { held = []; clearTimeout(holdTimer); heard = "none"; force(step, true); break; }
          release();
          await onClientTurn(e.transcript, true);
        } else release();
        break;
      case "response.output_text.delta":
      case "response.output_audio_transcript.delta":
        if (!e.delta || heard === "noise" || dropCurrent) break;
        agentText += e.delta;
        if (heard === "pending") held.push({ delta: e.delta }); else send({ type: "agent_delta", delta: e.delta });
        break;
      case "response.done": {
        if (dropCurrent) { dropCurrent = false; agentText = ""; toolInResponse = false; const g = pendingGo; pendingGo = null; g?.(); break; }
        if (heard === "noise") { heard = "none"; agentText = ""; toolInResponse = false; avatar(cid, "idle"); break; }
        if (heard === "pending") release();
        heard = "none";
        if (forcing && !toolInResponse) {
          const f = forcing;
          // Retry only if the step is still not done (the tool may have run in a parallel response).
          const stillNeeded = f.name === "draft_video_spec"
            ? !db.prepare("SELECT 1 FROM quotes WHERE conversation_id = ? AND kind = 'spec' LIMIT 1").get(cid)
            : f.name === "checkout" ? !db.prepare("SELECT 1 FROM orders WHERE conversation_id = ? AND status IN ('pending','paid','delivered') LIMIT 1").get(cid) : true;
          if (f.tries < 2 && stillNeeded && up.readyState === WebSocket.OPEN) {
            up.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: `[система: вызови ${f.name} прямо сейчас.]` }] } }));
            force(f.name, false);
          } else forcing = null;
        } else if (toolInResponse) forcing = null;
        const said = agentText;
        if (said) askedConfirm = ASKED_CONFIRM.test(said);
        if (agentText) { save(cid, "assistant", agentText); send({ type: "agent_done", text: agentText }); agentText = ""; }
        if (!toolInResponse && PROMISE.test(said) && nudged < 2 && up.readyState === WebSocket.OPEN) {
          // Wait a moment: the tool call often comes in the next response by itself.
          const mark = responses;
          setTimeout(() => {
            if (responses !== mark || toolsSeen > toolsAtDone || up.readyState !== WebSocket.OPEN) return;
            nudged++;
            up.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: "[система: ты пообещала это сделать — вызови нужный инструмент прямо сейчас, без лишних слов.]" }] } }));
            up.send(JSON.stringify({ type: "response.create" }));
          }, 1500);
          const toolsAtDone = toolsSeen;
        } else {
          avatar(cid, "idle");
          if (toolInResponse) nudged = 0;
        }
        toolInResponse = false;
        break;
      }
      case "response.output_item.done": {
        const it = e.item;
        if (it?.type !== "function_call" || !it.call_id || heard === "noise" || dropCurrent) break;
        const name = it.name ?? "";
        toolInResponse = true;
        toolsSeen++;
        send({ type: "tool", name });
        const result = VOICE_TOOLS.includes(name) ? await runTool(name, it.arguments ?? "{}", makeCtx(cid)) : { ok: false, hint: `Инструмента ${name} нет` };
        up.send(JSON.stringify({ type: "conversation.item.create", item: { type: "function_call_output", call_id: it.call_id, output: JSON.stringify(result) } }));
        up.send(JSON.stringify({ type: "response.create" }));
        break;
      }
      case "error":
        console.error("[realtime] error:", JSON.stringify(e.error ?? e).slice(0, 300));
        send({ type: "error", message: e.error?.message ?? "ошибка голосового агента" });
        break;
    }
  });

  up.on("unexpected-response", (_req, res) => { console.error("[realtime] upstream HTTP", res.statusCode); send({ type: "error", message: `Голосовой агент недоступен (${res.statusCode})` }); client.close(); });
  up.on("error", (err) => { console.error("[realtime] upstream", String(err).slice(0, 200)); send({ type: "error", message: "Голосовой агент недоступен" }); client.close(); });
  up.on("close", () => client.close());

  client.on("message", (data, isBinary) => {
    if (isBinary) {
      const buf = data as Buffer;
      if (!ready) { if (queue.length < 50) queue.push(buf); return; }
      up.readyState === WebSocket.OPEN && up.send(JSON.stringify({ type: "input_audio_buffer.append", audio: buf.toString("base64") }));
      return;
    }
    // Text commands from the screen: the client tapped «Делаем», sent a photo, etc. — tell the agent.
    try {
      const m = JSON.parse(String(data)) as { type: string; text?: string };
      if (m.type === "say" && m.text && up.readyState === WebSocket.OPEN) {
        const text = m.text.slice(0, 2000);
        up.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text }] } }));
        if (!text.startsWith("[система")) save(cid, "user", text);
        void onClientTurn(text, false).then((handled) => { if (!handled && up.readyState === WebSocket.OPEN) up.send(JSON.stringify({ type: "response.create" })); });
      }
    } catch { /* ignore */ }
  });
  client.on("close", () => { try { up.close(); } catch { /* closed */ } });
}

/** Attaches /api/realtime?c=<conversation> to the HTTP server. */
export function attachRealtime(server: { on: (ev: "upgrade", cb: (req: IncomingMessage, socket: Duplex, head: Buffer) => void) => void }, makeCtx: (id: string) => ToolCtx) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname !== "/api/realtime") return;
    const cid = url.searchParams.get("c") ?? "";
    if (!realtimeConfigured() || !z.string().uuid().safeParse(cid).success || !getConversation(cid)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => bridge(ws, cid, makeCtx));
  });
}
