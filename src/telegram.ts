import { Bot, InlineKeyboard, type Context } from "grammy";
import { config } from "./config.js";
import { ensureConversation, getConversation } from "./db/db.js";
import { bus, emit, type FeedEvent } from "./events.js";
import { photoNote, savePhoto, transcribe } from "./media/media.js";
import { respond, llmConfigured } from "./agent/loop.js";
import { GREETING } from "./agent/prompt.js";
import type { ToolCtx } from "./agent/tools.js";

const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;

type CardData = {
  type: "spec" | "trend"; title: string; scene?: string; duration_s: number; quality?: string;
  lines: { label: string; rub: number }[]; total_rub: number; cheaper?: { change: string; total: number } | null;
};

/**
 * Telegram channel of Yuka, laid out like design/TgOrder.dc.html and TgResult.dc.html:
 * answer options as inline buttons, a video card with price, an external ЮKassa payment button
 * (no in-bot payments, 584-ФЗ), progress after payment, receipt number and the video.
 */
export function startTelegram(makeCtx: (conversationId: string) => ToolCtx) {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);

  // Buttons carry a short key; the text lives here (callback_data is limited to 64 bytes).
  const choiceStore = new Map<string, string[]>();
  let choiceSeq = 0;
  const keyboard = (options: string[]) => {
    const key = (++choiceSeq).toString(36);
    choiceStore.set(key, options);
    if (choiceStore.size > 500) choiceStore.delete(choiceStore.keys().next().value!);
    const kb = new InlineKeyboard();
    options.forEach((o, i) => { kb.text(o, `c:${key}:${i}`); if (i % 2 === 1) kb.row(); });
    return kb;
  };

  // Visual events produced while Yuka is still answering are sent after her reply.
  const busy = new Map<string, number>();
  const queued = new Map<string, FeedEvent[]>();
  const flush = async (cid: string) => {
    const q = queued.get(cid) ?? [];
    queued.delete(cid);
    for (const e of q) await render(e);
  };

  const answer = async (ctx: Context, text: string, note?: string) => {
    const conv = ensureConversation("tg", undefined, String(ctx.chat!.id));
    if (!llmConfigured()) return void (await ctx.reply("Я пока не подключена к модели."));
    busy.set(conv.id, (busy.get(conv.id) ?? 0) + 1);
    const typing = setInterval(() => void ctx.replyWithChatAction("typing").catch(() => {}), 4000);
    await ctx.replyWithChatAction("typing").catch(() => {});
    try {
      const reply = await respond(makeCtx(conv.id), text, note);
      if (reply) await ctx.reply(reply);
    } catch (err) {
      console.error("[tg]", err);
      await ctx.reply("Ой, сбой связи. Напишите ещё раз через минуту?");
    } finally {
      clearInterval(typing);
      busy.set(conv.id, (busy.get(conv.id) ?? 1) - 1);
      await flush(conv.id);
    }
  };

  const download = async (fileId: string): Promise<Buffer> => {
    const f = await bot.api.getFile(fileId);
    const res = await fetch(`https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${f.file_path}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`telegram file ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };

  bot.command("start", async (ctx) => {
    ensureConversation("tg", undefined, String(ctx.chat.id));
    await ctx.reply(GREETING, { reply_markup: keyboard(["Хочу ролик по своей идее", "Покажите тренды", "Сколько стоит?"]) });
  });

  bot.on("callback_query:data", async (ctx) => {
    const m = /^c:([0-9a-z]+):(\d)$/.exec(ctx.callbackQuery.data);
    const text = m ? choiceStore.get(m[1]!)?.[Number(m[2])] : undefined;
    await ctx.answerCallbackQuery().catch(() => {});
    if (!text) return;
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {});
    await ctx.reply(`› ${text}`).catch(() => {});
    await answer(ctx, text);
  });

  bot.on("message:text", (ctx) => answer(ctx, ctx.message.text));

  bot.on("message:voice", async (ctx) => {
    if (ctx.message.voice.duration > 120) return void (await ctx.reply("Голосовое длинновато. Расскажите покороче, до двух минут?"));
    const conv = ensureConversation("tg", undefined, String(ctx.chat.id));
    try {
      const started = Date.now();
      await ctx.replyWithChatAction("typing");
      const text = await transcribe(await download(ctx.message.voice.file_id));
      emit({ conversationId: conv.id, kind: "step", text: "Расшифровала голосовое", data: { tool: "transcribe" }, ms: Date.now() - started, status: text ? "done" : "fail" });
      if (!text) return void (await ctx.reply("Не расслышала. Запишите ещё раз или напишите текстом?"));
      await ctx.reply(`«${text}»`, { reply_parameters: { message_id: ctx.message.message_id } }).catch(() => {});
      await answer(ctx, text);
    } catch (err) {
      console.error("[tg] voice", err);
      await ctx.reply("Не смогла разобрать голосовое. Напишите, пожалуйста, текстом.");
    }
  });

  bot.on("message:photo", async (ctx) => {
    const conv = ensureConversation("tg", undefined, String(ctx.chat.id));
    try {
      const largest = ctx.message.photo.at(-1)!;
      const started = Date.now();
      await ctx.replyWithChatAction("typing");
      const { n, verdict } = await savePhoto(conv.id, await download(largest.file_id), "image/jpeg");
      emit({ conversationId: conv.id, kind: "step", text: verdict.ok ? `Проверила фото ${n}: подходит` : `Проверила фото ${n}: не подходит`, data: { tool: "check_photo", ok: verdict.ok }, ms: Date.now() - started, status: verdict.ok ? "done" : "fail" });
      await answer(ctx, ctx.message.caption ?? "(фото)", photoNote(n, verdict));
    } catch (err) {
      console.error("[tg] photo", err);
      await ctx.reply("Не получилось загрузить фото. Пришлите ещё раз?");
    }
  });

  async function render(e: FeedEvent) {
    const conv = e.conversationId ? getConversation(e.conversationId) : undefined;
    const chat = conv?.tg_chat_id;
    if (!chat) return;
    const d = (e.data ?? {}) as Record<string, unknown>;
    try {
      if (e.kind === "choices") {
        await bot.api.sendMessage(chat, "Выберите вариант или напишите своими словами:", { reply_markup: keyboard(d.options as string[]) });
      } else if (e.kind === "card") {
        const c = d as unknown as CardData;
        const meta = c.type === "spec" ? `0:${String(c.duration_s).padStart(2, "0")} · 9:16 · ${c.quality === "hd" ? "HD" : "обычное качество"}` : `0:${String(c.duration_s).padStart(2, "0")} · готовый тренд`;
        const text = [
          c.title, meta, "", c.scene ?? "", "",
          ...c.lines.map((l) => `${l.label} — ${rub(l.rub)}`),
          `Итого: ${rub(c.total_rub)}`,
          c.cheaper ? `Дешевле: ${c.cheaper.change} — ${rub(c.cheaper.total)}` : "",
          "", "Цену считает Рилка по формуле, не нейросеть.",
        ].filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n");
        const options = [`Делаем за ${rub(c.total_rub)}`, ...(c.cheaper ? [`Давайте дешевле: ${c.cheaper.change}`] : [])];
        await bot.api.sendMessage(chat, text, { reply_markup: keyboard(options) });
      } else if (e.kind === "order") {
        const url = d.url as string | undefined;
        const amount = d.amount_rub as number | undefined;
        if (url && (e.text === "Ссылка на оплату" || e.text === "Напоминание об оплате")) {
          const lead = e.text === "Напоминание об оплате" ? "Ссылка на оплату ещё действует.\n" : "";
          await bot.api.sendMessage(chat, `${lead}К оплате ${rub(amount ?? 0)}. Оплата на защищённой странице ЮKassa: карта, СБП, SberPay. Чек придёт на почту.`, {
            reply_markup: new InlineKeyboard().url(`Оплатить ${rub(amount ?? 0)} ↗`, url),
          });
        } else if (e.text === "Оплата прошла") {
          await bot.api.sendMessage(chat, "Оплата прошла, спасибо! ЮKassa подтвердила платёж. Запускаю ролик — это около 5 минут.");
        } else if (e.text === "Ролик готов" && d.video_url) {
          const video = d.video_url as string;
          await bot.api.sendVideo(chat, video, { caption: "Готово! Вот ваш ролик." }).catch(() => bot.api.sendMessage(chat, `Готово! Ваш ролик: ${video}`));
          await bot.api.sendMessage(chat, "Как вам ролик? Если что-то не так — переделаю бесплатно или верну деньги.", { reply_markup: keyboard(["Всё отлично", "Переделать", "Вернуть деньги"]) });
        } else if (e.text === "Оплата не прошла") {
          await bot.api.sendMessage(chat, "Оплата не прошла. Сделать новую ссылку?", { reply_markup: keyboard(["Да, новую ссылку", "Позовите человека"]) });
        }
      } else if (e.kind === "mcp" && /^Чек зарегистрирован/.test(e.text)) {
        await bot.api.sendMessage(chat, `${e.text}. Чек отправлен на почту.`);
      }
    } catch (err) {
      console.error("[tg] notify", err);
    }
  }

  bus.on("feed", (e: FeedEvent) => {
    if (!e.conversationId) return;
    const visual = e.kind === "choices" || e.kind === "card" || e.kind === "order" || e.kind === "mcp";
    if (!visual) return;
    const conv = getConversation(e.conversationId);
    if (!conv?.tg_chat_id) return;
    if ((busy.get(e.conversationId) ?? 0) > 0 && e.kind !== "mcp") {
      const q = queued.get(e.conversationId) ?? [];
      q.push(e);
      queued.set(e.conversationId, q);
      return;
    }
    void render(e);
  });

  void bot.api.setMyCommands([{ command: "start", description: "Начать заново" }]).catch(() => {});
  void bot.start({ drop_pending_updates: true });
  return bot;
}
