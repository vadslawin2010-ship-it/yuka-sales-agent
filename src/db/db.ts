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
CREATE UNIQUE INDEX IF NOT EXISTS conv_tg ON conversations(tg_chat_id) WHERE tg_chat_id IS NOT NULL;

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
    const existing = db.prepare("SELECT * FROM conversations WHERE tg_chat_id = ?").get(tgChatId) as Conversation | undefined;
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

export function setConversation(id: string, patch: Partial<Pick<Conversation, "email" | "stage" | "mode">>) {
  for (const [k, v] of Object.entries(patch)) {
    if (!["email", "stage", "mode"].includes(k)) continue;
    db.prepare(`UPDATE conversations SET ${k} = ? WHERE id = ?`).run(v, id);
  }
}
