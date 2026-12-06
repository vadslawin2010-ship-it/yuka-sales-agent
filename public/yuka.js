import { yukaSVG } from "/yuka-avatar.js";

const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v5"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.5l-8.5 8.5a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.4-8.4"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>',
  out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#0070F0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2z"/><path d="M9 7h6M9 11h6"/></svg>',
};
const STATUS = { idle: "на связи", listening: "слушает…", thinking: "думает…", working: "работает с ЮKassa…", happy: "оплата прошла", calling_human: "зовёт человека", calm: "на связи" };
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
  const state = { cid: opts.initData ? null : localStorage.getItem("yuka.c") || null, es: null, avatar: "idle", busyReq: 0, lastChips: null, progress: null, pay: new Map(), onEvent: opts.onEvent || (() => {}), firstAt: null };

  ui.avatar = h("span", { class: "av" });
  ui.status = h("span", {}, STATUS.idle);
  ui.head = h("div", { class: "chat-head" },
    opts.back ? h("a", { href: opts.back, "aria-label": "Назад", class: "icon-btn", style: "width:36px;height:36px;background:none;color:#0a2540", html: ICON.back }) : null,
    ui.avatar,
    h("div", { class: "who" }, h("b", {}, "ЮKа"), ui.status),
    h("button", { class: "human", type: "button", onclick: () => send("Позовите, пожалуйста, человека") }, "Позвать человека"),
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
    state.lastChips = add(h("div", { class: "chips" }, options.map((o) => h("button", { type: "button", class: "chip", onclick: () => send(o) }, o))));
  }

  function card(d) {
    const lines = (d.lines || []).flatMap((l) => [h("dt", {}, l.label), h("dd", {}, rub(l.rub))]);
    const meta = d.type === "spec" ? `0:${String(d.duration_s).padStart(2, "0")} · 9:16 · ${d.quality === "hd" ? "HD" : "обычное"}` : `0:${String(d.duration_s).padStart(2, "0")} · готовый тренд`;
    add(h("article", { class: "card" },
      h("div", { class: "top" }, h("div", { class: "poster" }),
        h("div", { style: "display:flex;flex-direction:column;gap:6px" }, h("h3", {}, d.title), h("span", { class: "tc" }, meta), h("span", { class: "sub" }, d.scene || ""))),
      d.heroes?.length ? h("ol", { class: "heroes", "aria-label": "Герои и фото" }, d.heroes.map((name, i) => h("li", {}, h("span", { class: "n" }, String(i + 1)), h("span", {}, name), h("span", { class: "tc" }, "фото")))) : null,
      h("dl", {}, lines, h("dt", { class: "total" }, "Итого"), h("dd", { class: "total" }, rub(d.total_rub))),
      d.cheaper ? h("div", { class: "cheaper" }, h("span", {}, `${d.cheaper.change} — `, h("b", {}, rub(d.cheaper.total))), h("button", { type: "button", class: "btn sm", onclick: () => send(`Давайте дешевле: ${d.cheaper.change}`) }, "Выбрать")) : null,
      d.prompt ? h("details", {}, h("summary", {}, "Сценарий, который ЮKа написала для нейросети"), h("p", {}, d.prompt)) : null,
      h("button", { type: "button", class: "btn dark", onclick: () => send(`Делаем за ${rub(d.total_rub)}`) }, `Делаем за ${rub(d.total_rub)}`),
      h("span", { class: "trace", style: "justify-content:center" }, "цена по формуле Рилки · не нейросеть"),
    ));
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
    const node = add(h("article", { class: "progress" }, h("div", { class: "hero" }, av, h("div", {}, h("b", {}, "Оплата прошла!"), h("div", { class: "sub", style: "font-size:14px;color:rgba(10,37,64,.7)" }, "Ролик уже снимается."))), h("div", { class: "track" }, bar), h("ol", { class: "steps" }, steps)));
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
      const v = h("video", { src: d.video_url, controls: true, playsinline: true, preload: "metadata" });
      add(h("div", { class: "video" }, v));
      chips(["Всё отлично", "Переделать", "Вернуть деньги"]);
    } else if (e.text === "Оплата не прошла") bubble("yuka", "Оплата не прошла. Сделать новую ссылку?");
  }

  // Visual events that arrive while Yuka is still answering are shown after her reply.
  const pending = [];
  const flush = () => { while (pending.length) render(pending.shift()); };
  function onFeed(e) {
    if (e.kind === "avatar") return setAvatar(e.data?.state || "idle");
    if (state.busyReq > 0 && (e.kind === "choices" || e.kind === "card" || (e.kind === "order" && /Ссылка на оплату/.test(e.text)))) { pending.push(e); return; }
    render(e);
  }
  function render(e) {
    if (e.kind === "choices") return chips(e.data?.options || []);
    if (e.kind === "card") return card(e.data || {});
    if (e.kind === "order") onOrder(e);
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
    if (state.lastChips) state.lastChips.classList.add("used");
    if (!state.firstAt) { state.firstAt = Date.now(); state.onEvent({ kind: "_first", at: state.firstAt }); }
    bubble("me", text);
    const t0 = performance.now();
    const j = await call("/api/chat", { text });
    if (j.reply) bubble("yuka", j.reply, `ответ за ${secs(performance.now() - t0)}`);
    flush();
  }

  async function sendPhoto(file) {
    const blob = await downscale(file, 1600);
    const url = URL.createObjectURL(blob);
    const node = add(h("figure", { class: "media", style: "margin:0" }, h("img", { src: url, alt: "Ваше фото" }), h("span", { class: "scan" }), h("figcaption", { class: "cap" }, "проверяю…")));
    if (!state.firstAt) { state.firstAt = Date.now(); state.onEvent({ kind: "_first", at: state.firstAt }); }
    const j = await call("/api/photo", { data: await b64(blob), mime: "image/jpeg" });
    node.querySelector(".scan")?.remove();
    node.classList.add(j.ok ? "ok" : "bad");
    node.querySelector(".cap").textContent = j.ok ? "✓ подходит" : j.problem || "не подходит";
    if (j.reply) bubble("yuka", j.reply);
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
    const r = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: state.cid, initData: opts.initData || null }) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (!r) return bubble("yuka", "Сервер недоступен. Обновите страницу чуть позже.");
    state.cid = r.conversationId; if (!opts.initData) localStorage.setItem("yuka.c", state.cid);
    listen();
    bubble("yuka", r.greeting);
    chips(["Хочу ролик по своей идее", "Покажите тренды", "Сколько стоит?"]);
  })();

  return { send, reset: () => { localStorage.removeItem("yuka.c"); location.reload(); } };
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
