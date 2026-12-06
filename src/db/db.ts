import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

mkdirSync("data", { recursive: true });
export const db = new Database(process.env.YUKA_DB ?? "data/yuka.db");
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,            -- web | tg
  tg_chat_id TEXT,
  email TEXT,
  stage TEXT NOT NULL DEFAULT 'greet',
  mode TEXT NOT NULL DEFAULT 'bot', -- bot | human
  created_at INTEGER NOT NULL
);
-- one Telegram user may have several conversations: one per video (sessions)
DROP INDEX IF EXISTS conv_tg;
CREATE INDEX IF NOT EXISTS conv_tg_user ON conversations(tg_chat_id, created_at);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  role TEXT NOT NULL,               -- user | assistant | tool | system
  content TEXT NOT NULL,            -- JSON of the LLM message
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  path TEXT NOT NULL,
  mime TEXT NOT NULL,
  verdict TEXT,                     -- JSON from check_photo
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS specs (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  spec TEXT NOT NULL,               -- VideoSpec JSON, no price
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  kind TEXT NOT NULL,               -- spec | trend
  ref TEXT NOT NULL,                -- spec id or trend slug
  title TEXT NOT NULL,
  total_rub INTEGER NOT NULL,
  lines TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  quote_id TEXT NOT NULL REFERENCES quotes(id),
  amount_rub INTEGER NOT NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL,             -- created | pending | paid | canceled | delivered | failed | refunded
  payment_id TEXT,
  confirmation_url TEXT,
  video_job TEXT,
  video_url TEXT,
  receipt_fd TEXT,
  reminded_at INTEGER,
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  delivered_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS order_active ON orders(conversation_id, quote_id) WHERE status IN ('created','pending');

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT,
  kind TEXT NOT NULL,               -- step | mcp | security | decision
  text TEXT NOT NULL,
  data TEXT,
  ms INTEGER,
  created_at INTEGER NOT NULL
);
`);

export const now = () => Date.now();
export const newId = () => randomUUID();

export interface Conversation {
  id: string;
  channel: "web" | "tg";
  tg_chat_id: string | null;
  email: string | null;
  stage: string;
  mode: "bot" | "human";
  created_at: number;
}

export function getConversation(id: string): Conversation | undefined {
  return db.prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Conversation | undefined;
}

export function ensureConversation(channel: "web" | "tg", id?: string, tgChatId?: string): Conversation {
  if (tgChatId) {
    const existing = db.prepare("SELECT * FROM conversations WHERE tg_chat_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(tgChatId) as Conversation | undefined;
    if (existing) return existing;
  }
  if (id) {
    const existing = getConversation(id);
    if (existing) return existing;
  }
  const c: Conversation = {
    id: newId(),
    channel,
    tg_chat_id: tgChatId ?? null,
    email: null,
    stage: "greet",
    mode: "bot",
    created_at: now(),
  };
  db.prepare(
    "INSERT INTO conversations (id, channel, tg_chat_id, email, stage, mode, created_at) VALUES (@id, @channel, @tg_chat_id, @email, @stage, @mode, @created_at)",
  ).run(c);
  return c;
}

/** A fresh conversation: one video = one session, nothing from the previous idea leaks in. */
export function newConversation(channel: "web" | "tg", tgChatId?: string): Conversation {
  const c: Conversation = { id: newId(), channel, tg_chat_id: tgChatId ?? null, email: null, stage: "greet", mode: "bot", created_at: now() };
  db.prepare(
    "INSERT INTO conversations (id, channel, tg_chat_id, email, stage, mode, created_at) VALUES (@id, @channel, @tg_chat_id, @email, @stage, @mode, @created_at)",
  ).run(c);
  return c;
}

export interface SessionInfo {
  id: string;
  title: string;
  status: string;
  at: number;
}

const SESSION_DAYS = 7;

/** Unfinished videos of a Telegram user for the start screen: not paid yet, last 7 days, newest first. */
export function listSessions(tgChatId: string): SessionInfo[] {
  const since = now() - SESSION_DAYS * 86_400_000;
  const convs = db
    .prepare("SELECT id, created_at FROM conversations WHERE tg_chat_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 20")
    .all(tgChatId, since) as { id: string; created_at: number }[];
  const out: SessionInfo[] = [];
  for (const c of convs) {
    const last = db.prepare("SELECT MAX(created_at) at, COUNT(*) n FROM messages WHERE conversation_id = ? AND role = 'user'").get(c.id) as { at: number | null; n: number };
    if (!last.n) continue;
    const order = db.prepare("SELECT status, amount_rub FROM orders WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1").get(c.id) as { status: string; amount_rub: number } | undefined;
    if (order && ["paid", "delivered", "refunded"].includes(order.status)) continue;
    const quote = db.prepare("SELECT title, total_rub FROM quotes WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1").get(c.id) as { title: string; total_rub: number } | undefined;
    const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;
    const status = order?.status === "pending" ? `ждёт оплаты · ${rub(order.amount_rub)}` : quote ? `сценарий готов · ${rub(quote.total_rub)}` : "идея в работе";
    let title = quote?.title ?? "";
    if (!title) {
      const first = db.prepare("SELECT content FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY id LIMIT 1").get(c.id) as { content: string } | undefined;
      title = first ? userText(first.content).slice(0, 48) : "Новый ролик";
    }
    out.push({ id: c.id, title: title.replace(/^тренд «(.+)»$/, "$1"), status, at: last.at ?? c.created_at });
  }
  return out.slice(0, 5);
}

/** Client-visible text of a stored user message, without code notes («[система: …]»). */
function userText(content: string): string {
  const m = JSON.parse(content) as { content?: unknown };
  const text = typeof m.content === "string" ? m.content : "";
  return text.split(/\n\n\[(?:система|заметка системы)/)[0]!.trim();
}

/** Chat history for resuming a session: only what the client and ЮKа said. */
export function history(conversationId: string, limit = 40): { who: "me" | "yuka"; text: string }[] {
  const rows = db
    .prepare("SELECT role, content FROM messages WHERE conversation_id = ? AND role IN ('user','assistant') ORDER BY id DESC LIMIT ?")
    .all(conversationId, limit * 2) as { role: string; content: string }[];
  const out: { who: "me" | "yuka"; text: string }[] = [];
  for (const r of rows.reverse()) {
    if (r.role === "user") {
      const t = userText(r.content);
      if (t.startsWith("[система")) continue;
      if (t && t !== "(фото)") out.push({ who: "me", text: t });
      else if (t === "(фото)") out.push({ who: "me", text: "фото" });
    } else {
      const m = JSON.parse(r.content) as { content?: unknown };
      if (typeof m.content === "string" && m.content.trim()) out.push({ who: "yuka", text: m.content.trim() });
    }
  }
  return out.slice(-limit);
}

/**
 * E-mails the person already used for receipts, newest first. In Telegram they belong to the account
 * (all its conversations), on the site — to this conversation only.
 */
export function savedEmails(conversationId: string): string[] {
  const conv = getConversation(conversationId);
  const rows = conv?.tg_chat_id
    ? (db.prepare("SELECT o.email e, MAX(o.created_at) t FROM orders o JOIN conversations c ON c.id = o.conversation_id WHERE c.tg_chat_id = ? GROUP BY o.email ORDER BY t DESC LIMIT 3").all(conv.tg_chat_id) as { e: string }[])
    : (db.prepare("SELECT email e, MAX(created_at) t FROM orders WHERE conversation_id = ? GROUP BY email ORDER BY t DESC LIMIT 3").all(conversationId) as { e: string }[]);
  return rows.map((r) => r.e).filter(Boolean);
}

// Who came by the jury link (t.me/<bot>?start=jury): for the post-demo count and follow-up messages.
db.exec(`CREATE TABLE IF NOT EXISTS jury_visits (
  tg_user TEXT PRIMARY KEY,
  name TEXT,
  username TEXT,
  visits INTEGER NOT NULL DEFAULT 1,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL
);`);

/** Records a visit; returns true for a new person. */
export function recordJuryVisit(tgUser: string, name: string | null, username: string | null): boolean {
  const t = now();
  const r = db.prepare("UPDATE jury_visits SET visits = visits + 1, last_at = ?, name = COALESCE(?, name), username = COALESCE(?, username) WHERE tg_user = ?").run(t, name, username, tgUser);
  if (r.changes) return false;
  db.prepare("INSERT INTO jury_visits (tg_user, name, username, visits, first_at, last_at) VALUES (?, ?, ?, 1, ?, ?)").run(tgUser, name, username, t, t);
  return true;
}

/** Jury funnel: came by the link → opened ЮKа → told an idea → got a price → paid. */
export function juryFunnel() {
  const q = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const tgs = "SELECT tg_user FROM jury_visits";
  return {
    came: q("SELECT COUNT(*) n FROM jury_visits"),
    opened: q(`SELECT COUNT(DISTINCT tg_chat_id) n FROM conversations WHERE tg_chat_id IN (${tgs})`),
    idea: q(`SELECT COUNT(DISTINCT c.tg_chat_id) n FROM conversations c JOIN messages m ON m.conversation_id = c.id AND m.role = 'user' WHERE c.tg_chat_id IN (${tgs})`),
    price: q(`SELECT COUNT(DISTINCT c.tg_chat_id) n FROM conversations c JOIN quotes x ON x.conversation_id = c.id WHERE c.tg_chat_id IN (${tgs})`),
    paid: q(`SELECT COUNT(DISTINCT c.tg_chat_id) n FROM conversations c JOIN orders o ON o.conversation_id = c.id AND o.status IN ('paid','delivered','refunded') WHERE c.tg_chat_id IN (${tgs})`),
    people: db.prepare("SELECT name, username, visits, first_at FROM jury_visits ORDER BY first_at").all() as { name: string | null; username: string | null; visits: number; first_at: number }[],
  };
}

export function setConversation(id: string, patch: Partial<Pick<Conversation, "email" | "stage" | "mode">>) {
  for (const [k, v] of Object.entries(patch)) {
    if (!["email", "stage", "mode"].includes(k)) continue;
    db.prepare(`UPDATE conversations SET ${k} = ? WHERE id = ?`).run(v, id);
  }
}
