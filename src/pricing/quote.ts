import { z } from "zod";

/**
 * Video passport collected by the model. Deliberately has NO price field:
 * the price is always computed here, by code.
 */
export const VideoSpec = z
  .object({
    title: z.string().min(3).max(60).optional(),
    scene: z.string().min(5).max(600),
    /** Heroes in order; id is how ЮKа names the hero to the client: «Вы», «Мама», «Пёс Бобик», «Супергерой — ваш друг». */
    people: z
      .array(
        z.object({
          id: z.string().min(1).max(40),
          // object: the client's own thing that must look like theirs — car, house, guitar (photo needed too)
          kind: z.enum(["person", "pet", "object"]).default("person"),
          photo_hint: z.string().min(3).max(200),
        }),
      )
      .min(1)
      .max(4),
    duration_s: z.number().int().min(4).max(30),
    quality: z.enum(["sd", "hd"]),
    shots: z.number().int().min(1).max(3),
    style: z.string().max(200).default(""),
    audio: z.string().max(200).default(""),
    /** Written by the director (src/agent/director.ts); the chat model may leave it out. */
    prompt: z.string().min(20).max(3000).optional(),
    beats: z
      .array(z.object({ t: z.string().max(8), action: z.string().max(300), emotion: z.string().max(140).default(""), changed: z.boolean().optional() }))
      .max(8)
      .optional(),
    foresight: z.array(z.string().max(200)).max(6).optional(),
    revision: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export type VideoSpec = z.infer<typeof VideoSpec>;

/** Pricing table. Anchored on Rilka live trends: 10 s, 1 face → 290 ₽ (480p) / 690 ₽ (720p). */
export const PRICING = {
  basePer10s: { sd: 290, hd: 690 },
  extraPerson: 200,
  extraShot: 150,
  min: 290,
  max: 2990,
  roundTo: 10,
} as const;

export interface PriceLine {
  label: string;
  rub: number;
}

export interface Quote {
  total: number;
  lines: PriceLine[];
  cheaper?: { change: string; total: number };
}

const QUALITY_LABEL = { sd: "обычное качество (480p)", hd: "HD (720p)" } as const;

export function priceSpec(spec: Pick<VideoSpec, "duration_s" | "quality" | "people" | "shots">): Quote {
  const base = Math.round((PRICING.basePer10s[spec.quality] * spec.duration_s) / 10);
  const lines: PriceLine[] = [{ label: `${spec.duration_s} с, ${QUALITY_LABEL[spec.quality]}`, rub: base }];
  const extra = spec.people.length - 1;
  if (extra > 0) lines.push({ label: extra === 1 ? "второй герой в кадре" : `ещё ${extra} ${extra < 5 ? "героя" : "героев"} в кадре`, rub: PRICING.extraPerson * extra });
  if (spec.shots > 1) lines.push({ label: spec.shots - 1 === 1 ? "дополнительная сцена" : `${spec.shots - 1} доп. сцены`, rub: PRICING.extraShot * (spec.shots - 1) });
  const raw = lines.reduce((s, l) => s + l.rub, 0);
  const total = clamp(roundTo(raw, PRICING.roundTo), PRICING.min, PRICING.max);
  return { total, lines, cheaper: cheaperOption(spec, total) };
}

/** Suggests the single change that lowers the price the most while keeping the idea. */
function cheaperOption(spec: Pick<VideoSpec, "duration_s" | "quality" | "people" | "shots">, total: number) {
  const candidates: { change: string; spec: typeof spec }[] = [];
  if (spec.quality === "hd") candidates.push({ change: "обычное качество вместо HD", spec: { ...spec, quality: "sd" } });
  if (spec.duration_s > 8) candidates.push({ change: "8 секунд вместо " + spec.duration_s, spec: { ...spec, duration_s: 8 } });
  if (spec.shots > 1) candidates.push({ change: "одна сцена", spec: { ...spec, shots: 1 } });
  let best: { change: string; total: number } | undefined;
  for (const c of candidates) {
    const t = priceSpecNoHint(c.spec);
    if (t < total && (!best || t < best.total)) best = { change: c.change, total: t };
  }
  return best;
}

function priceSpecNoHint(spec: Pick<VideoSpec, "duration_s" | "quality" | "people" | "shots">): number {
  const base = Math.round((PRICING.basePer10s[spec.quality] * spec.duration_s) / 10);
  const extra = PRICING.extraPerson * (spec.people.length - 1) + PRICING.extraShot * (spec.shots - 1);
  return clamp(roundTo(base + extra, PRICING.roundTo), PRICING.min, PRICING.max);
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
