import { yukaSVG } from "/yuka-avatar.js";

const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v5"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.5l-8.5 8.5a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.4-8.4"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>',
  out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  kb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#0070F0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2z"/><path d="M9 7h6M9 11h6"/></svg>',
};
const STATUS = { idle: "на связи", listening: "слушает…", thinking: "думает…", working: "работает с ЮKassa…", happy: "оплата прошла", calling_human: "зовёт человека", calm: "на связи" };
const VOICE_CHIP = "Поговорить голосом";
const BUSY = new Set(["listening", "thinking", "working"]);
const rub = (n) => `${Number(n).toLocaleString("ru-RU")} ₽`;
const secs = (ms) => (ms < 1000 ? `${Math.max(1, Math.round(ms))} мс` : `${(ms / 1000).toFixed(1).replace(".", ",")} с`);

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v; // only for our own static SVG icons
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return n;
}

/** Mounts Yuka's chat into `root`. Returns an API for the demo page (feed hooks). */
export function mountChat(root, opts = {}) {
  const ui = {};
  const state = { cid: opts.initData ? null : localStorage.getItem("yuka.c") || null, es: null, avatar: "idle", busyReq: 0, lastChips: null, progress: null, pay: new Map(), onEvent: opts.onEvent || (() => {}), firstAt: null, card: null, voice: null, sheet: null };
  let markReady; const ready = new Promise((r) => (markReady = r));

  ui.avatar = h("span", { class: "av" });
  ui.status = h("span", {}, STATUS.idle);
  ui.head = h("div", { class: "chat-head" },
    opts.onBack ? h("button", { type: "button", "aria-label": "К списку роликов", class: "icon-btn", style: "width:36px;height:36px;background:none;color:var(--ink)", html: ICON.back, onclick: () => { state.voice?.close(); opts.onBack(); } })
      : opts.back ? h("a", { href: opts.back, "aria-label": "Назад", class: "icon-btn", style: "width:36px;height:36px;background:none;color:var(--ink)", html: ICON.back }) : null,
    ui.avatar,
    h("div", { class: "who" }, h("b", {}, "ЮKа"), ui.status),
    opts.onNew ? h("button", { class: "human new", type: "button", onclick: () => { state.voice?.close(); opts.onNew(); } }, h("span", { html: ICON.plus, style: "display:grid;width:16px;height:16px" }), "Новый ролик")
      : h("button", { class: "human", type: "button", onclick: () => send("Позовите, пожалуйста, человека") }, "Позвать человека"),
  );
  ui.msgs = h("div", { class: "msgs", "aria-live": "polite" });
  ui.input = h("input", { type: "text", id: "yk-input", placeholder: "Сообщение", autocomplete: "off", maxlength: "2000" });
  ui.file = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", "aria-hidden": "true", tabindex: "-1" });
  ui.mic = h("button", { type: "button", class: "icon-btn", "aria-label": "Записать голосом", html: ICON.mic });
  ui.form = h("form", { class: "composer" },
    h("label", { for: "yk-input", class: "sr" }, "Сообщение"),
    h("button", { type: "button", class: "icon-btn", "aria-label": "Прислать фото", html: ICON.clip, onclick: () => ui.file.click() }),
    ui.input, ui.file, ui.mic,
    h("button", { type: "submit", class: "icon-btn send", "aria-label": "Отправить", html: ICON.send }),
  );
  ui.chat = h("section", { class: `chat${opts.full ? " full" : ""}`, "aria-label": "Чат с ЮKой" }, ui.head, h("div", { class: "ai-line", "aria-hidden": "true" }), ui.msgs, ui.form);
  root.append(ui.chat);

  const scroll = () => { ui.msgs.scrollTop = ui.msgs.scrollHeight; };
  const add = (node) => { ui.msgs.append(node); scroll(); return node; };
  const setAvatar = (s) => {
    state.avatar = s;
    ui.avatar.innerHTML = yukaSVG(s, 40);
    ui.status.textContent = STATUS[s] || STATUS.idle;
    const busy = BUSY.has(s) || state.busyReq > 0;
    ui.chat.classList.toggle("busy", busy);
    state.onEvent({ kind: "_busy", busy });
  };
  const bubble = (who, text, meta) => add(h("div", { class: `b ${who}` }, text, meta ? h("span", { class: "meta" }, meta) : null));
  const trace = (text) => add(h("div", { class: "trace" }, text));

  function chips(options) {
    if (state.lastChips) state.lastChips.classList.add("used");
    state.lastChips = add(h("div", { class: "chips" }, options.map((o) => h("button", { type: "button", class: "chip", onclick: () => (o === VOICE_CHIP ? openVoice() : send(o)) }, o))));
  }

  function card(d) {
    if (d.type === "spec") { state.card = d; state.voice?.card(d); if (state.sheet) renderScenario(d); }
    const lines = (d.lines || []).flatMap((l) => [h("dt", {}, l.label), h("dd", {}, rub(l.rub))]);
    const meta = d.type === "spec" ? `0:${String(d.duration_s).padStart(2, "0")} · 9:16 · ${d.quality === "hd" ? "HD" : "обычное"}` : `0:${String(d.duration_s).padStart(2, "0")} · готовый тренд`;
    const node = h("article", { class: "card" },
      h("div", { class: "top" }, h("div", { class: "poster" }),
        h("div", { style: "display:flex;flex-direction:column;gap:6px" }, h("h3", {}, d.title), h("span", { class: "tc" }, meta), h("span", { class: "sub" }, d.scene || ""))),
      d.heroes?.length ? h("ol", { class: "heroes", "aria-label": "Герои и фото" }, d.heroes.map((name, i) => h("li", {}, h("span", { class: "n" }, String(i + 1)), h("span", {}, name), h("span", { class: "tc" }, "фото")))) : null,
      h("dl", {}, lines, h("dt", { class: "total" }, "Итого"), h("dd", { class: "total" }, rub(d.total_rub))),
      d.cheaper && d.type !== "spec" ? h("div", { class: "cheaper" }, h("span", {}, `${d.cheaper.change} — `, h("b", {}, rub(d.cheaper.total))), h("button", { type: "button", class: "btn sm", onclick: () => send(`Давайте дешевле: ${d.cheaper.change}`) }, "Выбрать")) : null,
      d.type === "spec" && d.quote_id ? params(d) : null,
      d.foresight?.length ? h("p", { class: "foresight-teaser" }, h("b", {}, "ЮKа подумала за вас: "), d.foresight[0]) : null,
      d.beats?.length ? h("button", { type: "button", class: "btn ghost", onclick: () => openScenario(state.card) }, h("span", { html: ICON.doc, style: "display:grid;width:18px;height:18px" }), "Сценарий по секундам") : null,
      !d.beats?.length && d.prompt ? h("details", {}, h("summary", {}, "Сценарий, который ЮKа написала для нейросети"), h("p", {}, d.prompt)) : null,
      h("button", { type: "button", class: "btn dark agree", onclick: (ev) => agree(d, ev.currentTarget) }, `Делаем за ${rub(d.total_rub)}`),
      h("span", { class: "trace", style: "justify-content:center" }, "цена по формуле Рилки · не нейросеть"),
    );
    // One video, one card: a new price or screenplay version replaces it in place.
    if (d.type === "spec" && state.cardNode?.isConnected) { state.cardNode.replaceWith(node); node.classList.add("updated"); }
    else add(node);
    if (d.type === "spec") state.cardNode = node;
  }

  /** Duration and quality: one tap, code reprices, no questions from the model. */
  function params(d) {
    const pick = async (patch, btn) => {
      btn.closest(".params")?.classList.add("busy");
      await ready;
      const r = await fetch("/api/requote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: state.cid, quote_id: d.quote_id, ...patch }) }).then((x) => x.json()).catch(() => null);
      if (!r?.ok) btn.closest(".params")?.classList.remove("busy");
    };
    const seg = (label, items, cur, key) => h("div", { class: "seg", role: "group", "aria-label": label },
      h("span", { class: "tc" }, label),
      items.map(([v, t]) => h("button", { type: "button", "aria-pressed": String(v === cur), onclick: (ev) => v !== cur && pick({ [key]: v }, ev.currentTarget) }, t)));
    return h("div", { class: "params" },
      seg("длительность", [[5, "5 с"], [10, "10 с"], [15, "15 с"], [20, "20 с"]], d.duration_s, "duration_s"),
      seg("качество", [["sd", "обычное"], ["hd", "HD"]], d.quality, "quality"));
  }

  /** E-mail for the receipt: a real field, not a chat question. */
  function emailForm() {
    if (state.mailNode?.isConnected && !state.mailNode.classList.contains("used")) return;
    const node = mailForm(() => { node.classList.add("used"); if (state.voice) state.voice.mailDone(); });
    state.mailNode = node;
    add(node);
    if (state.voice) state.voice.mail();
  }

  /** The e-mail form: saved addresses of this person as one-tap buttons, a field for a new one. */
  function mailForm(onDone, dark) {
    const id = `yk-email-${Math.random().toString(36).slice(2, 7)}`;
    const input = h("input", { type: "email", inputmode: "email", autocomplete: "email", placeholder: "you@mail.ru", required: true, id });
    const saved = h("div", { class: "saved" });
    const row = h("div", { class: "row" }, input, h("button", { type: "submit", class: "btn blue" }, "Готово"));
    const f = h("form", { class: `mailform${dark ? " dark" : ""}` }, h("label", { for: id }, "Почта для чека"), saved, row);
    const pick = (v) => { if (f.classList.contains("used")) return; f.classList.add("used"); input.disabled = true; f.querySelectorAll("button").forEach((b) => (b.disabled = true)); onDone?.(); send(`Почта для чека: ${v}`); };
    f.addEventListener("submit", (ev) => { ev.preventDefault(); const v = input.value.trim(); if (v) pick(v); });
    ready.then(() => fetch(`/api/emails?c=${state.cid}`)).then((r) => r.json()).then((j) => {
      const emails = j.emails || [];
      if (!emails.length) { setTimeout(() => input.focus(), 50); return; }
      row.hidden = true;
      saved.append(...emails.map((e) => h("button", { type: "button", class: "btn blue mail-pick", onclick: () => pick(e) }, `Отправить на ${e}`)),
        h("button", { type: "button", class: "link", onclick: (ev) => { ev.currentTarget.remove(); row.hidden = false; input.focus(); } }, "Другая почта"));
    }).catch(() => setTimeout(() => input.focus(), 50));
    return f;
  }

  function payCard(d, reminder) {
    if (!d.url) return;
    let c = state.pay.get(d.order_id);
    if (!c) {
      c = h("article", { class: "pay" },
        h("span", { class: "what" }, reminder ? "Ссылка на оплату ещё действует" : "Рилка · оплата заказа"),
        h("span", { class: "sum" }, rub(d.amount_rub)),
        h("a", { class: "btn blue", href: d.url, target: "_blank", rel: "noopener", onclick: (ev) => { const tg = window.Telegram?.WebApp; if (tg?.openLink) { ev.preventDefault(); tg.openLink(d.url); } } }, `Оплатить ${rub(d.amount_rub)}`, h("span", { html: ICON.out, style: "display:grid" })),
        h("span", { class: "yk", html: `${ICON.lock} Оплата через ЮKassa · карта, СБП, SberPay` }),
      );
      state.pay.set(d.order_id, c);
    }
    add(c);
  }

  function progress() {
    const steps = ["Оплату подтвердила ЮKassa", "Чек", "Снимаем ролик в Рилке", "Пришлю ролик сюда"].map((t) => h("li", {}, h("i"), h("span", {}, t), h("em")));
    const bar = h("i");
    const av = h("span", { html: yukaSVG("happy", 64) });
    const node = add(h("article", { class: "progress" }, h("div", { class: "hero" }, av, h("div", {}, h("b", {}, "Оплата прошла!"), h("div", { class: "sub", style: "font-size:14px;color:var(--ink-2)" }, "Ролик уже снимается."))), h("div", { class: "track" }, bar), h("ol", { class: "steps" }, steps)));
    const time = new Date().toTimeString().slice(0, 5);
    steps[0].className = "ok"; steps[0].querySelector("em").textContent = time;
    steps[2].className = "on"; steps[2].querySelector("em").textContent = "идёт";
    bar.style.width = "35%";
    return { node, steps, bar };
  }

  function onOrder(e) {
    const d = e.data || {};
    if (e.text === "Ссылка на оплату") payCard(d);
    else if (e.text === "Напоминание об оплате") payCard(d, true);
    else if (e.text === "Оплата прошла") {
      const c = state.pay.get(d.order_id);
      if (c) { c.classList.add("done"); c.querySelector(".btn").textContent = "Оплачено ✓"; }
      ui.msgs.classList.remove("paid"); void ui.msgs.offsetWidth; ui.msgs.classList.add("paid");
      state.progress = progress();
    } else if (e.text === "Ролик готов" && d.video_url) {
      if (state.progress) { const s = state.progress.steps; s[2].className = "ok"; s[2].querySelector("em").textContent = "готово"; s[3].className = "ok"; state.progress.bar.style.width = "100%"; }
      bubble("yuka", "Готово! Вот ваш ролик.");
      const v = h("video", { src: firstFrame(d.video_url), controls: true, playsinline: true, preload: "auto" });
      add(h("div", { class: "video" }, v));
      chips(["Всё отлично", "Переделать", "Вернуть деньги"]);
    } else if (e.text === "Оплата не прошла") bubble("yuka", "Оплата не прошла. Сделать новую ссылку?");
    else if (e.text === "Возврат оформлен") {
      setAvatar("calm");
      add(h("article", { class: "refund" }, h("b", {}, `Возврат ${rub(d.amount_rub)} оформлен`), h("span", {}, "Владелец одобрил. ЮKassa вернёт деньги на карту, обычно за 1–3 дня. Чек возврата придёт на почту.")));
    } else if (e.text === "В возврате отказано") bubble("yuka", "Владелец посмотрел заказ и возврат не одобрил. Если не согласны — напишите, что не так, разберёмся.");
    else if (e.text === "Владелец ответил") bubble("yuka", "Владелец посмотрел ваш вопрос. Я снова на связи — чем помочь?");
  }

  // Visual events that arrive while Yuka is still answering are shown after her reply.
  const pending = [];
  const flush = () => { while (pending.length) render(pending.shift()); };
  function onFeed(e) {
    if (e.kind === "avatar") return setAvatar(e.data?.state || "idle");
    if (state.busyReq > 0 && (e.kind === "choices" || e.kind === "card" || e.kind === "form" || (e.kind === "order" && /Ссылка на оплату/.test(e.text)))) { pending.push(e); return; }
    render(e);
  }
  function render(e) {
    state.voice?.event(e);
    if (e.kind === "step" && (e.data?.tool === "draft_video_spec" || e.data?.tool === "edit_screenplay")) {
      if (e.status === "running") building(true, e.data.tool === "draft_video_spec" ? "ЮKа собирает ролик…" : "ЮKа переписывает сцену…");
      else if (e.status === "fail") building(false);
    }
    if (e.kind === "card") building(false);
    if (e.kind === "agreed") return agreedByVoice(e.data || {});
    if (e.kind === "choices") return chips(e.data?.options || []);
    if (e.kind === "card") return card(e.data || {});
    if (e.kind === "form" && e.data?.type === "email") return emailForm();
    if (e.kind === "order") onOrder(e);
    if (e.kind === "mcp" && /Чек возврата/.test(e.text)) add(h("div", { class: "receipt", html: ICON.receipt }, h("span", {}, e.text)));
    if (e.kind === "decision" && e.data?.tool === "request_refund") trace("запрос на возврат у владельца · решение придёт сюда и в Telegram");
    if (e.kind === "mcp" && /Чек зарегистрирован/.test(e.text) && state.progress) {
      const s = state.progress.steps[1]; s.className = "ok"; s.querySelector("span").textContent = e.text.replace("Чек зарегистрирован, ", "Чек ");
      add(h("div", { class: "receipt", html: ICON.receipt }, h("span", {}, e.text)));
    }
    if (e.kind === "step" && /генерацию/.test(e.text) && state.progress) state.progress.bar.style.width = "55%";
    if (e.kind === "step" && e.status === "done" && e.data?.tool === "transcribe" && e.ms) trace(`расшифровала голос · ${secs(e.ms)}`);
  }

  function listen() {
    if (!state.cid || state.es) return;
    state.es = new EventSource(`/api/live?c=${state.cid}`);
    state.es.onmessage = (m) => { const e = JSON.parse(m.data); onFeed(e); state.onEvent(e); };
  }

  async function call(path, body) {
    state.busyReq++; setAvatar(state.avatar);
    try {
      const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: state.cid, ...body }) });
      return await r.json();
    } catch { return { reply: "Ой, связь пропала. Попробуйте ещё раз?" }; }
    finally { state.busyReq--; setAvatar(state.avatar); }
  }

  async function send(text) {
    text = String(text).trim();
    if (!text) return;
    if (state.voice?.rt?.readyState === 1) { if (state.lastChips) state.lastChips.classList.add("used"); bubble("me", text); state.voice.rtSay(text); return; }
    if (state.lastChips) state.lastChips.classList.add("used");
    if (!state.firstAt) { state.firstAt = Date.now(); state.onEvent({ kind: "_first", at: state.firstAt }); }
    bubble("me", text);
    const t0 = performance.now();
    const j = await call("/api/chat", { text, voice: Boolean(state.voice) });
    if (j.reply) { bubble("yuka", j.reply, `ответ за ${secs(performance.now() - t0)}`); state.voice?.say(j.reply); }
    flush();
  }

  /** Confirmed by voice (confirm_video): same instant reaction, without sending text back. */
  function agreedByVoice(data) {
    if (state.agreed === data.quote_id) return;
    state.agreed = data.quote_id;
    document.querySelectorAll(".agree").forEach((b) => { b.disabled = true; b.textContent = "Подтверждено ✓"; });
    state.heroes = data.heroes?.length ? data.heroes : state.heroes || ["Вы"];
    showSlots();
    if (state.card) state.voice?.card(state.card);
    else state.voice?.slots();
  }

  // «Собираю ролик»: a live placeholder while the director writes and the price is computed.
  function building(on, label) {
    if (on) {
      if (state.buildNode?.isConnected) { state.buildNode.querySelector(".lbl").textContent = label; return; }
      state.buildNode = add(h("article", { class: "building" },
        h("div", { class: "top" }, h("span", { class: "spin" }), h("b", { class: "lbl" }, label)),
        h("div", { class: "bars" }, h("i"), h("i"), h("i")),
        h("ol", { class: "bsteps" }, h("li", { class: "on" }, "сюжет и эмоции"), h("li", {}, "камера и свет"), h("li", {}, "проверка рисков"), h("li", {}, "цена по формуле"))));
      let k = 0;
      state.buildTimer = setInterval(() => { const li = state.buildNode?.querySelectorAll(".bsteps li"); if (!li) return; k = Math.min(k + 1, li.length - 1); li.forEach((x, i) => x.className = i < k ? "ok" : i === k ? "on" : ""); }, 1100);
      state.voice?.building(true, label);
    } else {
      clearInterval(state.buildTimer);
      state.buildNode?.remove(); state.buildNode = null;
      state.voice?.building(false);
    }
  }

  /** «Делаем»: an instant reaction (magic + photo slots) while the model answers in the background. */
  async function agree(d, btn) {
    if (state.agreed === d.quote_id) return;
    state.agreed = d.quote_id;
    document.querySelectorAll(".agree").forEach((b) => { b.disabled = true; b.classList.add("going"); b.textContent = "ЮKа запускает…"; });
    ui.chat.classList.add("magic");
    setAvatar("working");
    state.heroes = d.heroes?.length ? d.heroes : ["Вы"];
    showSlots();
    state.voice?.card(d);
    state.voice?.think();
    try { await send(`Делаем за ${rub(d.total_rub)}`); } finally {
      ui.chat.classList.remove("magic");
      document.querySelectorAll(".agree.going").forEach((b) => { b.classList.remove("going"); b.textContent = "Делаем ✓"; });
    }
  }

  // Photo slots: one tile per hero, named; a tap opens the camera/gallery; the tile shows the check result.
  function slotsView(heroes) {
    const st = state.photos || (state.photos = {});
    return h("div", { class: "slots", role: "group", "aria-label": "Фото героев" },
      heroes.map((name) => {
        const p = st[name];
        return h("button", { type: "button", class: `slot ${p?.state || ""}`, onclick: () => { state.slotFor = name; ui.file.click(); }, "aria-label": `Фото: ${name}` },
          p?.url ? h("img", { src: p.url, alt: "" }) : h("span", { class: "plus", html: ICON.plus }),
          h("span", { class: "name" }, p?.state === "ok" ? `✓ ${name}` : p?.state === "bad" ? `${name}: другое фото` : p?.state === "check" ? "проверяю…" : name));
      }));
  }
  function showSlots() {
    const heroes = state.heroes || ["Вы"];
    const node = h("section", { class: "slots-card" }, h("b", {}, "Фото героев"), h("span", { class: "hint" }, "По одному на героя: лицо крупно, при дневном свете. Нажмите на плитку."), slotsView(heroes));
    if (state.slotsNode?.isConnected) state.slotsNode.replaceWith(node); else add(node);
    state.slotsNode = node;
    if (state.voice && state.card) state.voice.card(state.card);
    else if (state.voice) state.voice.slots();
  }

  async function sendPhoto(file) {
    const blob = await downscale(file, 1600);
    const url = URL.createObjectURL(blob);
    // Which hero: the tile tapped, else the first one without an accepted photo.
    const heroes = state.heroes || [];
    const st = state.photos || (state.photos = {});
    const target = state.slotFor || heroes.find((n) => st[n]?.state !== "ok") || null;
    state.slotFor = null;
    if (target) { st[target] = { url, state: "check" }; if (state.slotsNode) showSlots(); }
    const node = add(h("figure", { class: "media", style: "margin:0" }, h("img", { src: url, alt: target ? `Фото: ${target}` : "Ваше фото" }), h("span", { class: "scan" }), h("figcaption", { class: "cap" }, target ? `${target} · проверяю…` : "проверяю…")));
    if (!state.firstAt) { state.firstAt = Date.now(); state.onEvent({ kind: "_first", at: state.firstAt }); }
    const live = state.voice?.rt?.readyState === 1;
    const j = await call("/api/photo", { data: await b64(blob), mime: "image/jpeg", voice: live });
    node.querySelector(".scan")?.remove();
    node.classList.add(j.ok ? "ok" : "bad");
    const who = j.hero || target;
    node.querySelector(".cap").textContent = j.ok ? `✓ ${who ? `${who} · ` : ""}подходит` : `${who ? `${who}: ` : ""}${j.problem || "не подходит"}`;
    if (target) { st[target] = { url, state: j.ok ? "ok" : "bad" }; if (state.slotsNode) showSlots(); }
    if (state.voice?.rt?.readyState === 1) {
      const next = j.allDone ? "Фото всех героев есть, на экране уже поле для почты: попроси почту для чека одной фразой." : j.ok ? (j.next ? `Дальше нужно фото: «${j.next}».` : "") : "Попроси другое фото этого героя и объясни, какое нужно.";
      state.voice.rtSay(`[система: клиент прислал фото${who ? ` для героя «${who}»` : ""}: ${j.ok ? "подходит" : `не подходит — ${j.problem || "лицо плохо видно"}`}. ${next} Скажи это коротко и тепло.]`);
    } else if (j.reply) { bubble("yuka", j.reply); state.voice?.say(j.reply); }
    flush();
  }

  let rec = null;
  async function toggleVoice() {
    if (rec) { rec.stop(); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { bubble("yuka", "Нет доступа к микрофону. Можно написать текстом."); return; }
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      ui.mic.classList.remove("rec"); ui.mic.innerHTML = ICON.mic; rec = null;
      ui.input.placeholder = state.placeholder; ui.input.disabled = false;
      const blob = new Blob(chunks, { type: chunks[0]?.type || "audio/webm" });
      const me = bubble("me", "голосовое…");
      if (!state.firstAt) { state.firstAt = Date.now(); state.onEvent({ kind: "_first", at: state.firstAt }); }
      const t0 = performance.now();
      const j = await call("/api/voice", { data: await b64(blob), mime: blob.type.split(";")[0] });
      me.firstChild.textContent = j.transcript ? `«${j.transcript}»` : "голосовое";
      if (j.reply) bubble("yuka", j.reply, `ответ за ${secs(performance.now() - t0)}`);
      flush();
    };
    rec.start();
    ui.mic.classList.add("rec"); ui.mic.innerHTML = ICON.stop; setAvatar("listening");
    // While recording, the arrow sends the voice message right away.
    state.placeholder ??= ui.input.placeholder;
    ui.input.value = ""; ui.input.disabled = true; ui.input.placeholder = "Говорите… стрелка — отправить";
  }

  ui.form.addEventListener("submit", (ev) => { ev.preventDefault(); if (rec) { rec.stop(); return; } const v = ui.input.value; ui.input.value = ""; send(v); });
  ui.file.addEventListener("change", () => { const f = ui.file.files?.[0]; ui.file.value = ""; if (f) sendPhoto(f); });
  ui.mic.addEventListener("click", toggleVoice);

  (async () => {
    setAvatar("idle");
    const sess = opts.session || {};
    const r = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: state.cid, initData: opts.initData || null, fresh: Boolean(sess.fresh), resume: sess.resume || null }) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (!r) return bubble("yuka", "Сервер недоступен. Обновите страницу чуть позже.");
    state.cid = r.conversationId; out.cid = state.cid; if (!opts.initData) localStorage.setItem("yuka.c", state.cid);
    listen();
    markReady();
    if (r.history?.length) {
      for (const m of r.history) bubble(m.who, m.text);
      if (r.card) card(r.card);
      if (r.pay?.url) payCard(r.pay, true);
    } else {
      bubble("yuka", r.greeting);
      if (!sess.voice) chips([VOICE_CHIP, "Хочу ролик по своей идее", "Покажите тренды"]);
    }
  })();

  // ---------- Screenplay sheet: opens over the chat or over voice mode, voice keeps listening ----------
  function openScenario(d) {
    if (!d) return;
    if (!state.sheet) {
      state.sheet = h("section", { class: "sheet", role: "dialog", "aria-label": "Сценарий ролика" });
      (state.voice ? state.voice.root : ui.chat).append(state.sheet);
      state.voice?.compact(true);
    }
    renderScenario(d);
  }
  function closeScenario() {
    state.sheet?.remove(); state.sheet = null;
    state.voice?.compact(false);
  }
  function renderScenario(d) {
    const s = state.sheet;
    if (!s) return;
    const rev = d.revision || 1;
    // replaceChildren turns null into the text «null»: only real nodes go in.
    s.replaceChildren(...[
      h("div", { class: "sheet-grab", "aria-hidden": "true" }),
      h("div", { class: "sheet-head" }, h("span", { class: "tc" }, `сценарий · версия ${rev}`)),
      state.voice ? h("p", { class: "sheet-voicehint" }, "Скажите, что поменять, — ЮKа перепишет нужную сцену и подсветит её") : null,
      h("h2", {}, d.title),
      h("ol", { class: "beats", "aria-label": "Сцены" }, (d.beats || []).map((b) =>
        h("li", { class: b.changed && rev > 1 ? "changed" : "" },
          h("span", { class: "t" }, b.t),
          h("span", { class: "a" }, b.action, b.emotion ? h("i", {}, ` ${b.emotion}.`) : null,
            b.changed && rev > 1 ? h("span", { class: "mark" }, "изменено по вашей просьбе") : null)))),
      d.foresight?.length ? h("section", { class: "foresight", "aria-label": "ЮKа подумала за вас" }, h("b", {}, "ЮKа подумала за вас"), d.foresight.map((f) => h("span", {}, f))) : null,
      d.heroes?.length ? h("p", { class: "sheet-heroes" }, `Герои: ${d.heroes.map((x, i) => `${i + 1}. ${x}`).join(", ")}`) : null,
      state.voice ? null : h("p", { class: "sheet-hint" }, "Хотите что-то поменять — напишите или скажите, ЮKа перепишет нужную сцену"),
      // Under the thumb: collapse, price, go.
      h("div", { class: "sheet-foot" },
        h("button", { type: "button", class: "sheet-close", "aria-label": "Свернуть сценарий", html: ICON.down, onclick: closeScenario }),
        h("span", { class: "sum" }, h("span", {}, `0:${String(d.duration_s).padStart(2, "0")} · ${d.quality === "hd" ? "HD" : "обычное"} · ${d.people} ${d.people === 1 ? "герой" : "героя"}`), h("b", {}, rub(d.total_rub))),
        h("button", { type: "button", class: "btn blue agree", onclick: (ev) => { closeScenario(); agree(d, ev.currentTarget); } }, "Делаем")),
    ].filter(Boolean));
    if (rev > 1) s.querySelector(".beats li.changed")?.scrollIntoView({ block: "center", behavior: "smooth" });
    else s.scrollTop = 0;
  }

  // ---------- Voice mode: talk, ЮKа notices the pause, answers aloud and listens again ----------
  const PHASE = { idle: "", listening: "Слушаю…", thinking: "Думаю…", speaking: "Говорю…", muted: "Микрофон выключен" };
  function openVoice() {
    if (state.voice) return state.voice;
    const AC = window.AudioContext || window.webkitAudioContext;
    const v = { on: true, phase: "idle", stream: null, ctx: AC ? new AC() : null, an: null, rec: null, raf: 0, timer: 0, t0: Date.now(), steps: new Map(), speakingTimer: 0 };
    state.voice = v;
    unlockSpeech();
    out.ctx = v.ctx;
    ready.then(() => warmUp(["Здравствуйте, я ЮKа, ИИ-помощница Рилки. Давайте воплотим вашу идею в жизнь! Расскажите, какое видео хотите: кто в кадре и что происходит.", "Секундочку…", "Ой, как интересно! Сейчас подумаю…", "Мне нравится. Минутку…", "Уже вижу картинку… Подбираю свет и камеру.", "Отлично! Запускаю…"]));

    const orb = h("div", { class: "orb" }, h("span", { class: "ring r1" }), h("span", { class: "ring r2" }), h("span", { class: "disc" }), h("span", { class: "face" }));
    const face = orb.querySelector(".face");
    const phase = h("span", { class: "phase" });
    const clock = h("span", { class: "clock" }, "голосовой режим · 0:00");
    const steps = h("ol", { class: "vsteps", "aria-label": "Что ЮKа делает" });
    const caption = h("p", { class: "caption", "aria-live": "polite" });
    const cardBox = h("div", { class: "vcard" });
    const mic = h("button", { type: "button", class: "vbtn main", "aria-label": "Выключить микрофон", html: ICON.mic });
    const mini = h("div", { class: "vmini" }, h("span", { class: "mface" }), h("span", { class: "mtext" }, h("b", {}, "Слушаю"), h("span", {}, "скажите, что поменять в сценарии")));
    v.root = h("section", { class: "voice", role: "dialog", "aria-label": "Голосовой режим" },
      h("header", {},
        h("button", { type: "button", class: "vbtn ghost", "aria-label": "Свернуть голосовой режим", html: ICON.down, onclick: () => closeVoice() }),
        clock, h("span", { style: "width:44px" })),
      mini,
      h("main", {}, orb, phase, steps, caption, cardBox),
      h("footer", {},
        h("button", { type: "button", class: "vbtn", "aria-label": "Перейти к тексту", html: ICON.kb, onclick: () => closeVoice() }),
        mic,
        h("button", { type: "button", class: "vbtn light", "aria-label": "Завершить разговор", html: ICON.x, onclick: () => closeVoice() })),
    );
    ui.chat.append(v.root);
    v.timer = setInterval(() => { const s = Math.round((Date.now() - v.t0) / 1000); clock.textContent = `голосовой режим · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 1000);

    const setPhase = (p) => {
      v.phase = p;
      v.root.dataset.phase = p;
      phase.textContent = PHASE[p] || "";
      face.innerHTML = yukaSVG(p === "speaking" ? "happy" : p === "thinking" ? "thinking" : p === "listening" ? "listening" : "idle", v.root.classList.contains("has-card") ? 64 : 120);
      mini.querySelector(".mface").innerHTML = yukaSVG(p === "speaking" ? "happy" : p === "thinking" ? "thinking" : "listening", 34);
      mini.querySelector("b").textContent = PHASE[p]?.replace("…", "") || "ЮKа";
      mic.setAttribute("aria-label", p === "muted" ? "Включить микрофон" : p === "speaking" ? "Перебить и сказать" : "Выключить микрофон");
    };

    const level = () => {
      if (!v.an) return 0;
      const a = new Float32Array(v.an.fftSize);
      v.an.getFloatTimeDomainData(a);
      let sum = 0; for (const x of a) sum += x * x;
      return Math.sqrt(sum / a.length);
    };

    // Live recognition (Chrome, Safari): words appear while you speak, no server round trip for the transcript.
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    function listenLive() {
      setPhase("listening");
      caption.textContent = "";
      const r = new SR();
      r.lang = "ru-RU"; r.interimResults = true; r.continuous = true;
      let finalText = "", silence = 0, heard = false;
      r.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) finalText += res[0].transcript + " "; else interim += res[0].transcript;
        }
        heard = true;
        caption.textContent = (finalText + interim).trim();
        orb.style.setProperty("--lvl", "0.8"); setTimeout(() => orb.style.setProperty("--lvl", "0"), 180);
        clearTimeout(silence);
        silence = setTimeout(() => r.stop(), 1000);
      };
      r.onerror = (e) => { if (["not-allowed", "service-not-allowed", "network", "audio-capture", "language-not-supported"].includes(e.error)) v.srBroken = true; };
      r.onend = () => {
        clearTimeout(silence);
        if (v.sr !== r) return;
        v.sr = null;
        if (!v.on || v.phase !== "listening") return;
        const text = (finalText || caption.textContent).trim();
        if (!text || !heard) return listenNow();
        thinkAloud("heard");
        send(text);
      };
      v.sr = r;
      try { r.start(); } catch { v.srBroken = true; v.sr = null; listenNow(); }
    }

    async function listenNow() {
      if (!v.on) return;
      if (SR && !v.srBroken) return listenLive();
      if (!v.stream) {
        try {
          v.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        } catch {
          caption.textContent = "Нет доступа к микрофону. Можно написать текстом.";
          setPhase("muted");
          return;
        }
        if (v.ctx) { const src = v.ctx.createMediaStreamSource(v.stream); v.an = v.ctx.createAnalyser(); v.an.fftSize = 1024; src.connect(v.an); }
      }
      if (v.ctx?.state === "suspended") v.ctx.resume().catch(() => {});
      setPhase("listening");
      const chunks = [];
      const rec = new MediaRecorder(v.stream);
      v.rec = rec;
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.start(250);
      let spoke = false, last = 0, floor = 0, frames = 0;
      const start = performance.now();
      const tick = () => {
        if (v.rec !== rec || v.phase !== "listening") return;
        const t = performance.now();
        const l = level();
        if (t - start < 500) { floor += l; frames++; }
        const th = Math.max(0.018, frames ? (floor / frames) * 2.5 : 0.02);
        orb.style.setProperty("--lvl", Math.min(1, l / (th * 4)).toFixed(2));
        if (l > th && t - start > 300) { spoke = true; last = t; }
        if (spoke && t - last > 1200) return finish(rec, chunks);
        if (!spoke && t - start > 20000) { rec.onstop = null; rec.stop(); return listenNow(); }
        v.raf = requestAnimationFrame(tick);
      };
      // Without an analyser (old WebView), the mic button ends the phrase.
      if (v.an) v.raf = requestAnimationFrame(tick);
      v.finish = () => finish(rec, chunks);
    }

    function stopRec() {
      if (v.sr) { const r = v.sr; v.sr = null; try { r.abort(); } catch { /* already stopped */ } }
      cancelAnimationFrame(v.raf);
      if (v.rec && v.rec.state !== "inactive") { v.rec.onstop = null; v.rec.stop(); }
      v.rec = null;
    }

    // While the models work ЮKа thinks aloud, like a director over a screenplay.
    const AL = {
      heard: ["Секундочку…", "Ой, как интересно! Сейчас подумаю…", "Мне нравится. Минутку…", "Поняла вас. Сейчас соберу…", "Как красиво! Секундочку…"],
      director: ["Уже вижу картинку… Подбираю свет и камеру.", "Продумываю, как снять это красиво…", "Придумываю первый кадр и эмоции героев…", "Собираю сцены по секундам…"],
      edit: ["Сейчас поправлю эту сцену…", "Так, переписываю этот момент…", "Хорошая мысль. Примеряю…"],
      price: ["И считаю цену…"],
      go: ["Отлично! Запускаю…", "Ура, делаем! Секунду…", "Супер. Готовлю всё к съёмке…"],
    };
    const used = new Set();
    function thinkAloud(kind) {
      if (v.rt) return;
      setPhase("thinking");
      if (v.speaking) return;
      const pool = AL[kind].filter((x) => !used.has(x));
      const line = (pool.length ? pool : AL[kind])[Math.floor(Math.random() * (pool.length || AL[kind].length))];
      used.add(line); if (used.size > 8) used.clear();
      phase.textContent = line;
      v.speaking = true;
      const done = () => { v.speaking = false; if (v.pending) { const t = v.pending; v.pending = null; say(t); } };
      if (!speak(line, done, 1.12)) setTimeout(done, 700);
    }

    function finish(rec, chunks) {
      cancelAnimationFrame(v.raf);
      thinkAloud("heard");
      caption.textContent = "";
      rec.onstop = async () => {
        v.rec = null;
        const blob = new Blob(chunks, { type: chunks[0]?.type || "audio/webm" });
        if (blob.size < 2000) return listenNow();
        await ready;
        const me = bubble("me", "голосовое…");
        if (!state.firstAt) { state.firstAt = Date.now(); state.onEvent({ kind: "_first", at: state.firstAt }); }
        steps.replaceChildren();
        const j = await call("/api/voice", { data: await b64(blob), mime: blob.type.split(";")[0], voice: true });
        me.firstChild.textContent = j.transcript ? `«${j.transcript}»` : "голосовое";
        if (j.transcript) caption.textContent = `«${j.transcript}»`;
        if (j.reply) { bubble("yuka", j.reply); say(j.reply); }
        else listenNow();
        flush();
      };
      rec.stop();
    }

    function say(text) {
      if (!v.on || v.rt) return;
      if (v.speaking) { v.pending = text; return; }
      stopRec();
      setPhase("speaking");
      // Captions appear word by word while ЮKа speaks, like subtitles.
      const words = text.split(/\s+/);
      caption.textContent = "";
      let i = 0;
      clearInterval(v.speakingTimer);
      v.speakingTimer = setInterval(() => { caption.textContent = words.slice(0, ++i).join(" "); if (i >= words.length) clearInterval(v.speakingTimer); }, 260);
      const done = () => { clearInterval(v.speakingTimer); caption.textContent = text; if (v.on && v.phase === "speaking") listenNow(); };
      if (!speak(text, done)) setTimeout(done, Math.min(12000, 600 + words.length * 300));
    }

    mic.addEventListener("click", () => {
      if (v.rt) {
        if (v.phase === "speaking") { v.rtStop?.(); setPhase("listening"); return; }
        setPhase(v.phase === "muted" ? "listening" : "muted");
        return;
      }
      if (v.phase === "speaking") { stopSpeech(); listenNow(); }
      else if (v.phase === "listening") { if (v.sr || v.an) { stopRec(); setPhase("muted"); } else v.finish?.(); }
      else if (v.phase === "muted") listenNow();
    });


    // ---------- Live voice through the Yandex voice agent (Realtime API): stream in, stream out ----------
    async function startRealtime() {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/api/realtime?c=${state.cid}`);
      ws.binaryType = "arraybuffer";
      v.rt = ws;
      let live = false, agentText = "", nextT = 0;
      const playing = new Set();
      const stopPlayback = () => { for (const s of playing) { try { s.stop(); } catch { /* done */ } } playing.clear(); nextT = 0; v.carry = null; };
      v.rtSay = (text) => ws.readyState === 1 && ws.send(JSON.stringify({ type: "say", text }));
      v.rtStop = stopPlayback;

      ws.onmessage = (m) => {
        if (m.data instanceof ArrayBuffer) {
          // ЮKа's voice: PCM16 mono, scheduled back to back.
          // Chunks may split a 16-bit sample in half: keep the odd byte for the next chunk.
          let bytes = new Uint8Array(m.data);
          if (v.carry) { const j = new Uint8Array(v.carry.length + bytes.length); j.set(v.carry); j.set(bytes, v.carry.length); bytes = j; v.carry = null; }
          if (bytes.length % 2) { v.carry = bytes.slice(-1); bytes = bytes.slice(0, -1); }
          const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
          if (!pcm.length || !v.ctx) return;
          const buf = v.ctx.createBuffer(1, pcm.length, v.rate || 44100);
          const ch = buf.getChannelData(0);
          for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
          const src = v.ctx.createBufferSource();
          src.buffer = buf; src.connect(v.ctx.destination);
          nextT = Math.max(nextT, v.ctx.currentTime + 0.03);
          src.start(nextT); nextT += buf.duration;
          playing.add(src); src.onended = () => { playing.delete(src); if (!playing.size && v.phase === "speaking") setPhase("listening"); };
          if (v.phase !== "speaking") setPhase("speaking");
          return;
        }
        let e; try { e = JSON.parse(m.data); } catch { return; }
        if (e.type === "ready") {
          live = true; v.rate = e.rate || 44100;
          setPhase("listening");
          startMic();
          if (ui.msgs.querySelectorAll(".b.me").length === 0) v.rtSay("[система: клиент открыл голосовой режим. Скажи дословно, слово в слово, и больше ничего: «Здравствуйте, я ЮKа, ИИ-помощница Рилки. Давайте воплотим вашу идею в жизнь! Расскажите, какое видео хотите: кто в кадре и что происходит.»]");
        } else if (e.type === "speech_started") { stopPlayback(); setPhase("listening"); caption.textContent = ""; }
        else if (e.type === "speech_stopped") { setPhase("thinking"); phase.textContent = "Думаю…"; }
        else if (e.type === "user_text") { caption.textContent = `«${e.text}»`; bubble("me", e.text); if (!state.firstAt) { state.firstAt = Date.now(); state.onEvent({ kind: "_first", at: state.firstAt }); } }
        else if (e.type === "agent_delta") { agentText += e.delta; caption.textContent = agentText; }
        else if (e.type === "agent_done") { bubble("yuka", e.text); agentText = ""; flush(); }
        else if (e.type === "tool") { setPhase("thinking"); phase.textContent = e.name === "draft_video_spec" ? "Режиссёр пишет сценарий…" : e.name === "edit_screenplay" ? "Переписываю сцену…" : "Работаю…"; }
        else if (e.type === "ignored") { stopPlayback(); agentText = ""; setPhase("listening"); }
        else if (e.type === "error") { caption.textContent = e.message || "Голосовой агент недоступен"; }
      };
      ws.onclose = () => {
        stopMic(); stopPlayback();
        if (v.rt === ws) v.rt = null;
        // Not connected at all → the classic voice loop (record → recognize → answer).
        if (v.on && !live) listenNow();
      };
    }

    // Microphone → PCM16 at 44.1 kHz → server. While ЮKа speaks only loud speech passes (barge-in), so she does not hear herself.
    function startMic() {
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((stream) => {
        if (!v.on || !v.rt) { stream.getTracks().forEach((t) => t.stop()); return; }
        v.stream = stream;
        if (v.ctx.state === "suspended") v.ctx.resume().catch(() => {});
        const src = v.ctx.createMediaStreamSource(stream);
        const proc = v.ctx.createScriptProcessor(4096, 1, 1);
        const ratio = v.ctx.sampleRate / (v.rate || 44100);
        proc.onaudioprocess = (ev) => {
          const ws = v.rt;
          if (!ws || ws.readyState !== 1 || v.phase === "muted") return;
          const inp = ev.inputBuffer.getChannelData(0);
          let sum = 0; for (let i = 0; i < inp.length; i++) sum += inp[i] * inp[i];
          const rms = Math.sqrt(sum / inp.length);
          orb.style.setProperty("--lvl", Math.min(1, rms * 8).toFixed(2));
          if (v.phase === "speaking") v.spokeAt = performance.now();
          const tail = performance.now() - (v.spokeAt || 0) < 700;
          const gate = (v.phase === "speaking" || tail) && rms < 0.1;
          const n = Math.floor(inp.length / ratio);
          const out16 = new Int16Array(n);
          if (!gate) for (let i = 0; i < n; i++) { const x = inp[Math.min(inp.length - 1, Math.round(i * ratio))]; out16[i] = Math.max(-1, Math.min(1, x)) * 0x7fff; }
          ws.send(out16.buffer);
        };
        src.connect(proc); proc.connect(v.ctx.destination);
        v.proc = proc; v.srcNode = src;
      }).catch(() => { caption.textContent = "Нет доступа к микрофону. Можно написать текстом."; setPhase("muted"); });
    }
    function stopMic() {
      try { v.proc?.disconnect(); v.srcNode?.disconnect(); } catch { /* gone */ }
      v.proc = null; v.srcNode = null;
    }

    v.say = say;
    v.think = () => thinkAloud("go");
    v.event = (e) => {
      if (e.kind === "step" && e.status === "running" && v.phase === "thinking") {
        const t = e.data?.tool;
        if (t === "draft_video_spec") thinkAloud("director");
        else if (t === "edit_screenplay") thinkAloud("edit");
        else if (t === "quote_video") thinkAloud("price");
      }
      if (e.kind === "step") {
        const key = `${e.data?.tool}:${e.text}`;
        let li = v.steps.get(key);
        if (!li) { li = h("li", {}, h("span", { class: "mk" }), h("span", {}, e.text)); v.steps.set(key, li); steps.append(li); }
        li.className = e.status === "running" ? "run" : e.status === "fail" ? "fail" : "ok";
        li.firstChild.textContent = e.status === "running" ? "●" : e.status === "fail" ? "✕" : "✓";
        while (steps.children.length > 4) steps.firstChild.remove();
      }
      if (e.kind === "order" && e.data?.url && /Ссылка на оплату|Напоминание/.test(e.text)) {
        cardBox.replaceChildren(h("a", { class: "btn blue", href: e.data.url, target: "_blank", rel: "noopener", onclick: (ev) => { const tg = window.Telegram?.WebApp; if (tg?.openLink) { ev.preventDefault(); tg.openLink(e.data.url); } } }, `Оплатить ${rub(e.data.amount_rub)}`, h("span", { html: ICON.out, style: "display:grid" })));
      }
      if (e.kind === "order" && e.text === "Оплата прошла") cardBox.replaceChildren(h("p", { class: "paid" }, "Оплата прошла — ролик уже снимается"));
    };
    v.card = (d) => {
      if (state.mailNode?.isConnected && !state.mailNode.classList.contains("used")) return v.mail();
      v.root.classList.add("has-card"); setPhase(v.phase);
      cardBox.replaceChildren(h("div", { class: "vcard-in" },
        h("div", { class: "top" }, h("b", {}, d.title), h("span", { class: "tc" }, `0:${String(d.duration_s).padStart(2, "0")} · ${d.quality === "hd" ? "HD" : "обычное"}`)),
        h("div", { class: "row" },
          d.beats?.length ? h("button", { type: "button", class: "btn ghost-dark", onclick: () => openScenario(state.card) }, h("span", { html: ICON.doc, style: "display:grid;width:18px;height:18px" }), "Сценарий") : null,
          h("button", { type: "button", class: "btn blue agree", onclick: (ev) => agree(d, ev.currentTarget) }, `Делаем за ${rub(d.total_rub)}`)),
        state.agreed ? slotsView(d.heroes || []) : null));
    };
    v.mail = () => {
      v.root.classList.add("has-card");
      cardBox.replaceChildren(mailForm(() => { if (state.mailNode) state.mailNode.classList.add("used"); }, true));
      setPhase(v.phase);
    };
    v.mailDone = () => { if (cardBox.querySelector(".mailform")) cardBox.replaceChildren(); };
    v.slots = () => {
      v.root.classList.add("has-card");
      cardBox.replaceChildren(h("div", { class: "vcard-in" }, h("b", {}, "Фото героев"), slotsView(state.heroes || ["Вы"])));
      setPhase(v.phase);
    };
    v.building = (on, label) => {
      if (on) {
        v.root.classList.add("has-card");
        cardBox.replaceChildren(h("div", { class: "building dark" },
          h("div", { class: "top" }, h("span", { class: "spin" }), h("b", {}, label || "ЮKа собирает ролик…")),
          h("div", { class: "bars" }, h("i"), h("i"), h("i"))));
        setPhase("thinking"); phase.textContent = label || "Собираю ролик…";
      } else if (cardBox.querySelector(".building")) cardBox.replaceChildren();
    };
    v.compact = (on) => { v.compactOn = on; v.root.classList.toggle("compact", on); setPhase(v.phase); };

    function closeVoice() {
      v.on = false;
      try { v.rt?.close(); } catch { /* closed */ }
      stopMic();
      stopRec();
      stopSpeech();
      clearInterval(v.timer); clearInterval(v.speakingTimer);
      v.stream?.getTracks().forEach((t) => t.stop());
      out.ctx = null;
      v.ctx?.close().catch(() => {});
      if (state.sheet && state.sheet.parentNode === v.root) { ui.chat.append(state.sheet); }
      v.root.remove();
      state.voice = null;
    }
    v.close = closeVoice;

    setPhase("idle");
    if (state.card) v.card(state.card);
    // First words: ЮKа greets in a fresh session, otherwise just listens.
    ready.then(async () => {
      if (!v.on) return;
      if (await realtimeAvailable()) return startRealtime();
      if (ui.msgs.querySelectorAll(".b.me").length === 0) say("Здравствуйте, я ЮKа, ИИ-помощница Рилки. Давайте воплотим вашу идею в жизнь! Расскажите, какое видео хотите: кто в кадре и что происходит."); else listenNow();
    });
    return v;
  }

  return { send, openVoice, reset: () => { localStorage.removeItem("yuka.c"); location.reload(); } };
}

