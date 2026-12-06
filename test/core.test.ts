import { describe, expect, it } from "vitest";
import { priceSpec } from "../src/pricing/quote.js";
import { buildReceipt, receiptTotal } from "../src/payments/receipt.js";
import { ensureConversation } from "../src/db/db.js";
import { runTool, type ToolCtx } from "../src/agent/tools.js";
import { Payments, saveQuote } from "../src/payments/orders.js";
import type { ShopBackend } from "../src/shop/backend.js";

const one = [{ id: "a", photo_hint: "лицо крупно" }];
const two = [...one, { id: "b", photo_hint: "второе лицо" }];

describe("цена считается кодом", () => {
  it("якорь Рилки: 10 с = 290 / 690", () => {
    expect(priceSpec({ duration_s: 10, quality: "sd", people: one, shots: 1 }).total).toBe(290);
    expect(priceSpec({ duration_s: 10, quality: "hd", people: one, shots: 1 }).total).toBe(690);
  });
  it("второй человек и сцены добавляются, есть вариант дешевле", () => {
    const q = priceSpec({ duration_s: 15, quality: "hd", people: two, shots: 2 });
    expect(q.total).toBe(1390); // 1035→ +200 +150 = 1385 → 1390
    expect(q.cheaper!.total).toBeLessThan(q.total);
  });
  it("границы 290…2990", () => {
    expect(priceSpec({ duration_s: 4, quality: "sd", people: one, shots: 1 }).total).toBe(290);
    expect(priceSpec({ duration_s: 30, quality: "hd", people: two, shots: 3 }).total).toBe(2570); // 2070+200+300
  });
});

describe("чек", () => {
  it("сумма позиций равна сумме платежа", () => {
    const items = [{ description: "ролик", unitRub: 690, quantity: 1 }];
    const r = buildReceipt("a@b.ru", items) as { items: { amount: { value: string } }[] };
    expect(receiptTotal(items)).toBe(690);
    expect(r.items[0]!.amount.value).toBe("690.00");
  });
});

const fakeShop: ShopBackend = { listTrends: async () => [], startVideo: async () => ({ id: "x", status: "queued" }), videoStatus: async () => ({ id: "x", status: "done" }) };
const calls: string[] = [];
const fakeMcp = { call: async (tool: string) => { calls.push(tool); return { id: "pay1", status: "pending", confirmation_url: "https://yoomoney.ru/x" }; } } as any;

describe("агент не управляет деньгами", () => {
  const conv = ensureConversation("web");
  const ctx: ToolCtx = { conversationId: conv.id, payments: new Payments(fakeMcp, fakeShop), shop: fakeShop };

  it("сумму в checkout передать нельзя — лишнее поле отбрасывается, сумма из предложения", async () => {
    const q = saveQuote({ conversation_id: conv.id, kind: "trend", ref: "t", title: "тест", total_rub: 290, lines: "[]" });
    const res = await runTool("checkout", JSON.stringify({ quote_id: q.id, email: "A@B.ru", amount: 1 }), ctx);
    expect(res.ok).toBe(true);
    expect(res.amount_rub).toBe(290);
  });
  it("повторный checkout не создаёт второй платёж", async () => {
    const q = saveQuote({ conversation_id: conv.id, kind: "trend", ref: "t", title: "тест", total_rub: 490, lines: "[]" });
    calls.length = 0;
    await runTool("checkout", JSON.stringify({ quote_id: q.id, email: "a@b.ru" }), ctx);
    await runTool("checkout", JSON.stringify({ quote_id: q.id, email: "a@b.ru" }), ctx);
    expect(calls.filter((c) => c === "create_payment")).toHaveLength(1);
  });
  it("чужое или выдуманное предложение не оплачивается", async () => {
    const other = ensureConversation("web");
    const q = saveQuote({ conversation_id: other.id, kind: "trend", ref: "t", title: "чужое", total_rub: 10, lines: "[]" });
    expect((await runTool("checkout", JSON.stringify({ quote_id: q.id, email: "a@b.ru" }), ctx)).ok).toBe(false);
  });
  it("модерация режет запрещённые идеи", async () => {
    const res = await runTool("draft_video_spec", JSON.stringify({ scene: "Путин танцует на Красной площади", people: one, duration_s: 10, quality: "sd", shots: 1, prompt: "Putin dancing on the Red Square at night" }), ctx);
    expect(res.ok).toBe(false);
  });
  it("в паспорт нельзя положить цену", async () => {
    const res = await runTool("draft_video_spec", JSON.stringify({ scene: "Я катаюсь на коньках в парке", people: one, duration_s: 10, quality: "sd", shots: 1, prompt: "A person ice skating in a snowy park at dusk", price: 10 }), ctx);
    expect(res.ok).toBe(false);
  });
});

