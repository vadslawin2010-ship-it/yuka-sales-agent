import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  YOOKASSA_MCP_URL: z.string().url().default("https://mcp.yookassa.ru/hackathon"),
  YOOKASSA_MCP_TOKEN: z.string().default(""),
  LLM_BASE_URL: z.string().default(""),
  LLM_API_KEY: z.string().default(""),
  LLM_MODEL: z.string().default(""),
  LLM_VISION_MODEL: z.string().default(""),
  LLM_DIRECTOR_MODEL: z.string().default("google/gemini-3.5-flash"),
  LLM_STT_MODEL: z.string().default("google/gemini-3.1-flash-lite"),
  TELEGRAM_BOT_TOKEN: z.string().default(""),
  // Yandex SpeechKit (ЮKа's voice). Empty key → the phone's built-in voice.
  YANDEX_API_KEY: z.string().default(""),
  YANDEX_TTS_API_KEY: z.string().default(""), // old name, still read
  YANDEX_FOLDER_ID: z.string().default(""),
  // Yandex AI Studio voice agent (Realtime API): speech in, speech out, tools.
  YANDEX_REALTIME_MODEL: z.string().default("speech-realtime-max-tts-live/latest"),
  YANDEX_REALTIME_AGENT_ID: z.string().default(""),
  YANDEX_REALTIME_VOICE: z.string().default("sofia"),
  YANDEX_REALTIME_ROLE: z.string().default("support"), // sofia: casual | support (softer)
  YANDEX_REALTIME_SPEED: z.coerce.number().min(0.9).max(1.2).default(1.05),
  YANDEX_TTS_VOICE: z.string().default("alena"),
  YANDEX_TTS_EMOTION: z.string().default("good"),
  YANDEX_TTS_SPEED: z.string().default("1.05"),
  MANAGER_CHAT_ID: z.string().default(""),
  RILKA_BASE_URL: z.string().url().default("https://rilka.ru"),
  RILKA_AGENT_SECRET: z.string().default(""),
  VIDEO_BACKEND: z.enum(["fake", "rilka"]).default("fake"),
  PORT: z.coerce.number().int().default(8787),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:8787"),
  APP_SECRET: z.string().default(""),
  REMINDER_MINUTES: z.coerce.number().positive().default(15),
});

const parsed = Env.parse(process.env);
export const config = { ...parsed, YANDEX_API_KEY: parsed.YANDEX_API_KEY || parsed.YANDEX_TTS_API_KEY };
export type Config = typeof config;

/** Throws a readable error when a required secret is missing. */
export function requireEnv<K extends keyof Config>(key: K): NonNullable<Config[K]> {
  const v = config[key];
  if (v === "" || v === undefined || v === null) {
    throw new Error(`Не задана переменная окружения ${String(key)} (см. .env.example)`);
  }
  return v as NonNullable<Config[K]>;
}
