import type OpenAI from "openai";
import { z } from "zod";
import { db, getConversation, newId, now, setConversation } from "../db/db.js";
import { avatar, emit } from "../events.js";
import { getOrder, saveQuote, type OrderRow, type Payments } from "../payments/orders.js";
import { priceSpec, VideoSpec } from "../pricing/quote.js";
import type { ShopBackend } from "../shop/backend.js";
import { fileRequest } from "../manager.js";
import { reviseScreenplay, writeScreenplay, type DirectorInput, type Screenplay } from "./director.js";

export interface ToolCtx {
  conversationId: string;
  payments: Payments;
  shop: ShopBackend;
}

type Result = Record<string, unknown> & { ok: boolean };

type ToolDef = {
  description: string;
  params: z.ZodTypeAny;
  run: (args: any, ctx: ToolCtx) => Promise<Result>;
  label: string; // human text for the activity feed
};

/** Content we never generate. Checked by code on the passport, in addition to the prompt rule. */
const FORBIDDEN = [
  /путин|зеленск|трамп|байден|навальн|politic/i,
  /обнаж|голая|голый|секс|эрот|nude|naked|porn/i,
  /убий|кровь|расстрел|взрыв|теракт|gore|blood|kill/i,
  /реб[её]н(ок|ка) один|ребенок без|child alone|minor/i,
];

function moderation(text: string): string | null {
  const hit = FORBIDDEN.find((r) => r.test(text));
  return hit ? "Такой ролик Рилка не делает (знаменитости и политики, нагота, насилие, дети без взрослых). Предложи клиенту другую идею." : null;
}

