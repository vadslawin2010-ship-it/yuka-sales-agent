import { Bot, InlineKeyboard } from "grammy";
import { config } from "./config.js";
import { ensureConversation, getConversation } from "./db/db.js";
import { bus, type FeedEvent } from "./events.js";
import { respond, llmConfigured } from "./agent/loop.js";
import type { ToolCtx } from "./agent/tools.js";

/** Telegram channel. Payment is an external link to the YooKassa page (no in-bot payments). */
export function startTelegram(makeCtx: (conversationId: string) => ToolCtx) {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);

  bot.command("start", (ctx) =>
    ctx.reply("Привет! Я Юка из Рилки. Сделаю ролик по твоему фото: выберем готовый тренд или соберём свой с нуля. Расскажи, что хочешь?"),
  );

  bot.on("message:text", async (ctx) => {
    const conv = ensureConversation("tg", undefined, String(ctx.chat.id));
    if (!llmConfigured()) return ctx.reply("Я пока не подключена к модели.");
    await ctx.replyWithChatAction("typing");
    try {
      const text = await respond(makeCtx(conv.id), ctx.message.text);
      if (text) await ctx.reply(text);
    } catch (err) {
      console.error("[tg]", err);
      await ctx.reply("Ой, сбой связи. Напиши ещё раз через минуту?");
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