import { createHmac } from "node:crypto";
import { verifyInitData } from "../src/tgauth.js";

describe("вход в мини-приложение по подписи Telegram", () => {
  const token = "123456:TEST-token";
  const sign = (fields: Record<string, string>) => {
    const check = Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
    const secret = createHmac("sha256", "WebAppData").update(token).digest();
    const hash = createHmac("sha256", secret).update(check).digest("hex");
    return new URLSearchParams({ ...fields, hash }).toString();
  };
  const now = 1_800_000_000;
  const fields = { auth_date: String(now - 10), query_id: "AAA", user: JSON.stringify({ id: 42, first_name: "Анна" }) };
  it("правильная подпись — пользователь найден", () => {
    expect(verifyInitData(sign(fields), token, 86400, now)?.id).toBe(42);
  });
  it("подделанный пользователь — отказ", () => {
    const forged = sign(fields).replace(encodeURIComponent('"id":42'), encodeURIComponent('"id":43'));
    expect(verifyInitData(forged, token, 86400, now)).toBeNull();
  });
  it("чужой токен и старые данные — отказ", () => {
    expect(verifyInitData(sign(fields), "999:other", 86400, now)).toBeNull();
    expect(verifyInitData(sign({ ...fields, auth_date: String(now - 90000) }), token, 86400, now)).toBeNull();
  });
});

import { db } from "../src/db/db.js";
import { heroPhotoNote } from "../src/media/media.js";

describe("герои и фото", () => {
  it("третий герой добавляет ещё 200 ₽", () => {
    const three = [...two, { id: "c", photo_hint: "третье лицо" }];
    expect(priceSpec({ duration_s: 10, quality: "sd", people: three, shots: 1 }).total).toBe(690);
  });

  it("код называет героя фото и того, чьё фото ещё нужно", async () => {
    const conv = ensureConversation("web");
    const ctx = { conversationId: conv.id } as ToolCtx;
    const spec = { scene: "Мы с другом спасаем город", people: [{ id: "Вы", photo_hint: "ваше лицо крупно" }, { id: "Супергерой — ваш друг", photo_hint: "лицо друга" }], duration_s: 10, quality: "sd", shots: 1, prompt: "Two friends save the city at night, one in a superhero suit" };
    const res = (await runTool("draft_video_spec", JSON.stringify(spec), ctx)) as { ok: boolean };
    expect(res.ok).toBe(true);
    const ins = db.prepare("INSERT INTO photos (id, conversation_id, path, mime, verdict, created_at) VALUES (?, ?, 'x', 'image/jpeg', ?, ?)");
    ins.run("p1-" + conv.id, conv.id, JSON.stringify({ ok: true, faces: 1, problem: "" }), Date.now() + 1);
    const n1 = heroPhotoNote(conv.id, 1, { ok: true, faces: 1, problem: "" });
    expect(n1).toContain("героя 1 «Вы» подходит");
    expect(n1).toContain("«Супергерой — ваш друг»");
    const bad = heroPhotoNote(conv.id, 2, { ok: false, faces: 0, problem: "темно" });
    expect(bad).toContain("героя 2 «Супергерой — ваш друг» НЕ подходит");
    ins.run("p2-" + conv.id, conv.id, JSON.stringify({ ok: true, faces: 1, problem: "" }), Date.now() + 2);
    expect(heroPhotoNote(conv.id, 3, { ok: true, faces: 1, problem: "" })).toContain("Фото всех героев есть");
  });
});

