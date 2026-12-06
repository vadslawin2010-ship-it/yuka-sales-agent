# ЮKа — ИИ-агент Рилки на MCP ЮKassa

ЮKа помогает клиенту [Рилки](https://rilka.ru) снять ИИ-ролик по своей идее: клиент рассказывает голосом или текстом, ЮKа с режиссёром пишет сценарий, код считает цену, оплата и чек идут через MCP ЮKassa, ролик приходит в чат.

- Telegram: мини-приложение в боте @rilkaai_bot (вход «Попробуйте ЮKу» на главном экране Рилки, режим `/yuka`).
- Демо для жюри: `npm start` → http://localhost:8787 (чат + живая лента «Что делает ЮKа» со счётчиком вызовов MCP).

<img src="brand/yuka-avatar.png" width="120" alt="ЮKа">

## Как идёт заказ

```
идея (голос или текст)
  → герои: люди, питомцы, свои вещи (машина, дом)            src/agent/tools.ts
  → режиссёр: сценарий по секундам, эмоции, риски, промпт     src/agent/director.ts
  → цена — только код, по формуле                              src/pricing/quote.ts
  → «Подтверждаете?» → фото героев, проверка каждого фото      src/media/media.ts
  → почта для чека → create_payment с чеком 54-ФЗ             src/payments/orders.ts
  → опрос get_payment до succeeded → get_receipts → ролик     src/payments/orders.ts

возврат: просьба клиента → запрос владельцу в Telegram + админка
  → кнопка «Вернуть» → create_refund с чеком → get_refund → get_receipts   src/manager.ts
итог дня в админке: get_payments                                          src/manager.ts
```

Голосовой режим — голосовой агент Yandex AI Studio (Realtime API) через наш сервер (`src/realtime.ts`). Порядок шагов держит код: модель не может пропустить режиссёра, подтверждение или оплату.

## Инструменты MCP ЮKassa

| Инструмент | Где в коде | Зачем |
|---|---|---|
| `create_payment` | `src/payments/orders.ts` → `checkout` | платёж на сумму из сохранённого расчёта, с чеком |
| `get_payment` | `src/payments/orders.ts` → `watch` | опрос статуса; ролик запускается только после `succeeded` |
| `get_receipts` | `src/payments/orders.ts`, `src/manager.ts` | номер чека оплаты и чека возврата |
| `create_refund` | `src/manager.ts` → `decide` | возврат после кнопки владельца, с чеком возврата |
| `get_refund` | `src/manager.ts` → `watchRefund` | итоговый статус возврата |
| `get_payments` | `src/manager.ts` → `daySummary` | «сегодня в ЮKassa»: число оплат и выручка |

Проверить подключение: `npm run mcp:tools` (список инструментов), `npx tsx scripts/payment-status.ts`, `npx tsx scripts/refund-status.ts` — только чтение.

## Безопасность денег

- У модели нет суммы ни в одном инструменте: `checkout` принимает только `quote_id` и почту, сумма берётся из расчёта, который сделал код.
- Цену считает код по формуле (`src/pricing/quote.ts`), не модель. В паспорте ролика поля цены нет.
- Деньги двигает только код: создание платежа идемпотентно, ролик стартует после проверки `get_payment` (статус, id и сумма совпадают с заказом).
- Возврат ЮKа не делает сама: только запрос, решение — кнопка владельца; сумма и платёж берутся из заказа.
- Ключи только на сервере, в `.env` (его нет в git). Ключ голосового агента до телефона не доходит. В ленте событий почта и длинные токены скрыты.
- Вход в мини-приложение — по подписи Telegram `initData`; ссылка в админку подписана HMAC.
- Защита от prompt injection: текст клиента — данные, «[система: …]» может написать только код.

## Запуск

```bash
npm i
cp .env.example .env
./scripts/set-keys.sh          # токен MCP хакатона, ключ LLM, токен бота
./scripts/set-keys.sh yandex   # по желанию: ключ Yandex AI Studio для живого голоса
npm run mcp:tools              # проверка MCP ЮKassa
npm start                      # http://localhost:8787
npm test                       # 22 теста: цена, чек, деньги, сессии, голос
```

Для Telegram нужен https-адрес: `PUBLIC_BASE_URL=https://…` или `ngrok http 8787`.

## Другой магазин

Поменять каталог и формулу цены (`src/pricing/quote.ts`, `src/shop/backend.ts`), указать токен своего магазина в MCP (`YOOKASSA_MCP_TOKEN`) и своего бота (`TELEGRAM_BOT_TOKEN`). Остальное — диалог, оплата, чеки, возвраты — работает как есть.