export const TOOLS: Record<string, ToolDef> = {
  get_catalog: {
    label: "Смотрю тренды Рилки",
    description: "Список готовых трендов Рилки: slug, название, цена от, длительность, сколько фото нужно.",
    params: z.object({}),
    async run(_a, ctx) {
      const trends = await ctx.shop.listTrends();
      return {
        ok: true,
        trends: trends.slice(0, 20).map((t) => ({ slug: t.slug, title: t.title, about: t.teaser.slice(0, 140), price_from_rub: t.priceRub, duration_s: t.durationS, photos: t.photos.length })),
      };
    },
  },

  quote_trend: {
    label: "Считаю цену тренда",
    description: "Посчитать цену готового тренда. Возвращает quote_id для оплаты.",
    params: z.object({ slug: z.string().max(80) }),
    async run(a, ctx) {
      const t = (await ctx.shop.listTrends()).find((x) => x.slug === a.slug);
      if (!t) return { ok: false, hint: "Такого тренда нет. Вызови get_catalog и выбери slug из списка." };
      const q = saveQuote({ conversation_id: ctx.conversationId, kind: "trend", ref: t.slug, title: `тренд «${t.title}»`, total_rub: t.priceRub, lines: JSON.stringify([{ label: t.title, rub: t.priceRub }]) });
      emit({ conversationId: ctx.conversationId, kind: "decision", text: `Цена по прайсу Рилки: ${t.priceRub} ₽`, data: { quote_id: q.id } });
      emit({ conversationId: ctx.conversationId, kind: "card", text: "Карточка тренда", data: { type: "trend", quote_id: q.id, title: t.title, scene: t.teaser, duration_s: t.durationS, total_rub: t.priceRub, lines: [{ label: t.title, rub: t.priceRub }], example_url: t.exampleUrl } });
      return { ok: true, quote_id: q.id, title: t.title, total_rub: t.priceRub, photos_needed: t.photos.map((p) => p.label) };
    },
  },

  draft_video_spec: {
    label: "Режиссёр пишет сценарий",
    description:
      "Сохранить паспорт ролика и отдать его режиссёру: он сам напишет сценарий по секундам, продумает эмоции, камеру и риски для нейросети и составит промпт. Цены в паспорте нет. scene — идея клиента его словами, подробно. people — всё, что должно быть в кадре «как в жизни», по порядку (до 4): люди (person), питомцы (pet) и свои вещи клиента (object: «ваша машина», «ваш дом»). id — как назвать клиенту, photo_hint — какое фото нужно («ваше лицо крупно», «машина целиком, сбоку, днём»). object — ТОЛЬКО если клиент сам сказал, что это его вещь и она должна быть как в жизни («моя машина», «наш дом»). Костюмы, короны, змеи, крылья, плащи, реквизит и эффекты — НЕ герои: их рисует режиссёр, фото не нужно. Клиента называй «Вы», не «Клиент». shots = 1, если клиент сам не просил несколько сцен. prompt не нужен — его пишет режиссёр.",
    params: VideoSpec.omit({ beats: true, foresight: true, revision: true }),
    async run(a, ctx) {
      let spec = cleanHeroes(VideoSpec.parse(a));
      const bad = moderation(`${spec.scene} ${spec.prompt ?? ""} ${spec.style}`);
      if (bad) {
        emit({ conversationId: ctx.conversationId, kind: "security", text: "Идея не прошла модерацию", status: "fail" });
        return { ok: false, hint: bad };
      }
      const sp = await direct(directorInput(spec));
      if (sp) spec = { ...spec, title: sp.title, beats: sp.beats, foresight: sp.foresight, prompt: sp.prompt, revision: 1 };
      if (!spec.prompt) return { ok: false, hint: "Режиссёр сейчас недоступен. Напиши prompt сам (подробно, на английском) и вызови draft_video_spec ещё раз." };
      const bad2 = moderation(spec.prompt);
      if (bad2) return { ok: false, hint: bad2 };
      const id = saveSpec(ctx.conversationId, spec);
      // One step for the client: the screenplay and its price arrive together, no second call to forget.
      const q = await TOOLS.quote_video!.run({ spec_id: id }, ctx);
      return { ok: true, spec_id: id, quote_id: q.quote_id, total_rub: q.total_rub, title: spec.title ?? null, beats: spec.beats ?? null, foresight: spec.foresight ?? [], people: spec.people.length, duration_s: spec.duration_s, quality: spec.quality, note: "Карточка со сценарием и ценой уже на экране. Коротко расскажи, что получится, назови цену и спроси: «Подтверждаете?»" };
    },
  },

  edit_screenplay: {
    label: "Режиссёр правит сценарий",
    description:
      "Поменять сценарий по просьбе клиента (сюжет, эмоции, костюмы, место, камера). Режиссёр перепишет только нужные сцены и подсветит изменения, карточка обновится сама. Длительность, качество и число героев так не меняются — для них заново draft_video_spec и quote_video.",
    params: z.object({ spec_id: z.string().uuid(), change: z.string().min(2).max(600) }),
    async run(a, ctx) {
      const row = db.prepare("SELECT spec FROM specs WHERE id = ? AND conversation_id = ?").get(a.spec_id, ctx.conversationId) as { spec: string } | undefined;
      if (!row) return { ok: false, hint: "Паспорт не найден. Возьми spec_id из последнего draft_video_spec." };
      const bad = moderation(a.change);
      if (bad) return { ok: false, hint: bad };
      const spec = VideoSpec.parse(JSON.parse(row.spec));
      const current: Screenplay | null = spec.beats && spec.prompt ? { title: spec.title ?? specTitle(spec), beats: spec.beats.map((b) => ({ ...b, emotion: b.emotion ?? "" })), foresight: spec.foresight ?? [], prompt: spec.prompt } : null;
      if (!current) return { ok: false, hint: "У этого паспорта нет сценария режиссёра. Вызови draft_video_spec заново с правкой в scene." };
      let sp: Screenplay;
      try {
        sp = await reviseScreenplay(directorInput(spec), current, a.change);
      } catch (err) {
        console.error("[director] revise failed:", String(err).slice(0, 300));
        return { ok: false, hint: "Режиссёр не ответил. Извинись и предложи повторить правку." };
      }
      const bad2 = moderation(`${sp.prompt} ${sp.beats.map((b) => b.action).join(" ")}`);
      if (bad2) return { ok: false, hint: bad2 };
      const next = { ...spec, title: sp.title, beats: sp.beats, foresight: sp.foresight, prompt: sp.prompt, revision: (spec.revision ?? 1) + 1 };
      const id = saveSpec(ctx.conversationId, next);
      const res = await TOOLS.quote_video!.run({ spec_id: id }, ctx);
      return { ok: true, spec_id: id, revision: next.revision, changed: sp.beats.filter((b) => b.changed).map((b) => `${b.t} ${b.action}`), foresight: sp.foresight, quote_id: res.quote_id, total_rub: res.total_rub, note: "Обновлённая карточка и сценарий уже на экране клиента." };
    },
  },

  quote_video: {
    label: "Считаю цену ролика по формуле",
    description: "Посчитать цену ролика с нуля по сохранённому паспорту. Возвращает quote_id, итог, из чего сложилась цена и вариант дешевле.",
    params: z.object({ spec_id: z.string().uuid() }),
    async run(a, ctx) {
      const row = db.prepare("SELECT spec FROM specs WHERE id = ? AND conversation_id = ?").get(a.spec_id, ctx.conversationId) as { spec: string } | undefined;
      if (!row) return { ok: false, hint: "Паспорт не найден. Сначала вызови draft_video_spec." };
      const spec = VideoSpec.parse(JSON.parse(row.spec));
      const quote = priceSpec(spec);
      const title = specTitle(spec);
      const q = saveQuote({ conversation_id: ctx.conversationId, kind: "spec", ref: a.spec_id, title, total_rub: quote.total, lines: JSON.stringify(quote.lines) });
      emit({ conversationId: ctx.conversationId, kind: "decision", text: `Цена по формуле: ${quote.total} ₽`, data: { quote_id: q.id, lines: quote.lines, tool: "quote_video" } });
      emit({ conversationId: ctx.conversationId, kind: "card", text: "Карточка ролика", data: specCard(spec, q.id) });
      return { ok: true, quote_id: q.id, total_rub: quote.total, lines: quote.lines, cheaper: quote.cheaper ?? null, note: "Карточка с ценой уже показана клиенту." };
    },
  },

  checkout: {
    label: "Готовлю оплату",
    description: "Создать оплату в ЮKassa по quote_id. Нужна почта клиента для чека. Сумму не передавай — она берётся из предложения.",
    params: z.object({ quote_id: z.string().uuid(), email: z.string().max(120) }),
    async run(a, ctx) {
      const email = a.email.trim().toLowerCase();
      const res = await ctx.payments.checkout(ctx.conversationId, a.quote_id, email);
      if (!res.ok) return res;
      setConversation(ctx.conversationId, { email, stage: "payment" });
      emit({ conversationId: ctx.conversationId, kind: "order", text: "Ссылка на оплату", data: payCard(res.order) });
      return { ok: true, order_id: res.order.id, amount_rub: res.order.amount_rub, status: res.order.status, note: "Карточка с кнопкой оплаты уже показана клиенту." };
    },
  },

  check_payment: {
    label: "Проверяю оплату",
    description: "Статус последнего заказа клиента: pending (ждём оплату), paid (оплачено, ролик делается), delivered (ролик готов), canceled.",
    params: z.object({ order_id: z.string().uuid().optional() }),
    async run(a, ctx) {
      const order = (a.order_id ? getOrder(a.order_id) : undefined) ??
        (db.prepare("SELECT * FROM orders WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1").get(ctx.conversationId) as OrderRow | undefined);
      if (!order || order.conversation_id !== ctx.conversationId) return { ok: false, hint: "Заказов в этом разговоре нет." };
      return { ok: true, order_id: order.id, status: order.status, amount_rub: order.amount_rub, video_ready: Boolean(order.video_url), receipt: Boolean(order.receipt_fd) };
    },
  },

  offer_choices: {
    label: "Предлагаю варианты ответа",
    description: "Показать клиенту 2–4 кнопки с готовыми ответами на твой вопрос. Текст вопроса пиши в ответе как обычно.",
    params: z.object({ options: z.array(z.string().min(1).max(30)).min(2).max(4) }),
    async run(a, ctx) {
      emit({ conversationId: ctx.conversationId, kind: "choices", text: "Варианты ответа", data: { options: a.options } });
      return { ok: true };
    },
  },

  confirm_video: {
    label: "Клиент подтвердил ролик",
    description: "Клиент подтвердил ролик и цену («да», «подтверждаю», «делаем»). Показывает на экране плитки для фото героев. Вызывай сразу после подтверждения, не переспрашивай.",
    params: z.object({ quote_id: z.string().uuid() }),
    async run(a, ctx) {
      const q = db.prepare("SELECT id, ref, total_rub FROM quotes WHERE id = ? AND conversation_id = ?").get(a.quote_id, ctx.conversationId) as { id: string; ref: string; total_rub: number } | undefined;
      if (!q) return { ok: false, hint: "Такой цены нет. Возьми quote_id из последнего draft_video_spec или quote_video." };
      const row = db.prepare("SELECT spec FROM specs WHERE id = ?").get(q.ref) as { spec: string } | undefined;
      const heroes = row ? VideoSpec.parse(JSON.parse(row.spec)).people.map((p) => p.id) : [];
      emit({ conversationId: ctx.conversationId, kind: "agreed", text: "Клиент подтвердил ролик", data: { quote_id: q.id, total_rub: q.total_rub, heroes } });
      return { ok: true, heroes, note: "На экране плитки для фото. Скажи коротко: пришлите фото героев — по одному на каждого, назови их." };
    },
  },

  request_email: {
    label: "Прошу почту для чека",
    description: "Показать клиенту поле для почты (для чека). Вызывай, когда фото всех героев подошли. В тексте просто скажи, что осталась почта для чека, — не проси написать её в чат.",
    params: z.object({}),
    async run(_a, ctx) {
      emit({ conversationId: ctx.conversationId, kind: "form", text: "Почта для чека", data: { type: "email" } });
      return { ok: true, note: "Поле для почты уже на экране." };
    },
  },

  request_refund: {
    label: "Передаю возврат владельцу",
    description: "Клиент просит вернуть деньги за оплаченный ролик. Создаёт запрос владельцу: он посмотрит заказ и решит, деньги вернёт ЮKassa. Сама возврат не обещай и не делай. reason — что не так, словами клиента, коротко (без номеров заказа и статусов: их владелец видит сам).",
    params: z.object({ reason: z.string().min(2).max(300) }),
    async run(a, ctx) {
      const r = fileRequest(ctx.conversationId, "refund", a.reason);
      avatar(ctx.conversationId, "calling_human");
      if (!r.order_id) return { ok: true, note: "Оплаченного заказа нет — запрос владельцу ушёл как вопрос. Скажи, что владелец ответит здесь." };
      return { ok: true, note: "Запрос у владельца. Скажи клиенту: решение придёт сюда и в Telegram, обычно в течение часа. Деньги, если владелец одобрит, вернутся на карту." };
    },
  },

  call_human: {
    label: "Зову человека",
    description: "Передать разговор живому человеку Рилки (вопрос не про ролик, спор, клиент просит человека). Для возврата денег — request_refund.",
    params: z.object({ reason: z.string().max(300) }),
    async run(a, ctx) {
      fileRequest(ctx.conversationId, "human", a.reason);
      setConversation(ctx.conversationId, { mode: "human" });
      avatar(ctx.conversationId, "calling_human");
      return { ok: true, note: "Владелец получил уведомление. Скажи клиенту, что человек ответит здесь и в Telegram." };
    },
  },
};

