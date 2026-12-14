/* Detecta Rede — frontend fase 1 */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const P = s => (typeof s === "string" && !/[TZ]/.test(s)) ? new Date(s.replace(" ", "T") + "Z") : new Date(s);
const dt = s => s ? P(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const d = s => s ? new Date(s.length === 10 ? s + "T12:00" : s).toLocaleDateString("pt-BR") : "—";
/* máscara de telefone/WhatsApp: (19) 99999-9999 — em todo campo com data-phone */
const maskPhone = v => { let d = String(v || "").replace(/\D/g, ""); if (d.length > 11 && d.startsWith("55")) d = d.slice(2); d = d.slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : ""; if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`; return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`; };
document.addEventListener("input", e => { const el = e.target; if (!el.matches?.("input[data-phone]")) return; const m = maskPhone(el.value); if (m !== el.value) { el.value = m; el.setSelectionRange?.(m.length, m.length); } });
document.addEventListener("blur", e => { const el = e.target; if (!el.matches?.("input[data-phone]") || !el.value) return; const n = el.value.replace(/\D/g, "").length; el.classList.toggle("bad-in", n !== 10 && n !== 11); el.title = n === 10 || n === 11 ? "" : "Use DDD + número, ex.: (19) 99999-9999"; }, true);
const toast = m => { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._x); t._x = setTimeout(() => t.classList.remove("show"), 2500); };
async function api(path, opts = {}) {
  const r = await fetch("/api" + path, { headers: { "Content-Type": "application/json" }, credentials: "same-origin", ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "/auth/login") { state.me = null; render(); throw new Error(j.error || "Sessão expirada"); }
  if (!r.ok) { toast(j.error || "Erro"); throw new Error(j.error || "Erro"); }
  return j;
}
const state = { me: null, view: "dash", data: {}, sel: null };
const pill = st => { const m = { aberto: "warn", aberta: "warn", andamento: "info", aguardando: "n", resolvido: "ok", concluida: "ok", ativa: "ok", implantacao: "info", inativa: "n", alta: "bad", media: "warn", baixa: "n" };
  const lbl = { concluida: "concluída", implantacao: "implantação", media: "média" }; return `<span class="pill ${m[st] || "n"}">${lbl[st] || st}</span>`; };
const can = (mod, a = 0) => !!state.me?.perms?.[mod]?.[a];
const isNet = () => state.me?.scope === "network";

const SV = (p, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const I = {
  dash: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  units: '<svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/></svg>',
  tk: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>',
  com: '<svg viewBox="0 0 24 24"><path d="M3 11l18-8-8 18-2-8-8-2z"/></svg>',
  task: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></svg>',
  sec: '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>',
  soon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
  chk: '<svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>',
  uni: '<svg viewBox="0 0 24 24"><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
  aval: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v2h6V3"/><path d="M9 12l2 2 4-4"/></svg>',
  gest: '<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0z"/><path d="M17 5h3v2a3 3 0 01-3 3M7 5H4v2a3 3 0 003 3"/></svg>',
  kb: '<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 016.5 17H20V3H6.5A2.5 2.5 0 004 5.5z"/><path d="M4 19.5A2.5 2.5 0 006.5 22H20v-5"/></svg>',
  ia: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.4A8 8 0 1121 12z"/><path d="M9 11h.01M12 11h.01M15 11h.01"/></svg>',
  out: '<svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
};
/* ícones pequenos usados dentro dos botões e textos (sem emoji) */
const IC = {
  menu: SV('<path d="M3 6h18M3 12h18M3 18h18"/>'), clip: SV('<path d="M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7"/>'),
  file: SV('<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6"/>'), cam: SV('<path d="M3 8a2 2 0 012-2h2l2-2h6l2 2h2a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><circle cx="12" cy="13" r="3.5"/>'),
  check: SV('<path d="M20 6L9 17l-5-5"/>'), x: SV('<path d="M18 6L6 18M6 6l12 12"/>'), up: SV('<path d="M12 19V5M5 12l7-7 7 7"/>'), down: SV('<path d="M12 5v14M19 12l-7 7-7-7"/>'),
  plus: SV('<path d="M12 5v14M5 12h14"/>'), link: SV('<path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7"/>'),
  wa: SV('<path d="M3 21l1.6-4.7A9 9 0 1112 21a9 9 0 01-4.4-1.1z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-1.9-1-1 .8a4 4 0 01-2.2-2.2l.8-1-1-1.9z"/>'),
  alert: SV('<path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0zM12 9v4M12 17h.01"/>'), clock: SV('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  upl: SV('<path d="M12 16V4M6 10l6-6 6 6M4 20h16"/>'), dl: SV('<path d="M12 4v12M6 10l6 6 6-6M4 20h16"/>'), expand: SV('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  folder: SV('<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>'), video: SV('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>'),
  text: SV('<path d="M4 6h16M4 12h16M4 18h10"/>'), ext: SV('<path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5"/>'),
  copy: SV('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1"/>'), pin: SV('<path d="M12 21s-7-6.1-7-11a7 7 0 0114 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
  star: SV('<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>'), eye: SV('<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>'),
  party: SV('<path d="M4 20l5-14 9 9z"/><path d="M14 4l1 2M19 9l2-1M17 3l-1 3"/>'),
};
const NAV = [
  { g: "Visão geral", items: [["dash", "Painel", I.dash, "dash"], ["units", "Unidades", I.units, "units"]] },
  { g: "Gestão da rede", items: [["aval", "Avaliações", I.aval, "aval"], ["gest", "Nota mensal", I.gest, "dash"], ["chk", "Checklist", I.chk, "checklist"], ["task", "Tarefas", I.task, "tasks"]] },
  { g: "Atendimento", items: [["tk", "Chamados (SAF)", I.tk, "tickets"], ["com", "Comunicados", I.com, "comms"]] },
  { g: "Conhecimento", items: [["uni", "Universidade", I.uni, "university"], ["kb", "Central de Conhecimento", I.kb, "soon"], ["ia", "Assistente IA", I.ia, "soon"]] },
  { g: "Configuração", items: [["sec", "Usuários e segurança", I.sec, "users"]] },
];
const NAV_SOON = [];
const titles = Object.fromEntries(NAV.flatMap(g => g.items.map(([k, n]) => [k, n])));

/* ---------- Shell ---------- */
function render() {
  const root = $("#root");
  if (!state.me) { root.innerHTML = loginView(); bindLogin(); return; }
  if (state.taskLink) { const id = state.taskLink; state.taskLink = null; state.taskOpen = id; if (state.view !== "task") { go("task"); return; } }
  if (state.libLink) { const id = state.libLink; state.libLink = null; api(`/lib/${id}/info`).then(it => { state.uniTab = "lib"; state.libFolder = it.type === "folder" ? it.id : it.parent_id || null; state.libAutoOpen = it.type === "file" ? it.id : null; go("uni"); }).catch(() => toast("Esse material não está mais disponível.")); }
  root.innerHTML = `<div class="app">
    <aside class="sb" id="sb"><div class="logo"><div class="mark">D</div><div><b>Detecta Rede</b><small>Gestão da rede de franquias</small></div></div><div class="brand"><img src="/logo-detecta.png" alt="Detecta — Manejo e Controle Integrado de Pragas Urbanas"></div>
      ${NAV.map(g => { const items = g.items.filter(([k, , , mod]) => mod === "dash" || mod === "aval" || (mod === "soon" && isNet()) || can(mod)); return items.length ? `<div class="grp"><span>${g.g}</span>${items.map(([k, n, ic]) => `<button class="nav ${k === state.view ? "on" : ""}" data-k="${k}">${ic}<span>${k === "units" && !isNet() ? "Minha unidade" : n}</span>${state.counts?.[k] ? `<span class="cnt">${state.counts[k]}</span>` : ""}${NAV_SOON.includes(k) ? '<span class="soon">em breve</span>' : ""}</button>`).join("")}</div>` : ""; }).join("")}
      <div class="grp" style="margin-top:auto"><button class="nav" id="logout">${I.out}<span>Sair</span></button></div></aside>
    <div class="overlay" id="ov"></div>
    <div class="main"><header class="top"><button class="burger" id="burger" aria-label="Menu">${IC.menu}</button>
      <div class="crumb">${esc(state.me.role_name)}${state.me.unit_name ? " · " + esc(state.me.unit_name) : ""}<b>${titles[state.view]}</b></div>
      <div style="margin-left:auto"></div>
      <button class="avatar" id="meBtn" title="Minha conta" style="border:0;cursor:pointer">${esc(state.me.name.split(" ").map(x => x[0]).slice(0, 2).join("").toUpperCase())}</button></header>
    <main class="content" id="view"><div class="empty">Carregando…</div></main></div></div>`;
  $("#sb").addEventListener("click", e => { const b = e.target.closest(".nav"); if (!b) return; if (b.id === "logout") return logout(); state.avalSel = null; state.avalItem = null; go(b.dataset.k); });
  $("#burger").onclick = () => { $("#sb").classList.add("open"); $("#ov").classList.add("open"); };
  $("#ov").onclick = closeSb; $("#meBtn").onclick = accountModal;
  loadView();
}
const closeSb = () => { $("#sb")?.classList.remove("open"); $("#ov")?.classList.remove("open"); };
function go(k, keepFilter) { if (!keepFilter) state.tkFilter = null; state.view = k; state.sel = null; closeSb(); render(); }
async function logout() { await api("/auth/logout", { method: "POST" }); state.me = null; render(); }
async function loadView() { try { await views[state.view](); } catch (e) { $("#view").innerHTML = `<div class="empty">${esc(e.message)}</div>`; } resizableTables($("#view"), state.view); }

/* ---------- Colunas redimensionáveis (arraste a borda do cabeçalho; duplo clique = automático; largura salva no navegador) ---------- */
function resizableTables(root, key) {
  // arrastar a divisória troca largura entre a coluna e a vizinha: a tabela nunca passa da tela
  root.querySelectorAll("table").forEach((tbl, ti) => {
    const ths = [...tbl.querySelectorAll("tr:first-child th")]; if (ths.length < 2 || tbl.dataset.rz) return; tbl.dataset.rz = "1";
    const sk = `rz3:${key}:${ti}:${ths.length}`; let saved = null; try { saved = JSON.parse(localStorage.getItem(sk) || "null"); } catch {}
    let cols = [...tbl.querySelectorAll("colgroup col")]; cols.forEach(c => c.dataset.w = c.style.width); if (tbl.classList.contains("fit")) tbl.dataset.fixed = "1";
    if (cols.length !== ths.length) { tbl.querySelector("colgroup")?.remove(); const cg = document.createElement("colgroup"); ths.forEach(() => cg.appendChild(document.createElement("col"))); tbl.prepend(cg); cols = [...cg.children]; }
    const setPct = arr => arr.forEach((p, i) => { cols[i].style.width = p + "%"; });
    if (Array.isArray(saved) && saved.length === ths.length) { setPct(saved); tbl.classList.add("fit"); }
    const save = () => { const t = tbl.getBoundingClientRect().width; const arr = ths.map(th => Math.round(th.getBoundingClientRect().width / t * 1000) / 10); try { localStorage.setItem(sk, JSON.stringify(arr)); } catch {} };
    ths.forEach((th, i) => {
      if (i === ths.length - 1) return; th.classList.add("rzh");
      const h = document.createElement("span"); h.className = "rz"; h.title = "Arraste para ajustar a largura (duplo clique volta ao padrão)"; th.appendChild(h);
      h.addEventListener("dblclick", e => { e.stopPropagation(); cols.forEach((c, k) => c.style.width = c.dataset.w || ""); if (!tbl.dataset.fixed) tbl.classList.remove("fit"); try { localStorage.removeItem(sk); } catch {} });
      h.addEventListener("mousedown", e => {
        e.preventDefault(); e.stopPropagation(); document.body.classList.add("rz-on");
        const t = tbl.getBoundingClientRect().width, w = ths.map(x => x.getBoundingClientRect().width), x0 = e.clientX;
        setPct(w.map(v => v / t * 100)); tbl.classList.add("fit");
        const mv = ev => { const dx = Math.max(56 - w[i], Math.min(w[i + 1] - 56, ev.clientX - x0)); cols[i].style.width = (w[i] + dx) / t * 100 + "%"; cols[i + 1].style.width = (w[i + 1] - dx) / t * 100 + "%"; };
        const up = () => { document.removeEventListener("mousemove", mv); document.removeEventListener("mouseup", up); document.body.classList.remove("rz-on"); save(); };
        document.addEventListener("mousemove", mv); document.addEventListener("mouseup", up);
      });
    });
  });
}
const hd = (t, p, acts = "") => `<div class="hd"><div><h2>${t}</h2>${p ? `<p>${p}</p>` : ""}</div><div class="act">${acts}</div></div>`;

/* ---------- Login ---------- */
const authHead = `<div class="logo"><div class="mark">D</div><div><b>Detecta Rede</b><small>Gestão da rede de franquias</small></div></div><div class="brand" style="padding:0 0 14px"><img src="/logo-detecta.png" alt="Detecta — Manejo e Controle Integrado de Pragas Urbanas"></div>`;
function loginView() {
  const m = state.authMode || "login";
  if (m === "forgot") return `<div class="login"><form class="box" id="forgotForm">${authHead}
    <h3 style="font-size:16px;margin-bottom:6px">Esqueci minha senha</h3><p class="small muted" style="margin-bottom:12px">Informe o e-mail do seu acesso. Enviaremos um link para criar uma nova senha.</p>
    <div class="fg"><div><label class="f" for="femail">E-mail</label><input class="in" id="femail" type="email" autocomplete="username" required value="${esc(state.lastEmail || "")}"></div>
    <div class="captcha" data-cap></div><button class="btn p" style="justify-content:center">Enviar link</button></div><div id="loginErr"></div>
    <p style="text-align:center;margin-top:14px"><button type="button" class="linkbtn" id="toLogin">← Voltar para o login</button></p></form></div>`;
  if (m === "reset") return `<div class="login"><form class="box" id="resetForm">${authHead}
    <h3 style="font-size:16px;margin-bottom:6px">Criar nova senha</h3><p class="small muted" style="margin-bottom:12px">Mínimo de 8 caracteres. Evite datas e o nome da empresa.</p>
    <div class="fg"><div><label class="f" for="np1">Nova senha</label><input class="in" id="np1" type="password" autocomplete="new-password" minlength="8" required></div>
    <div><label class="f" for="np2">Repita a nova senha</label><input class="in" id="np2" type="password" autocomplete="new-password" minlength="8" required></div>
    <button class="btn p" style="justify-content:center">Salvar nova senha</button></div><div id="loginErr"></div>
    <p style="text-align:center;margin-top:14px"><button type="button" class="linkbtn" id="toLogin">Cancelar</button></p></form></div>`;
  if (m === "code") return `<div class="login"><form class="box" id="codeForm">${authHead}
    <h3 style="font-size:16px;margin-bottom:6px">Confirmação em 2 etapas</h3><p class="small muted" style="margin-bottom:12px">Enviamos um código de 6 números para <b>${esc(state.code?.email || "")}</b>. Veja também a caixa de spam.</p>
    <div class="fg"><div><label class="f" for="code">Código</label><input class="in" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]*" required style="font-size:22px;letter-spacing:6px;text-align:center"></div>
    <label class="small"><input type="checkbox" id="remember" checked> Lembrar este computador por 30 dias</label>
    <button class="btn p" style="justify-content:center">Confirmar e entrar</button></div><div id="loginErr"></div>
    <p style="text-align:center;margin-top:14px"><button type="button" class="linkbtn" id="resend">Reenviar código</button> · <button type="button" class="linkbtn" id="toLogin">Voltar</button></p></form></div>`;
  return `<div class="login"><form class="box" id="loginForm">${authHead}
    <div class="fg"><div><label class="f" for="email">E-mail</label><input class="in" id="email" type="email" autocomplete="username" required value="${esc(state.lastEmail || "")}"></div>
    <div><label class="f" for="password">Senha</label><input class="in" id="password" type="password" autocomplete="current-password" required></div>
    <div class="captcha" data-cap></div><button class="btn p" style="justify-content:center">Entrar</button></div><div id="loginErr">${state.authMsg ? `<div class="okmsg">${esc(state.authMsg)}</div>` : ""}</div>
    <p style="text-align:center;margin-top:14px"><button type="button" class="linkbtn" id="toForgot">Esqueci minha senha</button></p></form></div>`;
}
/* "Não sou um robô" — Cloudflare Turnstile (só aparece se a franqueadora configurou as chaves) */
let capCfg; const capTok = () => document.querySelector("[data-cap] [name='cf-turnstile-response']")?.value || "";
async function mountCaptcha() {
  const box = document.querySelector("[data-cap]"); if (!box) return;
  if (capCfg === undefined) capCfg = await fetch("/api/auth/config").then(r => r.json()).catch(() => ({}));
  if (capCfg?.pow) return powWidget(box);
  if (!capCfg?.turnstile) return;
  const draw = () => { box.innerHTML = ""; window.turnstile.render(box, { sitekey: capCfg.turnstile, language: "pt-br", theme: "light" }); };
  if (window.turnstile) return draw();
  if (!document.getElementById("cfts")) { const s = document.createElement("script"); s.id = "cfts"; s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onload = draw; document.head.appendChild(s); }
}
const capReset = () => { try { window.turnstile?.reset(document.querySelector("[data-cap]")); } catch {} if (capCfg?.pow) { state.pow = null; const b = document.querySelector("[data-cap]"); if (b) powWidget(b); } };
/* "Não sou um robô" próprio: ao marcar, o navegador resolve um desafio (≈1 s). Robôs em massa ficam caros e lentos. */
function powWidget(box) {
  state.pow = null;
  box.innerHTML = `<label class="robo"><span class="rb-box" id="rbBox"></span><span class="rb-txt">Não sou um robô</span><span class="rb-logo">🛡️<small>Detecta</small></span></label>`;
  const lb = box.querySelector(".robo"), bx = box.querySelector("#rbBox");
  lb.onclick = async () => {
    if (lb.classList.contains("busy") || lb.classList.contains("ok")) return; lb.classList.add("busy");
    try {
      const t0 = Date.now(), c = await fetch("/api/auth/challenge").then(r => r.json()); const enc = new TextEncoder(), need = c.bits; let n = 0;
      const lead = (b) => { let z = 0; for (const x of b) { if (x === 0) { z += 8; continue; } z += Math.clz32(x) - 24; break; } return z; };
      for (;;) { const batch = []; for (let i = 0; i < 256; i++, n++) { const k = n; batch.push(crypto.subtle.digest("SHA-256", enc.encode(c.salt + k)).then(h => [k, new Uint8Array(h)])); }
        const hit = (await Promise.all(batch)).find(([, h]) => lead(h) >= need); if (hit) { state.pow = { id: c.id, nonce: hit[0] - 0 }; break; } }
      await new Promise(r => setTimeout(r, Math.max(300, 1400 - (Date.now() - t0)))); lb.classList.remove("busy"); lb.classList.add("ok");
    } catch { lb.classList.remove("busy"); toast("Não foi possível verificar. Tente de novo."); }
  };
}
function bindLogin() {
  mountCaptcha();
  const err = (m) => { $("#loginErr").innerHTML = `<div class="err">${esc(m)}</div>`; capReset(); };
  const go2 = (mode, msg) => { state.authMode = mode; state.authMsg = msg || null; render(); };
  $("#toForgot") && ($("#toForgot").onclick = () => { state.lastEmail = $("#email").value; go2("forgot"); });
  $("#toLogin") && ($("#toLogin").onclick = () => { if (state.authMode === "reset") history.replaceState(null, "", location.pathname); state.resetToken = null; go2("login"); });
  const lf = $("#loginForm"); if (lf) lf.onsubmit = async e => { e.preventDefault(); $("#loginErr").innerHTML = ""; state.authMsg = null;
    try { const r = await api("/auth/login", { method: "POST", body: { email: $("#email").value, password: $("#password").value, captcha: capTok(), pow: state.pow } });
      if (r.twofa) { state.code = r; state.lastEmail = $("#email").value; return go2("code"); } await boot(); }
    catch (ex) { err(ex.message); } };
  const cf = $("#codeForm"); if (cf) { setTimeout(() => $("#code")?.focus(), 50); cf.onsubmit = async e => { e.preventDefault(); $("#loginErr").innerHTML = "";
    try { await api("/auth/verify", { method: "POST", body: { token: state.code.token, code: $("#code").value, remember: $("#remember").checked } }); state.code = null; state.authMode = "login"; await boot(); }
    catch (ex) { $("#loginErr").innerHTML = `<div class="err">${esc(ex.message)}</div>`; } };
    $("#resend").onclick = async () => { try { await api("/auth/resend", { method: "POST", body: { token: state.code.token } }); toast("Código reenviado para " + state.code.email); } catch {} }; }
  const ff = $("#forgotForm"); if (ff) ff.onsubmit = async e => { e.preventDefault(); const b = ff.querySelector("button.p"); b.disabled = true;
    try { state.lastEmail = $("#femail").value; const r = await api("/auth/forgot", { method: "POST", body: { email: state.lastEmail, captcha: capTok(), pow: state.pow } }); go2("login", r.message + " Verifique também a caixa de spam."); }
    catch (ex) { err(ex.message); b.disabled = false; } };
  const rf = $("#resetForm"); if (rf) rf.onsubmit = async e => { e.preventDefault();
    if ($("#np1").value !== $("#np2").value) return err("As duas senhas não são iguais.");
    try { const r = await api("/auth/reset", { method: "POST", body: { token: state.resetToken, password: $("#np1").value } });
      history.replaceState(null, "", location.pathname); state.resetToken = null; state.lastEmail = r.email; go2("login", "Senha alterada. Entre com a nova senha."); }
    catch (ex) { err(ex.message); } };
}

/* ---------- Olho para mostrar/ocultar senha (todos os campos de senha) ---------- */
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0112 19c-7 0-11-7-11-7a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19M1 1l22 22"/><path d="M14.12 14.12a3 3 0 11-4.24-4.24"/></svg>';
function addEyes(root = document) {
  root.querySelectorAll("input[type=password]:not([data-eye])").forEach(inp => {
    inp.dataset.eye = "1"; const w = document.createElement("span"); w.className = "pw"; inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    const b = document.createElement("button"); b.type = "button"; b.className = "pw-eye"; b.tabIndex = -1; b.setAttribute("aria-label", "Mostrar senha"); b.title = "Mostrar senha"; b.innerHTML = EYE;
    b.onclick = () => { const show = inp.type === "password"; inp.type = show ? "text" : "password"; b.innerHTML = show ? EYE_OFF : EYE; b.title = show ? "Ocultar senha" : "Mostrar senha"; b.setAttribute("aria-label", b.title); inp.focus(); };
    w.appendChild(b);
  });
}
new MutationObserver(() => addEyes()).observe(document.body, { childList: true, subtree: true });

/* ---------- Modal helper ---------- */
function modal(title, body, onSave, saveLabel = "Salvar") {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<form class="modal"><h3>${title}</h3>${body}<div class="acts"><button type="button" class="btn" data-x>Cancelar</button>${onSave ? `<button class="btn p">${saveLabel}</button>` : ""}</div></form>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.querySelector("[data-x]").onclick = close; bg.addEventListener("click", e => { if (e.target === bg) close(); });
  bg.querySelector("form").onsubmit = async e => { e.preventDefault(); if (!onSave) return close(); const f = new FormData(e.target); const o = Object.fromEntries(f.entries()); try { await onSave(o, e.target); close(); } catch {} };
  return bg;
}
const opt = (list, v, k = "id", n = "name") => list.map(x => `<option value="${x[k]}" ${String(x[k]) === String(v) ? "selected" : ""}>${esc(x[n])}</option>`).join("");

function accountModal() {
  modal("Minha conta", `<p class="small">${esc(state.me.name)} · ${esc(state.me.email)} · ${esc(state.me.role_name)}</p>
    <div class="fg"><div><label class="f">Senha atual</label><input class="in" name="current" type="password" required></div><div><label class="f">Nova senha (mín. 8)</label><input class="in" name="next" type="password" required minlength="8"></div></div>`,
    async o => { await api("/me/password", { method: "POST", body: o }); toast("Senha alterada"); }, "Alterar senha");
}

/* ---------- Views ---------- */
const views = {};
views.dash = async () => {
  const dd = await api("/dashboard");
  const n = (arr, k) => arr.find(x => x.status === k)?.n || 0;
  const openT = n(dd.tickets, "aberto") + n(dd.tickets, "andamento") + n(dd.tickets, "aguardando");
  const slaPct = dd.sla.total ? Math.round(dd.sla.ok / dd.sla.total * 100) : null;
  state.counts = { tk: openT, task: n(dd.tasks, "aberta") + n(dd.tasks, "andamento"), com: dd.comms.filter(c => !c.read_by_me).length, sec: dd.pendingUsers || 0 };
  $("#sb").querySelectorAll(".nav").forEach(b => { const c = state.counts[b.dataset.k]; b.querySelector(".cnt")?.remove(); if (c) b.insertAdjacentHTML("beforeend", `<span class="cnt">${c}</span>`); });
  $("#view").innerHTML = hd(isNet() ? "Painel da rede" : `Painel — ${esc(state.me.unit_name)}`, "O que precisa de atenção hoje.") +
    `<div class="grid g4">
      ${isNet() ? `<div class="card kpi"><div class="l">Unidades ativas</div><div class="v">${n(dd.units, "ativa")} <span class="muted" style="font-size:14px">${n(dd.units, "implantacao") ? "+" + n(dd.units, "implantacao") + " em implantação" : ""}</span></div><div class="d">${dd.totalUsers} usuários ativos</div></div>` : ""}
      <div class="card kpi"><div class="l">Chamados abertos</div><div class="v">${openT}</div><div class="d ${dd.sla.late ? "dn" : ""}">${dd.sla.late ? dd.sla.late + " com SLA estourado" : "SLA em dia"}</div></div>
      <div class="card kpi"><div class="l">Resolvidos no SLA (30 dias)</div><div class="v">${slaPct === null ? "—" : slaPct + "%"}</div><div class="d">${dd.sla.total || 0} resolvidos</div></div>
      <div class="card kpi"><div class="l">Tarefas em aberto</div><div class="v">${state.counts.task}</div><div class="d">${n(dd.tasks, "concluida")} concluídas</div></div>
      ${isNet() ? "" : `<div class="card kpi"><div class="l">Comunicados não lidos</div><div class="v">${state.counts.com}</div><div class="d">Confirme a leitura</div></div>`}
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h3>Últimos comunicados</h3>${dd.comms.length ? dd.comms.map(c => `<div class="post"><b>${esc(c.title)}</b><div class="m">${dt(c.published_at)} · ${c.reads} confirmações</div>${c.read_by_me ? '<span class="pill ok">Lido</span>' : `<button class="btn p s" data-ack="${c.id}">Confirmar leitura</button>`}</div>`).join("") : '<div class="empty">Nenhum comunicado ainda.</div>'}</div>
      <div class="card"><h3>Atividade recente</h3>${dd.activity.length ? `<ul class="timeline">${dd.activity.map(a => `<li>${esc(a.message)}<small>${dt(a.at)}${a.user_name ? " · " + esc(a.user_name) : ""}${a.unit_name ? " · " + esc(a.unit_name) : ""}</small></li>`).join("")}</ul>` : '<div class="empty">Sem atividade ainda.</div>'}</div>
    </div>`;
  $("#view").onclick = async e => { const b = e.target.closest("[data-ack]"); if (b) { await api(`/comms/${b.dataset.ack}/ack`, { method: "POST" }); toast("Ciência registrada"); loadView(); } };
};

views.units = async () => {
  const units = await api("/units");
  $("#view").innerHTML = hd(isNet() ? "Unidades" : "Minha unidade", isNet() ? "Cadastro único da rede — a mesma base alimenta todos os módulos." : "Dados cadastrais da sua unidade. Para alterar, abra um chamado para a franqueadora.", can("units", 1) ? `<button class="btn p" id="newUnit">+ Nova unidade</button>` : "") +
    `<div class="card" style="padding:6px 8px"><div class="tw"><table class="fit"><colgroup><col style="width:23%"><col style="width:14%"><col style="width:24%"><col style="width:7%"><col style="width:9%"><col style="width:13%"><col style="width:10%"></colgroup>
    <tr><th>Unidade</th><th>Franqueado</th><th>Contato</th><th>Desde</th><th>Usuários</th><th title="Abertos · em andamento · finalizados">Chamados</th><th>Status</th></tr>
    ${units.map(u => `<tr class="${can("units", 2) ? "rowc" : ""}" data-id="${u.id}"><td><b class="ell" title="${esc(u.name)}">${esc(u.name)}</b><span class="small muted">${esc(u.city || "")}${u.state ? "/" + esc(u.state) : ""}${u.is_hq ? ' · <b style="color:var(--brand-ink)">matriz</b>' : ""}</span></td>
      <td><span class="ell2">${esc(u.franchisee || "—")}</span></td><td class="small"><span class="ell" title="${esc(u.phone || "")}">${esc(u.phone || "—")}</span><span class="ell muted" title="${esc(u.email || "")}">${esc(u.email || "")}</span></td>
      <td class="num">${u.opened_at ? new Date(u.opened_at).getFullYear() : "—"}</td><td class="num">${u.users}</td>
      <td><span class="tkc"><span class="cnt-t bad" data-tk="${u.id}|aberto" title="Abertos">${u.t_open}</span><span class="cnt-t warn" data-tk="${u.id}|andamento" title="Em andamento">${u.t_progress}</span><span class="cnt-t ok" data-tk="${u.id}|resolvido" title="Finalizados">${u.t_done}</span></span></td><td>${pill(u.status)}</td></tr>`).join("")}</table></div>
    <div class="small muted" style="margin-top:8px">Chamados: <span class="cnt-t bad">abertos</span> aguardam primeira resposta · <span class="cnt-t warn">em andamento</span> inclui “aguardando” · <span class="cnt-t ok">finalizados</span>. Clique em um número para ver os chamados.</div></div>`;
  $("#view").querySelectorAll("[data-tk]").forEach(el => el.onclick = e => { e.stopPropagation(); const [uid, st] = el.dataset.tk.split("|"); state.tkFilter = { unit_id: +uid, status: st, unit_name: units.find(x => x.id === +uid)?.name }; go("tk", true); });
  $("#newUnit") && ($("#newUnit").onclick = () => unitModal({}));
  $("#view").querySelectorAll("tr.rowc").forEach(tr => tr.onclick = () => unitModal(units.find(x => x.id == tr.dataset.id)));
};

/* Cadastro completo da unidade: empresa, endereço, licença sanitária e contatos */
function unitModal(u) {
  const F = (n, label, opts = "") => `<div><label class="f">${label}</label><input class="in" name="${n}" value="${esc(u[n] || "")}" ${opts}></div>`;
  let contacts = []; try { contacts = JSON.parse(u.contacts || "[]"); } catch {}
  if (!contacts.length && (u.phone || u.email)) contacts = [{ name: u.franchisee || "", role: "Franqueado", email: u.email || "", whatsapp: u.phone || "", comms: true, aval: true, ia: true }];
  if (!contacts.length) contacts = [{ comms: true, aval: true, ia: true }];
  const crow = c => `<div class="crow"><div class="cgrid"><div><label class="f">Nome</label><input class="in" data-c="name" value="${esc(c.name || "")}" placeholder="Ex.: Viviane"></div>
      <div><label class="f">Cargo / setor</label><input class="in" data-c="role" value="${esc(c.role || "")}" placeholder="Ex.: Franqueada, Qualidade"></div>
      <div><label class="f">E-mail</label><input class="in" type="email" data-c="email" value="${esc(c.email || "")}"></div>
      <div><label class="f">WhatsApp</label><input class="in" data-c="whatsapp" data-phone inputmode="tel" maxlength="15" value="${esc(maskPhone(c.whatsapp || ""))}" placeholder="(19) 99999-9999"></div></div>
    <div class="row small" style="margin-top:8px;gap:16px"><label class="ck"><input type="checkbox" data-c="comms" ${c.comms ? "checked" : ""}> Recebe comunicados</label><label class="ck"><input type="checkbox" data-c="aval" ${c.aval ? "checked" : ""}> Recebe avaliações</label><label class="ck"><input type="checkbox" data-c="ia" ${c.ia ? "checked" : ""}> Usa a Assistente IA</label></div>
    <button type="button" class="btn s cdel" title="Remover contato" aria-label="Remover contato">${IC.x}</button></div>`;
  const bg = modal(u.id ? "Editar unidade" : "Nova unidade", `
    <div class="msec"><h4>${I.units} Dados da empresa</h4>
      <div class="ugrid g-cnpj"><div><label class="f">CNPJ</label><div class="row" style="gap:6px;flex-wrap:nowrap"><input class="in" name="cnpj" value="${esc(u.cnpj || "")}" placeholder="00.000.000/0000-00"><button type="button" class="btn" id="cnpjBtn">Buscar</button></div></div>${F("razao_social", "Razão social")}</div>
      <div class="ugrid g-lic">${F("name", "Nome da unidade", "required")}${F("licenca_num", "Licença sanitária nº")}${F("licenca_validade", "Validade da licença", 'type="date"')}</div><p class="small muted" style="margin:4px 0 0">🔔 O sistema avisa a unidade por e-mail e WhatsApp 30, 15 e 7 dias antes e no dia do vencimento da licença. A franqueadora recebe um resumo por e-mail.</p>
      <div class="ugrid g-end">${F("cep", "CEP", 'placeholder="00000-000"')}${F("endereco", "Endereço")}${F("numero", "Número")}</div>
      <div class="ugrid g-bai">${F("complemento", "Complemento")}${F("bairro", "Bairro")}${F("city", "Cidade")}<div><label class="f">UF</label><input class="in" name="state" value="${esc(u.state || "SP")}" maxlength="2"></div></div>
      <div class="ugrid g-fr">${F("franchisee", "Franqueado responsável")}<div><label class="f">Inauguração</label><input class="in" name="opened_at" type="date" value="${u.opened_at ? u.opened_at.slice(0, 10) : ""}"></div>
        <div><label class="f">Status</label><select class="in" name="status">${["ativa", "implantacao", "inativa"].map(s => `<option value="${s}" ${u.status === s ? "selected" : ""}>${s === "implantacao" ? "implantação" : s}</option>`).join("")}</select></div></div>
      <div><label class="f">Observações <span class="muted" style="font-weight:400">(uso interno)</span></label><textarea class="in" name="obs" rows="2">${esc(u.obs || "")}</textarea></div></div>
    <div class="msec"><h4>${I.com} Contatos <span class="muted small" style="font-weight:400">· quem recebe comunicados, avaliações e fala com a assistente</span></h4>
      <div id="clist">${contacts.map(crow).join("")}</div><button type="button" class="btn" id="cAdd">${IC.plus} Adicionar contato</button></div>`,
    async (o, form) => {
      const cs = [...form.querySelectorAll(".crow")].map(r => { const g = k => r.querySelector(`[data-c=${k}]`); return { name: g("name").value, role: g("role").value, email: g("email").value, whatsapp: g("whatsapp").value, comms: g("comms").checked, aval: g("aval").checked, ia: g("ia").checked }; });
      const body = { ...o, contacts: cs, phone: null, email: null };
      if (u.id) await api(`/units/${u.id}`, { method: "PUT", body }); else await api("/units", { method: "POST", body });
      toast(u.id ? "Unidade atualizada" : "Unidade cadastrada"); loadView();
    }, u.id ? "Salvar unidade" : "Cadastrar unidade");
  bg.querySelector(".modal").classList.add("wide");
  const list = bg.querySelector("#clist");
  bg.querySelector("#cAdd").onclick = () => { list.insertAdjacentHTML("beforeend", crow({ comms: true, aval: false, ia: true })); list.lastElementChild.querySelector("input").focus(); };
  list.addEventListener("click", e => { const d = e.target.closest(".cdel"); if (d) { if (list.children.length > 1) d.closest(".crow").remove(); else d.closest(".crow").querySelectorAll("input[data-c]:not([type=checkbox])").forEach(i => i.value = ""); } });
  const set = (n, v) => { const i = bg.querySelector(`[name=${n}]`); if (i && v != null && v !== "") i.value = v; };
  const tc = s => String(s || "").toLowerCase().replace(/(^|[\s\-/(])([^\s\-/(])/g, (m, a, b) => a + b.toUpperCase()).replace(/\s(De|Da|Do|Das|Dos|E)(?=\s)/g, w => w.toLowerCase());
  bg.querySelector("#cnpjBtn").onclick = async () => {
    const d = bg.querySelector("[name=cnpj]").value.replace(/\D/g, ""); if (d.length !== 14) return toast("Digite os 14 números do CNPJ");
    const b = bg.querySelector("#cnpjBtn"); b.disabled = true; b.textContent = "Buscando…";
    try { const x = await api(`/cnpj/${d}`);
      set("cnpj", d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")); set("razao_social", x.razao_social);
      if (!bg.querySelector("[name=name]").value) set("name", tc(x.nome_fantasia || x.razao_social));
      set("cep", String(x.cep || "").replace(/^(\d{5})(\d{3})$/, "$1-$2")); set("endereco", tc([x.tipo_logradouro, x.logradouro].filter(Boolean).join(" "))); set("numero", x.numero); set("complemento", tc(x.complemento)); set("bairro", tc(x.bairro)); set("city", tc(x.municipio)); set("state", x.uf);
      if (x.abertura && !bg.querySelector("[name=opened_at]").value) set("opened_at", x.abertura);
      toast("Dados da Receita preenchidos. Confira antes de salvar."); }
    catch {} finally { b.disabled = false; b.textContent = "Buscar"; }
  };
  bg.querySelector("[name=cep]").addEventListener("blur", async e => { const c = e.target.value.replace(/\D/g, ""); if (c.length !== 8 || bg.querySelector("[name=endereco]").value) return;
    try { const x = await fetch(`https://viacep.com.br/ws/${c}/json/`).then(r => r.json()); if (x.erro) return; set("endereco", x.logradouro); set("bairro", x.bairro); set("city", x.localidade); set("state", x.uf); bg.querySelector("[name=numero]").focus(); } catch {} });
}

views.tk = async () => {
  let [list, cats, units] = await Promise.all([api("/tickets"), api("/tickets/categories"), isNet() ? api("/units") : Promise.resolve([])]);
  const F = state.tkFilter; if (F) list = list.filter(t => t.unit_id === F.unit_id && (F.status === "andamento" ? ["andamento", "aguardando"].includes(t.status) : t.status === F.status));
  const slaLabel = t => { if (t.status === "resolvido") return pill("resolvido"); const h = (P(t.sla_due) - Date.now()) / 36e5; return h < 0 ? `<span class="pill late">SLA estourado</span>` : h < 1.5 ? `<span class="pill warn">SLA ${Math.round(h * 60)} min</span>` : `<span class="pill info">SLA ${h.toFixed(1)}h</span>`; };
  const sel = state.sel || list.find(t => t.status !== "resolvido")?.id || list[0]?.id;
  $("#view").innerHTML = hd("Chamados — SAF", F ? `Filtro: <b>${esc(F.unit_name || "unidade")}</b> · ${{ aberto: "abertos", andamento: "em andamento", resolvido: "finalizados" }[F.status]} (${list.length}) <button class="btn s" id="tkClear">Limpar filtro</button>` : "Atendimento ao franqueado com SLA por categoria. Tudo registrado e rastreável.", `${isNet() && can("tickets", 2) ? '<button class="btn" id="tkCats">Categorias e SLA</button>' : ""}${can("tickets", 1) ? `<button class="btn p" id="newTk">+ Abrir chamado</button>` : ""}`) +
    (list.length ? `<div class="tk"><div class="tl">${list.map(t => `<div class="ti ${t.id === sel ? "on" : ""}" data-tk="${t.id}"><b>#${t.id} · ${esc(t.title)}</b><div class="m"><span>${esc(t.unit_name)}</span><span>${esc(t.department || "—")}</span>${slaLabel(t)}</div></div>`).join("")}</div><div id="tkDetail" class="card"><div class="empty">Carregando…</div></div></div>` : `<div class="card"><div class="empty">Nenhum chamado. ${can("tickets", 1) ? "Abra o primeiro pelo botão acima." : ""}</div></div>`);
  const detail = async id => {
    const t = await api(`/tickets/${id}`); state.sel = id;
    $("#view").querySelectorAll(".ti").forEach(x => x.classList.toggle("on", x.dataset.tk == id));
    $("#tkDetail").innerHTML = `<h3>#${t.id} · ${esc(t.title)} <span class="sub">${esc(t.unit_name)} · ${esc(t.category || "sem categoria")} · prioridade ${t.priority} · SLA ${t.opener_role && ["franqueado", "tecnico"].includes(t.opener_role) ? `${t.sla_hours || 8}h (franqueadora responde)` : `${t.sla_unit_hours || 24}h (franqueado responde)`} · aberto ${dt(t.created_at)}</span></h3>
      ${attHtml(t, (t.attachments || []).filter(a => !a.message_id))}
      <div class="chat">${t.messages.map(m => { const mine = m.user_id === state.me.id; return `<div class="msg ${mine ? "me" : ""}" ${m.internal ? 'style="border:1px dashed var(--warn)"' : ""}>${esc(m.body)}${attHtml(t, (t.attachments || []).filter(a => a.message_id === m.id))}<small>${esc(m.user_name || "")}${m.internal ? " · nota interna" : ""} · ${dt(m.created_at)}</small></div>`; }).join("") || '<div class="empty">Sem mensagens.</div>'}</div>
      ${t.status !== "resolvido" && can("tickets", 1) ? `<form id="tkMsgForm" class="row" style="margin-top:10px;flex-wrap:wrap"><input class="in" name="body" placeholder="Escreva uma resposta…" required style="flex:1;min-width:200px">${isNet() ? '<label class="small" style="white-space:nowrap"><input type="checkbox" name="internal"> interna</label>' : ""}<label class="btn s" title="Anexar foto ou PDF">${IC.clip}<input type="file" name="files" multiple accept="image/*,.pdf" style="display:none"></label><button class="btn p">Enviar</button></form>` : ""}
      <div class="row" style="margin-top:10px">${pill(t.status)}${can("tickets", 2) && t.status !== "resolvido" ? `<select class="in" id="tkStatus" style="width:auto">${["aberto", "andamento", "aguardando", "resolvido"].map(s => `<option value="${s}" ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}</select><button class="btn s" id="tkTask">Criar tarefa</button>` : ""}${t.status === "resolvido" && can("tickets", 2) ? `<button class="btn s" id="tkReopen">Reabrir</button>` : ""}</div>`;
    const f = $("#tkMsgForm"); if (f) { const fi = f.querySelector("[name=files]"); fi.onchange = () => { fi.parentElement.innerHTML = fi.files.length ? `${IC.clip} ${fi.files.length}` : IC.clip; fi.parentElement.appendChild(fi); };
      f.onsubmit = async e => { e.preventDefault(); const o = Object.fromEntries(new FormData(f)); const m = await api(`/tickets/${t.id}/messages`, { method: "POST", body: { body: o.body, internal: !!o.internal } }); await uploadFiles(t.id, fi.files, m.id); detail(t.id); }; }
    const s = $("#tkStatus"); if (s) s.onchange = async () => { await api(`/tickets/${t.id}`, { method: "PATCH", body: { status: s.value } }); toast("Status atualizado"); loadView(); };
    const rb = $("#tkReopen"); if (rb) rb.onclick = async () => { await api(`/tickets/${t.id}`, { method: "PATCH", body: { status: "andamento" } }); loadView(); };
    const tb = $("#tkTask"); if (tb) tb.onclick = () => taskModal({ title: `Chamado #${t.id}: ${t.title}`, source: "chamado", source_ref: `ticket:${t.id}`, unit_id: t.unit_id }, () => toast("Tarefa criada"));
  };
  if (sel) detail(sel);
  $("#view").querySelectorAll(".ti").forEach(x => x.onclick = () => detail(+x.dataset.tk));
  $("#newTk") && ($("#newTk").onclick = () => modal("Abrir chamado", `<div class="fg">${isNet() ? `<div><label class="f">Unidade</label><select class="in" name="unit_id" required>${opt(units, state.me.unit_id)}</select></div>` : ""}
      <div><label class="f">Assunto</label><input class="in" name="title" required></div>
      <div class="grid g2"><div><label class="f">Categoria</label><select class="in" name="category_id">${cats.map(c => `<option value="${c.id}">${esc(c.name)} (SLA ${isNet() ? `${c.sla_unit_hours}h p/ franqueado` : `${c.sla_hours}h p/ franqueadora`})</option>`).join("")}</select></div><div><label class="f">Prioridade</label><select class="in" name="priority"><option value="baixa">baixa</option><option value="media" selected>média</option><option value="alta">alta</option></select></div></div>
      <div><label class="f">Descrição</label><textarea class="in" name="body" rows="4" required></textarea></div>${fileInput()}</div>`,
    async (o, form) => { delete o.files; const t = await api("/tickets", { method: "POST", body: o }); await uploadFiles(t.id, form.querySelector("[name=files]").files); state.sel = t.id; toast(`Chamado #${t.id} aberto`); loadView(); }, "Abrir"));
  $("#tkCats") && ($("#tkCats").onclick = catsModal);
  $("#tkClear") && ($("#tkClear").onclick = () => { state.tkFilter = null; state.sel = null; loadView(); });
};

/* Anexos de chamado */
async function uploadFiles(ticketId, files, messageId) {
  for (const f of files || []) {
    if (f.size > 10 * 1024 * 1024) { toast(`${f.name}: maior que 10 MB, ignorado`); continue; }
    const q = `?filename=${encodeURIComponent(f.name)}${messageId ? `&message_id=${messageId}` : ""}`;
    const r = await fetch(`/api/tickets/${ticketId}/attachments${q}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
    if (!r.ok) { const j = await r.json().catch(() => ({})); toast(`${f.name}: ${j.error || "falha no envio"}`); }
  }
}
const attHtml = (t, list) => list.length ? `<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">${list.map(a => a.mime.startsWith("image/")
  ? `<a href="/api/tickets/${t.id}/attachments/${a.id}" target="_blank" title="${esc(a.filename)}"><img src="/api/tickets/${t.id}/attachments/${a.id}" alt="${esc(a.filename)}" style="height:72px;max-width:120px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"></a>`
  : `<a class="btn s" href="/api/tickets/${t.id}/attachments/${a.id}" target="_blank">${IC.file} ${esc(a.filename)}</a>`).join("")}</div>` : "";
const fileInput = (name = "files") => `<div><label class="f">Anexos (fotos ou PDF, até 10 MB cada)</label><input class="in" type="file" name="${name}" multiple accept="image/*,.pdf"></div>`;

/* Categorias de chamado + SLA (franqueadora) */
async function catsModal() {
  const cats = await api("/tickets/categories?all=1");
  const row = c => `<tr data-cat="${c.id || ""}"><td><input class="in" name="name" value="${esc(c.name || "")}" placeholder="Nome" style="min-width:150px"></td><td><input class="in" name="department" value="${esc(c.department || "")}" placeholder="Área"></td>
    <td><input class="in num" name="sla_hours" type="number" min="1" max="720" value="${c.sla_hours ?? 8}" style="width:70px"></td><td><input class="in num" name="sla_unit_hours" type="number" min="1" max="720" value="${c.sla_unit_hours ?? 24}" style="width:70px"></td>
    <td style="text-align:center">${c.id ? `<input type="checkbox" name="active" ${c.active ? "checked" : ""}>` : ""}</td><td><button class="btn s p" data-save>${c.id ? "Salvar" : "Criar"}</button></td></tr>`;
  modal("Categorias de chamado e SLA", `<div class="small muted" style="margin-bottom:8px"><b>SLA franqueadora</b>: prazo (horas) para a franqueadora responder um chamado aberto pelo franqueado. <b>SLA franqueado</b>: prazo para o franqueado responder um chamado aberto pela franqueadora. Categoria inativa some da lista de abertura, chamados antigos ficam.</div>
    <div class="tw"><table id="catTbl"><tr><th>Categoria</th><th>Área</th><th>SLA franqueadora (h)</th><th>SLA franqueado (h)</th><th>Ativa</th><th></th></tr>${cats.map(row).join("")}${row({})}</table></div>`, null);
  $("#catTbl").onclick = async e => {
    const b = e.target.closest("[data-save]"); if (!b) return; const tr = b.closest("tr"); const o = {}; tr.querySelectorAll("input").forEach(i => o[i.name] = i.type === "checkbox" ? i.checked : i.value);
    const id = tr.dataset.cat;
    try { await api(id ? `/tickets/categories/${id}` : "/tickets/categories", { method: id ? "PUT" : "POST", body: o }); toast(id ? "Categoria atualizada" : "Categoria criada"); document.querySelector(".modal-bg")?.remove(); loadView(); catsModal(); }
    catch (err) { toast(err.message, true); }
  };
}

views.com = async () => {
  const [list, units] = await Promise.all([api("/comms"), can("comms", 1) ? api("/units") : Promise.resolve([])]);
  $("#view").innerHTML = hd("Comunicados", "Mensagens oficiais com confirmação de leitura: a franqueadora sabe quem leu e quando.", can("comms", 1) ? `<button class="btn p" id="newCom">+ Novo comunicado</button>` : "") +
    `<div class="card">${list.length ? list.map(c => `<div class="post"><b>${esc(c.title)}</b><div class="m">${esc(c.author_name || "")} · ${dt(c.published_at)} · para: ${c.audience === "all" ? "toda a rede" : c.audience === "hq" ? "franqueadora" : "unidades selecionadas"}</div><p class="md" style="margin:0 0 8px">${esc(c.body)}</p>${c.files?.length ? `<div class="catt">${c.files.map(f => `<a class="btn s" href="/api/comms/${c.id}/files/${f.id}" target="_blank" rel="noopener" title="Abrir ${esc(f.filename)}">${IC.file} ${esc(f.filename)} <span class="muted">${f.size > 1048576 ? (f.size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(f.size / 1024)) + " KB"}</span></a><a class="btn s" href="/api/comms/${c.id}/files/${f.id}?dl=1" title="Baixar">${IC.dl}</a>`).join("")}</div>` : ""}
      <div class="row" style="gap:8px">${can("comms", 2) ? `<div class="bar" style="width:160px"><i class="${c.reads >= c.target ? "ok" : ""}" style="width:${c.target ? Math.min(100, c.reads / c.target * 100) : 0}%"></i></div><span class="small num">${c.reads}/${c.target} confirmaram</span><button class="btn s" data-reads="${c.id}">Ver quem leu</button>` : ""}
      ${c.read_by_me ? `<span class="pill ok">${IC.check} Ciência confirmada</span>` : `<button class="btn p s" data-ack="${c.id}">Confirmar leitura</button>`}</div></div>`).join("") : '<div class="empty">Nenhum comunicado publicado.</div>'}</div>`;
  $("#view").onclick = async e => {
    const a = e.target.closest("[data-ack]"); if (a) { await api(`/comms/${a.dataset.ack}/ack`, { method: "POST" }); toast("Ciência registrada"); return loadView(); }
    const r = e.target.closest("[data-reads]"); if (r) { const rows = await api(`/comms/${r.dataset.reads}/reads`); modal("Confirmações de leitura", `<div class="tw"><table><tr><th>Usuário</th><th>Unidade</th><th>Leu em</th></tr>${rows.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.unit_name || "Franqueadora")}</td><td>${x.read_at ? dt(x.read_at) : '<span class="pill warn">pendente</span>'}</td></tr>`).join("")}</table></div>`, null); }
  };
  $("#newCom") && ($("#newCom").onclick = () => { const bgc = modal("Novo comunicado", `<div class="fg"><div><label class="f">Título</label><input class="in" name="title" required></div><div><label class="f">Texto</label><textarea class="in" name="body" rows="6" required></textarea></div>
    <div><label class="f">Destinatários</label><select class="in" name="audience"><option value="all">Toda a rede</option><option value="units">Unidades selecionadas</option><option value="hq">Somente franqueadora</option></select></div>
    <div><label class="f">Unidades (se "selecionadas")</label><select class="in" name="unit_ids" multiple size="5">${units.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join("")}</select></div>
    <div><label class="f">Anexos (opcional)</label><label class="dropz">${IC.clip}<span id="attTxt">Clique para escolher documentos ou arraste aqui</span><input type="file" name="files" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt,.csv,.zip,.mp4"></label><div class="small muted" style="margin-top:4px">PDF, Word, Excel, PowerPoint, imagem, ZIP ou vídeo. Até 10 arquivos de 50 MB.</div></div></div>`,
    async (o, f) => { const ids = [...f.querySelector("[name=unit_ids]").selectedOptions].map(x => +x.value); delete o.files;
      const files = [...f.querySelector("[name=files]").files]; const big = files.find(x => x.size > 50 * 1048576); if (big) { toast(`${big.name}: maior que 50 MB`); throw new Error("x"); }
      const c = await api("/comms", { method: "POST", body: { ...o, unit_ids: ids } }); let ok = 0;
      for (const file of files) { toast(`Enviando ${file.name}…`); const r = await fetch(`/api/comms/${c.id}/files?filename=${encodeURIComponent(file.name)}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" }, body: file }); if (r.ok) ok++; else { const e = await r.json().catch(() => ({})); toast(`${file.name}: ${e.error || "falha no envio"}`); } }
      toast(files.length ? `Comunicado publicado com ${ok} anexo${ok === 1 ? "" : "s"}` : "Comunicado publicado"); loadView(); }, "Publicar");
    const fi = bgc.querySelector("[name=files]"); fi.onchange = () => { bgc.querySelector("#attTxt").textContent = fi.files.length ? [...fi.files].map(x => x.name).join(", ") : "Clique para escolher documentos ou arraste aqui"; }; });
};

async function taskModal(pre = {}, after) {
  const [users, units] = await Promise.all([can("users") ? api("/users") : Promise.resolve([]), isNet() ? api("/units") : Promise.resolve([])]);
  modal(pre.id ? "Editar tarefa" : "Nova tarefa", `<div class="fg"><div><label class="f">Título</label><input class="in" name="title" value="${esc(pre.title || "")}" required></div>
    <div><label class="f">Descrição</label><textarea class="in" name="description" rows="3">${esc(pre.description || "")}</textarea></div>
    <div class="grid g2"><div><label class="f">Responsável</label><select class="in" name="assigned_to"><option value="">Eu</option>${opt(users, pre.assigned_to)}</select></div><div><label class="f">Prazo</label><input class="in" name="due_date" type="date" value="${pre.due_date ? String(pre.due_date).slice(0, 10) : ""}"></div></div>
    <div class="grid g2"><div><label class="f">Prioridade</label><select class="in" name="priority">${["baixa", "media", "alta"].map(p => `<option value="${p}" ${(pre.priority || "media") === p ? "selected" : ""}>${p === "media" ? "média" : p}</option>`).join("")}</select></div>
    ${isNet() ? `<div><label class="f">Unidade</label><select class="in" name="unit_id"><option value="">—</option>${opt(units, pre.unit_id)}</select></div>` : ""}</div>
    ${pre.id ? `<div><label class="f">Status</label><select class="in" name="status">${["aberta", "andamento", "concluida"].map(s => `<option value="${s}" ${pre.status === s ? "selected" : ""}>${s === "concluida" ? "concluída" : s}</option>`).join("")}</select></div>` : ""}</div>`,
    async o => { const body = { ...o, source: pre.source, source_ref: pre.source_ref, assigned_to: o.assigned_to || null, unit_id: o.unit_id || pre.unit_id || null, due_date: o.due_date || null };
      if (pre.id) await api(`/tasks/${pre.id}`, { method: "PATCH", body }); else await api("/tasks", { method: "POST", body }); after && after(); });
}
views.task = async () => {
  const list = await api("/tasks");
  const late = t => t.status !== "concluida" && t.due_date && new Date(t.due_date) < new Date(new Date().toDateString());
  $("#view").innerHTML = hd("Tarefas", "Planos de ação e pendências, com prazo e responsável. Chamados geram tarefas aqui.", (isNet() && can("tasks", 1) ? `<button class="btn" id="recTask">↻ Tarefas recorrentes</button> ` : "") + (can("tasks", 1) ? `<button class="btn p" id="newTask">+ Tarefa</button>` : "")) +
    `<div class="card">${list.length ? `<div class="tw"><table><tr><th></th><th>Tarefa</th><th>Origem</th><th>Unidade</th><th>Responsável</th><th>Prazo</th><th>Prioridade</th><th>Status</th></tr>
    ${list.map(t => `<tr class="rowc" data-id="${t.id}"><td><input type="checkbox" data-done="${t.id}" ${t.status === "concluida" ? "checked" : ""} ${can("tasks", 2) ? "" : "disabled"} style="accent-color:var(--brand);width:16px;height:16px"></td><td ${t.status === "concluida" ? 'style="text-decoration:line-through;color:var(--ink-3)"' : ""}>${esc(t.title)}${t.needs_proof ? (t.proof_at ? ` <span class="pill ok">📎 comprovante</span>` : ` <span class="pill warn">aguardando comprovante</span>`) : ""}</td><td><span class="pill n">${esc(t.source)}</span></td><td class="small">${esc(t.unit_name || "—")}</td><td>${esc(t.assigned_name || "—")}</td><td class="num ${late(t) ? "" : ""}">${late(t) ? `<span class="pill late">${d(t.due_date)}</span>` : d(t.due_date)}</td><td>${pill(t.priority)}</td><td>${pill(t.status)}</td></tr>`).join("")}</table></div>` : '<div class="empty">Nenhuma tarefa.</div>'}</div>`;
  $("#view").onclick = async e => {
    const cb = e.target.closest("[data-done]"); if (cb) { e.stopPropagation(); await api(`/tasks/${cb.dataset.done}`, { method: "PATCH", body: { status: cb.checked ? "concluida" : "aberta" } }); return loadView(); }
    const tr = e.target.closest("tr.rowc"); if (tr) { const t = list.find(t => t.id == tr.dataset.id); if (t.needs_proof || !can("tasks", 2)) taskView(t); else taskModal(t, () => { toast("Tarefa atualizada"); loadView(); }); }
  };
  $("#newTask") && ($("#newTask").onclick = () => taskModal({}, () => { toast("Tarefa criada"); loadView(); }));
  $("#recTask") && ($("#recTask").onclick = recurList);
  if (state.taskOpen) { const t = list.find(x => x.id === state.taskOpen); state.taskOpen = null; if (t) taskView(t); else toast("Tarefa não encontrada."); }
};

/* tarefa com comprovante: ver, enviar arquivo, (franqueadora) recusar */
async function taskView(t) {
  const files = await api(`/tasks/${t.id}/files`).catch(() => []);
  const late = t.status !== "concluida" && t.due_date && new Date(String(t.due_date).slice(0, 10) + "T23:59") < new Date();
  const bg = modal(esc(t.title), `<div class="fg">
    <div class="row small" style="gap:8px;flex-wrap:wrap">${t.unit_name ? `<span class="pill n">${esc(t.unit_name)}</span>` : ""}<span class="pill ${late ? "late" : "n"}">prazo ${d(t.due_date)}</span>${pill(t.status)}</div>
    ${t.description ? `<p class="md" style="margin:0;white-space:pre-wrap">${esc(t.description)}</p>` : ""}
    <div><label class="f">Comprovantes</label>${files.length ? files.map(f => `<div class="row small" style="gap:8px;margin:4px 0">📎 <a href="/api/tasks/files/${f.id}" target="_blank" rel="noopener">${esc(f.filename)}</a><span class="muted">${esc(f.user_name || "")} · ${dt(f.created_at)}</span></div>`).join("") : `<p class="small muted" style="margin:4px 0">Nenhum comprovante enviado ainda.</p>`}</div>
    ${t.needs_proof || files.length ? `<div><label class="f">${files.length ? "Enviar outro arquivo" : "Enviar comprovante"}</label><label class="dropz">${IC.clip}<span id="pfTxt">Clique para escolher a foto ou o PDF do comprovante</span><input type="file" name="proof" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.xlsx,.xls,.docx,.doc,.csv,.txt" multiple></label></div>` : ""}
    ${isNet() ? `<div class="row" style="gap:8px">${t.proof_at ? `<button type="button" class="btn s" id="tkReopen">Recusar comprovante e reabrir</button>` : ""}${can("tasks", 2) ? `<button type="button" class="btn s" id="tkEdit">Editar tarefa</button>` : ""}</div>` : ""}</div>`,
    async (o, f) => {
      const fs = [...(f.querySelector("[name=proof]")?.files || [])]; if (!fs.length) return;
      for (const file of fs) { if (file.size > 25 * 1048576) { toast(`${file.name}: maior que 25 MB`); throw new Error("x"); }
        toast(`Enviando ${file.name}…`); const r = await fetch(`/api/tasks/${t.id}/files?filename=${encodeURIComponent(file.name)}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" }, body: file });
        if (!r.ok) { const e = await r.json().catch(() => ({})); toast(e.error || "Erro ao enviar"); throw new Error("x"); } }
      toast("Comprovante enviado. Tarefa concluída."); loadView();
    }, "Enviar");
  const fi = bg.querySelector("[name=proof]"); if (fi) fi.onchange = () => { bg.querySelector("#pfTxt").textContent = fi.files.length ? [...fi.files].map(x => x.name).join(", ") : "Clique para escolher a foto ou o PDF do comprovante"; };
  const ro = bg.querySelector("#tkReopen"); if (ro) ro.onclick = async () => { if (!confirm("Reabrir a tarefa? A unidade volta a ser cobrada até enviar um comprovante novo.")) return; await api(`/tasks/${t.id}/reopen`, { method: "POST" }); bg.remove(); toast("Tarefa reaberta"); loadView(); };
  const ed = bg.querySelector("#tkEdit"); if (ed) ed.onclick = () => { bg.remove(); taskModal(t, () => { toast("Tarefa atualizada"); loadView(); }); };
}

/* tarefas recorrentes (franqueadora) */
const EVERY = { 1: "Todo mês", 2: "A cada 2 meses", 3: "A cada 3 meses", 6: "A cada 6 meses", 12: "Uma vez por ano" };
async function recurList() {
  const [rs, units] = await Promise.all([api("/tasks/recur"), api("/units")]);
  const nm = (r) => r.units === "all" ? "Todas" : (() => { try { const ids = JSON.parse(r.units); return ids.length + " unidade" + (ids.length === 1 ? "" : "s"); } catch { return "—"; } })();
  const bg = modal("Tarefas recorrentes", `<p class="small muted" style="margin-top:-4px">O sistema cria a tarefa para cada unidade no dia marcado, avisa por e-mail e WhatsApp e cobra o comprovante (3 dias antes, véspera, no dia e a cada 2 dias depois de vencer).</p>
    ${rs.length ? `<div class="tw"><table class="fit"><tr><th>Tarefa</th><th>Frequência</th><th>Próximo envio</th><th>Unidades</th><th>Atrasadas</th><th></th></tr>${rs.map(r => `<tr><td><b>${esc(r.title)}</b>${r.active ? "" : ' <span class="pill n">pausada</span>'}${r.needs_proof ? '<br><span class="small muted">exige comprovante · prazo ' + r.due_days + " dias</span>" : ""}</td><td>${esc(EVERY[r.every_months])}<br><span class="small muted">dia ${r.send_day}</span></td><td>${d(r.next_run)}</td><td>${nm(r)}</td><td>${r.late ? `<span class="pill late">${r.late}</span>` : "0"}</td>
      <td style="white-space:nowrap"><button type="button" class="btn s" data-ed="${r.id}">Editar</button> <button type="button" class="btn s" data-now="${r.id}" title="Cria agora a tarefa do período atual para as unidades">Enviar agora</button> <button type="button" class="btn s" data-del="${r.id}" aria-label="Excluir">${IC.x}</button></td></tr>`).join("")}</table></div>` : `<div class="empty"><p>Nenhuma tarefa recorrente ainda.</p></div>`}
    <button type="button" class="btn p" id="rcNew" style="margin-top:10px">+ Nova tarefa recorrente</button>`, null);
  bg.querySelector("[data-x]").textContent = "Fechar";
  const again = () => { bg.remove(); recurList(); };
  bg.querySelector("#rcNew").onclick = () => { bg.remove(); recurModal({}, units); };
  bg.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => { bg.remove(); recurModal(rs.find(r => r.id === +b.dataset.ed), units); });
  bg.querySelectorAll("[data-now]").forEach(b => b.onclick = async () => { if (!confirm("Criar agora a tarefa do período atual e avisar as unidades?")) return; const r = await api(`/tasks/recur/${b.dataset.now}/now`, { method: "POST" }); toast(r.created ? `Tarefa enviada para ${r.created} unidade${r.created === 1 ? "" : "s"}` : "As unidades já tinham a tarefa deste período"); again(); loadView(); });
  bg.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => { if (!confirm("Excluir esta tarefa recorrente? As tarefas já criadas continuam.")) return; await api(`/tasks/recur/${b.dataset.del}`, { method: "DELETE" }); toast("Excluída"); again(); });
}
function recurModal(pre, units) {
  const us = units.filter(u => !u.is_hq && u.status !== "inativa");
  let sel = []; try { sel = pre.units && pre.units !== "all" ? JSON.parse(pre.units) : []; } catch {}
  const allU = !pre.id || pre.units === "all";
  const t = new Date(); const nextDay = (day) => { const x = new Date(t.getFullYear(), t.getMonth(), day); if (x < new Date(t.toDateString())) x.setMonth(x.getMonth() + 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const bg = modal(pre.id ? "Editar tarefa recorrente" : "Nova tarefa recorrente", `<div class="fg">
    <div><label class="f">Título</label><input class="in" name="title" value="${esc(pre.title || "")}" placeholder="Ex.: Comprovante de investimento no Google Ads" required></div>
    <div><label class="f">Descrição / orientação para a unidade</label><textarea class="in" name="description" rows="3" placeholder="Ex.: Envie o comprovante (print ou PDF) do valor investido no mês.">${esc(pre.description || "")}</textarea></div>
    <div class="grid g2"><div><label class="f">Repetir</label><select class="in" name="every_months">${Object.entries(EVERY).map(([k, n]) => `<option value="${k}" ${+k === (pre.every_months || 1) ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div><label class="f">Dia do envio (1 a 28)</label><input class="in num" name="send_day" type="number" min="1" max="28" value="${pre.send_day || 1}" required></div></div>
    <div class="grid g2"><div><label class="f">Prazo para a unidade (dias após o envio, 1 a 31)</label><input class="in num" name="due_days" type="number" min="1" max="31" value="${pre.due_days || 5}" required></div>
      <div><label class="f">${pre.id ? "Próximo envio" : "Primeiro envio"}</label><input class="in" name="first_date" type="date" value="${esc(pre.next_run || nextDay(pre.send_day || 1))}" required></div></div>
    <div class="grid g2"><div><label class="f">Prioridade</label><select class="in" name="priority">${["alta", "media", "baixa"].map(p => `<option value="${p}" ${(pre.priority || "alta") === p ? "selected" : ""}>${p === "media" ? "média" : p}</option>`).join("")}</select></div>
      <div style="display:flex;flex-direction:column;gap:6px;justify-content:flex-end"><label class="small"><input type="checkbox" name="needs_proof" ${pre.needs_proof === 0 ? "" : "checked"}> Exigir comprovante (cobra até enviar)</label><label class="small"><input type="checkbox" name="active" ${pre.active === 0 ? "" : "checked"}> Ativa</label></div></div>
    <div><label class="f">Unidades</label><label class="small" style="margin-right:14px"><input type="radio" name="uall" value="1" ${allU ? "checked" : ""}> Todas as unidades (${us.length})</label><label class="small"><input type="radio" name="uall" value="0" ${allU ? "" : "checked"}> Escolher</label>
      <div id="rcUnits" class="fpick" style="margin-top:6px;${allU ? "display:none" : ""}">${us.map(u => `<label class="fp"><input type="checkbox" name="u" value="${u.id}" ${sel.includes(u.id) ? "checked" : ""}><span>${esc(u.name)}</span></label>`).join("")}</div></div>
    <p class="small muted" id="rcHint" style="margin:0"></p></div>`,
    async (o, f) => {
      const units = o.uall === "1" ? "all" : [...f.querySelectorAll("[name=u]:checked")].map(x => +x.value);
      const body = { title: o.title, description: o.description, every_months: +o.every_months, send_day: +o.send_day, due_days: +o.due_days, first_date: o.first_date, priority: o.priority, needs_proof: !!o.needs_proof, active: !!o.active, units };
      await api(pre.id ? `/tasks/recur/${pre.id}` : "/tasks/recur", { method: pre.id ? "PUT" : "POST", body }); toast("Tarefa recorrente salva"); setTimeout(recurList, 300); loadView();
    }, "Salvar");
  bg.querySelectorAll("[name=uall]").forEach(r => r.onchange = () => { bg.querySelector("#rcUnits").style.display = r.value === "1" && r.checked ? "none" : ""; });
  const hint = () => { const g = (n) => bg.querySelector(`[name=${n}]`).value; const fd = g("first_date"); if (!fd) return; const due = new Date(fd + "T12:00"); due.setDate(due.getDate() + (+g("due_days") || 0));
    bg.querySelector("#rcHint").textContent = `Primeiro envio em ${fd.split("-").reverse().join("/")}, prazo até ${due.toLocaleDateString("pt-BR")}. Depois: ${EVERY[g("every_months")].toLowerCase()}, sempre no dia ${g("send_day")}.`; };
  bg.querySelector("[name=send_day]").oninput = () => { const v = +bg.querySelector("[name=send_day]").value; if (v >= 1 && v <= 28 && !pre.id) bg.querySelector("[name=first_date]").value = nextDay(v); hint(); };
  ["due_days", "every_months", "first_date"].forEach(n => bg.querySelector(`[name=${n}]`).addEventListener("input", hint)); bg.querySelector("[name=every_months]").onchange = hint; hint();
}

views.sec = async () => {
  const [users, roles, units] = await Promise.all([api("/users"), api("/roles"), api("/units")]);
  const mods = [["units", "Unidades"], ["users", "Usuários"], ["tickets", "Chamados"], ["comms", "Comunicados"], ["tasks", "Tarefas"], ["checklist", "Checklist"], ["university", "Universidade"], ["security", "Segurança"]];
  const roleSel = state.roleSel || "franqueado"; const role = roles.find(r => r.key === roleSel);
  $("#view").innerHTML = hd("Usuários e segurança", "Cada usuário vê apenas as telas e a unidade da sua função.", `${can("security") ? '<button class="btn" id="logins">Histórico de login</button>' : ""}${can("users", 1) ? `<button class="btn p" id="newUser">${isNet() ? "+ Usuário" : "+ Solicitar usuário"}</button>` : ""}`) +
    `<div class="grid" style="grid-template-columns:${can("security") ? "1.2fr 1fr" : "1fr"}"><div class="card"><h3>Usuários <span class="sub">${users.length}</span></h3><div class="tw"><table><tr><th>Nome</th><th>Perfil</th><th>Escopo</th><th>Último acesso</th><th></th></tr>
      ${users.map(u => `<tr class="${can("users", 2) ? "rowc" : ""}" data-id="${u.id}"><td><b>${esc(u.name)}</b><br><span class="small muted">${esc(u.email)}</span></td><td>${esc(u.role_name)}</td><td class="small">${esc(u.unit_name || "Franqueadora")}</td><td class="small num">${dt(u.last_login)}</td><td>${u.approval === "pendente" ? `<span class="pill warn">pendente</span>${isNet() && can("users", 2) ? ` <button class="btn s" data-ap="${u.id}|1">Aprovar</button> <button class="btn s" data-ap="${u.id}|0">Recusar</button>` : ""}` : u.approval === "recusado" ? '<span class="pill n">recusado</span>' : u.active ? "" : '<span class="pill n">inativo</span>'}</td></tr>`).join("")}</table></div>
      ${isNet() ? "" : '<div class="small muted" style="margin-top:8px">Usuários solicitados ficam <b>pendentes</b> até a franqueadora aprovar. O usuário só consegue entrar após a aprovação.</div>'}</div>
    ${can("security") ? `<div class="card"><h3>Permissões por perfil <span class="sub"><select class="in" id="roleSel" style="width:auto;padding:3px 8px">${roles.map(r => `<option value="${r.key}" ${r.key === roleSel ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></span></h3>
      <div class="perm"><div class="h" style="text-align:left">Módulo</div><div class="h">Ver</div><div class="h">Inserir</div><div class="h">Editar</div><div class="h">Excluir</div>
      ${mods.map(([k, n]) => `<div>${n}</div>${[0, 1, 2, 3].map(i => `<div style="text-align:center"><input type="checkbox" data-perm="${k}|${i}" ${role.perms[k]?.[i] ? "checked" : ""} ${can("security", 2) && roleSel !== "admin" ? "" : "disabled"}></div>`).join("")}`).join("")}</div>
      <div class="small muted" style="margin-top:8px">Regra por dados: perfis de <b>unidade</b> (Franqueado, Técnico) só enxergam a própria unidade.</div></div>` : ""}</div>`;
  const form = (u = {}) => `<div class="fg"><div><label class="f">Nome</label><input class="in" name="name" value="${esc(u.name || "")}" required></div>
    <div><label class="f">E-mail</label><input class="in" name="email" type="email" value="${esc(u.email || "")}" ${u.id && !isNet() ? "disabled" : "required"}>${u.id && isNet() ? '<span class="small muted">É o e-mail de login. Ao trocar, a pessoa passa a entrar com o novo e-mail (a senha continua a mesma).</span>' : ""}</div>
    <div><label class="f">${u.id ? "Nova senha (deixe em branco para manter)" : "Senha"}</label><input class="in" name="password" type="text" ${u.id ? "" : "required minlength=8"}></div>
    <div class="grid g2"><div><label class="f">Perfil</label><select class="in" name="role_key">${roles.filter(r => isNet() || r.scope === "unit").map(r => `<option value="${r.key}" ${u.role_key === r.key ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select></div>
    <div><label class="f">Unidade</label><select class="in" name="unit_id" ${isNet() ? "" : "disabled"}><option value="">Franqueadora (sem unidade)</option>${opt(units, u.unit_id ?? (isNet() ? "" : state.me.unit_id))}</select></div></div>
    ${u.id ? `<div><label class="small"><input type="checkbox" name="active" ${u.active ? "checked" : ""}> Usuário ativo</label></div>` : ""}</div>`;
  $("#newUser") && ($("#newUser").onclick = () => modal(isNet() ? "Novo usuário" : "Solicitar novo usuário", form(), async o => { await api("/users", { method: "POST", body: { ...o, unit_id: o.unit_id || null } }); toast(isNet() ? "Usuário criado" : "Solicitação enviada à franqueadora"); loadView(); }));
  $("#view").querySelectorAll("[data-ap]").forEach(b => b.onclick = async (ev) => { ev.stopPropagation(); const [id, ap] = b.dataset.ap.split("|"); let reason = null; if (ap === "0") { reason = prompt("Motivo da recusa (opcional):"); if (reason === null) return; } await api(`/users/${id}/approval`, { method: "POST", body: { approve: ap === "1", reason } }); toast(ap === "1" ? "Cadastro aprovado" : "Cadastro recusado"); loadView(); });
  $("#view").querySelectorAll("tr.rowc").forEach(tr => tr.onclick = () => { const u = users.find(x => x.id == tr.dataset.id); modal("Editar usuário", form(u), async o => { await api(`/users/${u.id}`, { method: "PUT", body: { ...o, unit_id: o.unit_id || null, active: !!o.active } }); toast("Usuário atualizado"); loadView(); }); });
  const rs = $("#roleSel"); if (rs) rs.onchange = () => { state.roleSel = rs.value; loadView(); };
  $("#view").querySelectorAll("[data-perm]").forEach(cb => cb.onchange = async () => { const [k, i] = cb.dataset.perm.split("|"); role.perms[k] = role.perms[k] || [0, 0, 0, 0]; role.perms[k][+i] = cb.checked ? 1 : 0; await api(`/roles/${role.key}`, { method: "PUT", body: { perms: role.perms } }); toast(`Permissão atualizada: ${role.name}`); });
  const lg = $("#logins"); if (lg) lg.onclick = async () => { const rows = await api("/security/logins"); modal("Histórico de login", `<div class="tw"><table><tr><th>Quando</th><th>Usuário</th><th>IP</th><th></th></tr>${rows.map(x => `<tr><td class="small num">${dt(x.at)}</td><td>${esc(x.name || x.email || "—")}</td><td class="small num">${esc(x.ip || "")}</td><td>${x.ok ? '<span class="pill ok">ok</span>' : '<span class="pill bad">falha</span>'}</td></tr>`).join("")}</table></div>`, null); };
};

/* ---------- Boot ---------- */
async function boot() {
  const tk = location.hash.match(/task=(\d+)/); if (tk) { state.taskLink = +tk[1]; history.replaceState(null, "", location.pathname); } // link da tarefa enviado por e-mail/WhatsApp
  const lk = location.hash.match(/lib=(\d+)/); if (lk) { state.libLink = +lk[1]; history.replaceState(null, "", location.pathname); } // link de material enviado pela assistente no WhatsApp
  const m = location.hash.match(/reset=([\w-]{20,})/);
  if (m) { state.resetToken = m[1]; state.authMode = "reset"; state.me = null; return render(); } // link do e-mail
  try { state.me = await api("/me"); } catch { state.me = null; }
  render();
}
boot();