import { markChanged, parseScreenplay } from "../src/agent/director.js";

describe("режиссёр", () => {
  const sp = parseScreenplay('ответ: {"title":"Ночная дорога","beats":[{"t":"0:00","action":"Трасса с фонарями","emotion":"радость"},{"t":"0:05","action":"Пёс смотрит на хозяина","emotion":"нежность"}],"foresight":["Шлем убрала, чтобы лицо было видно"],"prompt":"' + "x".repeat(5000) + '"}');
  it("разбирает JSON из ответа и обрезает слишком длинное", () => {
    expect(sp.beats).toHaveLength(2);
    expect(sp.prompt.length).toBe(3000);
  });
  it("изменённые сцены отмечает код, а не модель", () => {
    const next = { ...sp, beats: [sp.beats[0]!, { t: "0:05", action: "Остановка у моря на рассвете", emotion: "покой", changed: false }] };
    const marked = markChanged(sp, next);
    expect(marked.beats.map((b) => b.changed)).toEqual([false, true]);
  });
});

import { history, listSessions, newConversation } from "../src/db/db.js";

describe("сессии: один ролик — один разговор", () => {
  const tg = "777" + Date.now();
  const ins = (cid: string, role: string, content: string) =>
    db.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)").run(cid, role, JSON.stringify({ role, content }), Date.now());
  it("новый ролик начинается с чистого листа, старый остаётся в списке", () => {
    const a = newConversation("tg", tg);
    ins(a.id, "user", "Мотоцикл и пёс на трассе\n\n[система: голосовой режим — ответ прозвучит голосом.]");
    ins(a.id, "assistant", "Отличная идея!");
    const b = newConversation("tg", tg);
    expect(b.id).not.toBe(a.id);
    expect(history(b.id)).toEqual([]);
    expect(ensureConversation("tg", undefined, tg).id).toBe(b.id);
    const list = listSessions(tg);
    expect(list.map((s) => s.id)).toEqual([a.id]); // b has no messages yet
    expect(list[0]!.title).toBe("Мотоцикл и пёс на трассе");
    expect(history(a.id)).toEqual([{ who: "me", text: "Мотоцикл и пёс на трассе" }, { who: "yuka", text: "Отличная идея!" }]);
  });
});

import { mask } from "../src/events.js";
describe("лента событий", () => {
  it("прячет почту и токены, но не ломает ссылку на оплату", () => {
    const url = "https://yoomoney.ru/checkout/payments/v2/contract?orderId=30c1e1a2-000f-5000-9000-1b6a4e2f9c3d";
    const out = mask(JSON.stringify({ url, email: "anna@yandex.ru", token: "a".repeat(40) }));
    expect(out).toContain(url);
    expect(out).toContain("a***@yandex.ru");
    expect(out).not.toContain("a".repeat(40));
    const q = "8d6f1e99-8983-4177-82fa-6f5c3f8ddb42";
    expect(mask(JSON.stringify({ quote_id: q }))).toContain(q);
  });
});

import { meaningful } from "../src/realtime.js";
describe("голос: отвечаем только на настоящие слова", () => {
  it("шум, эхо и «эм» не запускают ответ", () => {
    expect(meaningful("", false)).toBe(false);
    expect(meaningful("...", false)).toBe(false);
    expect(meaningful("эм", false)).toBe(false);
    expect(meaningful("ммм а", false)).toBe(false);
    expect(meaningful("ой", false)).toBe(false);
  });
  it("короткое «да» — только как ответ на вопрос, обычная фраза — всегда", () => {
    expect(meaningful("да", false)).toBe(false);
    expect(meaningful("Да.", true)).toBe(true);
    expect(meaningful("Хочу ролик с котом", false)).toBe(true);
  });
});

