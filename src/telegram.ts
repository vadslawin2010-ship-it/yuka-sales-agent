import { Bot, InlineKeyboard } from "grammy";
import { config } from "./config.js";
import { ensureConversation, getConversation, juryFunnel, recordJuryVisit } from "./db/db.js";
import { bus, type FeedEvent } from "./events.js";
import { adminToken, requestView, type Manager, type RequestRow } from "./manager.js";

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
  jury:
    "Здравствуйте! Это демо <b>ЮKи</b> — ИИ-помощницы Рилки на MCP ЮKassa.\n\n" +
    "1. Нажмите «Открыть Рилку». Если откроется английская страница — нажмите «Visit Site» (это наш демо-сервер).\n" +
    "2. На главном экране — «Попробуйте ЮKу».\n" +
    "3. Расскажите идею ролика голосом или текстом.\n\n" +
    "Оплата тестовая (магазин хакатона): карта <code>5555 5555 5555 4477</code>, любой срок в будущем, любой CVC.",
  stopped: "Хорошо, новости о трендах больше не пришлю. Сообщения о ваших заказах будут приходить как раньше.\n\nВернуть новости: /news",
  resumed: "Готово: буду присылать новые тренды. Отписаться: /stop",
};

/**
 * Telegram follows the production Rilka bot: it greets and opens the Rilka mini app (/tg),
 * whose start screen offers ЮKа. /yuka switches the chat to ЮKа mode: the menu button
 * becomes «ЮKа» and opens the assistant directly; /start switches back.
 */
export async function startTelegram(manager?: Manager) {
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
    // Jury of the hackathon: t.me/<bot>?start=jury — one message, one button, straight to the Rilka main screen.
    if (ctx.match === "jury") {
      const name = [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(" ") || null;
      const fresh = recordJuryVisit(String(ctx.from?.id ?? ctx.chat.id), name, ctx.from?.username ?? null);
      // Owner sees each new guest from the demo; /jury shows the funnel.
      if (fresh && config.MANAGER_CHAT_ID && String(ctx.chat.id) !== config.MANAGER_CHAT_ID) {
        const f = juryFunnel();
        void bot.api.sendMessage(config.MANAGER_CHAT_ID, `Новый гость по ссылке жюри: ${name ?? "без имени"}${ctx.from?.username ? ` (@${ctx.from.username})` : ""}. Всего: ${f.came}.`).catch(() => {});
      }
      await ctx.reply(TEXT.jury, { ...html, reply_markup: rilkaUrl ? new InlineKeyboard().webApp("🎬 Открыть Рилку", rilkaUrl) : undefined });
      return;
    }
    const kb = rilkaBtn();
    if (kb && yukaUrl) kb.row().webApp("✨ Попробовать ЮKу", yukaUrl);
    await ctx.reply(TEXT.welcome, { reply_markup: kb });
  });
  bot.command("yuka", async (ctx) => {
    ensureConversation("tg", undefined, String(ctx.chat.id));
    await setMode(ctx.chat.id, true);
    await ctx.reply(TEXT.yukaOn, { reply_markup: yukaBtn() });
  });
  // Owner only: how many came by the jury link and how far they got.
  bot.command("jury", async (ctx) => {
    if (!config.MANAGER_CHAT_ID || String(ctx.chat.id) !== config.MANAGER_CHAT_ID) return ctx.reply(TEXT.fallback, { ...html, reply_markup: rilkaBtn() });
    const f = juryFunnel();
    const who = f.people.slice(-15).map((p) => `• ${p.name ?? "без имени"}${p.username ? ` @${p.username}` : ""}${p.visits > 1 ? ` ×${p.visits}` : ""}`).join("\n");
    await ctx.reply(`Ссылка жюри\nПришли: ${f.came}\nОткрыли ЮKу: ${f.opened}\nРассказали идею: ${f.idea}\nПолучили цену: ${f.price}\nОплатили (тест): ${f.paid}${who ? `\n\n${who}` : ""}`);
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

  // ---------- owner: a request from ЮKа → message with the admin link and decision buttons ----------
  const owner = config.MANAGER_CHAT_ID;
  const adminUrl = (id: string) => (base ? `${base}/admin.html?r=${id}&t=${adminToken(id)}` : null);
  bus.on("manager", async (r: RequestRow) => {
    if (!owner) return console.warn("[tg] MANAGER_CHAT_ID не задан — владелец не получит уведомление");
    const v = requestView(r.id);
    const o = v?.order;
    const head = r.kind === "refund" ? "Запрос на возврат" : "Клиент просит человека";
    const text = [
      `${head}${o ? ` · ${rub(o.amount_rub)}` : ""}`,
      o ? `Заказ: ${o.title} (${o.status === "delivered" ? "ролик выдан" : o.status})` : "Оплаченного заказа нет",
      `Причина: ${r.reason}`,
      "",
      "Вся переписка, фото и платёж — в админке.",
    ].join("\n");
    const kb = new InlineKeyboard();
    const url = adminUrl(r.id);
    if (url) kb.webApp("Открыть в админке", url).row();
    if (r.kind === "refund" && o) kb.text(`Вернуть ${rub(o.amount_rub)}`, `rf:${r.id}`).text("Отказать", `dc:${r.id}`);
    else kb.text("Закрыть вопрос", `cl:${r.id}`);
    await bot.api.sendMessage(owner, text, { reply_markup: kb }).catch((e) => console.error("[tg] owner notify", e));
  });

  bot.on("callback_query:data", async (ctx) => {
    const [kind, id] = ctx.callbackQuery.data.split(":");
    if (!id || !["rf", "dc", "cl"].includes(kind ?? "")) return ctx.answerCallbackQuery();
    if (!owner || String(ctx.from.id) !== owner) return ctx.answerCallbackQuery({ text: "Только для владельца" });
    if (!manager) return ctx.answerCallbackQuery({ text: "Сервис недоступен" });
    await ctx.answerCallbackQuery({ text: kind === "rf" ? "Оформляю возврат в ЮKassa…" : "Готово" });
    const res = await manager.decide(id, kind === "rf" ? "refund" : kind === "dc" ? "decline" : "close");
    const line = res.status === "refunded" ? "✓ Возврат оформлен через ЮKassa" : res.status === "declined" ? "Отказано — клиент получил ответ" : res.status === "closed" ? "Вопрос закрыт" : `Не получилось: ${res.hint ?? res.status}`;
    await ctx.editMessageText(`${ctx.callbackQuery.message?.text ?? ""}\n\n${line}`).catch(() => {});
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
      } else if (e.text === "Возврат оформлен" && d.amount_rub) {
        await bot.api.sendMessage(chat, `Владелец одобрил возврат ${rub(d.amount_rub)}. ЮKassa вернёт деньги на карту, обычно за 1–3 дня. Чек возврата придёт на почту.`);
      } else if (e.text === "В возврате отказано") {
        await bot.api.sendMessage(chat, "Владелец посмотрел заказ и возврат не одобрил. Если не согласны — напишите ЮKе, разберёмся.", { reply_markup: openKb("Открыть ЮKу") });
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
