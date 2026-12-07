/* Detecta Rede — formulário de avaliação no celular do franqueado (link /f/<token>, sem login) */
(() => {
  const token = location.pathname.split("/")[2];
  const API = `/api/pub/aval/${token}`;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const SV = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const IC = {
    cam: SV('<path d="M3 8a2 2 0 012-2h2l2-2h6l2 2h2a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><circle cx="12" cy="13" r="3.5"/>'),
    doc: SV('<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6"/>'),
    back: SV('<path d="M15 18l-6-6 6-6"/>'), go: SV('<path d="M9 18l6-6-6-6"/>'), x: SV('<path d="M18 6L6 18M6 6l12 12"/>'), check: SV('<path d="M20 6L9 17l-5-5"/>'),
    pin: SV('<path d="M12 21s-7-6.1-7-11a7 7 0 0114 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'), clock: SV('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    pen: SV('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>'), plus: SV('<path d="M12 5v14M5 12h14"/>'), alert: SV('<path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0zM12 9v4M12 17h.01"/>'),
  };
  const S = { data: null, screen: "home", gps: null, gpsErr: null, dirty: new Map(), timer: null, busy: false };
  const toast = m => { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._x); t._x = setTimeout(() => t.classList.remove("show"), 2800); };
  const dueTxt = s => s ? new Date(s.replace(" ", "T") + "Z").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";

  async function call(path, opts = {}) {
    const r = await fetch(API + path, { ...opts, headers: opts.raw ? opts.headers : { "Content-Type": "application/json" }, body: opts.raw ? opts.body : opts.body ? JSON.stringify(opts.body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || "Falha de conexão. Tente de novo."); e.status = r.status; throw e; }
    return j;
  }

  /* --------- GPS --------- */
  if ("geolocation" in navigator) navigator.geolocation.watchPosition(p => { S.gps = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }; S.gpsErr = null; const g = $("#gpsLine"); if (g) g.outerHTML = gpsLine(); },
    e => { S.gpsErr = e.code === 1 ? "Localização bloqueada. Libere nas configurações do navegador." : "Sem sinal de localização."; const g = $("#gpsLine"); if (g) g.outerHTML = gpsLine(); }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
  else S.gpsErr = "Este celular não informa a localização.";
  const gpsLine = () => S.gps ? `<div class="gps" id="gpsLine">${IC.pin} Localização ativa (±${Math.round(S.gps.acc)} m). As fotos levam data, hora e local.</div>`
    : `<div class="gps ${S.gpsErr ? "bad" : ""}" id="gpsLine">${IC.pin} ${S.gpsErr || "Buscando localização… aceite o pedido do navegador."}</div>`;

  /* --------- regras locais (iguais às do servidor) --------- */
  const done = it => {
    if (it.answer === "texto" || it.answer === "data") return !!(it.text_value && String(it.text_value).trim());
    if (it.answer === "assinatura") return it.files.length > 0;
    if (!it.value) return false;
    if (it.value === "sim" && it.evidence !== "nenhuma" && !it.files.length) return false;
    if (it.value === "sim" && it.needs_validity && !it.valid_until) return false;
    if (it.value === "nao" && !(it.note && it.note.trim())) return false;
    return true;
  };
  const missingTxt = it => {
    if (it.answer === "assinatura") return "Falta a assinatura";
    if (it.answer !== "simnao") return "Preencha o campo";
    if (!it.value) return "Marque Sim, Não ou N/A";
    if (it.value === "sim" && it.evidence !== "nenhuma" && !it.files.length) return it.evidence === "documento" ? "Falta o documento" : "Falta a foto";
    if (it.value === "sim" && it.needs_validity && !it.valid_until) return "Falta a data de validade";
    if (it.value === "nao" && !(it.note && it.note.trim())) return "Explique o que aconteceu";
    return "";
  };
  const forms = () => { const m = new Map(); for (const s of S.data.sheets) { if (!m.has(s.form_id)) m.set(s.form_id, { form_id: s.form_id, name: s.form_name, ord: s.form_ord, per: s.per, desc: s.form_description, label: s.subject_label, sheets: [] }); m.get(s.form_id).sheets.push(s); } return [...m.values()].sort((a, b) => a.ord - b.ord); };
  const sheetMissing = s => s.per !== "unidade" && !(s.subject && s.subject.trim());
  const stat = f => { let t = 0, d = 0; for (const s of f.sheets) { if (s.per !== "unidade" && S.data.status !== "correcao") { t++; if (!sheetMissing(s)) d++; } for (const it of s.items) { if (S.data.status === "correcao" && !it.editable) continue; t++; if (done(it)) d++; } } return { t, d }; };
  const total = () => forms().reduce((a, f) => { const s = stat(f); a.t += s.t; a.d += s.d; return a; }, { t: 0, d: 0 });
  const findItem = aid => { for (const s of S.data.sheets) for (const it of s.items) if (it.answer_id === aid) return { s, it }; return {}; };

  /* --------- telas --------- */
  function header(sub, back) {
    const tt = total(); const pct = tt.t ? Math.round(tt.d / tt.t * 100) : 0;
    return `<header><div class="hrow">${back ? `<button class="back" data-nav="home" aria-label="Voltar">${IC.back}</button>` : `<div class="mk">d</div>`}<div class="ht"><b>${esc(S.data.period || "Avaliação da unidade")}</b><small>${esc(S.data.unit_name)} · responder até ${dueTxt(S.data.due_at)}</small></div></div>
      ${sub ? `<div class="sub">${sub}</div>` : ""}<div class="prog"><div><i id="pbar" style="width:${pct}%"></i></div><span id="ptxt">${tt.d} de ${tt.t}</span></div></header>`;
  }
  function render(keepScroll) {
    const y = window.scrollY; const d = S.data; const app = $("#app");
    if (d.status === "em_revisao") app.innerHTML = endScreen("", IC.check, "Avaliação enviada", `Obrigado! A franqueadora vai revisar as evidências. Se precisar de alguma foto nova, você recebe o aviso e este mesmo link abre os itens para corrigir.`, `Assinado por ${esc(d.signer_name || "")}.`);
    else if (d.status === "fechado") app.innerHTML = endScreen("", IC.check, "Avaliação fechada", `A franqueadora já fechou esta avaliação. Veja a nota e o plano de ação no Detecta Rede.`);
    else if (d.expired) app.innerHTML = endScreen("r", IC.clock, "Prazo vencido", `O prazo deste link terminou em ${dueTxt(d.due_at)}. Peça à franqueadora para prorrogar: o que você já respondeu fica salvo.`);
    else if (S.screen === "home") app.innerHTML = home();
    else if (S.screen === "send") app.innerHTML = sendScreen();
    else app.innerHTML = formScreen(+S.screen);
    if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
  }
  const endScreen = (cls, ic, t, p, p2 = "") => `<header><div class="hrow"><div class="mk">d</div><div class="ht"><b>${esc(S.data.period || "Avaliação da unidade")}</b><small>${esc(S.data.unit_name)}</small></div></div></header>
    <main><div class="center"><div class="big-ic ${cls}">${ic}</div><h1>${t}</h1><p>${p}</p>${p2 ? `<p>${p2}</p>` : ""}</div></main>`;
  function home() {
    const d = S.data, fs = forms(), tt = total(), corr = d.status === "correcao";
    return `${header("")}<main>
      <div class="card intro"><h1>${corr ? "Correção pedida" : "Olá! Vamos começar"}</h1><p>${corr ? "A franqueadora pediu nova evidência nos itens em amarelo. Só eles estão abertos. Corrija e envie de novo." : "Abra cada formulário, marque Sim, Não ou N/A e tire as fotos na hora, pela câmera. Tudo é salvo sozinho: pode parar e continuar depois pelo mesmo link."}</p>
        ${d.note ? `<p style="margin-top:8px"><b>Recado da franqueadora:</b> ${esc(d.note)}</p>` : ""}<div style="margin-top:10px">${gpsLine()}</div></div>
      ${fs.filter(f => !corr || stat(f).t > 0).map(f => { const s = stat(f); const ok = s.t && s.d === s.t; return `<button class="fl ${ok ? "done" : ""}" data-nav="${f.form_id}"><span class="n">${ok ? IC.check : f.ord}</span><span style="flex:1;min-width:0"><b>${esc(f.name)}</b><small>${s.d} de ${s.t} ${f.per !== "unidade" ? `· ${f.sheets.length} ficha${f.sheets.length > 1 ? "s" : ""}` : ""}${corr && s.t ? " para corrigir" : ""}</small><span class="mini" style="display:block"><i style="width:${s.t ? s.d / s.t * 100 : 100}%"></i></span></span><span class="go">${IC.go}</span></button>`; }).join("")}
    </main><footer><button class="btn p" data-nav="send" ${tt.d === tt.t ? "" : ""}>${tt.d === tt.t ? "Revisar e enviar" : `Enviar (faltam ${tt.t - tt.d})`}</button></footer>`;
  }
  function formScreen(fid) {
    const fs = forms(), i = fs.findIndex(f => f.form_id === fid), f = fs[i]; if (!f) { S.screen = "home"; return home(); }
    const corr = S.data.status === "correcao"; const next = fs.slice(i + 1).find(x => !corr || stat(x).t > 0);
    const noun = f.per === "veiculo" ? "veículo" : "colaborador";
    return `${header(`${f.ord} · ${esc(f.name)}`, true)}<main>
      ${f.desc ? `<div class="hint" style="margin:0 4px">${esc(f.desc)}</div>` : ""}
      ${f.sheets.map((s, si) => `${f.per !== "unidade" ? `<div class="secl">${esc(noun)} ${si + 1}</div><div class="it subj"><label class="f">${esc(f.label || "Identificação")}<input class="in" data-subj="${s.id}" value="${esc(s.subject || "")}" placeholder="${f.per === "veiculo" ? "Ex.: ABC1D23" : "Nome completo"}" ${corr ? "disabled" : ""}></label>
          ${f.sheets.length > 1 && !corr ? `<button class="btn s" data-delsheet="${s.id}" style="align-self:flex-start">${IC.x} Remover este ${noun}</button>` : ""}</div>` : ""}
        ${s.items.map(it => itemHtml(it)).join("")}`).join("")}
      ${f.per !== "unidade" && !corr ? `<button class="addsheet" data-addsheet="${f.form_id}">${IC.plus} Adicionar outro ${noun}</button>` : ""}
    </main><footer><button class="btn" data-nav="home">Lista</button>${next ? `<button class="btn p" data-nav="${next.form_id}">Próximo: ${esc(next.name)}</button>` : `<button class="btn p" data-nav="send">Revisar e enviar</button>`}</footer>`;
  }
  function itemHtml(it) {
    const lock = !it.editable, redo = it.review === "nova_foto" || it.review === "corrigido";
    const showEv = it.answer === "simnao" && (it.value === "nao" || (it.value === "sim" && it.evidence !== "nenhuma"));
    const isDoc = it.evidence === "documento" && it.value === "sim";
    const video = /v[íi]deo/i.test(it.hint || "");
    const thumbs = it.files.map(f => { const m = f.meta || {}; const t = m.taken_at || m.received_at; const lbl = `${t ? new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""}${m.lat != null ? " · GPS ok" : ""}`;
      const del = lock ? "" : `<button class="del" data-delfile="${f.id}" aria-label="Apagar">${IC.x}</button>`;
      return f.mime.startsWith("image/") ? `<div class="th" style="background-image:url('${API}/files/${f.id}')"><span>${lbl}</span>${del}</div>` : `<div class="th doc">${IC.doc}<span style="background:none;color:inherit">${f.mime.startsWith("video/") ? "vídeo" : "PDF"}</span>${del}</div>`; }).join("");
    const camBtn = lock ? "" : `<label class="cam">${isDoc ? IC.doc : IC.cam}<span>${isDoc ? "Documento" : it.value === "nao" ? "Foto do problema" : "Tirar foto"}</span><input type="file" data-up="${it.answer_id}" data-src="${isDoc ? "arquivo" : "camera"}" accept="${isDoc ? "image/*,application/pdf" : video ? "image/*,video/*" : "image/*"}" ${isDoc ? "" : 'capture="environment"'}></label>`;
    const miss = !done(it) && (it.value || it.text_value || it.files.length) ? missingTxt(it) : "";
    return `<div class="it ${redo ? "redo" : ""} ${lock ? "locked" : ""} ${done(it) ? "ok" : ""}" id="it${it.answer_id}">
      <div class="ih"><span class="o">${it.ord}</span><div class="t">${esc(it.text)}</div>${it.critical ? '<span class="tag c">CRÍTICO</span>' : ""}</div>
      ${it.hint ? `<div class="hint">${esc(it.hint)}</div>` : ""}
      ${redo ? `<div class="rc"><b>Franqueadora:</b> ${esc(it.review_comment || "envie uma nova evidência")}${it.review === "corrigido" ? "<br><b>Corrigido.</b> Pode enviar." : ""}</div>` : ""}
      ${it.answer === "simnao" ? `<div class="yn">${[["sim", "Sim"], ["nao", "Não"], ["na", "N/A"]].map(([v, n]) => `<button class="${v}" data-v="${v}" data-a="${it.answer_id}" aria-pressed="${it.value === v}" ${lock ? "disabled" : ""}>${n}</button>`).join("")}</div>` : ""}
      ${it.answer === "texto" ? `<input class="in" data-tv="${it.answer_id}" value="${esc(it.text_value || "")}" placeholder="Escreva aqui" ${lock ? "disabled" : ""}>` : ""}
      ${it.answer === "data" ? `<input class="in" type="date" data-tv="${it.answer_id}" value="${esc(it.text_value || "")}" ${lock ? "disabled" : ""}>` : ""}
      ${it.answer === "assinatura" ? `<div class="ph">${thumbs}${lock ? "" : `<button class="cam" data-sign="${it.answer_id}">${IC.pen}<span>${it.files.length ? "Assinar de novo" : "Assinar na tela"}</span></button>`}</div>` : ""}
      ${it.value === "nao" ? `<label class="f">O que aconteceu? <textarea class="in" rows="2" data-note="${it.answer_id}" placeholder="Explique em poucas palavras e o que vai ser feito" ${lock ? "disabled" : ""}>${esc(it.note || "")}</textarea></label>` : ""}
      ${it.value === "sim" && it.needs_validity ? `<label class="f">Validade <input class="in" type="date" data-vu="${it.answer_id}" value="${esc(it.valid_until || "")}" ${lock ? "disabled" : ""}></label>` : ""}
      ${showEv ? `<div class="ph">${thumbs}${it.files.length < 6 ? camBtn : ""}</div>` : ""}
      ${it.critical && it.value === "nao" ? `<div class="warn">Item crítico: abre plano de ação ao enviar</div>` : ""}
      ${miss ? `<div class="miss">${esc(miss)}</div>` : ""}
    </div>`;
  }
  function sendScreen() {
    const fs = forms(), tt = total(); const missing = [];
    for (const f of fs) for (const s of f.sheets) { if (sheetMissing(s)) missing.push([f.form_id, `${f.name}: falta ${s.subject_label || "a identificação"}`]); for (const it of s.items) if (!(S.data.status === "correcao" && !it.editable) && !done(it)) missing.push([f.form_id, `${f.name}${s.subject ? " (" + s.subject + ")" : ""} · ${it.ord}: ${missingTxt(it)}`]); }
    return `${header("Revisar e enviar", true)}<main>
      ${missing.length ? `<div class="card"><b>Faltam ${missing.length} item(ns)</b><div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">${missing.slice(0, 12).map(([fid, t]) => `<button class="fl" data-nav="${fid}" style="padding:10px"><span style="flex:1;font-size:13.5px">${esc(t)}</span><span class="go">${IC.go}</span></button>`).join("")}${missing.length > 12 ? `<small class="hint">e mais ${missing.length - 12}…</small>` : ""}</div></div>`
        : `<div class="card"><b style="color:var(--greenink)">Tudo respondido.</b><p class="hint" style="margin:6px 0 0">Confira e confirme abaixo. Depois de enviar, só a franqueadora pode reabrir.</p></div>`}
      <div class="card" style="display:flex;flex-direction:column;gap:12px"><label class="f">Seu nome completo<input class="in" id="signer" autocomplete="name" value="${esc(S.data.signer_name || "")}" placeholder="Responsável pela unidade"></label>
        <label class="chk"><input type="checkbox" id="agree"> Confirmo que as respostas, fotos e documentos são verdadeiros e foram feitos na unidade. Vale como registro do contrato de franquia.</label></div>
    </main><footer><button class="btn" data-nav="home">Lista</button><button class="btn p" id="sendBtn" ${missing.length ? "disabled" : ""}>Enviar para a franqueadora</button></footer>`;
  }
  function refreshProgress() {
    const tt = total(); const b = $("#pbar"), t = $("#ptxt"); if (b) b.style.width = (tt.t ? Math.round(tt.d / tt.t * 100) : 0) + "%"; if (t) t.textContent = `${tt.d} de ${tt.t}`;
  }
  const rerenderItem = aid => { const { it } = findItem(aid); const el = $(`#it${aid}`); if (it && el) el.outerHTML = itemHtml(it); refreshProgress(); };

  /* --------- salvar --------- */
  function queue(aid) { S.dirty.set(aid, true); clearTimeout(S.timer); S.timer = setTimeout(flush, 700); }
  const subjDirty = new Map();
  async function flush() {
    clearTimeout(S.timer); if (!S.dirty.size && !subjDirty.size) return;
    const answers = [...S.dirty.keys()].map(aid => { const { it } = findItem(aid); return { answer_id: aid, value: it.value, text_value: it.text_value, note: it.note, valid_until: it.valid_until }; });
    const subjects = [...subjDirty.entries()].map(([sheet_id, subject]) => ({ sheet_id, subject }));
    S.dirty.clear(); subjDirty.clear();
    try { const r = await call("/answers", { method: "PUT", body: { answers, subjects } }); mergeFiles(r); }
    catch (e) { toast(e.message); if (e.status === 409 || e.status === 410) { await load(); } }
  }
  function mergeFiles(r) { // mantém o que o usuário digitou; atualiza status/arquivos vindos do servidor
    S.data.status = r.status; S.data.expired = r.expired;
    for (const s of r.sheets) { const ls = S.data.sheets.find(x => x.id === s.id); if (!ls) continue; for (const it of s.items) { const li = ls.items.find(x => x.answer_id === it.answer_id); if (li) { li.files = it.files; li.review = it.review; li.editable = it.editable; } } }
  }

  async function compress(file) {
    if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); const max = 1800; const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      if (k === 1 && file.size < 1.5e6) return file;
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, "image/jpeg", .82)); return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
    } catch { return file; }
  }
  async function upload(aid, file, srcHint) {
    if (S.busy) return toast("Aguarde o envio anterior terminar"); S.busy = true;
    const el = $(`#it${aid}`); if (el) el.insertAdjacentHTML("beforeend", '<div class="up" id="upMsg">Enviando…</div>');
    try {
      await flush();
      const fresh = Date.now() - (file.lastModified || 0) < 3 * 60e3; // foto acabou de ser tirada
      const src = srcHint === "assinatura" ? "assinatura" : srcHint === "camera" && fresh ? "camera" : "arquivo";
      const f2 = await compress(file);
      const q = new URLSearchParams({ answer_id: aid, filename: file.name || "foto.jpg", source: src, file_ts: String(file.lastModified || "") , taken_at: new Date().toISOString() });
      if (S.gps && Date.now() - S.gps.at < 5 * 60e3) { q.set("lat", S.gps.lat); q.set("lng", S.gps.lng); q.set("acc", S.gps.acc); }
      const r = await call(`/files?${q}`, { method: "POST", raw: true, headers: { "Content-Type": f2.type || "application/octet-stream" }, body: f2 });
      mergeFiles(r); rerenderItem(aid); toast(src === "camera" || src === "assinatura" ? "Foto salva" : "Arquivo salvo");
      if (srcHint === "camera" && src !== "camera") toast("Arquivo da galeria: a franqueadora pode pedir uma foto tirada na hora");
    } catch (e) { toast(e.message); $("#upMsg")?.remove(); }
    finally { S.busy = false; }
  }

  /* --------- assinatura --------- */
  function signPad(aid) {
    const bg = document.createElement("div"); bg.className = "sig-bg";
    bg.innerHTML = `<div class="sig"><b>Assinatura do colaborador</b><div class="hint" style="margin-top:4px">Assine com o dedo dentro do quadro.</div><canvas></canvas><div style="display:flex;gap:8px"><button class="btn" data-c="x">Cancelar</button><button class="btn" data-c="clr">Limpar</button><button class="btn p" data-c="ok">Salvar</button></div></div>`;
    document.body.appendChild(bg);
    const cv = bg.querySelector("canvas"), r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; cv.width = r.width * dpr; cv.height = r.height * dpr;
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#141A33"; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, r.width, r.height);
    let draw = false, any = false; const pt = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    cv.onpointerdown = e => { draw = true; any = true; cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pt(e)); };
    cv.onpointermove = e => { if (!draw) return; ctx.lineTo(...pt(e)); ctx.stroke(); };
    cv.onpointerup = () => { draw = false; };
    bg.onclick = async e => { const c = e.target.closest("[data-c]")?.dataset.c; if (!c) return;
      if (c === "x") bg.remove();
      if (c === "clr") { ctx.fillRect(0, 0, r.width, r.height); any = false; }
      if (c === "ok") { if (!any) return toast("Assine antes de salvar"); const blob = await new Promise(res => cv.toBlob(res, "image/png")); bg.remove(); upload(aid, new File([blob], "assinatura.png", { type: "image/png", lastModified: Date.now() }), "assinatura"); } };
  }

  /* --------- eventos --------- */
  document.addEventListener("click", async e => {
    const nav = e.target.closest("[data-nav]"); if (nav) { await flush(); S.screen = nav.dataset.nav; return render(); }
    const yn = e.target.closest("[data-v]"); if (yn) { const aid = +yn.dataset.a; const { it } = findItem(aid); it.value = it.value === yn.dataset.v ? null : yn.dataset.v; queue(aid); rerenderItem(aid); return; }
    const sg = e.target.closest("[data-sign]"); if (sg) return signPad(+sg.dataset.sign);
    const df = e.target.closest("[data-delfile]"); if (df) { e.preventDefault(); if (!confirm("Apagar este arquivo?")) return; try { await flush(); const r = await call(`/files/${df.dataset.delfile}`, { method: "DELETE" }); mergeFiles(r); const aid = +df.closest(".it").id.slice(2); rerenderItem(aid); } catch (x) { toast(x.message); } return; }
    const as = e.target.closest("[data-addsheet]"); if (as) { try { await flush(); S.data = await call("/sheets", { method: "POST", body: { form_id: +as.dataset.addsheet } }); render(true); setTimeout(() => { const ins = document.querySelectorAll("[data-subj]"); ins[ins.length - 1]?.focus(); }, 50); } catch (x) { toast(x.message); } return; }
    const ds = e.target.closest("[data-delsheet]"); if (ds) { if (!confirm("Remover esta ficha e as fotos dela?")) return; try { await flush(); S.data = await call(`/sheets/${ds.dataset.delsheet}`, { method: "DELETE" }); render(true); } catch (x) { toast(x.message); } return; }
    if (e.target.closest("#sendBtn")) {
      const name = $("#signer").value.trim(); if (name.length < 3) return toast("Escreva seu nome completo");
      if (!$("#agree").checked) return toast("Marque a confirmação");
      const b = $("#sendBtn"); b.disabled = true; b.textContent = "Enviando…";
      try { await flush(); S.data = await call("/submit", { method: "POST", body: { signer_name: name, agree: true } }); render(); }
      catch (x) { toast(x.message); b.disabled = false; b.textContent = "Enviar para a franqueadora"; }
    }
  });
  document.addEventListener("input", e => {
    const t = e.target, get = k => +t.dataset[k];
    if (t.dataset.tv) { const { it } = findItem(get("tv")); it.text_value = t.value; queue(it.answer_id); markDone(it); }
    if (t.dataset.note) { const { it } = findItem(get("note")); it.note = t.value; queue(it.answer_id); markDone(it); }
    if (t.dataset.vu) { const { it } = findItem(get("vu")); it.valid_until = t.value; queue(it.answer_id); markDone(it); }
    if (t.dataset.subj) { const s = S.data.sheets.find(x => x.id === get("subj")); s.subject = t.value; subjDirty.set(s.id, t.value); clearTimeout(S.timer); S.timer = setTimeout(flush, 700); refreshProgress(); }
  });
  const markDone = it => { const el = $(`#it${it.answer_id}`); if (el) { el.classList.toggle("ok", done(it)); const m = el.querySelector(".miss"); if (m && done(it)) m.remove(); } refreshProgress(); };
  document.addEventListener("change", e => { const t = e.target; if (t.dataset.up && t.files?.[0]) { const f = t.files[0]; upload(+t.dataset.up, f, t.dataset.src); t.value = ""; } });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  window.addEventListener("pagehide", () => flush());

  async function load() {
    try { S.data = await call(""); render(); }
    catch (e) { $("#app").innerHTML = `<main><div class="center"><div class="big-ic r">${IC.alert}</div><h1>Não foi possível abrir</h1><p>${esc(e.message)}</p></div></main>`; }
  }
  load();
})();
