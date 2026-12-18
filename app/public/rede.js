/* Detecta Rede — painel novo, avaliações com evidência, nota mensal (Manual de Gestão), telas em breve. Carrega após app.js e modules.js */

const LV = { diamante: "Diamante", ouro: "Ouro", prata: "Prata", atencao: "Atenção" };
const lvl = (n, big) => n ? `<span class="lvl ${n}${big ? " big" : ""}">${LV[n]}</span>` : '<span class="lvl none">Sem nota</span>';
const firstName = () => esc((state.me?.name || "").split(" ")[0]);
const monthLabel = m => m ? new Date(m + "-15T12:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : "—";
const dday = s => { if (!s) return "—"; const t = P(s); return t.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); };
const daysTo = s => Math.ceil((new Date((s.length === 10 ? s + "T23:59:59" : s.replace(" ", "T") + "Z")) - Date.now()) / 864e5);
const nf = v => v == null ? "—" : (Math.round(v * 10) / 10).toLocaleString("pt-BR");
const tone = v => v == null ? "n" : v >= 90 ? "ok" : v >= 80 ? "mid" : v >= 70 ? "warn" : "bad";
const greet = () => { const h = new Date().getHours(); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; };
const copyText = async (t, msg = "Copiado") => { try { await navigator.clipboard.writeText(t); toast(msg); } catch { prompt("Copie o texto:", t); } };
const waLink = (phone, text) => { const d = String(phone || "").replace(/\D/g, ""); const num = d ? (d.length <= 11 ? "55" + d : d) : ""; return `https://wa.me/${num}?text=${encodeURIComponent(text)}`; };
const AV_ST = { enviado: ["Link enviado", "n"], respondendo: ["Respondendo", "info"], em_revisao: ["Em revisão", "warn"], correcao: ["Correção pedida", "warn"], fechado: ["Fechada", "ok"] };
const avSt = r => r.expired ? '<span class="pill bad">Prazo vencido</span>' : `<span class="pill ${AV_ST[r.status][1]}">${AV_ST[r.status][0]}</span>`;
const tile = (icon, label, value, sub, cls = "") => `<div class="card tile ${cls}"><div class="ti-ic">${icon}</div><div><div class="l">${label}</div><div class="v">${value}</div>${sub ? `<div class="d">${sub}</div>` : ""}</div></div>`;
const quarter = () => { const d = new Date(); return `${Math.floor(d.getMonth() / 3) + 1}º trimestre ${d.getFullYear()}`; };

/* =====================================================================
   PAINEL
   ===================================================================== */
views.dash = async () => {
  const [dd, pn] = await Promise.all([api("/dashboard"), api("/painel")]);
  const n = (arr, k) => arr.find(x => x.status === k)?.n || 0;
  const openT = n(dd.tickets, "aberto") + n(dd.tickets, "andamento") + n(dd.tickets, "aguardando");
  state.counts = { tk: openT, task: n(dd.tasks, "aberta") + n(dd.tasks, "andamento"), com: dd.comms.filter(c => !c.read_by_me).length, sec: dd.pendingUsers || 0, aval: isNet() ? pn.aval.review : pn.aval.open };
  $("#sb").querySelectorAll(".nav").forEach(b => { const c = state.counts[b.dataset.k]; b.querySelector(".cnt")?.remove(); if (c) b.insertAdjacentHTML("beforeend", `<span class="cnt">${c}</span>`); });
  const rk = pn.ranking, rows = rk.rows.filter(r => r.nota != null);
  const avg = rows.length ? rows.reduce((a, r) => a + r.nota, 0) / rows.length : null;
  const levelCount = k => rows.filter(r => r.nivel === k).length;
  const att = attentionList(pn, dd);
  const today = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

  if (!isNet()) return dashUnit(dd, pn, openT, att, today);

  $("#view").innerHTML = `<div class="hd"><div><div class="eyebrow">Painel da rede · ${today}</div><h2>${greet()}, ${firstName()}</h2><p>O que precisa de atenção hoje na rede Detecta.</p></div>
      <div class="act"><button class="btn" data-go="gest">${IC.star} Lançar nota do mês</button><button class="btn p" data-go="aval" data-new="1">${IC.plus} Nova avaliação</button></div></div>
    <div class="grid g4">
      ${tile(I.units, "Unidades ativas", n(pn.unitsByStatus, "ativa"), n(pn.unitsByStatus, "implantacao") ? `+${n(pn.unitsByStatus, "implantacao")} em implantação` : `${dd.totalUsers} usuários ativos`, "t-navy")}
      ${tile(I.gest, `Nota média · ${rk.month ? monthLabel(rk.month) : "sem nota"}`, nf(avg), avg == null ? "Lance a primeira nota mensal" : lvl(nivelJs(avg, rk.config)), "t-green")}
      ${tile(I.aval, "Avaliações", `${pn.aval.open} <small>abertas</small>`, `${pn.aval.review} para revisar${pn.aval.overdue.length ? ` · <b class="tbad">${pn.aval.overdue.length} vencida${pn.aval.overdue.length > 1 ? "s" : ""}</b>` : ""}`, "t-amber")}
      ${tile(I.tk, "Chamados abertos", openT, dd.sla.late ? `<b class="tbad">${dd.sla.late} fora do prazo</b>` : "Todos no prazo", "t-blue")}
    </div>
    <div class="grid dash2">
      <div class="card"><h3>Ranking das unidades <span class="sub">${rk.month ? monthLabel(rk.month) : ""}</span></h3>
        ${rows.length ? `<div class="rank">${rk.rows.map((r, i) => `<div class="rk"><span class="pos">${r.nota != null ? i + 1 : "–"}</span><div class="nm"><b>${esc(r.unit_name)}</b><small>${r.weakest ? `Pilar mais fraco: ${esc(r.weakest)}` : "Sem nota no mês"}</small></div>
          ${lvl(r.nivel)}<div class="bar"><i class="${tone(r.nota)}" style="width:${r.nota ?? 0}%"></i></div><span class="nt">${nf(r.nota)}</span>${trend(r)}</div>`).join("")}</div>`
        : `<div class="empty">${IC.star}<p>Nenhuma nota lançada ainda.</p><button class="btn p" data-go="gest">Lançar a nota do mês</button></div>`}
        <div class="legend lv-leg">${["diamante", "ouro", "prata", "atencao"].map(k => `${lvl(k)} <span>${levelCount(k)}</span>`).join("")}<span class="muted small">Faixas: Diamante ≥ ${rk.config.niveis.diamante} · Ouro ≥ ${rk.config.niveis.ouro} · Prata ≥ ${rk.config.niveis.prata}</span></div></div>
      <div class="card"><h3>Precisa de atenção <span class="sub">${att.length}</span></h3>${att.length ? `<div class="att">${att.join("")}</div>` : `<div class="empty">${IC.check}<p>Nada pendente. Rede em dia.</p></div>`}</div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3>Pilares da rede <span class="sub">média das unidades</span></h3>${pilaresHtml(rk.pilares)}</div>
      <div class="card"><h3>Vencimentos de documentos <span class="sub">próximos 30 dias</span></h3>${validHtml(pn.validades, true)}</div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3>Últimos comunicados</h3>${commsHtml(dd.comms)}</div>
      <div class="card"><h3>Atividade recente</h3>${dd.activity.length ? `<ul class="timeline">${dd.activity.slice(0, 8).map(a => `<li>${esc(a.message)}<small>${dt(a.at)}${a.user_name ? " · " + esc(a.user_name) : ""}${a.unit_name ? " · " + esc(a.unit_name) : ""}</small></li>`).join("")}</ul>` : '<div class="empty">Sem atividade ainda.</div>'}</div>
    </div>`;
  bindDash();
};
const nivelJs = (v, cfg) => v == null ? null : v >= cfg.niveis.diamante ? "diamante" : v >= cfg.niveis.ouro ? "ouro" : v >= cfg.niveis.prata ? "prata" : "atencao";
const trend = r => { if (r.nota == null || r.prev == null) return '<span class="tr"></span>'; const d = Math.round((r.nota - r.prev) * 10) / 10; return `<span class="tr ${d > 0 ? "up" : d < 0 ? "dn" : ""}" title="Mês anterior: ${nf(r.prev)}">${d > 0 ? "+" : ""}${d === 0 ? "=" : nf(d)}</span>`; };
const pilaresHtml = (pil, scores) => `<div class="pil">${pil.map(p => { const v = scores ? (Number.isFinite(+scores[p.key]) && scores[p.key] !== "" ? +scores[p.key] : null) : p.avg;
  return `<div class="pl"><div class="pl-h"><b>${esc(p.name)}</b><span class="muted small">peso ${p.weight}</span><span class="pl-v ${tone(v)}">${nf(v)}</span></div><div class="bar lg"><i class="${tone(v)}" style="width:${v ?? 0}%"></i></div></div>`; }).join("")}</div>`;
const validHtml = (list, showUnit) => list.length ? `<div class="vl">${list.map(v => { const dn = daysTo(v.valid_until); return `<div class="vi"><span class="vd ${dn < 0 ? "bad" : dn <= 15 ? "warn" : "n"}"><b>${dn < 0 ? "vencido" : dn === 0 ? "hoje" : dn + " d"}</b><small>${d(v.valid_until)}</small></span><div><b>${esc(v.text)}</b><small>${showUnit ? esc(v.unit_name) + " · " : ""}${esc(v.form_name)}${v.subject ? " · " + esc(v.subject) : ""}</small></div></div>`; }).join("")}</div>`
  : `<div class="empty small">Nenhum vencimento nos próximos 30 dias. As validades entram pelos formulários de avaliação.</div>`;
const commsHtml = list => list.length ? list.map(c => `<div class="post"><b>${esc(c.title)}</b><div class="m">${dt(c.published_at)} · ${c.reads} confirmações</div>${c.read_by_me ? `<span class="pill ok">${IC.check} Lido</span>` : `<button class="btn p s" data-ack="${c.id}">Confirmar leitura</button>`}</div>`).join("") : '<div class="empty">Nenhum comunicado ainda.</div>';
function attentionList(pn, dd) {
  const a = [], it = (cls, icon, title, sub, go, extra = "") => `<button class="ai ${cls}" data-go="${go}" ${extra}><span class="ai-ic">${icon}</span><span><b>${title}</b><small>${sub}</small></span></button>`;
  pn.lateTickets.forEach(t => a.push(it("bad", IC.clock, `Chamado #${t.id} fora do prazo`, `${esc(t.unit_name)} · ${esc(t.title)}`, "tk", `data-tksel="${t.id}"`)));
  pn.aval.overdue.forEach(r => a.push(it("bad", IC.aval || I.aval, `Avaliação vencida`, `${esc(r.unit_name)} · venceu em ${dday(r.due_at)}`, "aval", `data-av="${r.id}"`)));
  pn.aval.in_review.forEach(r => a.push(it("warn", IC.eye, `Avaliação para revisar`, `${esc(r.unit_name)} enviou as evidências`, "aval", `data-av="${r.id}"`)));
  pn.aval.due_soon.forEach(r => a.push(it("warn", IC.clock, `Avaliação vence em breve`, `${esc(r.unit_name)} · até ${dday(r.due_at)}`, "aval", `data-av="${r.id}"`)));
  pn.validades.filter(v => daysTo(v.valid_until) <= 7).forEach(v => a.push(it(daysTo(v.valid_until) < 0 ? "bad" : "warn", IC.file, `${esc(v.text)}`, `${esc(v.unit_name)} · ${daysTo(v.valid_until) < 0 ? "vencido" : "vence"} em ${d(v.valid_until)}`, "aval")));
  if (pn.lateTasks) a.push(it("warn", I.task, `${pn.lateTasks} tarefa${pn.lateTasks > 1 ? "s" : ""} atrasada${pn.lateTasks > 1 ? "s" : ""}`, "Planos de ação fora do prazo", "task"));
  if (dd.pendingUsers) a.push(it("info", I.sec, `${dd.pendingUsers} acesso${dd.pendingUsers > 1 ? "s" : ""} aguardando aprovação`, "Pedidos de usuário das unidades", "sec"));
  return a;
}
function dashUnit(dd, pn, openT, att, today) {
  const me = pn.ranking.rows[0], pend = null;
  $("#view").innerHTML = `<div class="hd"><div><div class="eyebrow">${esc(state.me.unit_name || "")} · ${today}</div><h2>${greet()}, ${firstName()}</h2><p>Sua nota, suas pendências e os avisos da franqueadora.</p></div></div>
    <div class="grid dash2">
      <div class="card hero"><div class="hero-l"><div class="l">Nota de ${monthLabel(pn.ranking.month)}</div><div class="hero-v">${nf(me?.nota)}</div>${lvl(me?.nivel, true)}
        ${me?.weakest ? `<p class="small">Pilar para melhorar: <b>${esc(me.weakest)}</b></p>` : `<p class="small muted">A franqueadora lança a nota até o dia 10 de cada mês.</p>`}</div>
        <div class="hero-r">${pilaresHtml(pn.ranking.pilares, me?.scores || {})}</div></div>
      <div class="card"><h3>Para fazer</h3><div class="att" id="unitTodo">
        ${pn.aval.open ? `<button class="ai warn" data-go="aval"><span class="ai-ic">${I.aval}</span><span><b>Avaliação para responder</b><small>${pn.aval.open} aberta${pn.aval.open > 1 ? "s" : ""}. Responda pelo celular com fotos.</small></span></button>` : ""}
        ${att.join("")}
        ${state.counts.com ? `<button class="ai info" data-go="com"><span class="ai-ic">${I.com}</span><span><b>${state.counts.com} comunicado${state.counts.com > 1 ? "s" : ""} sem leitura</b><small>Confirme a ciência</small></span></button>` : ""}
        ${!pn.aval.open && !att.length && !state.counts.com ? `<div class="empty">${IC.check}<p>Tudo em dia.</p></div>` : ""}</div></div>
    </div>
    <div class="grid g4" style="margin-top:16px">
      ${tile(I.tk, "Chamados abertos", openT, dd.sla.late ? `<b class="tbad">${dd.sla.late} fora do prazo</b>` : "No prazo", "t-blue")}
      ${tile(I.task, "Tarefas em aberto", state.counts.task, pn.lateTasks ? `<b class="tbad">${pn.lateTasks} atrasada(s)</b>` : `${n0(dd.tasks, "concluida")} concluídas`, "t-amber")}
      ${tile(I.aval, "Última avaliação", pn.aval.last_closed[0] ? nf(pn.aval.last_closed[0].pct) + "%" : "—", pn.aval.last_closed[0]?.critical_fail ? '<b class="tbad">reprovada em item crítico</b>' : "Formulários com evidência", "t-green")}
      ${tile(I.com, "Comunicados", state.counts.com, "não lidos", "t-navy")}
    </div>
    <div class="grid g2" style="margin-top:16px"><div class="card"><h3>Vencimentos <span class="sub">próximos 30 dias</span></h3>${validHtml(pn.validades)}</div><div class="card"><h3>Comunicados</h3>${commsHtml(dd.comms)}</div></div>`;
  bindDash();
}
const n0 = (arr, k) => arr.find(x => x.status === k)?.n || 0;
function bindDash() {
  $("#view").onclick = async e => {
    const ack = e.target.closest("[data-ack]"); if (ack) { await api(`/comms/${ack.dataset.ack}/ack`, { method: "POST" }); toast("Ciência registrada"); return loadView(); }
    const g = e.target.closest("[data-go]"); if (!g) return;
    if (g.dataset.av) state.avalSel = +g.dataset.av;
    if (g.dataset.tksel) state.sel = +g.dataset.tksel;
    const k = g.dataset.go, newAv = g.dataset.new, tk = state.sel;
    go(k); if (tk && k === "tk") state.sel = tk;
    if (newAv) setTimeout(() => $("#avNew")?.click(), 300);
  };
}

