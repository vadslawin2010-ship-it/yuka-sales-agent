import type { FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { config } from "./config.js";

/**
 * The Rilka mini app inside our bot: the real Rilka frontend (built with the ЮKа promo
 * switched on, see scripts/build-rilka-app.sh) is served at /tg, and its API calls go
 * to the production Rilka. Telegram auth is not forwarded: Rilka checks it against its
 * own bot, so here the app works like the rilka.ru site (orders without a Telegram account).
 */
export const RILKA_APP_DIR = join(fileURLToPath(new URL(".", import.meta.url)), "..", "rilka-app");

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length", "host", "authorization", "cookie", "origin", "referer"]);

export async function registerRilka(app: FastifyInstance) {
  if (existsSync(RILKA_APP_DIR)) {
    await app.register(fastifyStatic, { root: join(RILKA_APP_DIR, "assets"), prefix: "/assets/", decorateReply: false });
    const index = (_req: unknown, reply: { type: (t: string) => { send: (b: Buffer) => unknown } }) =>
      reply.type("text/html; charset=utf-8").send(readIndex());
    app.get("/tg", index);
    app.get("/tg/*", index);
  } else {
    console.warn("[rilka] нет rilka-app/: соберите scripts/build-rilka-app.sh");
  }

  // Encapsulated: raw bodies (multipart photo uploads) without touching our JSON routes.
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    const handler = async (req: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && typeof v === "string") headers[k] = v;
      const hasBody = !["GET", "HEAD"].includes(req.method);
      let res: Response;
      try {
        res = await fetch(config.RILKA_BASE_URL.replace(/\/$/, "") + req.url, {
          method: req.method,
          headers,
          body: hasBody && Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(60_000),
        });
      } catch {
        return reply.code(502).send({ error: "Рилка временно недоступна. Попробуйте через минуту." });
      }
      reply.code(res.status);
      res.headers.forEach((v, k) => {
        if (!HOP.has(k) && k !== "set-cookie") reply.header(k, v);
      });
      if (!res.body) return reply.send();
      return reply.send(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream));
    };
    // Demo traffic must not land in Rilka's own counters.
    scope.post("/api/events", async (_req, reply) => reply.code(204).send());
    // Rilka API routes the mini app uses; ours (/api/session, /api/chat, /api/live, …) are different.
    for (const prefix of ["/api/templates", "/api/site", "/api/orders", "/api/tg", "/api/feed", "/files"]) {
      scope.all(prefix, handler);
      scope.all(prefix + "/*", handler);
    }
  });
}

// Read on every request: a rebuild of rilka-app changes the asset names.
function readIndex() {
  return readFileSync(join(RILKA_APP_DIR, "index.html"));
}
