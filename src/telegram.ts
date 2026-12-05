import { Bot, InlineKeyboard, type Context } from "grammy";
import { config } from "./config.js";
import { ensureConversation, getConversation } from "./db/db.js";
import { bus, emit, type FeedEvent } from "./events.js";
import { photoNote, savePhoto, transcribe } from "./media/media.js";
import { respond, llmConfigured } from "./agent/loop.js";
import type { ToolCtx } from "./agent/tools.js";

/** Telegram channel. Payment is an external link to the YooKassa page (no in-bot payments). */
export function startTelegram(makeCtx: (conversationId: string) => ToolCtx) {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);

  bot.command("start", (ctx) =>
    ctx.reply("Привет! Я Юка из Рилки. Сделаю ролик по твоему фото: выберем готовый тренд или соберём свой с нуля. Расскажи, что хочешь?"),
  );

  const download = async (fileId: string): Promise<Buffer> => {
    const f = await bot.api.getFile(fileId);
    const res = await fetch(`https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${f.file_path}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`telegram file ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };

  const answer = async (ctx: Context, text: string, note?: string) => {
    const conv = ensureConversation("tg", undefined, String(ctx.chat!.id));
    if (!llmConfigured()) return void (await ctx.reply("Я пока не подключена к модели."));
    await ctx.replyWithChatAction("typing");
    try {
      const reply = await respond(makeCtx(conv.id), text, note);
      if (reply) await ctx.reply(reply);
    } catch (err) {
      console.error("[tg]", err);
      await ctx.reply("Ой, сбой связи. Напиши ещё раз через минуту?");
    }
  };

  bot.on("message:text", (ctx) => answer(ctx, ctx.message.text));

  bot.on("message:voice", async (ctx) => {
    if (ctx.message.voice.duration > 120) return void (await ctx.reply("Голосовое длинновато. Расскажи покороче, до двух минут?"));
    const conv = ensureConversation("tg", undefined, String(ctx.chat.id));
    try {
      const started = Date.now();
      const text = await transcribe(await download(ctx.message.voice.file_id));
      emit({ conversationId: conv.id, kind: "step", text: "Расшифровала голосовое", ms: Date.now() - started, status: "done" });
      if (!text) return void (await ctx.reply("Не расслышала. Запиши ещё раз или напиши текстом?"));
      await answer(ctx, text);
    } catch (err) {
      console.error("[tg] voice", err);
      await ctx.reply("Не смогла разобрать голосовое. Напиши, пожалуйста, текстом.");
    }
  });

  bot.on("message:photo", async (ctx) => {
    const conv = ensureConversation("tg", undefined, String(ctx.chat.id));
    try {
      const largest = ctx.message.photo.at(-1)!;
      const started = Date.now();
      await ctx.replyWithChatAction("typing");
      const { n, verdict } = await savePhoto(conv.id, await download(largest.file_id), "image/jpeg");
      emit({ conversationId: conv.id, kind: "step", text: verdict.ok ? "Проверила фото: подходит" : "Проверила фото: не подходит", ms: Date.now() - started, status: verdict.ok ? "done" : "fail" });
      await answer(ctx, ctx.message.caption ?? "(фото)", photoNote(n, verdict));
    } catch (err) {
      console.error("[tg] photo", err);
      await ctx.reply("Не получилось загрузить фото. Пришли ещё раз?");
    }
  });

  // Order events → payment button / result video in the chat
  bus.on("feed", async (e: FeedEvent) => {
    if (e.kind !== "order" || !e.conversationId) return;
    const conv = getConversation(e.conversationId);
    if (!conv?.tg_chat_id) return;
    const d = (e.data ?? {}) as { url?: string; amount_rub?: number; video_url?: string };
    try {
      if (d.url && (e.text === "Ссылка на оплату" || e.text === "Напоминание об оплате")) {
        const lead = e.text === "Напоминание об оплате" ? "Ссылка на оплату ещё действует. " : "";
        await bot.api.sendMessage(conv.tg_chat_id, `${lead}К оплате ${d.amount_rub} ₽. Оплата на странице ЮKassa, чек придёт на почту.`, {
          reply_markup: new InlineKeyboard().url(`Оплатить ${d.amount_rub} ₽`, d.url),
        });
      } else if (e.text === "Оплата прошла") {
        await bot.api.sendMessage(conv.tg_chat_id, "Оплата прошла, спасибо! Запускаю ролик — обычно это пара минут.");
      } else if (d.video_url) {
        await bot.api.sendVideo(conv.tg_chat_id, d.video_url, { caption: "Готово! Вот твой ролик 🎬" }).catch(() =>
          bot.api.sendMessage(conv.tg_chat_id!, `Готово! Ролик: ${d.video_url}`),
        );
      } else if (e.text === "Оплата не прошла") {
        await bot.api.sendMessage(conv.tg_chat_id, "Оплата не прошла. Хочешь, пришлю новую ссылку?");
      }
    } catch (err) {
      console.error("[tg] notify", err);
    }
  });

  void bot.start({ drop_pending_updates: true });
  return bot;
}