// ---------- ЮKа's voice: Yandex SpeechKit through our server, the phone's voice as a fallback ----------
const out = { cid: null, server: false, realtime: false, ctx: null, src: null };
const health = fetch("/api/health").then((r) => r.json()).then((j) => { out.server = Boolean(j.tts); out.realtime = Boolean(j.realtime); }).catch(() => {});
async function realtimeAvailable() { await health; return out.realtime && new URLSearchParams(location.search).get("voice") !== "classic"; }

let ruVoice = null;
function pickVoice() {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  const ru = vs.filter((v) => /^ru/i.test(v.lang));
  // Best first: enhanced / neural voices (iOS «Milena (Enhanced)», Google, Microsoft Natural), then any female Russian voice.
  const score = (v) => (/enhanced|premium|улучш|natural|neural|online|google/i.test(v.name) ? 4 : 0) + (/milena|милена|alena|алёна|dariya|svetlana|katya|female|жен/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
  ruVoice = ru.sort((a, b) => score(b) - score(a))[0] || null;
}
if (window.speechSynthesis) { pickVoice(); window.speechSynthesis.onvoiceschanged = pickVoice; }
function unlockSpeech() {
  try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; window.speechSynthesis?.speak(u); } catch { /* no TTS */ }
}
function stopSpeech() {
  if (out.src) { const s = out.src; out.src = null; try { s.stop(); } catch { /* already stopped */ } }
  try { window.speechSynthesis?.cancel(); } catch { /* no TTS */ }
}
/** Asks the server to synthesize frequent phrases in advance, so they play instantly later. */
function warmUp(lines) {
  if (!out.server || !out.cid) return;
  for (const text of lines) fetch("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: out.cid, text }) }).catch(() => {});
}
/** Speaks Russian text; returns false only when no voice at all is available. */
function speak(text, onend, rate = 1.05) {
  if (out.server && out.ctx && out.cid) {
    speakServer(text, onend).catch(() => { if (!speakSystem(text, onend, rate)) onend(); });
    return true;
  }
  return speakSystem(text, onend, rate);
}
async function speakServer(text, onend) {
  stopSpeech();
  const res = await fetch("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: out.cid, text }) });
  if (!res.ok) throw new Error("tts");
  if (out.ctx.state === "suspended") await out.ctx.resume().catch(() => {});
  const buf = await out.ctx.decodeAudioData(await res.arrayBuffer());
  const src = out.ctx.createBufferSource();
  src.buffer = buf;
  src.connect(out.ctx.destination);
  out.src = src;
  let ended = false;
  src.onended = () => { if (!ended) { ended = true; if (out.src === src) out.src = null; onend(); } };
  src.start();
}
function speakSystem(text, onend, rate) {
  const ss = window.speechSynthesis;
  if (!ss || typeof SpeechSynthesisUtterance === "undefined") return false;
  ss.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[«»"*_#]/g, "").replace(/₽/g, " рублей"));
  u.lang = "ru-RU";
  if (ruVoice) u.voice = ruVoice;
  u.rate = rate;
  u.pitch = 1.08;
  let ended = false;
  const end = () => { if (!ended) { ended = true; onend(); } };
  u.onend = end; u.onerror = end;
  // Some WebViews never fire onend: a safety timer.
  setTimeout(end, 1500 + text.length * 90);
  ss.speak(u);
  return true;
}

async function b64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

async function downscale(file, max) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.88));
}