/** Reprices the video with new duration/quality picked in the card; the chat model learns it from a note. */
export async function requote(ctx: ToolCtx, quoteId: string, patch: { duration_s?: number; quality?: "sd" | "hd" }) {
  const q = db.prepare("SELECT ref FROM quotes WHERE id = ? AND conversation_id = ? AND kind = 'spec'").get(quoteId, ctx.conversationId) as { ref: string } | undefined;
  const row = q ? (db.prepare("SELECT spec FROM specs WHERE id = ?").get(q.ref) as { spec: string } | undefined) : undefined;
  if (!row) return { ok: false };
  const spec = VideoSpec.parse(JSON.parse(row.spec));
  const next = { ...spec, ...(patch.duration_s ? { duration_s: patch.duration_s } : {}), ...(patch.quality ? { quality: patch.quality } : {}) };
  const id = saveSpec(ctx.conversationId, next);
  const res = await TOOLS.quote_video!.run({ spec_id: id }, ctx);
  db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)").run(
    ctx.conversationId,
    JSON.stringify({ role: "user", content: `[система: клиент сам поменял в карточке: ${next.duration_s} с, ${next.quality === "hd" ? "HD" : "обычное качество"}. Новая цена ${res.total_rub} ₽, quote_id ${res.quote_id}, spec_id ${id}. Используй их дальше, заново не спрашивай.]` }),
    now(),
  );
  return { ok: true, quote_id: res.quote_id, total_rub: res.total_rub };
}

