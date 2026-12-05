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

/**
 * Telegram is only a door: everything happens in the Mini App (public/app.html).
 * The bot opens it, and notifies about payment and the finished video when the app is closed.
 */
export async function startTelegram() {
  if (!config.TELEGRAM_BOT_TOKEN) return null;
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);
  const base = await resolvePublicUrl();
  const appUrl = base ? `${base}/app.html` : null;
  if (!appUrl) console.warn("[tg] нет https-адреса для мини-приложения: задайте PUBLIC_BASE_URL=https://… или запустите ngrok http 8787");

  const openKb = (label = "Открыть Юку") => (appUrl ? new InlineKeyboard().webApp(label, appUrl) : undefined);

  if (appUrl) {
    await bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: "Юка", web_app: { url: appUrl } } }).catch((e) => console.error("[tg] menu button", e));
  }
  await bot.api.setMyCommands([{ command: "start", description: "Открыть Юку" }]).catch(() => {});

  bot.command("start", async (ctx) => {
    ensureConversation("tg", undefined, String(ctx.chat.id));
    await ctx.reply(
      "Здравствуйте! Я Юка, ИИ-помощница Рилки. Сниму ролик по вашей идее: расскажете своими словами, я напишу сценарий для нейросети и сразу назову цену.\n\nВсё происходит в приложении — нажмите кнопку ниже.",
      { reply_markup: openKb() },
    );
  });

  // Any message in the bot chat → gently send the person to the app.
  bot.on("message", async (ctx) => {
    await ctx.reply("Давайте продолжим в приложении — там удобнее: карточка ролика, фото и оплата в одном окне.", { reply_markup: openKb() });
  });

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
  console.log(`[tg] бот запущен${appUrl ? `, мини-приложение: ${appUrl}` : ""}`);
  return bot;
}
