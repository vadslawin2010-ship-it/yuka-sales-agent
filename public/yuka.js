const $ = (id) => document.getElementById(id);
const msgs = $("msgs"), feed = $("feed"), chat = $("chat"), machine = $("machine");
let conversationId = localStorage.getItem("yuka.c") || undefined;
let es = null;
const payCards = new Map();

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
const scroll = () => (msgs.scrollTop = msgs.scrollHeight);

function bubble(who, text, meta) {
  const b = el("div", `msg ${who}`, text);
  if (meta) b.append(el("span", "meta", meta));
  msgs.append(b);
  scroll();
}

function busy(on) {
  chat.classList.toggle("busy", on);
  machine.classList.toggle("busy", on);
  $("status").textContent = on ? "думает…" : "на связи";
}

function feedItem(e) {
  feed.querySelector(".idle")?.remove();
  const d = e.data || {};
  // collapse running → done for the same tool
  if (e.kind === "step" && e.status !== "running" && d.tool) {
    const prev = [...feed.querySelectorAll("li.running")].reverse().find((li) => li.dataset.tool === d.tool);
    if (prev) prev.remove();
  }
  const li = el("li", e.status || "done");
  if (e.kind === "security") li.classList.add("security");
  if (e.kind === "order" && e.status === "done") li.classList.add("money");
  li.dataset.tool = d.tool || "";
  li.append(document.createTextNode(e.text));
  if (d.tool) li.append(document.createTextNode(" · "), el("span", "tool", d.tool));
  if (e.ms) li.append(document.createTextNode(" "), el("span", "ms", `${(e.ms / 1000).toFixed(1).replace(".", ",")} с`));
  feed.append(li);
  feed.scrollTop = feed.scrollHeight;
}

function payCard(d, reminder) {
  if (!d.url) return;
  let card = payCards.get(d.order_id);
  if (!card) {
    card = el("div", "pay");
    card.append(el("div", "t", reminder ? "Ссылка ещё действует" : "Рилка · оплата через ЮKassa"), el("div", "sum", `${d.amount_rub} ₽`));
    const a = el("a", "", `Оплатить ${d.amount_rub} ₽`);
    a.href = d.url;
    a.target = "_blank";
    a.rel = "noopener";
    card.append(a, el("div", "note", "Тестовый магазин · чек придёт на почту"));
    payCards.set(d.order_id, card);
  }
  msgs.append(card);
  scroll();
}

function onOrder(e) {
  const d = e.data || {};
  if (e.text === "Ссылка на оплату") payCard(d);
  else if (e.text === "Напоминание об оплате") payCard(d, true);
  else if (e.text === "Оплата прошла") {
    const card = payCards.get(d.order_id);
    if (card) {
      card.classList.add("paid");
      card.querySelector("a").textContent = "Оплачено ✓";
    }
    $("avatar").classList.add("happy");
    bubble("yuka", "Оплата прошла, спасибо! Запускаю ролик — это пара минут.");
  } else if (e.text === "Ролик готов" && d.video_url) {
    const box = el("div", "video");
    const v = el("video");
    v.src = d.video_url;
    v.controls = true;
    v.playsInline = true;
    box.append(v);
    msgs.append(box);
    bubble("yuka", "Готово! Вот твой ролик 🎬");
  } else if (e.text === "Оплата не прошла") bubble("yuka", "Оплата не прошла. Хочешь, сделаю новую ссылку?");
}

function listen() {
  if (!conversationId || es) return;
  es = new EventSource(`/api/feed?c=${conversationId}`);
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.kind === "reply" || e.kind === "avatar") return;
    feedItem(e);
    if (e.kind === "order") onOrder(e);
  };
}

async function send(text) {
  text = text.trim();
  if (!text) return;
  bubble("me", text);
  $("chips").hidden = true;
  busy(true);
  const t0 = performance.now();
  try {
    const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId, text }) });
    const j = await r.json();
    if (j.conversationId && j.conversationId !== conversationId) {
      conversationId = j.conversationId;
      localStorage.setItem("yuka.c", conversationId);
    }
    listen();
    if (j.reply) bubble("yuka", j.reply, `ответ за ${((performance.now() - t0) / 1000).toFixed(1).replace(".", ",")} с`);
  } catch {
    bubble("yuka", "Ой, связь пропала. Попробуй ещё раз?");
  } finally {
    busy(false);
  }
}

$("form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = $("input").value;
  $("input").value = "";
  send(v);
});
$("chips").addEventListener("click", (ev) => ev.target.tagName === "BUTTON" && send(ev.target.textContent));
$("human").addEventListener("click", () => send("Позови, пожалуйста, человека"));

bubble("yuka", "Привет! Я Юка из Рилки. Сделаю ролик по твоему фото — по готовому тренду или соберём свой с нуля. Что хочешь?");
listen();
