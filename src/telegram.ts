import { Bot, InlineKeyboard } from "grammy";
import { config } from "./config.js";
import { ensureConversation, getConversation } from "./db/db.js";
import { bus, type FeedEvent } from "./events.js";

const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;

/** Finds an https base URL for the Mini App: PUBLIC_BASE_URL if it is https, else a running ngrok tunnel. */
export async function resolvePublicUrl(): Promise<string | null> {
  if (config.PUBLIC_BASE_URL.startsWith("https://")) return config.PUBLIC_BASE_URL.replace(/\/$/, "");
  try {
    const r = await fetch("http://127.0.0.1:4040/api/tunnels", { signal: AbortSignal.timeout(1500) });
    const j = (await r.json()) as { tunnels: { public_url: string; config?: { addr?: string } }[] };
    const t = j.tunnels.find((x) => x.public_url.startsWith("https://") && String(x.config?.addr ?? "").includes(String(config.PORT)));
    return t ? t.public_url : null;
  } catch {
    return null;
  }
}

/** Bot texts. The Rilka part repeats the production Rilka bot word for word; ЮKа is the new feature on top. */
export const TEXT = {
  welcome:
    "👋 Это Рилка — персональные ролики по трендам с вашим лицом.\n\n" +
    "Выберите тренд, загрузите фото и оплатите — готовый ролик пришлю сюда, в этот чат.\n\n" +
    "✨ Новое — ЮKа. Расскажите идею ролика своими словами: ЮKа задаст пару вопросов, сама напишет сценарий для нейросети и сразу назовёт цену. Включить режим ЮKи: /yuka",
  help:
    "Ролики делаются в приложении: кнопка «🎬 Выбрать тренд» ниже или «Рилка» у поля ввода.\n\n" +
    "/start — начать\n" +
    "/yuka — режим ЮKи: ролик по вашей идее\n" +
    "/stop — не присылать новости о трендах\n" +
    "/news — снова присылать новости\n\n" +
    'Вопрос по заказу — напишите нам: <a href="https://rilka.ru/contacts">контакты</a>.',
  fallback:
    "Я не читаю сообщения 🙈 Ролики делаются в приложении — фото загружаются там же.\n\n" +
    'Вопрос по заказу — напишите нам: <a href="https://rilka.ru/contacts">контакты</a>.',
  yukaOn:
    "✨ Режим ЮKи включён. Кнопка у поля ввода теперь открывает ЮKу.\n\n" +
    "Расскажите, какой ролик хотите, — можно голосом. Цену ЮKа покажет до оплаты, оплата через ЮKassa.\n\n" +
    "Вернуться к трендам Рилки: /start",
  yukaFallback: "ЮKа отвечает в приложении — там карточка ролика, фото и оплата в одном окне.",
  stopped: "Хорошо, новости о трендах больше не пришлю. Сообщения о ваших заказах будут приходить как раньше.\n\nВернуть новости: /news",
  resumed: "Готово: буду присылать новые тренды. Отписаться: /stop",
};

/**
 * Telegram follows the production Rilka bot: it greets and opens the Rilka mini app (/tg),
 * whose start screen offers ЮKа. /yuka switches the chat to ЮKа mode: the menu button
 * becomes «ЮKа» and opens the assistant directly; /start switches back.
 */