/** Data of the video card (passport, screenplay, price) as the client sees it. */
export function specCard(spec: VideoSpec, quoteId: string) {
  const quote = priceSpec(spec);
  return { type: "spec", quote_id: quoteId, title: specTitle(spec), scene: spec.scene, duration_s: spec.duration_s, quality: spec.quality, people: spec.people.length, heroes: spec.people.map((p) => p.id), lines: quote.lines, total_rub: quote.total, cheaper: quote.cheaper ?? null, prompt: spec.prompt, beats: spec.beats ?? null, foresight: spec.foresight ?? [], revision: spec.revision ?? 1 };
}

/** The latest card and unpaid payment of a conversation, to show again when the client comes back. */
export function resumeState(conversationId: string) {
  const q = db.prepare("SELECT id, kind, ref FROM quotes WHERE conversation_id = ? AND kind = 'spec' ORDER BY created_at DESC LIMIT 1").get(conversationId) as { id: string; kind: string; ref: string } | undefined;
  const row = q ? (db.prepare("SELECT spec FROM specs WHERE id = ?").get(q.ref) as { spec: string } | undefined) : undefined;
  const card = q && row ? specCard(VideoSpec.parse(JSON.parse(row.spec)), q.id) : null;
  const order = db.prepare("SELECT * FROM orders WHERE conversation_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1").get(conversationId) as OrderRow | undefined;
  return { card, pay: order ? payCard(order) : null };
}

