import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { z } from "zod";
import { db, ensureConversation, getConversation, history, listSessions, newConversation, savedEmails } from "./db/db.js";
import { bus, mask, type FeedEvent } from "./events.js";
import { respond, llmConfigured } from "./agent/loop.js";
import { requote, resumeState, type ToolCtx } from "./agent/tools.js";
import { getOrder } from "./payments/orders.js";
import { heroPhotoNote, heroState, savePhoto, transcribe } from "./media/media.js";
import { GREETING } from "./agent/prompt.js";
import { emit } from "./events.js";
import { config } from "./config.js";
import { verifyInitData } from "./tgauth.js";
import { registerRilka } from "./rilka.js";
import { synthesize, ttsConfigured } from "./tts.js";
import { attachRealtime, realtimeConfigured } from "./realtime.js";
import { checkAdminToken, requestView, type Manager } from "./manager.js";

const PUBLIC_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "..", "public");

// per-conversation rate limit: 12 messages per minute
const hits = new Map<string, number[]>();
function limited(id: string) {
  const t = Date.now();
  const arr = (hits.get(id) ?? []).filter((x) => t - x < 60_000);
  arr.push(t);
  hits.set(id, arr);
  return arr.length > 12;
}

export async function startServer(makeCtx: (conversationId: string) => ToolCtx, port: number, manager?: Manager) {
  const app = Fastify({ logger: { level: "warn" }, bodyLimit: 12 * 1024 * 1024 });
  await app.register(fastifyStatic, { root: PUBLIC_DIR });
  await registerRilka(app);

  app.get("/api/health", async () => ({ ok: true, llm: llmConfigured(), tts: ttsConfigured(), realtime: realtimeConfigured() }));

  /** ЮKа's voice: text → mp3 through Yandex SpeechKit. Only for live conversations, rate-limited. */
  const ttsHits = new Map<string, number[]>();
  app.post("/api/tts", async (req, reply) => {
    const b = z.object({ conversationId: z.string().uuid(), text: z.string().min(1).max(1500) }).safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ error: "bad request" });
    if (!ttsConfigured()) return reply.code(503).send({ error: "tts off" });
    if (!getConversation(b.data.conversationId)) return reply.code(404).send();
    const t = Date.now();
    const arr = (ttsHits.get(b.data.conversationId) ?? []).filter((x) => t - x < 60_000);
    arr.push(t); ttsHits.set(b.data.conversationId, arr);
    if (arr.length > 40) return reply.code(429).send({ error: "slow down" });
    try {
      const audio = await synthesize(b.data.text);
      return reply.type("audio/mpeg").header("cache-control", "no-store").send(audio);
    } catch (err) {
      req.log.error(err);
      console.error("[tts]", String(err).slice(0, 200));
      return reply.code(502).send({ error: "tts failed" });
    }
  });

  /** Opens (or resumes) a conversation before the first message, so the live feed can attach at once. */
  app.post("/api/session", async (req, reply) => {
    const b = z
      .object({ conversationId: z.string().uuid().nullish(), initData: z.string().max(4096).nullish(), fresh: z.boolean().nullish(), resume: z.string().uuid().nullish() })
      .safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ error: "bad request" });
    // Telegram Mini App: the conversation belongs to the Telegram user proven by the signed initData.
    if (b.data.initData) {
      const user = verifyInitData(b.data.initData, config.TELEGRAM_BOT_TOKEN);
      if (!user) return reply.code(401).send({ error: "bad initData" });
      const tg = String(user.id);
      // One video = one session: «Новый ролик» starts clean, «Продолжить» opens only the user's own session.
      const picked = b.data.resume ? getConversation(b.data.resume) : undefined;
      const conv = picked && picked.tg_chat_id === tg ? picked : b.data.fresh ? newConversation("tg", tg) : ensureConversation("tg", undefined, tg);
      return { conversationId: conv.id, greeting: GREETING, llm: llmConfigured(), name: user.first_name ?? null, history: history(conv.id), ...resumeState(conv.id) };
    }
    const conv = b.data.fresh ? newConversation("web") : ensureConversation("web", b.data.conversationId ?? undefined);
    return { conversationId: conv.id, greeting: GREETING, llm: llmConfigured(), history: history(conv.id), ...resumeState(conv.id) };
  });

  /** Duration and quality are picked in the card by the client: code reprices at once, no model involved. */
  app.post("/api/requote", async (req, reply) => {
    const b = z
      .object({ conversationId: z.string().uuid(), quote_id: z.string().uuid(), duration_s: z.number().int().min(4).max(30).optional(), quality: z.enum(["sd", "hd"]).optional() })
      .safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ error: "bad request" });
    if (!getConversation(b.data.conversationId)) return reply.code(404).send();
    const res = await requote(makeCtx(b.data.conversationId), b.data.quote_id, { duration_s: b.data.duration_s, quality: b.data.quality });
    return res;
  });

  /** Owner's admin page: opens only with the signed link from the owner's Telegram notification. */
  app.get("/api/admin/request/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const t = (req.query as Record<string, string>).t ?? "";
    if (!checkAdminToken(id, t)) return reply.code(403).send({ error: "forbidden" });
    const view = requestView(id);
    if (!view) return reply.code(404).send();
    return { ...view, day: manager ? await manager.daySummary() : null };
  });
  app.post("/api/admin/request/:id/decide", async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = z.object({ t: z.string().max(64), action: z.enum(["refund", "decline", "close"]) }).safeParse(req.body ?? {});
    if (!b.success || !checkAdminToken(id, b.data.t)) return reply.code(403).send({ error: "forbidden" });
    if (!manager) return reply.code(503).send({ error: "no manager" });
    return manager.decide(id, b.data.action);
  });

  /** E-mails this person already used for receipts (Telegram: the whole account). Conversation id is the key. */
  app.get("/api/emails", async (req, reply) => {
    const c = z.string().uuid().safeParse((req.query as Record<string, string>).c);
    if (!c.success || !getConversation(c.data)) return reply.code(404).send();
    return { emails: savedEmails(c.data) };
  });

  /** Start screen of the Mini App: unfinished videos of this Telegram user. */
  app.post("/api/sessions", async (req, reply) => {
    const b = z.object({ initData: z.string().max(4096) }).safeParse(req.body ?? {});
    if (!b.success) return reply.code(400).send({ error: "bad request" });
    const user = verifyInitData(b.data.initData, config.TELEGRAM_BOT_TOKEN);
    if (!user) return reply.code(401).send({ error: "bad initData" });
    return { sessions: listSessions(String(user.id)), name: user.first_name ?? null };
  });

  const Media = z.object({ conversationId: z.string().uuid(), data: z.string().min(10).max(11_000_000), mime: z.string().max(60), voice: z.boolean().optional() });
  const VOICE_NOTE = "[система: голосовой режим — ответ прозвучит голосом.]";

  app.post("/api/photo", async (req, reply) => {
    const body = Media.safeParse(req.body);
    if (!body.success || !/^image\/(jpeg|png|webp)$/.test(body.data.mime)) return reply.code(400).send({ error: "bad request" });
    const conv = getConversation(body.data.conversationId);
    if (!conv) return reply.code(404).send();
    if (limited(conv.id)) return reply.code(429).send({ reply: "Давайте чуть помедленнее." });
    const started = Date.now();
    const next = heroState(conv.id, false)?.hero as { id: string; kind?: string } | undefined;
    const { id, n, verdict } = await savePhoto(conv.id, Buffer.from(body.data.data, "base64"), body.data.mime, next ? { id: next.id, kind: next.kind ?? "person" } : undefined);
    emit({ conversationId: conv.id, kind: "step", text: verdict.ok ? `Проверила фото ${n}: подходит` : `Проверила фото ${n}: не подходит`, data: { tool: "check_photo", photo_id: id, ok: verdict.ok, problem: verdict.problem }, ms: Date.now() - started, status: verdict.ok ? "done" : "fail" });
    try {
      const st = heroState(conv.id, verdict.ok);
      const hero = st?.hero.id ?? null;
      // All heroes have photos → the e-mail field appears by itself, no waiting for the model to ask.
      const allDone = Boolean(verdict.ok && st && st.missing.length === 0);
      if (allDone) emit({ conversationId: conv.id, kind: "form", text: "Почта для чека", data: { type: "email" } });
      const note = heroPhotoNote(conv.id, n, verdict);
      // Voice mode: the voice agent answers (the client passes it this note); the text model stays out of it.
      if (body.data.voice) {
        db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)").run(conv.id, JSON.stringify({ role: "user", content: `(фото)\n\n${note}` }), Date.now());
        return { photoId: id, ok: verdict.ok, problem: verdict.problem, hero, allDone, note, next: st?.missing[0]?.id ?? null };
      }
      const text = await respond(makeCtx(conv.id), "(фото)", note);
      return { photoId: id, ok: verdict.ok, problem: verdict.problem, hero, allDone, reply: text };
    } catch (err) {
      req.log.error(err);
      return { photoId: id, ok: verdict.ok, problem: verdict.problem, reply: "Фото получила, но у меня сбой связи. Напишите ещё раз через минуту?" };
    }
  });

  app.post("/api/voice", async (req, reply) => {
    const body = Media.safeParse(req.body);
    if (!body.success || !/^audio\//.test(body.data.mime)) return reply.code(400).send({ error: "bad request" });
    const conv = getConversation(body.data.conversationId);
    if (!conv) return reply.code(404).send();
    if (limited(conv.id)) return reply.code(429).send({ reply: "Давайте чуть помедленнее." });
    const started = Date.now();
    emit({ conversationId: conv.id, kind: "avatar", text: "listening", data: { state: "listening" } });
    const text = await transcribe(Buffer.from(body.data.data, "base64")).catch(() => "");
    emit({ conversationId: conv.id, kind: "step", text: "Расшифровала голосовое", data: { tool: "transcribe" }, ms: Date.now() - started, status: text ? "done" : "fail" });
    if (!text) return { transcript: "", reply: "Не расслышала. Запишите ещё раз или напишите текстом?" };
    try {
      return { transcript: text, reply: await respond(makeCtx(conv.id), text, body.data.voice ? VOICE_NOTE : undefined) };
    } catch (err) {
      req.log.error(err);
      return { transcript: text, reply: "Ой, у меня сбой связи. Напишите ещё раз через минуту?" };
    }
  });

  app.post("/api/chat", async (req, reply) => {
    const body = z.object({ conversationId: z.string().uuid().nullish(), text: z.string().min(1).max(4000), voice: z.boolean().optional() }).safeParse(req.body);
    // other JSON routes may be large (photos); chat text stays small
    if (!body.success) return reply.code(400).send({ error: "bad request" });
    const conv = ensureConversation("web", body.data.conversationId ?? undefined);
    if (limited(conv.id)) return reply.code(429).send({ conversationId: conv.id, reply: "Давайте чуть помедленнее, я не успеваю." });
    if (!llmConfigured()) return { conversationId: conv.id, reply: "Я ещё не подключена к модели — заполните LLM_* в .env." };
    try {
      const text = await respond(makeCtx(conv.id), body.data.text, body.data.voice ? VOICE_NOTE : undefined);
      return { conversationId: conv.id, reply: text };
    } catch (err) {
      req.log.error(err);
      return { conversationId: conv.id, reply: "Ой, у меня сбой связи. Напишите ещё раз через минуту?" };
    }
  });

  /** Live activity feed for one conversation (SSE). */
  app.get("/api/live", (req, reply) => {
    const id = z.string().uuid().safeParse((req.query as Record<string, string>).c);
    if (!id.success || !getConversation(id.data)) return reply.code(404).send();
    reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    const send = (e: FeedEvent) => {
      if (e.conversationId !== id.data) return;
      if (e.kind === "reply") return; // replies come in the HTTP response
      reply.raw.write(`data: ${mask(JSON.stringify(e))}\n\n`);
    };
    bus.on("feed", send);
    const ping = setInterval(() => reply.raw.write(": ping\n\n"), 20_000);
    req.raw.on("close", () => {
      clearInterval(ping);
      bus.off("feed", send);
    });
  });

  app.get("/api/order/:id", async (req, reply) => {
    const o = getOrder((req.params as { id: string }).id);
    if (!o) return reply.code(404).send();
    return { id: o.id, status: o.status, amount_rub: o.amount_rub, video_url: o.video_url, receipt: Boolean(o.receipt_fd) };
  });

  /** Return page after YooKassa. Status is decided by polling get_payment, not by this page. */
  app.get("/paid", async (_req, reply) => reply.sendFile("paid.html"));

  /** Owner metrics for the slide/benchmark. */
  app.get("/api/metrics", async () => {
    const q = (sql: string) => db.prepare(sql).get() as Record<string, number>;
    return {
      conversations: q("SELECT COUNT(*) n FROM conversations").n,
      orders: q("SELECT COUNT(*) n FROM orders").n,
      paid: q("SELECT COUNT(*) n FROM orders WHERE status IN ('paid','delivered')").n,
      delivered: q("SELECT COUNT(*) n FROM orders WHERE status = 'delivered'").n,
      median_idea_to_link_s: null,
      mcp_calls: q("SELECT COUNT(*) n FROM events WHERE kind = 'mcp'").n,
      security_events: q("SELECT COUNT(*) n FROM events WHERE kind = 'security'").n,
    };
  });

  attachRealtime(app.server, makeCtx);
  await app.listen({ port, host: "0.0.0.0" });
  return app;
}
