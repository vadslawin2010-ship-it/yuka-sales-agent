import { createHash } from "node:crypto";
import { config } from "./config.js";

/**
 * ЮKа's voice: Yandex SpeechKit (REST v1, service-account API key).
 * Phrases repeat a lot ("Так, секунду…"), so audio is cached in memory by text.
 */
const URL_V1 = "https://tts.api.cloud.yandex.net/speech/v1/tts:synthesize";
const cache = new Map<string, Buffer>();
const MAX_CACHE = 300;

export const ttsConfigured = () => Boolean(config.YANDEX_TTS_API_KEY);

/** Text for the ear: no markup, rubles said as a word. */
export function speakable(text: string): string {
  return text
    .replace(/[«»"*_#`]/g, "")
    .replace(/(\d)\s*₽/g, "$1 рублей")
    .replace(/₽/g, "рублей")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4900);
}

export async function synthesize(text: string): Promise<Buffer> {
  const clean = speakable(text);
  if (!clean) throw new Error("empty text");
  const key = createHash("sha1").update(`${config.YANDEX_TTS_VOICE}|${config.YANDEX_TTS_EMOTION}|${clean}`).digest("hex");
  const hit = cache.get(key);
  if (hit) return hit;
  const body = new URLSearchParams({ text: clean, lang: "ru-RU", voice: config.YANDEX_TTS_VOICE, format: "mp3", speed: config.YANDEX_TTS_SPEED });
  if (config.YANDEX_TTS_EMOTION) body.set("emotion", config.YANDEX_TTS_EMOTION);
  if (config.YANDEX_FOLDER_ID) body.set("folderId", config.YANDEX_FOLDER_ID);
  const res = await fetch(URL_V1, {
    method: "POST",
    headers: { Authorization: `Api-Key ${config.YANDEX_TTS_API_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`SpeechKit ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const audio = Buffer.from(await res.arrayBuffer());
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(key, audio);
  return audio;
}