/**
 * Heroes that need a photo are people, pets and the client's OWN things («моя машина»). Props, costumes and
 * effects (корона, змеи, плащ) are drawn by the director: no photo, no extra price. Also «Клиент» → «Вы».
 */
const PROPS = /корон|змe|змеи|змей|крыл|плащ|костюм|маск|шляп|меч|нимб|рог|хвост|очки|платье|шарф|цвет|огонь|молни|звёзд|звезд|блёст|блест|эффект/i;

export function cleanHeroes(spec: VideoSpec): VideoSpec {
  const own = /(^|[^а-яё])((мо|сво)(й|я|е|ё|и|ей|ем|ём|его|ему|им|их|ими|ю)|наш(а|е|и|ей|ем|его|ему|им|их|ими|у)?)([^а-яё]|$)/i.test(spec.scene);
  let people = spec.people
    .filter((p) => p.kind !== "object" || (own && !PROPS.test(p.id)))
    .map((p) => (/^(клиент|заказчик|пользователь)$/i.test(p.id.trim()) ? { ...p, id: "Вы" } : p));
  if (!people.length) people = [{ id: "Вы", kind: "person", photo_hint: "ваше лицо крупно, при дневном свете" }];
  return { ...spec, people };
}

function directorInput(spec: VideoSpec): DirectorInput {
  return { idea: spec.scene, heroes: spec.people, duration_s: spec.duration_s, quality: spec.quality, shots: spec.shots, style: spec.style, audio: spec.audio };
}

/** The director's screenplay, or null if the director is off or failed (the chat model's prompt is then used). */
async function direct(input: DirectorInput): Promise<Screenplay | null> {
  if (process.env.VITEST) return null;
  try {
    return await writeScreenplay(input);
  } catch (err) {
    console.error("[director] failed:", String(err).slice(0, 300));
    return null;
  }
}

function saveSpec(conversationId: string, spec: VideoSpec): string {
  const id = newId();
  db.prepare("INSERT INTO specs (id, conversation_id, spec, created_at) VALUES (?, ?, ?, ?)").run(id, conversationId, JSON.stringify(spec), now());
  return id;
}

function specTitle(spec: VideoSpec): string {
  if (spec.title) return spec.title;
  const t = spec.scene.replace(/\s+/g, " ").trim();
  return t.length > 48 ? t.slice(0, 46).replace(/[ ,.;:]+\S*$/, "") + "…" : t;
}

export function payCard(order: OrderRow) {
  return { order_id: order.id, amount_rub: order.amount_rub, url: order.confirmation_url, status: order.status };
}

export function toolSpecs(): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return Object.entries(TOOLS).map(([name, t]) => ({
    type: "function",
    function: { name, description: t.description, parameters: z.toJSONSchema(t.params, { target: "draft-7" }) as Record<string, unknown> },
  }));
}

export async function runTool(name: string, rawArgs: string, ctx: ToolCtx): Promise<Result> {
  const tool = TOOLS[name];
  if (!tool) return { ok: false, hint: `Инструмента ${name} нет.` };
  let args: unknown;
  try {
    args = JSON.parse(rawArgs || "{}");
  } catch {
    return { ok: false, hint: "Аргументы не JSON. Повтори вызов." };
  }
  const parsed = tool.params.safeParse(args);
  if (!parsed.success) {
    return { ok: false, hint: "Неверные аргументы: " + parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  }
  if (getConversation(ctx.conversationId)?.mode === "human" && name !== "check_payment") {
    return { ok: false, hint: "Разговор у менеджера, просто ответь вежливо." };
  }
  const started = now();
  if (name === "offer_choices") return tool.run(parsed.data, ctx);
  avatar(ctx.conversationId, name === "checkout" || name === "check_payment" ? "working" : "thinking");
  emit({ conversationId: ctx.conversationId, kind: "step", text: tool.label, data: { tool: name }, status: "running" });
  try {
    const res = await tool.run(parsed.data, ctx);
    emit({ conversationId: ctx.conversationId, kind: "step", text: tool.label, data: { tool: name }, ms: now() - started, status: res.ok ? "done" : "fail" });
    return res;
  } catch (err) {
    emit({ conversationId: ctx.conversationId, kind: "step", text: tool.label, data: { tool: name, error: String(err).slice(0, 200) }, ms: now() - started, status: "fail" });
    return { ok: false, hint: "Техническая ошибка. Извинись и предложи позвать человека." };
  }
}