/* =====================================================================
   AVALIAÇÕES
   ===================================================================== */
views.aval = async () => {
  if (state.avalSel) return avalDetail(state.avalSel);
  const sub = state.avalTab || "list";
  const [list, forms, vals, units] = await Promise.all([api("/aval/requests"), api("/aval/forms"), api("/aval/validades?days=30"), isNet() ? api("/units") : Promise.resolve([])]);
  const formName = Object.fromEntries(forms.map(f => [f.ord, f.name]));
  const open = list.filter(r => ["enviado", "respondendo", "correcao"].includes(r.status)), rev = list.filter(r => r.status === "em_revisao"), closed = list.filter(r => r.status === "fechado");
  $("#view").innerHTML = `<div class="hd"><div><div class="eyebrow">Auditoria com evidências</div><h2>Avaliações das unidades</h2><p>${isNet() ? "Escolha a unidade e os formulários, envie o link pelo WhatsApp e revise as respostas com fotos item a item." : "Formulários enviados pela franqueadora. Responda pelo celular: marque cada item e tire as fotos na hora."}</p></div>
    <div class="act">${isNet() ? `<button class="btn p" id="avNew">${IC.plus} Nova avaliação</button>` : ""}</div></div>
    ${isNet() ? `<div class="grid g4">${tile(IC.clock, "Aguardando o franqueado", open.length, open.filter(r => r.expired).length ? `<b class="tbad">${open.filter(r => r.expired).length} com prazo vencido</b>` : "dentro do prazo", "t-blue")}
      ${tile(IC.eye, "Para revisar", rev.length, rev.length ? "evidências enviadas" : "nada pendente", "t-amber")}
      ${tile(IC.check, "Fechadas", closed.length, closed.length ? `média ${nf(closed.reduce((a, r) => a + (r.pct || 0), 0) / closed.length)}%` : "—", "t-green")}
      ${tile(IC.file, "Documentos vencendo", vals.length, "próximos 30 dias", "t-navy")}</div>
    <div class="tabs" style="margin-top:18px"><button class="tab ${sub === "list" ? "on" : ""}" data-tab="list">Avaliações</button><button class="tab ${sub === "forms" ? "on" : ""}" data-tab="forms">Formulários (${forms.length})</button><button class="tab ${sub === "val" ? "on" : ""}" data-tab="val">Vencimentos</button></div>` : ""}
    <div id="avBody"></div>`;
  $("#view").querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { state.avalTab = b.dataset.tab; loadView(); });
  const body = $("#avBody");
  if (sub === "list" || !isNet()) {
    body.innerHTML = list.length ? `<div class="card" style="padding:0;overflow:hidden"><div class="tw"><table><tr><th>Unidade</th><th>Formulários</th><th>Progresso</th><th>Nota</th><th>Situação</th><th></th></tr>
      ${list.map(r => { const p = r.progress; const pc = p.total ? Math.round(p.done / p.total * 100) : 0; return `<tr class="rowc" data-av="${r.id}"><td><b>${esc(r.unit_name)}</b><div class="small muted">${esc(r.period || "")} · enviada ${dday(r.created_at)} · ${r.status === "fechado" ? "fechada " + dday(r.closed_at) : "prazo " + dday(r.due_at)}</div></td>
        <td><div class="fchips">${r.forms.map(o => `<span title="${esc(formName[o] || "")}">${o}</span>`).join("")}</div></td>
        <td style="min-width:150px"><div class="bar"><i class="${pc === 100 ? "ok" : ""}" style="width:${pc}%"></i></div><div class="small muted">${p.done} de ${p.total} itens</div></td>
        <td>${r.status === "fechado" ? `<span class="pill ${tone(r.pct)}">${nf(r.pct)}%</span>${r.critical_fail ? ' <span class="pill bad">crítico</span>' : ""}` : p.pct != null ? `<span class="muted">${nf(p.pct)}% parcial</span>` : "—"}</td>
        <td>${avSt(r)}${r.status === "em_revisao" && p.review.pendente ? `<div class="small muted">${p.review.pendente} itens para revisar</div>` : ""}</td>
        <td class="nw" style="text-align:right">${r.token && r.status !== "fechado" && r.status !== "em_revisao" ? `${isNet() ? `<button class="btn s" data-copy="${r.token}" title="Copiar link">${IC.copy}</button>` : ""}<a class="btn s ${isNet() ? "" : "p"}" href="/f/${r.token}" target="_blank" rel="noopener" data-stop>${isNet() ? IC.ext : "Responder"}</a>` : ""}</td></tr>`; }).join("")}</table></div></div>`
      : `<div class="card"><div class="empty">${I.aval}<p>${isNet() ? "Nenhuma avaliação enviada ainda." : "Nenhuma avaliação recebida."}</p>${isNet() ? `<button class="btn p" id="avNew2">${IC.plus} Enviar a primeira avaliação</button>` : ""}</div></div>`;
    body.querySelectorAll("tr[data-av]").forEach(tr => tr.onclick = e => { if (e.target.closest("[data-copy],[data-stop]")) return; if (!isNet()) return; state.avalSel = +tr.dataset.av; loadView(); });
    body.querySelectorAll("[data-copy]").forEach(b => b.onclick = e => { e.stopPropagation(); copyText(`${location.origin}/f/${b.dataset.copy}`, "Link copiado"); });
  }
  if (sub === "forms" && isNet()) {
    body.innerHTML = `<div class="row" style="margin-bottom:12px"><button class="btn p" id="fNew">${IC.plus} Novo formulário</button><span class="small muted">Clique em um formulário para editar as perguntas: texto, tipo de resposta, foto ou documento, validade e item crítico.</span></div><div class="forms">${forms.map(f => `<button class="card fcard" data-form="${f.id}"><span class="fnum">${f.ord}</span><div><b>${esc(f.name)}</b><small>${f.items.length} itens · ${f.items.filter(i => i.critical).length} críticos · ${{ unidade: "uma por unidade", veiculo: "uma por veículo", colaborador: "uma por colaborador" }[f.per]}</small><small>${esc(f.frequency || "")}</small></div>${f.active ? "" : '<span class="pill n">inativo</span>'}</button>`).join("")}</div>
      <p class="small muted" style="margin-top:12px">Nota de cada formulário = % de Sim sobre os itens aplicáveis. Item crítico com Não reprova o formulário e abre plano de ação. Foto pedida é tirada pela câmera, com data, hora e localização.</p>`;
    body.querySelectorAll("[data-form]").forEach(b => b.onclick = () => formEditor(forms.find(f => f.id === +b.dataset.form)));
    $("#fNew").onclick = () => modal("Novo formulário", `<div class="fg"><div><label class="f">Nome</label><input class="in" name="name" required placeholder="Ex.: Uniforme da equipe"></div>
      <div class="grid g2"><div><label class="f">Uma ficha por</label><select class="in" name="per"><option value="unidade">Unidade</option><option value="veiculo">Veículo</option><option value="colaborador">Colaborador</option></select></div><div><label class="f">Quando enviar</label><input class="in" name="frequency" placeholder="Ex.: Todo trimestre"></div></div>
      <div><label class="f">Orientação para o franqueado</label><textarea class="in" name="description" rows="2"></textarea></div></div>`,
      async o => { const f = await api("/aval/forms", { method: "POST", body: o }); toast("Formulário criado. Agora inclua as perguntas."); const all = await api("/aval/forms"); formEditor(all.find(x => x.id === f.id)); loadView(); }, "Criar e incluir perguntas");
  }
  if (sub === "val" && isNet()) body.innerHTML = `<div class="card">${validHtml(await api("/aval/validades?days=90"), true)}<p class="small muted">Mostra as validades lançadas nos formulários (licenças, CNH, ASO, seguro, extintor) que vencem nos próximos 90 dias.</p></div>`;
  const nb = () => newAval(forms, units);
  $("#avNew") && ($("#avNew").onclick = nb); $("#avNew2") && ($("#avNew2").onclick = nb);
};

function newAval(forms, units) {
  const act = forms.filter(f => f.active);
  const bg = modal("Nova avaliação", `<div class="fg">
    <div class="grid g2"><div><label class="f">Unidade</label><select class="in" name="unit_id" required><option value="">Escolha…</option><option value="all">★ Todas as unidades (${units.filter(u => !u.is_hq && u.status !== "inativa").length})</option>${opt(units.filter(u => !u.is_hq && u.status !== "inativa"), "")}</select></div>
    <div><label class="f">Referência</label><input class="in" name="period" value="${quarter()}"></div></div>
    <div><label class="f">Formulários</label><div class="fpick">${act.map(f => `<label class="fp"><input type="checkbox" name="f" value="${f.id}" checked><span class="fnum">${f.ord}</span><span style="flex:1"><b>${esc(f.name)}</b><small>${f.items.length} itens · ${esc(f.frequency || "")}</small></span><button type="button" class="linkbtn small" data-edf="${f.id}" title="Editar as perguntas deste formulário">Editar</button></label>`).join("")}</div>
      <div class="row small" style="margin-top:6px"><button type="button" class="linkbtn" data-all="1">Marcar todos</button><button type="button" class="linkbtn" data-all="0">Desmarcar</button></div></div>
    <div class="grid g2"><div><label class="f">Prazo para responder (1 a 31 dias, ou escolha a data)</label><div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><input class="in num" name="due_days" type="number" min="1" max="31" step="1" value="7" style="width:80px" required><span class="small muted">dias · até</span><input class="in" name="due_date" type="date" style="flex:1 1 150px;min-width:150px"></div></div>
    <div><label class="f">Recado para o franqueado (opcional)</label><input class="in" name="note" placeholder="Ex.: atenção ao armazém"></div></div>
    <label class="small"><input type="checkbox" name="email" checked> Enviar o link também por e-mail para a unidade</label>
    <label class="small"><input type="checkbox" name="whatsapp" checked> Enviar o link pelo WhatsApp da assistente (grupo da unidade, ou WhatsApp dos contatos)</label></div>`,
    async (o, f) => {
      const ids = [...f.querySelectorAll("[name=f]:checked")].map(x => +x.value); if (!ids.length) { toast("Escolha ao menos um formulário"); throw new Error("x"); }
      const body = { period: o.period, due_days: o.due_days, note: o.note, form_ids: ids, email: !!o.email, whatsapp: !!o.whatsapp };
      if (o.unit_id === "all") {
        const list = units.filter(u => !u.is_hq && u.status !== "inativa");
        if (!confirm(`Criar a avaliação para as ${list.length} unidades de uma vez?`)) throw new Error("x");
        const out = [];
        for (const u of list) { try { out.push({ unit: u, r: await api("/aval/requests", { method: "POST", body: { ...body, unit_id: u.id } }) }); } catch (e) { out.push({ unit: u, err: e.message }); } }
        shareAllModal(out); state.avalTab = "list"; loadView(); return;
      }
      const r = await api("/aval/requests", { method: "POST", body: { ...body, unit_id: o.unit_id } });
      const unit = units.find(u => u.id === +o.unit_id);
      shareModal(r, unit); state.avalTab = "list"; loadView();
    }, "Criar e gerar link");
  bg.querySelectorAll("[data-all]").forEach(b => b.onclick = () => bg.querySelectorAll("[name=f]").forEach(c => c.checked = b.dataset.all === "1"));
  { // prazo: número de dias (1 a 31) ou a data final — um atualiza o outro
    const dd = bg.querySelector("[name=due_days]"), dt0 = bg.querySelector("[name=due_date]"), today = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const lim = (n) => { const a = new Date(today()); a.setDate(a.getDate() + n); return iso(a); };
    dt0.min = lim(1); dt0.max = lim(31);
    const fromDays = () => { let n = Math.round(+dd.value || 0); if (n >= 1) { n = Math.min(31, n); dt0.value = lim(n); } };
    dd.oninput = fromDays; dd.onchange = () => { dd.value = Math.max(1, Math.min(31, Math.round(+dd.value || 7))); fromDays(); };
    dt0.onchange = () => { if (!dt0.value) return; const n = Math.round((new Date(dt0.value + "T00:00:00") - today()) / 864e5); if (n < 1 || n > 31) { toast("Escolha uma data entre amanhã e 31 dias"); fromDays(); return; } dd.value = n; };
    fromDays();
  }
  bg.querySelectorAll("[data-edf]").forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); formEditor(act.find(f => f.id === +b.dataset.edf)); });
}
function shareAllModal(out) {
  const ok = out.filter(x => x.r), WA = { grupo: "enviado no grupo", contatos: "enviado aos contatos", sem_numero: "sem WhatsApp no cadastro" };
  const bg = modal(`Avaliação criada para ${ok.length} unidade${ok.length === 1 ? "" : "s"}`, `<p class="small muted">Cada unidade recebeu o seu próprio link${ok.some(x => x.r.wa) ? " (WhatsApp da assistente conforme abaixo)" : ""}. Use os botões para reenviar se precisar.</p>
    <div class="tw"><table class="fit"><tr><th>Unidade</th><th>WhatsApp</th><th></th></tr>${out.map((x, i) => `<tr><td><b>${esc(x.unit.name)}</b></td><td class="small">${x.err ? `<span class="pill bad">erro: ${esc(x.err)}</span>` : esc(WA[x.r.wa] || "não enviado")}</td>
      <td>${x.r ? `<button type="button" class="btn s" data-cp="${i}">${IC.copy} Link</button> <a class="btn s" target="_blank" rel="noopener" href="${waLink(x.unit.phone, `Olá! A franqueadora Detecta enviou a avaliação ${x.r.period || "da unidade"} da ${x.r.unit_name}. Prazo: ${dday(x.r.due_at)}.\n\n${x.r.link}`)}">${IC.wa}</a>` : ""}</td></tr>`).join("")}</table></div>`, null);
  bg.querySelectorAll("[data-cp]").forEach(b => b.onclick = () => copyText(out[+b.dataset.cp].r.link, "Link copiado"));
  bg.querySelector("[data-x]").textContent = "Fechar";
}
function shareModal(r, unit) {
  const msg = `Olá! A franqueadora Detecta enviou a avaliação ${r.period || "da unidade"} da ${r.unit_name}. Abra no celular, marque cada item e tire as fotos na hora (não precisa instalar nada). Prazo: ${dday(r.due_at)}.\n\n${r.link}`;
  const bg = modal("Link pronto para enviar", `<p class="small muted">Envie para o franqueado pelo WhatsApp. O link só abre esta avaliação e vale até ${dday(r.due_at)}.</p>
    <div class="linkbox"><input class="in" readonly value="${esc(r.link)}"><button type="button" class="btn" id="cpLink">${IC.copy} Copiar</button></div>
    <div class="row" style="margin-top:12px"><a class="btn p" href="${waLink(unit?.phone, msg)}" target="_blank" rel="noopener">${IC.wa} Enviar pelo WhatsApp</a><button type="button" class="btn" id="cpMsg">${IC.copy} Copiar mensagem</button></div>
    ${unit?.phone ? `<p class="small muted" style="margin-top:8px">WhatsApp da unidade: ${esc(unit.phone)}</p>` : `<p class="small muted" style="margin-top:8px">A unidade não tem telefone no cadastro: o WhatsApp abre para você escolher o contato.</p>`}`, null);
  bg.querySelector("#cpLink").onclick = () => copyText(r.link, "Link copiado");
  bg.querySelector("#cpMsg").onclick = () => copyText(msg, "Mensagem copiada");
  bg.querySelector("[data-x]").textContent = "Fechar";
}