import { savedEmails } from "../src/db/db.js";
describe("почта для чека запоминается", () => {
  it("в Telegram — для всего аккаунта, новые сверху", () => {
    const tg = "555" + Date.now();
    const a = newConversation("tg", tg), b = newConversation("tg", tg);
    const q = saveQuote({ conversation_id: a.id, kind: "spec", ref: "x", title: "t", total_rub: 290, lines: "[]" });
    const ins = db.prepare("INSERT INTO orders (id, conversation_id, quote_id, amount_rub, email, status, created_at) VALUES (?, ?, ?, 290, ?, 'delivered', ?)");
    ins.run("o1" + tg, a.id, q.id, "old@mail.ru", Date.now() - 1000);
    ins.run("o2" + tg, a.id, q.id, "new@mail.ru", Date.now());
    expect(savedEmails(b.id)).toEqual(["new@mail.ru", "old@mail.ru"]);
    expect(savedEmails(ensureConversation("web").id)).toEqual([]);
  });
});

import { mandatoryStep } from "../src/realtime.js";
describe("дирижёр голосового режима", () => {
  it("идея без сценария → режиссёр; почта при готовой цене → оплата; остальное — модель", () => {
    const c = ensureConversation("web");
    expect(mandatoryStep(c.id, "Хочу ролик, как я улыбаюсь на краю света")).toBe("draft_video_spec");
    expect(mandatoryStep(c.id, "привет")).toBeNull();
    expect(mandatoryStep(c.id, "А что мне нужно рассказать?")).toBeNull();
    expect(mandatoryStep(c.id, "Как это вообще работает у вас")).toBeNull();
    expect(mandatoryStep(c.id, "почта me@mail.ru")).toBeNull(); // no price yet
    saveQuote({ conversation_id: c.id, kind: "spec", ref: "x", title: "t", total_rub: 290, lines: "[]" });
    expect(mandatoryStep(c.id, "Почта для чека: me@mail.ru")).toBe("checkout");
    expect(mandatoryStep(c.id, "Пусть в конце пёс виляет хвостом")).toBeNull();
    expect(mandatoryStep(c.id, "[система: фото подошло]")).toBeNull();
  });
});

import { cleanHeroes } from "../src/agent/tools.js";
describe("герои: реквизит не просит фото", () => {
  const base = { duration_s: 10, quality: "sd" as const, shots: 1, style: "", audio: "", prompt: "x".repeat(30) };
  it("корона и змеи — не герои, «Клиент» становится «Вы»", () => {
    const s = cleanHeroes({ ...base, scene: "Из головы клиента вылезают змеи, на нём золотая корона", people: [{ id: "Клиент", kind: "person", photo_hint: "лицо" }, { id: "золотая корона", kind: "object", photo_hint: "корона" }] });
    expect(s.people).toEqual([{ id: "Вы", kind: "person", photo_hint: "лицо" }]);
    const s2 = cleanHeroes({ ...base, scene: "Из моей головы вылезают змеи, на мне корона", people: [{ id: "Вы", kind: "person", photo_hint: "лицо" }, { id: "Корона", kind: "object", photo_hint: "корона" }] });
    expect(s2.people).toHaveLength(1);
  });
  it("своя машина — герой с фото", () => {
    const s = cleanHeroes({ ...base, scene: "Я еду в своей машине по ночному городу", people: [{ id: "Вы", kind: "person", photo_hint: "лицо" }, { id: "Ваша машина", kind: "object", photo_hint: "машина сбоку" }] });
    expect(s.people).toHaveLength(2);
  });
});

import { juryFunnel, recordJuryVisit } from "../src/db/db.js";
describe("ссылка жюри", () => {
  it("считает людей один раз, повторные заходы — визитами", () => {
    const id = "j" + Date.now();
    const before = juryFunnel().came;
    expect(recordJuryVisit(id, "Жюри", "jury")).toBe(true);
    expect(recordJuryVisit(id, "Жюри", "jury")).toBe(false);
    const f = juryFunnel();
    expect(f.came).toBe(before + 1);
    expect(f.people.find((p) => p.username === "jury")?.visits).toBe(2);
  });
});