/** Machine panel for the demo page: renders the same feed as a mono log. */
export function mountMachine(root) {
  const feed = root.querySelector(".feed");
  const running = new Map();
  const counters = { mcp: 0 };
  const tools = new Set();
  const item = (cls, mk, text, ms, tool) => {
    feed.querySelector(".idle")?.remove();
    const li = h("li", { class: cls }, h("span", { class: "mk" }, mk), h("span", { class: "tx" }, text, tool ? h("span", {}, " · ", h("span", { class: "tool" }, tool)) : null), ms ? h("span", { class: "ms" }, secs(ms)) : null);
    feed.append(li); feed.scrollTop = feed.scrollHeight;
    return li;
  };
  return {
    counters, tools,
    busy: (on) => root.classList.toggle("busy", on),
    event(e) {
      const d = e.data || {};
      if (e.kind === "step") {
        const key = `${d.tool}:${e.text}`;
        if (e.status === "running") { running.set(d.tool, item("running", "●", e.text, null, d.tool)); return; }
        running.get(d.tool)?.remove(); running.delete(d.tool);
        item(e.status === "fail" ? "fail" : "", e.status === "fail" ? "✕" : "✓", e.text, e.ms, d.tool && d.tool !== "transcribe" ? d.tool : null);
        return key;
      }
      if (e.kind === "mcp") {
        counters.mcp++; if (d.tool) tools.add(d.tool);
        running.get(d.tool)?.remove(); running.delete(d.tool);
        item(e.status === "fail" ? "fail" : "money", e.status === "fail" ? "✕" : "✓", e.text, e.ms, d.tool);
        return;
      }
      if (e.kind === "decision") return void item("", "→", e.text, null, d.tool);
      if (e.kind === "security") return void item("security", "!", e.text);
      if (e.kind === "order") {
        if (d.tool) { counters.mcp++; tools.add(d.tool); }
        item(e.status === "fail" ? "fail" : "money", e.status === "fail" ? "✕" : "✓", e.text, null, d.tool);
      }
    },
  };
}

/** iPhone shows a black box until play unless the URL asks for a moment: «#t=0.1» makes Safari draw the first frame. */
function firstFrame(url) {
  return url && !url.includes("#") ? `${url}#t=0.1` : url;
}