async function avalDetail(id) {
  let r; try { r = await api(`/aval/requests/${id}`); } catch { state.avalSel = null; return loadView(); }
  const items = []; r.sheets.forEach(s => s.items.forEach(it => { if (it.active || it.answer_id) items.push({ ...it, sheet: s }); }));
  const selKey = state.avalItem && items.find(x => x.answer_id === state.avalItem) ? state.avalItem : (items.find(x => x.answer_id && (!x.review || x.review === "corrigido") && hasAns(x)) || items.find(x => x.value === "nao") || items[0])?.answer_id;
  const p = r.progress, editable = r.status === "em_revisao";
  const dot = it => { const v = it.review === "nao" ? "nao" : it.value; const cls = !hasAns(it) ? "blank" : it.review === "corrigido" ? "pend" : it.review === "nova_foto" ? "redo" : v === "nao" ? "no" : it.review === "aceito" ? "ok" : v === "na" ? "na" : "pend";
    const sym = { blank: "", redo: "!", no: "×", ok: "", na: "–", pend: "?" }[cls]; return `<span class="dot ${cls}">${cls === "ok" ? IC.check : sym}</span>`; };
  const crit = items.filter(it => (it.review === "nao" ? "nao" : it.value) === "nao" && it.critical);
  $("#view").innerHTML = `<div class="hd"><div><button class="linkbtn" id="avBack" style="padding:0">← Avaliações</button><h2 style="margin-top:6px">${esc(r.unit_name)}</h2>
      <p>${esc(r.period || "")} · enviada ${dt(r.created_at)}${r.submitted_at ? ` · respondida ${dt(r.submitted_at)} por ${esc(r.signer_name || "")}` : ""} · ${p.total} itens</p></div>
    <div class="act">${avSt(r)}<span class="pill ok">${p.review.aceito} aceitos</span>${p.review.pendente ? `<span class="pill warn">${p.review.pendente} para revisar</span>` : ""}${p.review.nova_foto ? `<span class="pill warn">${p.review.nova_foto} nova foto</span>` : ""}${p.critical_nao ? `<span class="pill bad">${p.critical_nao} crítico com Não</span>` : ""}</div></div>
    <div class="rev">
      <section class="card rev-list" aria-label="Itens">${r.sheets.map(s => `<div class="sec">${esc(s.form_name)}${s.subject ? " · " + esc(s.subject) : s.per !== "unidade" ? " · (sem identificação)" : ""}${s.pct != null ? ` · ${nf(s.pct)}%` : ""}</div>
        ${s.items.filter(it => it.active || it.answer_id).map(it => `<button class="ri ${it.answer_id === selKey ? "on" : ""}" data-it="${it.answer_id}">${dot(it)}<span>${it.ord} · ${esc(it.text)}</span>${it.critical ? '<i class="crit">C</i>' : ""}</button>`).join("")}`).join("")}</section>
      <section class="card rev-main" id="revMain"></section>
      <aside class="rev-side">
        <div class="card"><div class="l muted small">Nota ${r.status === "fechado" ? "final" : "parcial"}</div><div class="bignum ${tone(r.status === "fechado" ? r.pct : p.pct)}">${nf(r.status === "fechado" ? r.pct : p.pct)}</div><div class="small muted">${p.sim} Sim · ${p.nao} Não${p.critical_nao ? ` · <b class="tbad">${p.critical_nao} crítico</b>` : ""}</div></div>
        <div class="card"><b>Plano de ação</b>${crit.length ? `<div class="pa">${crit.map(it => `<div><b>Problema:</b> ${esc(it.text)}${it.sheet.subject ? ` (${esc(it.sheet.subject)})` : ""}<br><b>Ação:</b> ${esc(it.note || it.review_comment || "definir com o franqueado")}<br><b>Prazo:</b> 30 dias</div>`).join("")}</div><p class="small muted">Ao fechar, cada item crítico com Não vira tarefa para o franqueado.</p>` : `<p class="small muted">Nenhum item crítico com Não.</p>`}</div>
        <div class="card fg">
          ${editable ? `<button class="btn" id="avAcceptAll" ${p.review.pendente ? "" : "disabled"}>${IC.check} Aceitar ${p.review.pendente} pendentes</button>
            <button class="btn" id="avReturn" ${p.review.nova_foto ? "" : "disabled"}>Devolver para correção</button>
            <button class="btn p" id="avClose">Fechar avaliação</button>` : ""}
          ${r.status === "fechado" ? `<button class="btn" id="avReopen">Reabrir revisão</button>` : ""}
          ${["enviado", "respondendo", "correcao"].includes(r.status) ? `<p class="small muted" style="margin:0">${r.status === "correcao" ? "Aguardando o franqueado corrigir." : "Aguardando o franqueado responder."} Prazo: ${dt(r.due_at)}${r.expired ? ' <b class="tbad">(vencido)</b>' : ""}</p>
            <button class="btn" id="avShare">${IC.wa} Reenviar link</button><button class="btn" id="avExtend">Prorrogar prazo</button>` : ""}
          <button class="linkbtn" id="avDel" style="color:var(--bad)">Excluir avaliação</button></div>
      </aside></div>`;
  $("#avBack").onclick = () => { state.avalSel = null; state.avalItem = null; loadView(); };
  const show = aid => {
    state.avalItem = aid; const it = items.find(x => x.answer_id === aid); if (!it) return;
    $("#view").querySelectorAll(".ri").forEach(b => b.classList.toggle("on", +b.dataset.it === aid));
    const v = it.review === "nao" ? "nao" : it.value;
    const ans = it.answer === "simnao" ? (it.value ? `<span class="pill ${it.value === "sim" ? "ok" : it.value === "nao" ? "bad" : "n"}">Resposta: ${{ sim: "Sim", nao: "Não", na: "Não se aplica" }[it.value]}</span>` : '<span class="pill n">Sem resposta</span>')
      : `<span class="pill info">${{ texto: "Texto", data: "Data", assinatura: "Assinatura" }[it.answer]}</span>`;
    $("#revMain").innerHTML = `<div class="rv-h"><div><div class="small muted">${esc(it.sheet.form_name)}${it.sheet.subject ? " · " + esc(it.sheet.subject) : ""} · item ${it.ord}${it.critical ? ' · <b class="tbad">crítico</b>' : ""}</div><h3 class="rv-t">${esc(it.text)}</h3>${it.hint ? `<div class="small muted">${esc(it.hint)}</div>` : ""}</div>${ans}</div>
      ${it.text_value ? `<div class="tv">${esc(it.answer === "data" ? d(it.text_value) : it.text_value)}</div>` : ""}
      ${it.files.length ? `<div class="ev">${it.files.map(f => evFig(f, it)).join("")}</div>` : it.evidence !== "nenhuma" && it.value === "sim" ? `<div class="warnbox">${IC.alert} Item marcado como Sim sem evidência.</div>` : ""}
      ${it.valid_until ? `<div class="small"><b>Validade:</b> ${d(it.valid_until)} ${daysTo(it.valid_until) < 30 ? `<span class="pill ${daysTo(it.valid_until) < 0 ? "bad" : "warn"}">${daysTo(it.valid_until) < 0 ? "vencido" : "vence em " + daysTo(it.valid_until) + " dias"}</span>` : ""}</div>` : ""}
      ${it.note ? `<div class="notebox"><b>Observação do franqueado:</b> ${esc(it.note)}</div>` : ""}
      ${it.review ? `<div class="small muted">Revisão: <b>${{ aceito: "evidência aceita", nova_foto: "nova foto pedida", corrigido: "corrigido pelo franqueado, revise de novo", nao: "marcado como Não pela franqueadora" }[it.review]}</b>${it.review_comment ? ` · "${esc(it.review_comment)}"` : ""}</div>` : ""}
      ${editable && it.answer_id ? `<label class="f" style="margin-top:6px">Comentário para o franqueado<textarea class="in" id="rvCom" rows="2" placeholder="Ex.: tire uma foto mais próxima do rótulo">${esc(it.review_comment || "")}</textarea></label>
        <div class="row"><button class="btn p" data-rv="aceito">${IC.check} Aceitar evidência</button><button class="btn" data-rv="nova_foto">${IC.cam} Pedir nova foto</button>${it.answer === "simnao" ? `<button class="btn" data-rv="nao" style="color:var(--bad);border-color:var(--bad-soft)">Marcar como Não</button>` : ""}${it.review ? '<button class="linkbtn" data-rv="">desfazer</button>' : ""}</div>` : ""}`;
    $("#revMain").querySelectorAll("[data-rv]").forEach(b => b.onclick = async () => {
      const rv = b.dataset.rv || null; const comment = $("#rvCom")?.value || "";
      await api(`/aval/answers/${it.answer_id}/review`, { method: "POST", body: { review: rv, comment } });
      const next = items.find(x => x.answer_id && x.answer_id !== it.answer_id && (!x.review || x.review === "corrigido") && hasAns(x) && items.indexOf(x) > items.indexOf(it));
      state.avalItem = rv && next ? next.answer_id : it.answer_id; avalDetail(id);
    });
  };
  $("#view").querySelectorAll(".ri").forEach(b => b.onclick = () => show(+b.dataset.it));
  if (selKey) show(selKey);
  const bind = (sel, fn) => { const b = $(sel); if (b) b.onclick = fn; };
  bind("#avAcceptAll", async () => { const x = await api(`/aval/requests/${id}/accept-pending`, { method: "POST" }); toast(`${x.accepted} evidências aceitas`); avalDetail(id); });
  bind("#avReturn", async () => { if (!confirm(`Devolver ao franqueado para refazer ${p.review.nova_foto} item(ns)? Ele recebe o aviso e o prazo ganha mais 3 dias.`)) return; await api(`/aval/requests/${id}`, { method: "PATCH", body: { action: "correcao" } }); toast("Devolvida para correção"); avalDetail(id); });
  bind("#avClose", async () => { if (!confirm(`Fechar a avaliação com nota ${nf(p.pct)}%?${p.critical_nao ? ` ${p.critical_nao} item(ns) crítico(s) viram plano de ação.` : ""}`)) return; const x = await api(`/aval/requests/${id}/close`, { method: "POST", body: {} }); toast(`Avaliação fechada${x.tasks_created ? ` · ${x.tasks_created} ação(ões) criada(s)` : ""}`); avalDetail(id); });
  bind("#avReopen", async () => { await api(`/aval/requests/${id}`, { method: "PATCH", body: { action: "reabrir" } }); avalDetail(id); });
  bind("#avExtend", async () => { const dd = prompt("Prorrogar por quantos dias?", "3"); if (!dd) return; await api(`/aval/requests/${id}`, { method: "PATCH", body: { extend_days: +dd } }); toast("Prazo prorrogado"); avalDetail(id); });
  bind("#avShare", async () => { const units = await api("/units"); shareModal({ ...r, link: r.link }, units.find(u => u.id === r.unit_id)); });
  bind("#avDel", async () => { if (!confirm("Excluir esta avaliação e todas as fotos? Não dá para desfazer.")) return; await api(`/aval/requests/${id}`, { method: "DELETE" }); state.avalSel = null; toast("Avaliação excluída"); loadView(); });
}
const hasAns = it => !!(it.value || it.text_value || it.files.length);
function evFig(f, it = {}) {
  const m = f.meta || {}, src = `/api/aval/files/${f.id}`;
  const when = m.taken_at || m.received_at; const gps = m.lat != null ? `<a href="https://www.google.com/maps?q=${m.lat},${m.lng}" target="_blank" rel="noopener">${IC.pin} ver no mapa${m.acc ? ` (±${m.acc} m)` : ""}</a>` : '<span class="tbad">sem localização</span>';
  const media = f.mime.startsWith("image/") ? `<a href="${src}" target="_blank"><img src="${src}" alt="Evidência"></a>` : f.mime.startsWith("video/") ? `<video src="${src}" controls preload="metadata"></video>` : `<a class="doc" href="${src}" target="_blank">${IC.file}<span>${esc(f.filename)}</span></a>`;
  return `<figure>${media}<figcaption>${when ? new Date(when).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""} · ${m.source === "camera" ? "câmera" : m.source === "assinatura" ? "assinatura na tela" : it.evidence === "foto" ? '<span class="tbad">arquivo da galeria</span>' : "arquivo enviado"} · ${gps}</figcaption></figure>`;
}

