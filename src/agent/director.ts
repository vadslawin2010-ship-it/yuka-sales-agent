import OpenAI from "openai";
import { z } from "zod";
import { config, requireEnv } from "../config.js";

/**
 * The director: a stronger model that turns the client's idea into a screenplay.
 * It thinks for the client the way a good video creator would: beats by second,
 * emotions of every hero, camera and light, and the known ways video models fail
 * (hidden faces, dark scenes, logos, fast motion…), fixing them up front.
 * The chat model only talks; the director writes; code prices.
 */

export const cut = (n: number) => z.string().transform((s) => s.trim().slice(0, n));
const Beat = z.object({
  t: cut(8),
  action: cut(300).pipe(z.string().min(3)),
  emotion: cut(140).default(""),
  changed: z.boolean().optional(),
});
export const Screenplay = z.object({
  title: cut(60).pipe(z.string().min(3)),
  beats: z.array(Beat).min(1).transform((b) => b.slice(0, 8)),
  foresight: z.array(cut(200)).default([]).transform((f) => f.slice(0, 6)),
  prompt: cut(3000).pipe(z.string().min(40)),
});
export type Screenplay = z.infer<typeof Screenplay>;

export interface DirectorInput {
  idea: string;
  heroes: { id: string; kind: string; photo_hint: string }[];
  duration_s: number;
  quality: string;
  shots: number;
  style?: string;
  audio?: string;
}

const SYSTEM = `Ты — режиссёр коротких ИИ-роликов Рилки (вертикальное видео 9:16 по фото людей). Клиент рассказал идею простыми словами. Твоя работа — подумать за клиента, как опытный видеокреатор, и выдать сценарий, который видеонейросеть точно снимет хорошо.

Продумай:
- сцены по секундам на всю длительность; у каждой — действие и эмоция героев;
- камеру, свет и звук так, чтобы лица героев было хорошо видно всё время;
- что может пойти не так у видеонейросети, и сразу исправь в сценарии: лицо закрыто шлемом, маской или очками; ночь или тень на лицах; логотипы и названия брендов, персонажи из фильмов и комиксов (описывай образ и костюм без названий); быстрые движения размывают лица; больше трёх лиц; текст и надписи в кадре; руки крупным планом; дети без взрослых;
- что клиент не сказал, но точно хочет: эмоцию финала, красивый первый кадр, понятный сюжет за отведённые секунды.

foresight — 2–4 коротких пункта по-русски «что я учла за вас» простыми словами, каждый — конкретное решение в этом сценарии (не общие слова).
prompt — подробное описание для видеонейросети на английском: все сцены по порядку, герои и вещи (Hero 1, Hero 2… / "the client's own car from photo 3" — по порядку фото), действия, эмоции, камера, свет, звук. Без брендов и имён знаменитостей.
title — короткое название по-русски, 2–5 слов.
В beats и foresight называй героев так, как их зовут для клиента (Вы, ваш друг, пёс Бобик), обращайся к клиенту на «вы»; «Hero 1, Hero 2» — только в prompt.

Ответь только JSON без пояснений: {"title": "...", "beats": [{"t": "0:00", "action": "...", "emotion": "..."}], "foresight": ["..."], "prompt": "..."}`;

let client: OpenAI | null = null;
function llm() {
  client ??= new OpenAI({ baseURL: requireEnv("LLM_BASE_URL"), apiKey: requireEnv("LLM_API_KEY"), timeout: 90_000, maxRetries: 1 });
  return client;
}

function describe(input: DirectorInput) {
  const heroes = input.heroes.map((h, i) => `${i + 1}. ${h.id} (${h.kind === "pet" ? "питомец" : h.kind === "object" ? "вещь клиента — должна выглядеть как на фото" : "человек"}; фото: ${h.photo_hint})`).join("\n");
  return `Идея клиента: ${input.idea}
Герои по порядку фото:
${heroes}
Длительность: ${input.duration_s} с. Качество: ${input.quality === "hd" ? "HD 720p" : "480p"}. Сцен: ${input.shots}.${input.style ? `\nСтиль: ${input.style}` : ""}${input.audio ? `\nЗвук: ${input.audio}` : ""}`;
}

export function parseScreenplay(raw: string): Screenplay {
  const json = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
  return Screenplay.parse(JSON.parse(json));
}

async function ask(user: string): Promise<Screenplay> {
  const res = await llm().chat.completions.create({
    model: config.LLM_DIRECTOR_MODEL || requireEnv("LLM_MODEL"),
    temperature: 0.6,
    max_tokens: 2500,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: user },
    ],
  });
  return parseScreenplay(res.choices[0]?.message.content ?? "");
}

/** First screenplay from the idea. */
export function writeScreenplay(input: DirectorInput): Promise<Screenplay> {
  return ask(describe(input));
}

/** Rewrites only what the client asked to change; changed beats come back with changed: true. */
export async function reviseScreenplay(input: DirectorInput, current: Screenplay, change: string): Promise<Screenplay> {
  const next = await ask(
    `${describe(input)}

Текущий сценарий (JSON):
${JSON.stringify({ title: current.title, beats: current.beats.map(({ changed: _c, ...b }) => b), foresight: current.foresight, prompt: current.prompt })}

Клиент просит поменять: «${change}»
Перепиши сценарий с этой правкой. Меняй только то, что нужно для правки; у изменённых сцен поставь "changed": true. Длительность и героев не меняй. Если правка создаёт риск для видеонейросети — исправь его и добавь пункт в foresight.`,
  );
  return markChanged(current, next);
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Marks changed beats by comparing with the previous version: code decides, not the model. */
export function markChanged(prev: Screenplay, next: Screenplay): Screenplay {
  return {
    ...next,
    beats: next.beats.map((b, i) => {
      const old = prev.beats[i];
      return { ...b, changed: !old || norm(old.action) !== norm(b.action) || norm(old.emotion) !== norm(b.emotion) };
    }),
  };
}
