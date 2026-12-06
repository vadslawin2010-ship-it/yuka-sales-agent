import { EventEmitter } from "node:events";
import { db, now } from "./db/db.js";

/** Agent activity feed: persisted for audit and streamed to channels (SSE / Telegram). */
export type FeedEvent = {
  conversationId: string | null;
  kind: "step" | "mcp" | "security" | "decision" | "reply" | "avatar" | "order" | "card" | "choices" | "form";
  text: string;
  data?: unknown;
  ms?: number;
  status?: "running" | "done" | "fail";
};

export const bus = new EventEmitter();
bus.setMaxListeners(100);

export function emit(e: FeedEvent) {
  if (e.kind !== "reply" && e.kind !== "avatar") {
    db.prepare("INSERT INTO events (conversation_id, kind, text, data, ms, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      e.conversationId,
      e.kind,
      e.text,
      e.data === undefined ? null : JSON.stringify(e.data),
      e.ms ?? null,
      now(),
    );
  }
  bus.emit("feed", e);
}

export type AvatarState = "idle" | "listening" | "thinking" | "working" | "happy" | "calling_human" | "calm";
/** Yuka's face is driven by code, from what is actually happening — not by the model. */
export function avatar(conversationId: string, state: AvatarState) {
  emit({ conversationId, kind: "avatar", text: state, data: { state } });
}

/** Masks e-mails and long tokens before anything reaches logs or the visible feed. */
export function mask(s: string): string {
  // Links (the YooKassa payment page) pass untouched: their order id looks like a token but must reach the client.
  const links: string[] = [];
  const kept = s.replace(/https?:\/\/[^\s"'<>]+/g, (u) => `\u0000${links.push(u) - 1}\u0000`);
  return kept
    .replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+)/g, "$1***@$2")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "***")
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => links[Number(i)]!);
}