function formEditor(f) {
  const its = f.items.map(i => ({ ...i }));
  const row = (it, i) => `<div class="tpl-it" data-i="${i}"><div class="tpl-n">${i + 1}</div><div class="tpl-b">
    <label class="f">Pergunta / item</label><textarea class="in" name="text" rows="2" placeholder="Ex.: Fachada inteira, de frente, com a rua">${esc(it.text || "")}</textarea>
    <input class="in" name="hint" value="${esc(it.hint || "")}" placeholder="Dica para o franqueado (opcional)" style="margin-top:6px">
    <div class="tpl-row"><div><label class="f">Resposta</label><select class="in" name="answer">${[["simnao", "Sim / Não"], ["texto", "Texto"], ["data", "Data"], ["assinatura", "Assinatura"]].map(([k, n]) => `<option value="${k}" ${it.answer === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div><label class="f">Evidência</label><select class="in" name="evidence">${[["foto", "Foto"], ["documento", "Documento"], ["nenhuma", "Nenhuma"]].map(([k, n]) => `<option value="${k}" ${it.evidence === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <label class="ck tpl-ck" title="Pede a data de validade do documento"><input type="checkbox" name="needs_validity" ${it.needs_validity ? "checked" : ""}> Pede validade</label>
      <label class="ck tpl-ck" title="Se não estiver conforme, o item é crítico"><input type="checkbox" name="critical" ${it.critical ? "checked" : ""}> Item crítico</label>
      <div class="tpl-act"><button type="button" class="btn s" data-up title="Subir" aria-label="Subir">${IC.up}</button><button type="button" class="btn s" data-dn title="Descer" aria-label="Descer">${IC.down}</button><button type="button" class="btn s" data-del title="Remover item" aria-label="Remover">${IC.x}</button></div></div></div></div>`;
  const bg = modal(`Formulário ${f.ord} · ${esc(f.name)}`, `<div class="fg"><div class="grid g2"><div><label class="f">Nome</label><input class="in" name="name" value="${esc(f.name)}" required></div><div><label class="f">Quando enviar</label><input class="in" name="frequency" value="${esc(f.frequency || "")}"></div></div>
    <div><label class="f">Orientação</label><textarea class="in" name="description" rows="2">${esc(f.description || "")}</textarea></div>
    <div><label class="f" style="margin-bottom:6px">Itens do formulário</label><div id="fItems">${its.map(row).join("")}</div></div>
    <div class="row"><button type="button" class="btn" id="fAdd">${IC.plus} Adicionar item</button><label class="small"><input type="checkbox" name="active" ${f.active ? "checked" : ""}> Formulário ativo</label></div>
    <p class="small muted">Mudanças valem para as próximas avaliações. As já enviadas mantêm os itens originais.</p></div>`,
    async (o, form) => {
      const items = [...form.querySelectorAll("#fItems [data-i]")].map(tr => { const g = n => tr.querySelector(`[name=${n}]`); return { id: its[+tr.dataset.i]?.id, text: g("text").value, hint: g("hint").value, answer: g("answer").value, evidence: g("evidence").value, needs_validity: g("needs_validity").checked, critical: g("critical").checked }; });
      await api(`/aval/forms/${f.id}`, { method: "PUT", body: { name: o.name, frequency: o.frequency, description: o.description, active: !!o.active, items } }); toast("Formulário salvo"); loadView();
    });
  bg.querySelector(".modal").style.maxWidth = "980px";
  const tbl = bg.querySelector("#fItems");
  const renum = () => tbl.querySelectorAll(".tpl-n").forEach((n, k) => n.textContent = k + 1);
  bg.querySelector("#fAdd").onclick = () => { its.push({ text: "", answer: "simnao", evidence: "foto" }); tbl.insertAdjacentHTML("beforeend", row(its[its.length - 1], its.length - 1)); renum(); const last = tbl.lastElementChild; last.scrollIntoView({ block: "nearest" }); last.querySelector("[name=text]").focus(); };
  tbl.addEventListener("click", e => { const tr = e.target.closest("[data-i]"); if (!tr) return;
    if (e.target.closest("[data-del]")) { if (confirm("Remover este item do formulário?")) tr.remove(); }
    else if (e.target.closest("[data-up]") && tr.previousElementSibling?.dataset.i) tr.parentNode.insertBefore(tr, tr.previousElementSibling);
    else if (e.target.closest("[data-dn]") && tr.nextElementSibling) tr.parentNode.insertBefore(tr.nextElementSibling, tr);
    renum(); });
}

/* =====================================================================
   NOTA MENSAL (Manual de Gestão)
   ===================================================================== */
views.gest = async () => {
  const m = state.gestMonth || (() => { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth() - 1); return t.toISOString().slice(0, 7); })(); // padrão: mês anterior (nota lançada até o dia 10)
  const g = await api(`/gestao?month=${m}`); const cfg = g.config;
  if (!isNet()) {
    const me = g.rows[0]; const hist = me ? await api(`/gestao/history/${me.unit_id}`) : [];
    $("#view").innerHTML = `<div class="hd"><div><div class="eyebrow">Manual de Gestão</div><h2>Minha nota mensal</h2><p>A franqueadora lança a nota até o dia 10. Ela soma ${cfg.pilares.length} pilares com pesos diferentes.</p></div><div class="act"><input class="in" type="month" id="gMonth" value="${m}" style="width:auto"></div></div>
      <div class="grid dash2"><div class="card hero"><div class="hero-l"><div class="l">Nota de ${monthLabel(m)}</div><div class="hero-v">${nf(me?.nota)}</div>${lvl(me?.nivel, true)}${me?.obs ? `<p class="small">${esc(me.obs)}</p>` : ""}</div><div class="hero-r">${pilaresHtml(cfg.pilares, me?.scores || {})}</div></div>
      <div class="card"><h3>Últimos meses</h3>${histChart(hist, cfg)}</div></div>`;
    $("#gMonth").onchange = e => { state.gestMonth = e.target.value; loadView(); };
    return;
  }
  const pl = cfg.pilares;
  const autoKeys = new Set(g.rows.flatMap(r => Object.keys(r.auto_all || {})));
  const autoPil = pl.filter(p => autoKeys.has(p.key) || /padr|tempo|resposta|resolu/i.test(p.name)).map(p => p.key);
  const withNota = g.rows.filter(r => r.nota != null), avg = withNota.length ? withNota.reduce((a, r) => a + r.nota, 0) / withNota.length : null;
  const cnt = k => g.rows.filter(r => r.nivel === k).length;
  const shift = d => { const [y, mo] = m.split("-").map(Number); const t = new Date(Date.UTC(y, mo - 1 + d, 1)); return t.toISOString().slice(0, 7); };
  const trend = r => r.prev == null || r.nota == null ? `<span class="gm-tr n">sem mês anterior</span>` : (() => { const d = Math.round((r.nota - r.prev) * 10) / 10; return `<span class="gm-tr ${d > 0 ? "up" : d < 0 ? "down" : "n"}">${d > 0 ? "▲" : d < 0 ? "▼" : "■"} ${d > 0 ? "+" : ""}${nf(d)} vs ${nf(r.prev)}</span>`; })();
  const ring = v => { const pc = v == null ? 0 : Math.max(0, Math.min(100, v)); return `<div class="gm-ring ${tone(v)}" style="--p:${pc}"><b class="gn">${nf(v)}</b></div>`; };
  const cell = (r, p) => { const au = r.auto[p.key], man = r.manual[p.key], v = man !== undefined && man !== "" ? man : au ? au.v : "";
    return `<td><div class="gm-cell ${au ? "isauto" : ""}" ${au ? `title="Automático: ${esc(au.det)}. Digite para corrigir."` : r.auto_all?.[p.key] ? `title="Automático seria ${r.auto_all[p.key].v} (${esc(r.auto_all[p.key].det)}). Apague para voltar ao automático."` : ""}>
      <input class="in num sc tone-${tone(v === "" ? null : +v)}" type="number" min="0" max="100" step="1" name="${p.key}" value="${v}" ${au ? 'data-auto="1"' : ""} ${g.can_edit ? "" : "disabled"} placeholder="–">${au ? '<span class="gm-bolt">⚡</span>' : ""}</div></td>`; };
  $("#view").innerHTML = `<div class="hd gm-hd"><div><div class="eyebrow">Manual de Gestão</div><h2>Nota mensal das unidades</h2><p>Os pilares com ⚡ são calculados sozinhos pelo portal (avaliações, tarefas e chamados). Os demais você lança de 0 a 100. A nota final é a média ponderada pelos pesos.</p></div>
    <div class="act"><div class="gm-month"><button type="button" class="btn s" id="gPrev" aria-label="Mês anterior">‹</button><input class="in" type="month" id="gMonth" value="${m}"><button type="button" class="btn s" id="gNext" aria-label="Próximo mês">›</button></div>${can("security", 2) ? `<button class="btn" id="gCfg">Pilares e níveis</button>` : ""}${g.can_edit ? `<button class="btn p" id="gSave" disabled>${IC.check} Salvar notas</button>` : ""}</div></div>
    <div class="gm-kpis">
      <div class="card gm-kpi gm-main"><span class="l">Média da rede · ${esc(monthLabel(m))}</span><div class="gm-big ${tone(avg)}">${nf(avg)}</div><span class="small muted">${withNota.length} de ${g.rows.length} unidades com nota</span></div>
      ${[["diamante", "💎"], ["ouro", "🥇"], ["prata", "🥈"], ["atencao", "⚠️"]].map(([k, ic]) => `<div class="card gm-kpi gm-lv ${k}"><span class="gm-ic">${ic}</span><div><div class="gm-n">${cnt(k)}</div>${lvl(k)}</div></div>`).join("")}
    </div>
    <div class="card gm-pils">${pl.map(p => { const v = g.pilares?.find(x => x.key === p.key)?.avg ?? null; return `<div class="gm-pil" title="${esc(p.desc || "")}"><div class="gm-pt"><b>${esc(p.name)}</b>${autoPil.includes(p.key) ? '<span class="gm-auto">⚡ automático</span>' : '<span class="gm-man">manual</span>'}</div><div class="gm-bar"><i class="${tone(v)}" style="width:${v ?? 0}%"></i></div><div class="small muted">média ${nf(v)} · peso ${p.weight}</div></div>`; }).join("")}</div>
    <div class="card gm-card"><div class="tw"><table class="gtab gm-tab fit"><colgroup><col style="width:4%"><col style="width:20%">${pl.map(() => `<col style="width:${(52 / pl.length).toFixed(2)}%">`).join("")}<col style="width:10%"><col style="width:14%"></colgroup>
      <tr><th>#</th><th>Unidade</th>${pl.map(p => `<th title="${esc(p.desc || "")}">${esc(p.name)}${autoPil.includes(p.key) ? " ⚡" : ""}<span class="pw">peso ${p.weight}</span></th>`).join("")}<th>Nota</th><th>Nível</th></tr>
      ${g.rows.map((r, i) => `<tr data-u="${r.unit_id}" class="lv-${r.nivel || "none"}"><td><span class="gm-pos ${i < 3 && r.nota != null ? "top" + (i + 1) : ""}">${r.nota != null ? i + 1 : "–"}</span></td><td><div class="gu"><div style="min-width:0"><b class="ell" title="${esc(r.unit_name)}">${esc(r.unit_name)}</b>${trend(r)}${r.weakest && r.nota != null ? `<span class="small muted ell">ponto fraco: ${esc(r.weakest)}</span>` : ""}</div>${g.can_edit ? `<button type="button" class="obsb ${r.obs ? "has" : ""}" data-obs title="${r.obs ? "Observação: " + esc(r.obs) : "Adicionar observação para o franqueado"}">${IC.text}</button>` : ""}</div></td>
        ${pl.map(p => cell(r, p)).join("")}
        <td>${ring(r.nota)}</td><td class="gl">${lvl(r.nivel)}</td></tr>`).join("")}</table></div></div>
    <div class="gm-leg small muted"><span><span class="gm-bolt">⚡</span> automático: Padrão = avaliação fechada · Tempo de resposta = tarefas, comprovantes, avaliações e chamados no prazo · Resolução = planos de ação e chamados resolvidos. Digite por cima para corrigir; apague para voltar ao automático.</span>
      <span>Faixas: 💎 Diamante ≥ ${cfg.niveis.diamante} · 🥇 Ouro ≥ ${cfg.niveis.ouro} · 🥈 Prata ≥ ${cfg.niveis.prata} · ⚠️ abaixo disso, Atenção. Pilar em branco não entra na conta. Linhas em amarelo ainda não foram salvas.</span></div>`;
  const goMonth = (v) => { if ($("#view").querySelector("tr.dirty") && !confirm("Há notas não salvas. Trocar de mês mesmo assim?")) { $("#gMonth").value = m; return; } state.gestMonth = v; loadView(); };
  $("#gMonth").onchange = e => goMonth(e.target.value); $("#gPrev").onclick = () => goMonth(shift(-1)); $("#gNext").onclick = () => goMonth(shift(1));
  const calc = tr => { let s = 0, w = 0; pl.forEach(p => { const v = tr.querySelector(`[name=${p.key}]`).value; if (v !== "") { s += Math.min(100, Math.max(0, +v)) * p.weight; w += p.weight; } }); return w ? Math.round(s / w * 10) / 10 : null; };
  const obsMap = {}; const sb = $("#gSave");
  const mark = tr => { tr.classList.add("dirty"); if (sb) { sb.disabled = false; const n = $("#view").querySelectorAll("tr.dirty").length; sb.innerHTML = `${IC.check} Salvar notas (${n})`; } };
  $("#view").querySelectorAll("tr[data-u]").forEach(tr => {
    const r = g.rows.find(x => x.unit_id === +tr.dataset.u); obsMap[r.unit_id] = r.obs || "";
    tr.querySelectorAll(".sc").forEach(i => i.oninput = () => {
      const c = i.closest(".gm-cell"); if (i.dataset.auto) { delete i.dataset.auto; c.classList.remove("isauto"); c.querySelector(".gm-bolt")?.remove(); }
      if (i.value === "" && r.auto_all?.[i.name]) { i.value = r.auto_all[i.name].v; i.dataset.auto = "1"; c.classList.add("isauto"); c.insertAdjacentHTML("beforeend", '<span class="gm-bolt">⚡</span>'); }
      i.className = i.className.replace(/tone-\w+/, "tone-" + tone(i.value === "" ? null : +i.value));
      const v = calc(tr); tr.querySelector("td:nth-last-child(2)").innerHTML = ring(v); tr.querySelector(".gl").innerHTML = lvl(nivelJs(v, cfg)); mark(tr); });
    const ob = tr.querySelector("[data-obs]"); if (ob) ob.onclick = () => { const v = prompt(`Observação para ${r.unit_name} (aparece para o franqueado):`, obsMap[r.unit_id]); if (v !== null) { obsMap[r.unit_id] = v; ob.classList.toggle("has", !!v.trim()); ob.title = v.trim() ? "Observação: " + v : "Adicionar observação para o franqueado"; mark(tr); } };
  });
  if (sb) sb.onclick = async () => {
    const rows = [...$("#view").querySelectorAll("tr.dirty")]; sb.disabled = true; let ok = 0;
    for (const tr of rows) { const uid = +tr.dataset.u; const scores = {}; pl.forEach(p => { const i = tr.querySelector(`[name=${p.key}]`); scores[p.key] = i.dataset.auto ? "" : i.value; }); // automáticos não são gravados: continuam se atualizando
      try { await api(`/gestao/${uid}/${m}`, { method: "PUT", body: { scores, obs: obsMap[uid] } }); tr.classList.remove("dirty"); ok++; } catch {} }
    sb.innerHTML = `${IC.check} Salvar notas`; sb.disabled = !$("#view").querySelector("tr.dirty"); if (ok) { toast(`${ok} unidade${ok > 1 ? "s" : ""} salva${ok > 1 ? "s" : ""}`); loadView(); }
  };
  const cb = $("#gCfg"); if (cb) cb.onclick = () => cfgModal(cfg);
};
const histChart = (h, cfg) => h.length ? `<div class="hc">${h.map(x => `<div class="hb"><span class="hv">${nf(x.nota)}</span><i class="${tone(x.nota)}" style="height:${Math.max(4, x.nota || 0)}%"></i><small>${new Date(x.month + "-15T12:00").toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}</small></div>`).join("")}</div>` : '<div class="empty small">Sem histórico ainda.</div>';
function cfgModal(cfg) {
  const row = (p, i) => `<tr data-i="${i}"><td><input class="in" name="name" value="${esc(p.name || "")}"></td><td><input class="in num" name="weight" type="number" min="0" max="100" value="${p.weight ?? 20}" style="width:80px"></td><td><input class="in" name="desc" value="${esc(p.desc || "")}"></td></tr>`;
  const bg = modal("Pilares e níveis do Manual de Gestão", `<div class="fg"><div class="tw"><table id="pTbl"><tr><th>Pilar</th><th>Peso</th><th>O que mede</th></tr>${cfg.pilares.map(row).join("")}</table></div>
    <button type="button" class="btn s" id="pAdd" style="justify-self:start">${IC.plus} Pilar</button>
    <div class="grid g3"><div><label class="f">Diamante a partir de</label><input class="in" name="diamante" type="number" value="${cfg.niveis.diamante}"></div><div><label class="f">Ouro a partir de</label><input class="in" name="ouro" type="number" value="${cfg.niveis.ouro}"></div><div><label class="f">Prata a partir de</label><input class="in" name="prata" type="number" value="${cfg.niveis.prata}"></div></div>
    <p class="small muted">Os pesos não precisam somar 100: a nota é a média ponderada. Para tirar um pilar, apague o nome.</p></div>`,
    async (o, f) => { const pilares = [...f.querySelectorAll("#pTbl tr[data-i]")].map(tr => ({ name: tr.querySelector("[name=name]").value, weight: +tr.querySelector("[name=weight]").value, desc: tr.querySelector("[name=desc]").value }));
      await api("/gestao/config", { method: "PUT", body: { pilares, niveis: { diamante: +o.diamante, ouro: +o.ouro, prata: +o.prata } } }); toast("Pilares atualizados"); loadView(); });
  bg.querySelector(".modal").style.maxWidth = "760px";
  bg.querySelector("#pAdd").onclick = () => { const t = bg.querySelector("#pTbl"); t.insertAdjacentHTML("beforeend", row({ name: "", weight: 10 }, t.rows.length)); };
}

/* =====================================================================
   EM BREVE (Etapa 2): Central de Conhecimento e Assistente IA
   ===================================================================== */

const IA_VIEWS = {
  groups: async (el) => {
    el.innerHTML = '<div class="card"><div class="empty">Buscando os grupos do WhatsApp da assistente…</div></div>';
    const r = await api("/wa/groups");
    const unitSel = (g) => `<select class="in" data-unit style="min-width:0"><option value="">— escolha a unidade —</option>${r.units.map(u => `<option value="${u.id}" ${u.id === g.unit_id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select>`;
    el.innerHTML = `<div class="card"><h3>Grupos das franquias <span class="sub"><button class="btn s" id="gRef">Atualizar lista</button></span></h3>
      <p class="small muted" style="margin:-4px 0 10px">Adicione o número da assistente em cada grupo pelo celular. Depois escolha aqui a unidade do grupo e ative. Nos grupos ativos ela <b>responde primeiro</b> as dúvidas dos franqueados (texto ou áudio). Mensagens da equipe da franqueadora são ignoradas, e quando alguém da equipe responde no grupo a dúvida sai da fila sozinha. "Bom dia", "ok" e conversa que não é dúvida ela não responde.</p>
      ${r.error && !r.fetched ? `<div class="err small" style="margin-bottom:8px">Não consegui buscar os grupos agora (${esc(r.error)}). O WhatsApp da assistente precisa estar conectado.</div>` : ""}
      ${r.groups.length ? `<div class="tw"><table class="fit"><colgroup><col style="width:36%"><col style="width:30%"><col style="width:16%"><col style="width:18%"></colgroup><tr><th>Grupo</th><th>Unidade</th><th>Assistente</th><th>Último movimento</th></tr>
        ${r.groups.map(g => `<tr data-g="${esc(g.jid)}"><td><b class="ell">${esc(g.name || "Grupo sem nome")}</b>${g.intro_at ? '<span class="small muted ell">apresentação enviada</span>' : ""}</td><td>${unitSel(g)}</td>
          <td><label class="sw2"><input type="checkbox" data-on ${g.active ? "checked" : ""}><span></span></label> <span class="small ${g.active ? "" : "muted"}">${g.active ? "respondendo" : "desligada"}</span></td><td class="small muted">${g.seen_at ? dt(g.seen_at) : "—"}</td></tr>`).join("")}</table></div>`
        : `<div class="empty">${IC.wa}<p>Nenhum grupo ainda. Adicione o número da assistente nos grupos das franquias pelo celular e clique em "Atualizar lista".</p></div>`}</div>
      <div class="card" style="margin-top:16px"><h3>Mensagens no privado</h3>
        <p class="small muted" style="margin:-4px 0 10px">O que a assistente faz quando um franqueado cadastrado manda mensagem no privado, fora do grupo. Emergências (acidente, intoxicação) são sempre atendidas. Números não cadastrados recebem só o aviso de acesso restrito.</p>
        <label class="ck"><input type="radio" name="pm" value="grupo" ${r.private_mode !== "responder" ? "checked" : ""}> <span><b>Pedir para perguntar no grupo</b> — responde: "Não posso responder essa mensagem aqui. Por favor, faça a pergunta no grupo da franquia para que todos os responsáveis também consigam analisar."</span></label>
        <label class="ck" style="margin-top:6px"><input type="radio" name="pm" value="responder" ${r.private_mode === "responder" ? "checked" : ""}> <span><b>Responder no privado</b> normalmente</span></label></div>
      <div class="card" style="margin-top:16px"><h3>Números da equipe da franqueadora</h3>
        <p class="small muted" style="margin:-4px 0 10px">A assistente nunca responde estes números nos grupos. Quem está em "Quem recebe as dúvidas" (aba Configuração) já entra automaticamente. Coloque aqui os outros da equipe, um por linha.</p>
        <textarea class="in" id="hqNums" rows="4" placeholder="(19) 99999-9999">${esc(r.hq_numbers)}</textarea>
        <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn p" id="hqSave">${IC.check} Salvar números</button></div></div>`;
    el.querySelector("#gRef").onclick = () => loadView();
    el.querySelectorAll("[name=pm]").forEach(x => x.onchange = async () => { await api("/wa/private-mode", { method: "PUT", body: { mode: x.value } }); toast(x.value === "grupo" ? "No privado, a assistente vai pedir para perguntar no grupo" : "A assistente volta a responder no privado"); });
    el.querySelector("#hqSave").onclick = async () => { await api("/wa/hq-numbers", { method: "PUT", body: { numbers: el.querySelector("#hqNums").value } }); toast("Números da equipe salvos"); };
    el.querySelectorAll("tr[data-g]").forEach(tr => { const jid = tr.dataset.g; const g = r.groups.find(x => x.jid === jid);
      tr.querySelector("[data-unit]").onchange = async e => { await api(`/wa/groups/${encodeURIComponent(jid)}`, { method: "PUT", body: { unit_id: e.target.value || null } }); toast("Unidade do grupo salva"); };
      tr.querySelector("[data-on]").onchange = async e => {
        const on = e.target.checked; let intro = false;
        if (on) { if (!tr.querySelector("[data-unit]").value) { e.target.checked = false; return toast("Escolha a unidade do grupo antes de ativar."); }
          intro = !g.intro_at && confirm("Enviar uma mensagem de apresentação da assistente no grupo agora?"); }
        try { const x = await api(`/wa/groups/${encodeURIComponent(jid)}`, { method: "PUT", body: { active: on, unit_id: tr.querySelector("[data-unit]").value || null, intro } }); toast(on ? (x.intro ? "Ativada e apresentação enviada" : "Assistente ativada no grupo") : "Assistente desligada no grupo"); loadView(); }
        catch { e.target.checked = !on; } };
    });
  },
  learn: async (el) => {
    const st = state.learnSt || "pendente"; const d = await api(`/wa/learnings?status=${st}`);
    const cnt = (k) => d.counts[k] || 0;
    el.innerHTML = `<div class="card" style="margin-bottom:12px"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:10px">
        <div><b>A assistente lê todas as conversas</b> (grupos e privado) e guarda o que vale: perguntas e respostas da equipe, orientações e combinados. Lê 10 min depois que a equipe responde num grupo e todo dia às 20h.<br><span class="small muted">${d.auto ? "O que a equipe respondeu entra sozinho; o que franqueado disse espera aqui sua aprovação." : "Tudo espera sua aprovação."} ${d.last_run ? `Última análise: ${dt(d.last_run)}.` : "Ainda não analisou nada."} ${d.waiting ? `${d.waiting} mensagem(ns) esperando análise.` : "Tudo analisado."}</span></div>
        <div class="row" style="gap:8px"><label class="ck small" title="O que a equipe da franqueadora responde nas conversas entra sozinho; o resto espera sua aprovação"><input type="checkbox" id="lnAuto" ${d.auto ? "checked" : ""}> Guardar sozinho o que a equipe responder</label>
        <button class="btn p s" id="lnRun" ${d.running ? "disabled" : ""}>${d.running ? "Analisando…" : "Analisar conversas agora"}</button></div></div></div>
      <div class="seg" style="margin-bottom:10px">${[["pendente", "Para revisar"], ["aprovado", "Aprovados"], ["descartado", "Descartados"]].map(([k, n]) => `<button class="btn s ${k === st ? "p" : ""}" data-lst="${k}">${n} (${cnt(k)})</button>`).join(" ")}</div>
      ${d.items.length ? `<div class="qlist">${d.items.map(x => `<div class="card qi" data-l="${x.id}">
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><div class="small muted"><b>${esc(x.unit_name || "Rede")}</b> · ${x.origin === "grupo" ? "grupo" : "privado"} · ${dt(x.created_at)}${x.topic ? ` · ${esc(x.topic)}` : ""}</div>
          <div class="row" style="gap:6px">${x.who === "equipe" ? '<span class="pill ok">resposta da equipe</span>' : x.who === "franqueado" ? '<span class="pill warn">dito por franqueado</span>' : '<span class="pill">da assistente</span>'}<span class="pill ${x.confidence === "alta" ? "ok" : x.confidence === "media" ? "warn" : "bad"}">confiança ${esc(x.confidence || "?")}</span>${x.decided_by_name ? `<span class="small muted">por ${esc(x.decided_by_name.split(" ")[0])}</span>` : ""}</div></div>
        <label class="f" style="margin-top:8px">Pergunta</label><textarea class="in" rows="2" data-q>${esc(x.question)}</textarea>
        <label class="f">Resposta que ela vai usar</label><textarea class="in" rows="4" data-a>${esc(x.answer)}</textarea>
        ${x.evidence ? `<div class="small muted" style="margin-top:4px">Trecho da conversa: “${esc(x.evidence)}”</div>` : ""}
        <div class="row" style="justify-content:flex-end;gap:6px;margin-top:8px">${st !== "descartado" ? '<button class="btn s" data-ld style="color:var(--bad)">Descartar</button>' : '<button class="btn s" data-lp>Voltar para revisar</button>'}
          <button class="btn s p" data-la>${st === "aprovado" ? "Salvar correção" : "Aprovar e ensinar"}</button></div></div>`).join("")}</div>`
        : `<div class="card"><div class="empty">${IC.check}<p>${st === "pendente" ? "Nada para revisar agora." : "Nada aqui ainda."}</p></div></div>`}`;
    el.querySelectorAll("[data-lst]").forEach(b => b.onclick = () => { state.learnSt = b.dataset.lst; loadView(); });
    el.querySelector("#lnAuto").onchange = async e => { await api("/wa/learnings/auto", { method: "PUT", body: { on: e.target.checked } }); toast(e.target.checked ? "Ligado: o que a equipe responder entra sozinho" : "Desligado: tudo passa pela sua aprovação"); loadView(); };
    el.querySelector("#lnRun").onclick = async e => { e.target.disabled = true; e.target.textContent = "Analisando… (pode levar 1-2 min)"; try { const r = await api("/wa/learnings/run", { method: "POST" }); toast(r.running ? "Já está analisando" : `${r.conversations} conversa(s) lida(s) · ${r.added} aprendizado(s) novo(s)${r.left ? ` · faltam ${r.left}, clique de novo` : ""}`); } finally { loadView(); } };
    const act = async (b, status) => { const c = b.closest("[data-l]"); b.disabled = true;
      try { await api(`/wa/learnings/${c.dataset.l}`, { method: "PUT", body: { question: c.querySelector("[data-q]").value, answer: c.querySelector("[data-a]").value, status } });
        toast(status === "aprovado" ? "Pronto: a assistente aprendeu" : status === "descartado" ? "Descartado" : "Voltou para revisão"); loadView(); } catch { b.disabled = false; } };
    el.querySelectorAll("[data-la]").forEach(b => b.onclick = () => act(b, "aprovado"));
    el.querySelectorAll("[data-ld]").forEach(b => b.onclick = () => act(b, "descartado"));
    el.querySelectorAll("[data-lp]").forEach(b => b.onclick = () => act(b, "pendente"));
  },
  queue: async (el) => {
    const q = await api("/wa/queue"); const open = q.filter(x => x.status === "aberta");
    el.innerHTML = q.length ? `<div class="qlist">${q.map(x => { const late = x.status === "aberta" && x.due_at && P(x.due_at) < new Date();
      return `<div class="card qi ${x.status === "aberta" ? "" : "done"}" data-q="${x.id}"><div class="row" style="justify-content:space-between"><div><b>${esc(x.unit_name || "—")}</b> <span class="small muted">· ${esc(x.contact_name || x.phone || "")} · ${dt(x.created_at)} · ${esc(x.reason || "")}</span></div>
        <div class="row" style="gap:6px">${x.status === "aberta" ? (late ? '<span class="pill bad">fora do prazo</span>' : `<span class="pill warn">até ${dt(x.due_at)}</span>`) : `<span class="pill ok">respondida${x.via === "grupo" ? " no grupo" : ""} por ${esc(x.answer && x.answered_by_name ? x.answered_by_name : "")}</span>`}${x.faq_doc_id ? '<span class="pill mid">a assistente aprendeu</span>' : ""}</div></div>
        <div class="qq">"${esc(x.question)}"</div>
        ${x.status === "aberta" ? `<textarea class="in" rows="3" placeholder="Escreva a resposta. Ela vai direto para o WhatsApp do franqueado."></textarea><div class="row" style="justify-content:space-between;margin-top:8px"><label class="ck small"><input type="checkbox" data-faq ${x.topic === "emergencia" || x.topic === "juridico" ? "" : "checked"}> Salvar no FAQ da Rede (a IA passa a responder sozinha)</label><button class="btn p" data-ans>${IC.check} Enviar resposta</button></div>`
          : `<div class="qa"><b>Resposta:</b> ${esc(x.answer || "")}</div>${x.answer ? `<div class="row" style="justify-content:flex-end;gap:6px;margin-top:8px"><button class="btn s" data-edq>${IC.text} Corrigir</button>${x.faq_doc_id ? `<button class="btn s" data-unfaq style="color:var(--bad)">${IC.x} Esquecer (tirar do FAQ)</button>` : `<button class="btn s p" data-dofaq>${IC.check} Ensinar à assistente</button>`}</div>` : ""}`}</div>`; }).join("")}</div>`
      : `<div class="card"><div class="empty">${IC.check}<p>Nenhuma dúvida encaminhada ainda.</p></div></div>`;
    const fq = (b, body, msg) => { const c = b.closest("[data-q]"); b.disabled = true; api(`/wa/queue/${c.dataset.q}/faq`, { method: "POST", body }).then(() => { toast(msg); loadView(); }).catch(() => b.disabled = false); };
    el.querySelectorAll("[data-unfaq]").forEach(b => b.onclick = () => { if (confirm("A assistente vai esquecer esta resposta. Continuar?")) fq(b, { on: false }, "Removida do FAQ"); });
    el.querySelectorAll("[data-dofaq]").forEach(b => b.onclick = () => fq(b, { on: true }, "Pronto: a assistente aprendeu esta resposta"));
    el.querySelectorAll("[data-edq]").forEach(b => b.onclick = () => { const x = q.find(i => i.id === +b.closest("[data-q]").dataset.q);
      modal("Corrigir o que a assistente aprendeu", `<div class="fg"><div><label class="f">Pergunta</label><textarea class="in" name="question" rows="2">${esc(x.question)}</textarea></div><div><label class="f">Resposta</label><textarea class="in" name="answer" rows="5">${esc(x.answer || "")}</textarea></div></div>`,
        async o => { await api(`/wa/queue/${x.id}/faq`, { method: "POST", body: { on: !!x.faq_doc_id, question: o.question, answer: o.answer } }); toast("Corrigido"); loadView(); }, "Salvar"); });
    el.querySelectorAll("[data-ans]").forEach(b => b.onclick = async () => { const c = b.closest("[data-q]"); const answer = c.querySelector("textarea").value.trim(); if (!answer) return toast("Escreva a resposta");
      b.disabled = true; const r = await api(`/wa/queue/${c.dataset.q}/answer`, { method: "POST", body: { answer, faq: c.querySelector("[data-faq]").checked } }); toast(r.sent ? "Resposta enviada pelo WhatsApp" : "Resposta salva, mas o WhatsApp não enviou: confira a conexão"); loadView(); });
  },
  conv: async (el) => {
    const list = await api("/wa/conversations");
    el.innerHTML = list.length ? `<div class="card" style="padding:6px 8px"><div class="tw"><table class="fit"><colgroup><col style="width:22%"><col style="width:40%"><col style="width:12%"><col style="width:14%"><col style="width:12%"></colgroup><tr><th>Unidade</th><th>Primeira pergunta</th><th>Mensagens</th><th>Situação</th><th>Avaliação</th></tr>
      ${list.map(c => `<tr class="rowc" data-cv="${c.id}"><td><b class="ell">${esc(c.unit_name || "—")}</b><span class="small muted ell">${esc(c.contact_name || c.phone)} · ${dt(c.last_at)}</span></td><td><span class="ell2">${esc(c.first_q || "—")}</span></td><td class="num">${c.msgs}</td>
        <td>${c.escalated ? '<span class="pill warn">encaminhada</span>' : '<span class="pill ok">resolvida pela IA</span>'}</td><td>${c.rating ? `<span class="pill ${["", "ok", "warn", "bad"][c.rating]}">${["", "Sim", "Em parte", "Não"][c.rating]}</span>` : "—"}</td></tr>`).join("")}</table></div></div>`
      : `<div class="card"><div class="empty">${IC.wa}<p>Nenhuma conversa ainda.</p></div></div>`;
    el.querySelectorAll("[data-cv]").forEach(tr => tr.onclick = async () => { const c = list.find(x => x.id === +tr.dataset.cv); const ms = await api(`/wa/conversations/${c.id}`);
      openModal(`${esc(c.unit_name || "")} · ${esc(c.contact_name || c.phone)}`, `<div class="chat" style="max-height:62vh">${ms.map(m => `<div class="msg ${m.dir === "out" ? "me" : ""}">${m.kind === "audio" ? `<span class="pill n">áudio transcrito</span> ` : ""}${esc(m.text || "").replace(/\n/g, "<br>")}${m.sources?.length ? `<small>Fontes: ${m.sources.map(s => esc(s.title + (s.ref ? " · " + s.ref : ""))).join("; ")}</small>` : ""}<small>${dt(m.created_at)}</small></div>`).join("")}</div>${c.rating_note ? `<p class="small"><b>O que faltou:</b> ${esc(c.rating_note)}</p>` : ""}`); });
  },
  ins: async (el) => {
    const days = state.insDays || 30; const d = await api(`/wa/insights?days=${days}`);
    const pctTone = v => v == null ? "n" : v >= 80 ? "ok" : v >= 60 ? "mid" : v >= 40 ? "warn" : "bad";
    const maxT = Math.max(1, ...d.themes.map(t => t.asked)), maxW = Math.max(1, ...d.weeks.map(w => w.n)), maxU = Math.max(1, ...d.by_unit.map(u => u.asked));
    el.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:8px"><p class="small muted" style="margin:0">O que a rede pergunta, o que a assistente resolve sozinha e onde faltam materiais.</p>
      <div class="seg">${[7, 30, 90].map(n => `<button class="btn s ${n === days ? "p" : ""}" data-days="${n}">${n} dias</button>`).join(" ")}</div></div>
      <div class="ins-kpis">
        <div class="card ins-k ins-main"><span class="l">Resolvidas pela assistente</span><div class="ins-big">${d.auto_pct == null ? "—" : d.auto_pct + "%"}</div><span class="small">${d.ia_answers} respondidas sozinha · ${d.escalated} encaminhadas</span></div>
        <div class="card ins-k"><span class="l">Perguntas recebidas</span><b>${d.questions}</b><span class="small muted">nos grupos e no privado</span></div>
        <div class="card ins-k"><span class="l">Aguardando a equipe</span><b class="${d.open ? "t-bad" : ""}">${d.open}</b><span class="small muted">dúvidas abertas</span></div>
        <div class="card ins-k"><span class="l">Tempo médio da equipe</span><b>${d.avg_team_hours == null ? "—" : nf(d.avg_team_hours) + " h"}</b><span class="small muted">para responder o que ela encaminhou</span></div>
        <div class="card ins-k"><span class="l">Avaliação positiva</span><b class="t-${pctTone(d.rating_pct)}">${d.rating_pct == null ? "—" : d.rating_pct + "%"}</b><span class="small muted">${d.rated} avaliações</span></div>
      </div>
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3>Assuntos mais perguntados</h3>${d.themes.length ? d.themes.map(t => `<div class="ins-row"><span class="ins-n">${esc(t.theme)}</span><div class="ins-bar"><i style="width:${t.asked / maxT * 100}%"></i>${t.escalated ? `<i class="esc" style="width:${Math.min(t.asked, t.escalated) / maxT * 100}%"></i>` : ""}</div><span class="ins-v">${t.asked}${t.escalated ? ` <small class="t-bad">· ${t.escalated} encaminhadas</small>` : ""}</span></div>`).join("") : '<div class="empty small">Sem perguntas no período.</div>'}
          <p class="small muted" style="margin:8px 0 0"><span class="ins-dot"></span> perguntas · <span class="ins-dot esc"></span> parte que ela não soube e encaminhou</p></div>
        <div class="card ins-gap"><h3>⚠️ Onde faltam materiais</h3>${d.gaps.length ? `<p class="small muted" style="margin-top:-4px">Assuntos em que a assistente precisou chamar a equipe. Subir manuais ou vídeos sobre eles na Biblioteca ou na Central de Conhecimento diminui essas dúvidas.</p>` + d.gaps.map(t => `<div class="ins-gr"><b>${esc(t.theme)}</b><span class="pill ${t.gap >= 50 ? "bad" : "warn"}">${t.escalated} encaminhada${t.escalated === 1 ? "" : "s"}</span></div>`).join("") : '<div class="empty small">Nenhuma lacuna no período: ela respondeu tudo.</div>'}
          <button class="btn s" id="insKb" style="margin-top:10px">Abrir Central de Conhecimento</button></div>
      </div>
      <div class="grid g2" style="margin-top:12px">
        <div class="card"><h3>Perguntas por semana</h3>${d.weeks.length ? `<div class="ins-wk">${d.weeks.map(w => `<div class="ins-wb" title="${w.n} perguntas"><span>${w.n}</span><i style="height:${Math.max(4, w.n / maxW * 100)}%"></i><small>${new Date(w.d + "T12:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</small></div>`).join("")}</div>` : '<div class="empty small">Sem dados ainda.</div>'}</div>
        <div class="card"><h3>Uso por unidade</h3>${d.by_unit.length ? d.by_unit.map(u => `<div class="ins-row"><span class="ins-n">${esc(u.unit_name)}</span><div class="ins-bar"><i style="width:${u.asked / maxU * 100}%"></i></div><span class="ins-v">${u.asked}${u.escalated ? ` <small class="muted">· ${u.escalated} enc.</small>` : ""}</span></div>`).join("") : '<div class="empty small">Sem dados ainda.</div>'}</div>
      </div>
      <div class="card" style="margin-top:12px"><h3>O que ela não soube responder <span class="sub">últimas encaminhadas</span></h3>${d.unanswered.length ? `<div class="tw"><table class="fit"><tr><th>Pergunta</th><th>Unidade</th><th>Assunto</th><th>Quando</th><th>Situação</th></tr>${d.unanswered.map(e => `<tr><td>${esc(e.question.slice(0, 160))}</td><td class="small">${esc(e.unit_name || "—")}</td><td class="small">${e.themes.length ? e.themes.map(esc).join(", ") : "—"}</td><td class="small num">${dt(e.created_at)}</td><td>${e.answered ? `<span class="pill ok">respondida${e.answered_by_name ? " · " + esc(e.answered_by_name.split(" ")[0]) : ""}</span>` : '<span class="pill warn">aguardando</span>'}</td></tr>`).join("")}</table></div><p class="small muted">Responda na aba <b>Fila de dúvidas</b> e use <b>Ensinar à assistente</b>: na próxima vez ela já sabe.</p>` : '<div class="empty small">Nada encaminhado no período.</div>'}</div>
      ${d.top_sources?.length ? `<div class="card" style="margin-top:12px"><h3>Materiais mais usados nas respostas</h3>${d.top_sources.map(t => `<div class="ins-row"><span class="ins-n" style="flex:1">${esc(t.title)}</span><span class="ins-v">${t.n}</span></div>`).join("")}</div>` : ""}`;
    el.querySelectorAll("[data-days]").forEach(b => b.onclick = () => { state.insDays = +b.dataset.days; loadView(); });
    el.querySelector("#insKb").onclick = () => { state.iaTab = "cfg"; go("kb"); };
  },
  stats: async (el, head) => {
    const s = head.s || {};
    el.innerHTML = `<div class="grid g2"><div class="card"><h3>Uso por unidade <span class="sub">30 dias</span></h3>${s.by_unit?.length ? s.by_unit.map(u => `<div class="pl"><div class="pl-h"><b>${esc(u.unit_name || "—")}</b><span class="pl-v n">${u.n}</span></div><div class="bar"><i class="mid" style="width:${Math.round(u.n / s.by_unit[0].n * 100)}%"></i></div></div>`).join("") : '<div class="empty small">Sem conversas ainda.</div>'}</div>
      <div class="card"><h3>Materiais mais usados nas respostas</h3>${s.top_sources?.length ? s.top_sources.map(t => `<div class="pl"><div class="pl-h"><b class="ell">${esc(t.title)}</b><span class="pl-v n">${t.n}</span></div></div>`).join("") : '<div class="empty small">Sem dados ainda.</div>'}
        <p class="small muted">Respostas "não encontrado": <b>${s.not_found ?? 0}</b> em 30 dias. Cada uma mostra um assunto que falta nos manuais.</p></div></div>`;
  },
  cost: async (el) => {
    const u = await api("/ia/usage");
    const brl = (v) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: v && Math.abs(v) < 1 ? 4 : 2 });
    const usd = (v, d = 2) => "US$ " + (v || 0).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
    const pct = u.credit_usd ? Math.min(100, u.spent_usd / u.credit_usd * 100) : 0;
    const max = Math.max(...u.days.map(d => d.brl), 0.0001);
    const prov = { claude: "Claude (Anthropic) — pago", groq: "Groq — grátis (reserva)", nenhuma: "nenhuma chave configurada" };
    const when = u.fx.when ? new Date(String(u.fx.when).replace(" ", "T")).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
    el.innerHTML = `${u.alert ? `<div class="card" style="border-left:4px solid #d64545;margin-bottom:14px"><b>Atenção:</b> o gasto do mês (${brl(u.month.brl)}) passou do limite de aviso de ${brl(u.alert_brl)}.</div>` : ""}
      <div class="grid g4">${tile("$", "Dólar hoje", u.fx.rate ? "R$ " + u.fx.rate.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }) : "—", `${esc(u.fx.src)} · ${esc(when)}`, "t-navy")}
        ${tile("☀", "Gasto hoje", brl(u.today.brl), `${usd(u.today.usd, 4)} · ${u.today.answers} respostas`, "t-blue")}
        ${tile("▦", "Gasto no mês", brl(u.month.brl), `${usd(u.month.usd, 4)} · ${u.month.answers} respostas`, u.alert ? "t-amber" : "t-green")}
        ${tile("≈", "Custo por resposta", brl(u.avg_usd * u.fx.rate), usd(u.avg_usd, 5) + " (média de 30 dias)", "t-navy")}</div>
      <div class="card" style="margin-top:16px"><h3>Saldo estimado <span class="sub"><button class="btn s" id="cuEd">Ajustar crédito e aviso</button></span></h3>
        <div style="display:flex;gap:24px;flex-wrap:wrap;align-items:flex-end"><div><div class="small muted">Restante</div><div style="font-size:28px;font-weight:700">${usd(u.balance_usd)}</div><div class="small">${brl(u.balance_brl)} no câmbio de hoje</div></div>
          <div class="small" style="line-height:1.7">Crédito colocado: <b>${usd(u.credit_usd)}</b> em ${esc(u.since.split("-").reverse().join("/"))}<br>Gasto desde então: <b>${usd(u.spent_usd, 4)}</b><br>Duração no ritmo atual: <b>${u.months_left == null ? "sem uso ainda" : u.months_left > 24 ? "mais de 2 anos" : u.months_left.toFixed(1).replace(".", ",") + " meses"}</b></div></div>
        <div style="height:10px;background:#e8edf3;border-radius:6px;margin-top:14px;overflow:hidden"><div style="height:100%;width:${pct}%;background:${pct > 80 ? "#d64545" : "#2f9e6e"}"></div></div>
        <p class="small muted" style="margin:8px 0 0">Estimativa feita pelo sistema a partir do uso registrado. O saldo oficial fica em platform.claude.com › Billing. IA em uso agora: <b>${esc(prov[u.active] || u.active)}</b>.</p></div>
      <div class="card" style="margin-top:16px"><h3>Últimos 30 dias <span class="sub">gasto por dia em R$</span></h3>
        ${u.days.length ? `<div style="display:flex;align-items:flex-end;gap:3px;height:120px">${u.days.map(d => `<div title="${esc(d.day.split("-").reverse().join("/"))}: ${brl(d.brl)} · ${d.answers} respostas" style="flex:1;min-width:4px;max-width:28px;background:#2b6cb0;border-radius:3px 3px 0 0;height:${Math.max(2, d.brl / max * 100)}%"></div>`).join("")}</div>
          <div class="small muted" style="display:flex;justify-content:space-between;margin-top:4px"><span>${esc(u.days[0].day.split("-").reverse().join("/"))}</span><span>${esc(u.days.at(-1).day.split("-").reverse().join("/"))}</span></div>` : `<div class="empty"><p>Nenhum uso registrado ainda.</p></div>`}</div>
      ${u.providers.length ? `<div class="card" style="margin-top:16px"><h3>Uso no mês por modelo</h3><div class="tw"><table class="fit"><tr><th>Modelo</th><th>Chamadas</th><th>Tokens (entrada / saída)</th><th>Custo</th></tr>
        ${u.providers.map(p => `<tr><td>${esc(p.model)}</td><td>${p.calls}</td><td>${(p.in_tok || 0).toLocaleString("pt-BR")} / ${(p.out_tok || 0).toLocaleString("pt-BR")}</td><td>${p.usd ? usd(p.usd, 4) + " · " + brl(p.usd * u.fx.rate) : "grátis"}</td></tr>`).join("")}</table></div></div>` : ""}`;
    el.querySelector("#cuEd").onclick = () => modal("Crédito e aviso de gasto", `<div class="fg"><div class="grid g2"><div><label class="f">Crédito colocado (US$)</label><input class="in" name="credit_usd" type="number" step="0.01" min="0" value="${u.credit_usd}"></div>
        <div><label class="f">Data em que colocou</label><input class="in" name="since" type="date" value="${esc(u.since)}"></div></div>
        <div><label class="f">Avisar quando o gasto do mês passar de (R$)</label><input class="in" name="alert_brl" type="number" step="1" min="0" value="${u.alert_brl}"></div>
        <p class="small muted">Ao colocar mais crédito na Anthropic, some o valor novo ao que ainda resta e atualize a data.</p></div>`,
      async (o) => { await api("/ia/usage", { method: "PUT", body: { credit_usd: o.credit_usd, since: o.since, alert_brl: o.alert_brl } }); toast("Salvo"); loadView(); });
  },
  test: async (el, head) => {
    el.innerHTML = `<div class="card"><h3>Testar a assistente <span class="sub">sem WhatsApp: veja a resposta que ela daria</span></h3><form id="iaT" class="row"><input class="in" name="q" placeholder="Ex.: qual a garantia para cupim de solo?" style="flex:1;min-width:220px"><button class="btn p">Perguntar</button></form><div id="iaTr"></div>${head.st.groq ? "" : '<div class="warnbox" style="margin-top:10px">Falta a chave do Groq no servidor. Rode o comando de instalação da assistente na VPS.</div>'}</div>`;
    el.querySelector("#iaT").onsubmit = async e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return; const out = el.querySelector("#iaTr"); out.innerHTML = '<p class="small muted">Consultando…</p>';
      try { const r = await api("/wa/test", { method: "POST", body: { q } }); out.innerHTML = `<div class="msg me" style="max-width:100%;margin-top:12px;white-space:pre-wrap">${esc(r.answer)}</div>${r.sources.length ? `<p class="small muted">Trechos usados: ${r.sources.map(s => esc(s.title + (s.ref ? " · " + s.ref : ""))).join("; ")}</p>` : ""}`; } catch (x) { out.innerHTML = `<div class="warnbox">${esc(x.message)}</div>`; } };
  },
};
const soonView = (title, eyebrow, text, feats) => async () => {
  $("#view").innerHTML = `<div class="hd"><div><div class="eyebrow">${eyebrow} · em construção</div><h2>${title}</h2><p>${text}</p></div></div>
    <div class="grid g3">${feats.map(([t, d]) => `<div class="card soon-c"><b>${t}</b><p class="small muted">${d}</p></div>`).join("")}</div>
    <div class="card" style="margin-top:16px"><p class="small" style="margin:0">Esta tela entra na Etapa 2, junto com a assistente no WhatsApp. Para ligar: chave do Groq, número novo com WhatsApp (QR Code) e a pessoa da franqueadora que recebe as dúvidas sem resposta.</p></div>`;
};
views.kb = async () => {
  const k = await api("/kb"); const st = k.stats;
  const SRC = { universidade: ["Universidade", "mid"], upload: ["Só para a IA", "info"], faq: ["FAQ da Rede", "ok"], nota: ["Escrito no painel", "info"] };
  const STT = { pronto: ["Lido", "ok"], pendente: ["Na fila", "n"], lendo: ["Lendo…", "info"], transcrever: ["Vídeo na fila para transcrever", "warn"], transcrevendo: ["Transcrevendo o vídeo…", "info"], erro: ["Erro", "bad"] };
  const kb = n => n > 1e6 ? (n / 1e6).toFixed(1) + " M" : n > 1e3 ? Math.round(n / 1e3) + " mil" : String(n);
  $("#view").innerHTML = `<div class="hd"><div><div class="eyebrow">Base da Assistente IA</div><h2>Central de Conhecimento</h2><p>Tudo que a assistente do WhatsApp sabe. Os materiais da Universidade entram sozinhos, sem duplicar arquivo: aqui fica só o texto. Documentos que o franqueado não deve ver (leis, POPs, modelos) sobem como "Só para a IA".</p></div>
    <div class="act"><button class="btn" id="kbSync">${IC.down} Atualizar da Universidade</button><button class="btn" id="kbNote">${IC.text} Escrever informação</button><label class="btn p">${IC.upl} Enviar documento só para a IA<input type="file" id="kbUp" multiple accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.txt,.md,.csv,.vtt,.srt" style="display:none"></label></div></div>
    <div class="grid g4">${tile(I.kb, "Materiais na base", st.total, `${st.ai} usados pela IA`, "t-navy")}${tile(IC.check, "Lidos", st.pronto, `${kb(st.chunks)} trechos · ${kb(st.chars)} caracteres`, "t-green")}
      ${tile(IC.video, "Vídeos para transcrever", st.transcrever, st.transcrever ? "transcrevendo sozinho, um por vez" : "todos transcritos", "t-amber")}${tile(IC.alert, "Com erro", st.erro, st.lendo ? `${st.lendo} na fila de leitura` : "nada na fila", "t-blue")}</div>
    <div class="card" style="margin-top:16px"><h3>Teste: o que a IA encontra <span class="sub">digite uma dúvida como o franqueado escreveria</span></h3>
      <form id="kbQ" class="row"><input class="in" name="q" placeholder="Ex.: qual o prazo de garantia para barata?" style="flex:1;min-width:220px"><button class="btn p">Buscar</button></form><div id="kbRes"></div></div>
    <div class="card" style="margin-top:16px;padding:6px 8px"><div class="tw"><table class="fit"><colgroup><col style="width:40%"><col style="width:14%"><col style="width:17%"><col style="width:10%"><col style="width:10%"><col style="width:9%"></colgroup>
      <tr><th>Material</th><th>Origem</th><th>Situação</th><th>Trechos</th><th>A IA usa</th><th></th></tr>
      ${k.docs.length ? k.docs.map(d => `<tr data-d="${d.id}"><td><b class="ell" title="${esc(d.title)}">${esc(d.title)}</b><span class="small muted ell">${esc(d.category || "")}${d.filename ? " · " + esc(d.filename) : d.source === "universidade" ? " · aula em texto" : ""}</span></td>
        <td><span class="pill ${SRC[d.source][1]}">${SRC[d.source][0]}</span></td><td><span class="pill ${STT[d.status]?.[1] || "n"}" title="${esc(d.error || "")}">${STT[d.status]?.[0] || d.status}</span>${d.error ? `<span class="small tbad ell" title="${esc(d.error)}">${esc(d.error)}</span>` : ""}</td>
        <td class="num">${d.chunks || "—"}</td><td><label class="sw2"><input type="checkbox" data-ai ${d.use_ai ? "checked" : ""}><span></span></label></td>
        <td class="nw" style="text-align:right">${d.chunks ? `<button class="btn s" data-see title="Ver o texto lido">${IC.eye}</button>` : ""}${d.status === "erro" ? `<button class="btn s" data-re title="Ler de novo">${IC.down}</button>` : ""}${d.source === "nota" ? `<button class="btn s" data-note title="Editar">${IC.text}</button>` : ""}${d.source !== "universidade" ? `<button class="btn s" data-del title="Remover">${IC.x}</button>` : ""}</td></tr>`).join("")
        : `<tr><td colspan="6"><div class="empty">Nenhum material ainda. Clique em "Atualizar da Universidade" ou envie um documento.</div></td></tr>`}</table></div></div>
    <p class="small muted" style="margin-top:10px">PDF escaneado como foto não tem texto para ler: salve de novo como PDF com texto. Vídeos ficam guardados uma vez só, na Universidade; a transcrição (só texto) entra junto com a Assistente.</p>`;
  $("#kbSync").onclick = async () => { const r = await api("/kb/sync", { method: "POST" }); toast(`${r.total} aulas conferidas · ${r.added} novas`); setTimeout(loadView, 1500); };
  const noteModal = (d) => modal(d ? "Editar informação" : "Escrever informação para a IA", `<p class="small muted" style="margin:-4px 0 10px">Escreva do jeito que você explicaria para um franqueado. A assistente passa a usar isso nas respostas. Os franqueados não veem este texto.</p>
    <div class="fg"><div><label class="f">Título</label><input class="in" name="title" required placeholder="Ex.: Horário e contatos da franqueadora" value="${esc(d?.title || "")}"></div>
    <div><label class="f">Informação</label><textarea class="in" name="text" rows="10" required placeholder="Ex.: A franqueadora atende de segunda a sexta, das 8h30 às 17h30. Pedidos de material: falar com a Lourdes...">${esc(d?.note || "")}</textarea></div></div>`,
    async o => { await api("/kb/note", { method: "POST", body: { id: d?.id, title: o.title, text: o.text } }); toast(d ? "Informação atualizada" : "Pronto: a assistente já sabe disso"); loadView(); }, "Salvar");
  $("#kbNote").onclick = () => noteModal(null);
  $("#kbUp").onchange = async e => { for (const f of e.target.files) { toast(`Enviando ${f.name}…`); const r = await fetch(`/api/kb/upload?filename=${encodeURIComponent(f.name)}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" }, body: f }); if (!r.ok) { const j = await r.json().catch(() => ({})); toast(`${f.name}: ${j.error || "falha"}`); } } toast("Enviado. Lendo o texto…"); setTimeout(loadView, 2000); };
  $("#kbQ").onsubmit = async e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return; const res = await api(`/kb/search?q=${encodeURIComponent(q)}`);
    $("#kbRes").innerHTML = res.length ? `<div class="kbr">${res.map((x, i) => `<div class="kbi"><div class="small"><b>${i + 1}. ${esc(x.title)}</b>${x.ref ? ` · ${esc(x.ref)}` : ""} <span class="pill ${x.source === "upload" ? "info" : "mid"}">${x.source === "upload" ? "Só para a IA" : "Universidade"}</span></div><div class="kbs">${esc(x.snip).replace(/\[\[/g, "<mark>").replace(/\]\]/g, "</mark>")}</div></div>`).join("")}</div><p class="small muted">A assistente vai montar a resposta com esses trechos e citar a fonte.</p>`
      : `<div class="warnbox" style="margin-top:10px">${IC.alert} Nada encontrado. Essa dúvida iria para a fila da franqueadora: vale incluir um material sobre o assunto.</div>`; };
  $("#view").querySelectorAll("tr[data-d]").forEach(tr => { const id = tr.dataset.d;
    tr.querySelector("[data-note]")?.addEventListener("click", () => noteModal(k.docs.find(x => x.id === +id)));
    tr.querySelector("[data-ai]")?.addEventListener("change", async e => { await api(`/kb/${id}`, { method: "PATCH", body: { use_ai: e.target.checked } }); toast(e.target.checked ? "A IA passa a usar este material" : "A IA deixa de usar este material"); });
    tr.querySelector("[data-re]")?.addEventListener("click", async () => { await api(`/kb/${id}`, { method: "PATCH", body: { reprocess: true } }); toast("Lendo de novo…"); setTimeout(loadView, 1500); });
    tr.querySelector("[data-del]")?.addEventListener("click", async () => { if (!confirm("Remover este documento da Central? A IA deixa de usá-lo.")) return; await api(`/kb/${id}`, { method: "DELETE" }); toast("Removido"); loadView(); });
    tr.querySelector("[data-see]")?.addEventListener("click", async () => { const d = k.docs.find(x => x.id === +id); const ch = await api(`/kb/${id}/chunks`);
      openModal(esc(d.title), `<p class="small muted">${ch.length} trechos lidos. É isso que a assistente consegue consultar.</p><div class="kbr" style="max-height:60vh;overflow:auto">${ch.map(c => `<div class="kbi"><div class="small muted">${c.ord + 1}${c.ref ? " · " + esc(c.ref) : ""}</div><div class="kbs" style="white-space:pre-wrap">${esc(c.text)}</div></div>`).join("")}</div>`); }); });
  if (st.lendo) setTimeout(() => { if (state.view === "kb") loadView(); }, 4000);
};
const IA_TABS = [["ins", "📊 Painel"], ["cfg", "Configuração"], ["groups", "Grupos"], ["queue", "Fila de dúvidas"], ["learn", "🧠 Aprendizados"], ["conv", "Conversas"], ["stats", "Indicadores"], ["cost", "Custos da IA"], ["test", "Testar"]];
async function iaHead() {
  const [st, s] = await Promise.all([api("/wa/status").catch(() => ({ state: "erro" })), api("/wa/stats").catch(() => ({}))]);
  const on = st.state === "open"; const tab = state.iaTab || "ins";
  const label = on ? "Conectado" : !st.configured ? "Falta configurar" : st.state === "none" ? "Não conectado" : st.state === "connecting" ? "Aguardando QR Code" : st.state.startsWith("error") ? "Sem resposta" : "Desconectado";
  return { st, s, html: `<div class="hd"><div><div class="eyebrow">WhatsApp dos franqueados</div><h2>Assistente IA</h2><p>Responde as dúvidas dos franqueados com base na Central de Conhecimento. Quando não souber, ou o assunto exigir uma pessoa, avisa os responsáveis.</p></div>
    <div class="act">${st.configured ? (on ? `<button class="btn" id="waOff">Desconectar</button>` : `<button class="btn p" id="waOn">${IC.wa} Conectar WhatsApp</button>`) : ""}</div></div>
    <div class="grid g4">${tile(IC.wa, "WhatsApp da assistente", label, !st.configured ? "rode o comando de instalação na VPS" : !st.groq && !st.claude ? "falta a chave da IA" : on ? "respondendo os franqueados" : "clique em Conectar e leia o QR Code", on ? "t-green" : "t-amber")}
      ${tile(IC.alert, "Fila de dúvidas", s.open_queue ?? "—", s.late_queue ? `<b class="tbad">${s.late_queue} fora do prazo</b>` : "prazo: 4 horas úteis", "t-blue")}
      ${tile(IC.check, "Resolvidas pela IA", s.resolved_pct != null ? s.resolved_pct + "%" : "—", `${s.total || 0} conversas em 30 dias`, "t-green")}
      ${tile(IC.star, "Avaliação \"Sim\"", s.rating_yes_pct != null ? s.rating_yes_pct + "%" : "—", `${s.rated || 0} avaliações`, "t-navy")}</div>
    <div class="tabs" style="margin-top:18px">${IA_TABS.map(([k, n]) => `<button class="tab ${k === tab ? "on" : ""}" data-iat="${k}">${n}</button>`).join("")}</div><div id="iaBody"></div>` };
}
function bindIaHead(st) {
  $("#view").querySelectorAll("[data-iat]").forEach(b => b.onclick = () => { state.iaTab = b.dataset.iat; loadView(); });
  $("#waOff") && ($("#waOff").onclick = async () => { if (!confirm("Desconectar o WhatsApp da assistente? Ela para de responder até ler o QR Code de novo.")) return; await api("/wa/logout", { method: "POST" }); loadView(); });
  $("#waOn") && ($("#waOn").onclick = async () => {
    const bg = openModal("Conectar o WhatsApp da assistente", `<ol class="small" style="margin:0 0 12px 18px;line-height:1.7"><li>No celular do chip, abra o <b>WhatsApp Business</b>.</li><li>Toque nos três pontinhos > <b>Aparelhos conectados</b> > <b>Conectar aparelho</b>.</li><li>Aponte a câmera para o QR Code abaixo.</li></ol><div id="qrBox" class="qrbox">Gerando QR Code…</div>`);
    let alive = true; bg.querySelector("[data-x]").addEventListener("click", () => { alive = false; loadView(); });
    const tick = async () => { if (!alive || !document.body.contains(bg)) return;
      try { const r = await api("/wa/connect", { method: "POST" }); const box = bg.querySelector("#qrBox");
        if (r.state === "open") { box.innerHTML = `<div class="okmsg">${IC.check} WhatsApp conectado. A assistente já está respondendo.</div>`; alive = false; setTimeout(() => { bg.remove(); loadView(); }, 1800); return; }
        box.innerHTML = r.qr ? `<img src="${r.qr}" alt="QR Code do WhatsApp"><div class="small muted">O código muda a cada 30 segundos. Mantenha esta janela aberta.</div>` : "Aguardando o QR Code…"; } catch (e) { bg.querySelector("#qrBox").textContent = e.message; }
      setTimeout(tick, 15000); };
    tick();
  });
}
views.ia = async () => {
  const head = await iaHead(); const tab = state.iaTab || "ins";
  if (tab !== "cfg") { $("#view").innerHTML = head.html; bindIaHead(head.st); return IA_VIEWS[tab]($("#iaBody"), head); }
  const g = await api("/ia"); const T = g.topics;
  $("#view").innerHTML = head.html; bindIaHead(head.st);
  $("#iaBody").innerHTML = `<div class="grid g3" style="display:none">
      ${tile(IC.wa, "WhatsApp da assistente", g.whatsapp.connected ? "Conectado" : "Não conectado", g.whatsapp.connected ? esc(g.whatsapp.number) : "Aguardando o chip para ler o QR Code", g.whatsapp.connected ? "t-green" : "t-amber")}
      ${tile(I.units, "Números liberados", g.allowed.length, "contatos das unidades com \"Usa a Assistente IA\"", "t-navy")}
      ${tile(IC.alert, "Recebem as dúvidas", g.contacts.filter(c => c.active).length, "prazo de resposta: 4 horas úteis", "t-blue")}</div>
    <div class="card" style="margin-top:16px"><h3>Quem recebe as dúvidas sem resposta <span class="sub">${g.can_edit ? `<button class="btn p s" id="iaAdd">${IC.plus} Adicionar pessoa</button>` : ""}</span></h3>
      <p class="small muted" style="margin:-4px 0 10px">Cada pessoa recebe só os assuntos marcados. A dúvida chega no WhatsApp dela e entra na fila do painel: quem responder primeiro assume.</p>
      ${g.contacts.length ? `<div class="tw"><table class="fit"><colgroup><col style="width:24%"><col style="width:18%"><col style="width:38%"><col style="width:10%"><col style="width:10%"></colgroup><tr><th>Pessoa</th><th>WhatsApp</th><th>Assuntos</th><th>Ativo</th><th></th></tr>
        ${g.contacts.map(c => `<tr data-c="${c.id}"><td><b class="ell">${esc(c.name)}</b><span class="small muted ell">${esc(c.email || "")}</span></td><td>${esc(c.whatsapp)}</td><td><div class="tags">${c.topics.map(t => `<span class="pill ${t === "todos" ? "ok" : t === "emergencia" ? "bad" : "mid"}">${esc(T[t] || t)}</span>`).join("")}</div></td>
          <td>${g.can_edit ? `<label class="sw2"><input type="checkbox" data-act ${c.active ? "checked" : ""}><span></span></label>` : c.active ? "sim" : "não"}</td><td class="nw" style="text-align:right">${g.can_edit ? `<button class="btn s" data-ed title="Editar">${IC.text}</button><button class="btn s" data-del title="Remover">${IC.x}</button>` : ""}</td></tr>`).join("")}</table></div>`
        : `<div class="empty">${IC.alert}<p>Ninguém cadastrado ainda. Sem responsáveis, as dúvidas sem resposta ficam só na fila do painel.</p></div>`}</div>
    <div class="card" style="margin-top:16px"><h3>Quem pode falar com a assistente <span class="sub"><button class="btn s" data-go="units">Editar nos cadastros das unidades</button></span></h3>
      <p class="small muted" style="margin:-4px 0 10px">Só estes números recebem resposta. Para liberar ou bloquear alguém, abra a unidade e marque ou desmarque "Usa a Assistente IA" no contato.</p>
      ${g.allowed.length ? `<div class="tw"><table class="fit"><colgroup><col style="width:34%"><col style="width:26%"><col style="width:20%"><col style="width:20%"></colgroup><tr><th>Unidade</th><th>Pessoa</th><th>Cargo</th><th>WhatsApp</th></tr>
        ${g.allowed.map(a => `<tr><td><span class="ell">${esc(a.unit_name)}</span></td><td><b class="ell">${esc(a.name || "—")}</b></td><td><span class="ell">${esc(a.role || "")}</span></td><td>${esc(a.whatsapp)}</td></tr>`).join("")}</table></div>`
        : `<div class="empty">${I.units}<p>Nenhum contato liberado ainda. Cadastre os contatos das unidades com WhatsApp e marque "Usa a Assistente IA".</p></div>`}</div>`;
  const form = (c = { topics: ["todos"], active: 1 }) => `<div class="fg"><div class="grid g2"><div><label class="f">Nome</label><input class="in" name="name" value="${esc(c.name || "")}" required></div><div><label class="f">WhatsApp</label><input class="in" name="whatsapp" data-phone inputmode="tel" maxlength="15" value="${esc(maskPhone(c.whatsapp || ""))}" placeholder="(19) 99999-9999" required></div></div>
    <div><label class="f">E-mail (opcional)</label><input class="in" type="email" name="email" value="${esc(c.email || "")}"></div>
    <div><label class="f">Assuntos que recebe</label><div class="tpick">${Object.entries(T).map(([k, n]) => `<label class="ck"><input type="checkbox" name="t" value="${k}" ${c.topics.includes(k) ? "checked" : ""}> ${n}</label>`).join("")}</div></div></div>`;
  const save = (c) => async (o, f) => { const topics = [...f.querySelectorAll("[name=t]:checked")].map(x => x.value); const b = { name: o.name, whatsapp: o.whatsapp, email: o.email, topics };
    if (c) await api(`/ia/contacts/${c.id}`, { method: "PUT", body: b }); else await api("/ia/contacts", { method: "POST", body: b }); toast(c ? "Atualizado" : "Pessoa cadastrada"); loadView(); };
  $("#iaAdd") && ($("#iaAdd").onclick = () => modal("Quem recebe as dúvidas", form(), save(null), "Cadastrar"));
  $("#view").querySelectorAll("tr[data-c]").forEach(tr => { const c = g.contacts.find(x => x.id === +tr.dataset.c);
    tr.querySelector("[data-ed]")?.addEventListener("click", () => modal("Editar responsável", form(c), save(c)));
    tr.querySelector("[data-act]")?.addEventListener("change", async e => { await api(`/ia/contacts/${c.id}`, { method: "PUT", body: { active: e.target.checked } }); toast(e.target.checked ? `${c.name} volta a receber` : `${c.name} pausado`); });
    tr.querySelector("[data-del]")?.addEventListener("click", async () => { if (!confirm(`Remover ${c.name}?`)) return; await api(`/ia/contacts/${c.id}`, { method: "DELETE" }); loadView(); }); });
  $("#view").querySelector("[data-go=units]").onclick = () => go("units");
};