export async function startTelegram() {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);
  const base = await resolvePublicUrl();
  const rilkaUrl = base ? `${base}/tg` : null;
  const yukaUrl = base ? `${base}/app.html` : null;
  if (!base) console.warn("[tg] нет https-адреса для мини-приложения: задайте PUBLIC_BASE_URL=https://… или запустите ngrok http 8787");

  const rilkaBtn = (label = "🎬 Выбрать тренд") => (rilkaUrl ? new InlineKeyboard().webApp(label, rilkaUrl) : undefined);
  const yukaBtn = (label = "✨ Открыть ЮKу") => (yukaUrl ? new InlineKeyboard().webApp(label, yukaUrl) : undefined);
  const html = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };

  // Per-chat mode lives in Telegram itself: the chat's menu button.
  const yukaMode = new Set<number>();
  const setMode = async (chatId: number, yuka: boolean) => {
    if (yuka) yukaMode.add(chatId);
    else yukaMode.delete(chatId);
    const url = yuka ? yukaUrl : rilkaUrl;
    if (!url) return;
    await bot.api
      .setChatMenuButton({ chat_id: chatId, menu_button: { type: "web_app", text: yuka ? "ЮKа" : "Рилка", web_app: { url } } })
      .catch((e) => console.error("[tg] menu button", e));
  };

  if (rilkaUrl) {
    await bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: "Рилка", web_app: { url: rilkaUrl } } }).catch((e) => console.error("[tg] menu button", e));
  }
  await bot.api
    .setMyCommands([
      { command: "start", description: "Начать" },
      { command: "yuka", description: "Режим ЮKи: ролик по вашей идее" },
      { command: "help", description: "Помощь" },
    ])
    .catch(() => {});

  bot.command("start", async (ctx) => {
    ensureConversation("tg", undefined, String(ctx.chat.id));
    await setMode(ctx.chat.id, false);
    const kb = rilkaBtn();
    if (kb && yukaUrl) kb.row().webApp("✨ Попробовать ЮKу", yukaUrl);
    await ctx.reply(TEXT.welcome, { reply_markup: kb });
  });
  bot.command("yuka", async (ctx) => {
    ensureConversation("tg", undefined, String(ctx.chat.id));
    await setMode(ctx.chat.id, true);
    await ctx.reply(TEXT.yukaOn, { reply_markup: yukaBtn() });
  });
  bot.command("help", (ctx) => ctx.reply(TEXT.help, { ...html, reply_markup: rilkaBtn() }));
  bot.command("stop", (ctx) => ctx.reply(TEXT.stopped));
  bot.command("news", (ctx) => ctx.reply(TEXT.resumed));

  // The bot has no chat: any other message points to the app of the current mode.
  bot.on("message", async (ctx) => {
    if (yukaMode.has(ctx.chat.id)) await ctx.reply(TEXT.yukaFallback, { reply_markup: yukaBtn() });
    else await ctx.reply(TEXT.fallback, { ...html, reply_markup: rilkaBtn() });
  });

  const openKb = yukaBtn;

  // Notifications for people who closed the app. The app itself shows everything live.
  bus.on("feed", async (e: FeedEvent) => {
    if (e.kind !== "order" || !e.conversationId) return;
    const chat = getConversation(e.conversationId)?.tg_chat_id;
    if (!chat) return;
    const d = (e.data ?? {}) as { amount_rub?: number; video_url?: string };
    try {
      if (e.text === "Оплата прошла") {
        await bot.api.sendMessage(chat, "Оплата прошла, спасибо! ЮKassa подтвердила платёж, чек отправлен на почту. Ролик будет готов примерно через 5 минут.");
      } else if (e.text === "Ролик готов" && d.video_url) {
        await bot.api.sendVideo(chat, d.video_url, { caption: "Ваш ролик готов!", reply_markup: openKb("Открыть заказ") }).catch(() =>
          bot.api.sendMessage(chat, "Ваш ролик готов!", { reply_markup: openKb("Открыть заказ") }),
        );
      } else if (e.text === "Напоминание об оплате" && d.amount_rub) {
        await bot.api.sendMessage(chat, `Заказ на ${rub(d.amount_rub)} ждёт оплаты. Ссылка ещё действует.`, { reply_markup: openKb("Вернуться к заказу") });
      }
    } catch (err) {
      console.error("[tg] notify", err);
    }
  });

  void bot.start({ drop_pending_updates: true });
  console.log(`[tg] бот запущен${base ? `, Рилка: ${rilkaUrl}, ЮKа: ${yukaUrl}` : ""}`);
  return bot;
}
