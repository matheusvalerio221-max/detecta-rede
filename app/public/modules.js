/* Detecta Rede — fase 2: Checklist e Universidade (carrega após app.js) */

/* ---------- utilitários ---------- */
function uploadFile(file, kind, ref, max = 10 * 1024 * 1024, onProgress) {
  if (file.size > max) { toast(`${file.name}: maior que ${max >= 1073741824 ? (max / 1073741824).toFixed(0) + " GB" : Math.round(max / 1048576) + " MB"}`); return Promise.resolve(null); }
  const q = `?kind=${kind}${ref ? `&ref=${ref}` : ""}&filename=${encodeURIComponent(file.name)}`;
  return new Promise(resolve => {
    const x = new XMLHttpRequest(); x.open("POST", `/api/files${q}`); x.withCredentials = true; x.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    x.upload.onprogress = e => { if (onProgress && e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100), e.loaded, e.total); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} if (x.status >= 200 && x.status < 300) resolve(j); else { toast(`${file.name}: ${j.error || "falha no envio"}`); resolve(null); } };
    x.onerror = () => { toast(`${file.name}: falha de rede no envio`); resolve(null); };
    x.send(file);
  });
}
const fileLink = f => f.mime.startsWith("image/")
  ? `<a href="/api/files/${f.id}" target="_blank" title="${esc(f.filename)}"><img src="/api/files/${f.id}" alt="" style="height:64px;max-width:110px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"></a>`
  : `<a class="btn s" href="/api/files/${f.id}" target="_blank">${IC.file} ${esc(f.filename)}</a>`;
const pctPill = p => p == null ? '<span class="pill n">—</span>' : `<span class="pill ${p >= 90 ? "ok" : p >= 70 ? "warn" : "bad"}">${p}%</span>`;
const fmtDate = s => s ? P(s).toLocaleDateString("pt-BR") : "—";
const openModal = (title, body, acts = "") => { const bg = document.createElement("div"); bg.className = "modal-bg"; bg.innerHTML = `<div class="modal" style="max-width:860px"><h3>${title}</h3>${body}<div class="acts"><button type="button" class="btn" data-x>Fechar</button>${acts}</div></div>`; document.body.appendChild(bg); bg.querySelector("[data-x]").onclick = () => bg.remove(); bg.addEventListener("click", e => { if (e.target === bg) bg.remove(); }); return bg; };

/* =====================================================================
   CHECKLIST
   ===================================================================== */
views.chk = async () => {
  const sub = state.chkTab || "runs";
  const [tpls, runs, sum, units] = await Promise.all([api(`/checklists/templates${isNet() ? "?all=1" : ""}`), api("/checklists/runs"), api("/checklists/summary"), isNet() ? api("/units") : Promise.resolve([])]);
  const tabs = [["runs", "Aplicações"], ["summary", "Evolução"], ...(isNet() ? [["tpl", "Modelos"]] : [])];
  $("#view").innerHTML = hd("Checklist", isNet() ? "Padrão da rede verificado item a item: visitas de campo, autoavaliações e planos de ação." : "Autoavaliações da sua unidade e visitas da franqueadora.",
    `${can("checklist", 1) ? '<button class="btn p" id="newRun">+ Aplicar checklist</button>' : ""}${isNet() && can("checklist", 1) ? '<button class="btn" id="newTpl">+ Novo modelo</button>' : ""}`) +
    `<div class="tabs">${tabs.map(([k, n]) => `<button class="tab ${k === sub ? "on" : ""}" data-tab="${k}">${n}</button>`).join("")}</div><div id="chkBody"></div>`;
  $("#view").querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { state.chkTab = b.dataset.tab; loadView(); });
  const body = $("#chkBody");

  if (sub === "runs") body.innerHTML = runs.length ? `<div class="card"><div class="tw"><table><tr><th>Checklist</th>${isNet() ? "<th>Unidade</th>" : ""}<th>Aplicado por</th><th>Data</th><th>Nota</th><th>Não conformes</th><th>Status</th></tr>
      ${runs.map(r => `<tr class="rowc" data-run="${r.id}"><td><b>${esc(r.template_name)}</b></td>${isNet() ? `<td>${esc(r.unit_name)}</td>` : ""}<td class="small">${esc(r.user_name || "")}</td><td class="small num">${dt(r.finished_at || r.started_at)}</td><td>${r.status === "concluido" ? pctPill(r.pct) : "—"}</td><td class="num">${r.status === "concluido" ? r.nonconform : "—"}</td><td>${r.status === "rascunho" ? '<span class="pill warn">em andamento</span>' : '<span class="pill ok">concluído</span>'}</td></tr>`).join("")}</table></div></div>`
    : `<div class="card"><div class="empty">Nenhum checklist aplicado ainda.${can("checklist", 1) ? " Use “Aplicar checklist”." : ""}</div></div>`;

  if (sub === "summary") body.innerHTML = `<div class="grid" style="grid-template-columns:1fr 1fr"><div class="card"><h3>Média por unidade</h3>${sum.byUnit.length ? `<div class="tw"><table><tr><th>Unidade</th><th>Aplicações</th><th>Média</th><th>Última</th></tr>${sum.byUnit.map(u => `<tr><td>${esc(u.unit_name)}</td><td class="num">${u.runs}</td><td>${pctPill(u.avg_pct)}</td><td>${pctPill(u.last_pct)} <span class="small muted">${fmtDate(u.last_at)}</span></td></tr>`).join("")}</table></div>` : '<div class="empty">Sem dados.</div>'}</div>
    <div class="card"><h3>Últimas aplicações</h3>${sum.recent.length ? `<div class="tw"><table><tr><th>Checklist</th><th>Unidade</th><th>Nota</th><th>Data</th></tr>${sum.recent.map(r => `<tr class="rowc" data-run="${r.id}"><td>${esc(r.template_name)}</td><td class="small">${esc(r.unit_name)}</td><td>${pctPill(r.pct)}</td><td class="small num">${fmtDate(r.finished_at)}</td></tr>`).join("")}</table></div>` : '<div class="empty">Sem dados.</div>'}</div></div>`;

  if (sub === "tpl") body.innerHTML = `<div class="card"><div class="tw"><table><tr><th>Modelo</th><th>Aplicado por</th><th>Itens</th><th>Aplicações</th><th>Plano de ação</th><th>Status</th></tr>
      ${tpls.map(t => `<tr class="rowc" data-tpl="${t.id}"><td><b>${esc(t.name)}</b><br><span class="small muted">${esc(t.description || "")}</span></td><td class="small">${{ ambos: "Franqueadora e franqueado", consultor: "Franqueadora", franqueado: "Franqueado (autoavaliação)" }[t.audience]}</td><td class="num">${t.items}</td><td class="num">${t.runs}</td><td class="small">${t.create_tasks ? "gera tarefas" : "não"}</td><td>${t.active ? '<span class="pill ok">ativo</span>' : '<span class="pill n">inativo</span>'}</td></tr>`).join("") || '<tr><td colspan="6"><div class="empty">Nenhum modelo. Crie o primeiro em “Novo modelo”.</div></td></tr>'}</table></div></div>`;

  body.querySelectorAll("[data-run]").forEach(tr => tr.onclick = () => runModal(+tr.dataset.run));
  body.querySelectorAll("[data-tpl]").forEach(tr => tr.onclick = async () => tplModal(await api(`/checklists/templates/${tr.dataset.tpl}?all=1`)));
  $("#newTpl") && ($("#newTpl").onclick = () => tplModal(null));
  $("#newRun") && ($("#newRun").onclick = () => {
    const avail = tpls.filter(t => t.active && (isNet() || t.audience !== "consultor")); if (!avail.length) return toast("Nenhum modelo disponível.");
    modal("Aplicar checklist", `<div class="fg"><div><label class="f">Modelo</label><select class="in" name="template_id">${opt(avail, avail[0].id)}</select></div>
      ${isNet() ? `<div><label class="f">Unidade</label><select class="in" name="unit_id">${opt(units.filter(u => !u.is_hq), "")}</select></div>` : `<p class="small muted">Unidade: <b>${esc(state.me.unit_name)}</b></p>`}</div>`,
      async o => { const r = await api("/checklists/runs", { method: "POST", body: o }); toast("Checklist iniciado"); state.chkTab = "runs"; await loadView(); runModal(r.id); }, "Iniciar");
  });
};

/* --- editor de modelo --- */
function tplModal(t) {
  const items = t ? t.items.filter(i => i.active).map(i => ({ ...i })) : [{ text: "", kind: "yesno", weight: 1, required: true, allow_photo: true }];
  const KIND = { yesno: "Sim / Não", score: "Nota 0-10", text: "Texto livre" };
  const row = (it, i) => `<div class="tpl-it" data-i="${i}"><div class="tpl-n">${i + 1}</div><div class="tpl-b">
    <label class="f">O que verificar</label><textarea class="in" name="text" rows="2" placeholder="Ex.: Os produtos estão armazenados em local trancado e identificado?" required>${esc(it.text || "")}</textarea>
    <div class="tpl-row"><div class="tpl-sec"><label class="f">Seção (opcional)</label><input class="in" name="section" value="${esc(it.section || "")}" placeholder="Ex.: Almoxarifado"></div>
      <div><label class="f">Tipo de resposta</label><select class="in" name="kind">${Object.entries(KIND).map(([k, n]) => `<option value="${k}" ${it.kind === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div class="tpl-w"><label class="f">Peso</label><input class="in num" name="weight" type="number" min="0" step="0.5" value="${it.weight ?? 1}"></div>
      <label class="ck tpl-ck"><input type="checkbox" name="required" ${it.required !== false && it.required !== 0 ? "checked" : ""}> Obrigatório</label>
      <label class="ck tpl-ck"><input type="checkbox" name="allow_photo" ${it.allow_photo !== false && it.allow_photo !== 0 ? "checked" : ""}> Permite foto</label>
      <div class="tpl-act"><button type="button" class="btn s" data-up title="Subir" aria-label="Subir">${IC.up}</button><button type="button" class="btn s" data-dn title="Descer" aria-label="Descer">${IC.down}</button><button type="button" class="btn s" data-del title="Remover item" aria-label="Remover">${IC.x}</button></div></div></div></div>`;
  const bg = modal(t ? "Editar modelo de checklist" : "Novo modelo de checklist", `<div class="fg"><div class="grid g2"><div><label class="f">Nome</label><input class="in" name="name" value="${esc(t?.name || "")}" required></div><div><label class="f">Quem aplica</label><select class="in" name="audience"><option value="ambos" ${t?.audience === "ambos" ? "selected" : ""}>Franqueadora e franqueado</option><option value="consultor" ${t?.audience === "consultor" ? "selected" : ""}>Somente franqueadora (visita)</option><option value="franqueado" ${t?.audience === "franqueado" ? "selected" : ""}>Somente franqueado (autoavaliação)</option></select></div></div>
    <div><label class="f">Descrição / orientações</label><textarea class="in" name="description" rows="2">${esc(t?.description || "")}</textarea></div>
    <div class="row"><label class="small"><input type="checkbox" name="create_tasks" ${!t || t.create_tasks ? "checked" : ""}> Itens não conformes geram tarefas (plano de ação) para a unidade</label>${t ? `<label class="small"><input type="checkbox" name="active" ${t.active ? "checked" : ""}> Modelo ativo</label>` : ""}</div>
    <div><label class="f" style="margin-bottom:6px">Itens do checklist</label><div id="tplItems">${items.map(row).join("")}</div></div>
    <div><button type="button" class="btn" id="addItem">+ Adicionar item</button> <span class="small muted" style="display:block;margin-top:8px">Nota: Sim = peso cheio, Não = 0; Nota 0-10 proporcional ao peso (abaixo de 7 = não conforme); Texto não pontua.</span></div></div>`,
    async (o, f) => {
      const its = [...f.querySelectorAll("#tplItems [data-i]")].map(tr => { const g = n => tr.querySelector(`[name=${n}]`); return { id: items[+tr.dataset.i]?.id, section: g("section").value, text: g("text").value, kind: g("kind").value, weight: +g("weight").value, required: g("required").checked, allow_photo: g("allow_photo").checked }; });
      const bodyReq = { name: o.name, audience: o.audience, description: o.description, create_tasks: !!o.create_tasks, active: t ? !!o.active : true, items: its };
      await api(t ? `/checklists/templates/${t.id}` : "/checklists/templates", { method: t ? "PUT" : "POST", body: bodyReq }); toast(t ? "Modelo atualizado" : "Modelo criado"); state.chkTab = "tpl"; loadView();
    });
  const tbl = bg.querySelector("#tplItems"); bg.querySelector(".modal").classList.add("wide");
  const renum = () => tbl.querySelectorAll(".tpl-n").forEach((n, k) => n.textContent = k + 1);
  bg.querySelector("#addItem").onclick = () => { items.push({ text: "", kind: "yesno", weight: 1, required: true, allow_photo: true }); tbl.insertAdjacentHTML("beforeend", row(items[items.length - 1], items.length - 1)); renum(); const last = tbl.lastElementChild; last.scrollIntoView({ block: "nearest" }); last.querySelector("[name=text]").focus(); };
  tbl.addEventListener("click", e => {
    const tr = e.target.closest("[data-i]"); if (!tr) return;
    if (e.target.closest("[data-del]")) { if (tbl.querySelectorAll("[data-i]").length > 1) tr.remove(); }
    else if (e.target.closest("[data-up]") && tr.previousElementSibling?.dataset.i) tr.parentNode.insertBefore(tr, tr.previousElementSibling);
    else if (e.target.closest("[data-dn]") && tr.nextElementSibling) tr.parentNode.insertBefore(tr.nextElementSibling, tr);
    renum();
  });
}

/* --- aplicação (responder / visualizar) --- */
async function runModal(id) {
  const r = await api(`/checklists/runs/${id}`); const edit = r.status === "rascunho" && can("checklist", 1);
  let section = null;
  const itemHtml = it => { const sec = it.section !== section ? (section = it.section, it.section ? `<div class="sec">${esc(it.section)}</div>` : "") : "";
    const ctrl = it.kind === "yesno" ? ["sim", "nao", "na"].map(v => `<label class="opt ${it.value === v ? "on" : ""}"><input type="radio" name="v${it.id}" value="${v}" ${it.value === v ? "checked" : ""} ${edit ? "" : "disabled"}> ${{ sim: "Sim", nao: "Não", na: "N/A" }[v]}</label>`).join("")
      : it.kind === "score" ? `<input class="in num" type="number" name="v${it.id}" min="0" max="10" step="1" value="${it.value ?? ""}" style="width:80px" ${edit ? "" : "disabled"}> <span class="small muted">0 a 10</span>`
      : `<input class="in" name="v${it.id}" value="${esc(it.value || "")}" placeholder="Resposta" ${edit ? "" : "disabled"}>`;
    return `${sec}<div class="ci ${it.conform === 0 ? "nc" : ""}" data-item="${it.id}" data-ans="${it.answer_id}"><div class="q"><b>${esc(it.text)}</b>${it.required ? ' <span class="small muted">*</span>' : ""}${it.conform === 0 ? ' <span class="pill bad">não conforme</span>' : ""}</div>
      <div class="row" style="gap:8px">${ctrl}</div>
      <div class="row" style="gap:8px;margin-top:6px"><input class="in" name="n${it.id}" value="${esc(it.note || "")}" placeholder="Observação" style="flex:1;min-width:160px" ${edit ? "" : "disabled"}>${it.allow_photo && edit ? `<label class="btn s">${IC.cam} Foto<input type="file" accept="image/*,.pdf" multiple data-photo style="display:none"></label>` : ""}</div>
      ${it.files.length ? `<div class="row" style="gap:6px;margin-top:6px">${it.files.map(fileLink).join("")}</div>` : ""}</div>`; };
  const bg = openModal(`${esc(r.template_name)} <span class="sub">${esc(r.unit_name)} · ${esc(r.user_name || "")} · ${dt(r.started_at)}</span>`,
    `${r.template_description ? `<p class="small muted">${esc(r.template_description)}</p>` : ""}
     <div class="row" style="margin-bottom:10px"><span class="pill ${r.status === "rascunho" ? "warn" : "ok"}">${r.status === "rascunho" ? "em andamento" : "concluído"}</span>${r.pct != null ? `Nota: ${pctPill(r.pct)}` : ""}<span class="small muted">${r.items.filter(i => i.conform === 0).length} não conforme(s)</span></div>
     <div class="clist">${r.items.map(itemHtml).join("")}</div>
     <div style="margin-top:10px"><label class="f">Observações gerais</label><textarea class="in" name="notes" rows="2" ${edit ? "" : "disabled"}>${esc(r.notes || "")}</textarea></div>
     ${r.tasks.length ? `<div style="margin-top:10px"><b class="small">Plano de ação gerado</b><ul class="small" style="margin:4px 0 0 18px">${r.tasks.map(t => `<li>${esc(t.title)} — ${pill(t.status)} <span class="muted">até ${fmtDate(t.due_date)}</span></li>`).join("")}</ul></div>` : ""}`,
    edit ? `<button type="button" class="btn" id="runSave">Salvar rascunho</button><button type="button" class="btn p" id="runFinish">Concluir checklist</button>${r.user_id === state.me.id || isNet() ? '<button type="button" class="btn" id="runDel" style="color:var(--bad)">Descartar</button>' : ""}` : (isNet() && can("checklist", 3) ? '<button type="button" class="btn" id="runDel" style="color:var(--bad)">Excluir</button>' : ""));
  const collect = () => ({ notes: bg.querySelector("[name=notes]").value, answers: r.items.map(it => { const el = it.kind === "yesno" ? bg.querySelector(`[name=v${it.id}]:checked`) : bg.querySelector(`[name=v${it.id}]`); return { item_id: it.id, value: el ? el.value : null, note: bg.querySelector(`[name=n${it.id}]`).value }; }) });
  const save = async () => api(`/checklists/runs/${r.id}`, { method: "PUT", body: collect() });
  bg.querySelectorAll(".opt input").forEach(i => i.onchange = () => { i.closest(".row").querySelectorAll(".opt").forEach(o => o.classList.remove("on")); i.closest(".opt").classList.add("on"); });
  bg.querySelectorAll("[data-photo]").forEach(inp => inp.onchange = async () => { await save(); const ans = inp.closest(".ci").dataset.ans; for (const f of inp.files) await uploadFile(f, "answer", ans); toast("Foto anexada"); bg.remove(); runModal(r.id); });
  const sv = bg.querySelector("#runSave"); if (sv) sv.onclick = async () => { await save(); toast("Rascunho salvo"); bg.remove(); loadView(); };
  const fin = bg.querySelector("#runFinish"); if (fin) fin.onclick = async () => { await save(); const nc = (await api(`/checklists/runs/${r.id}`)).items.filter(i => i.conform === 0).length; if (!confirm(`Concluir o checklist?${nc && r.create_tasks ? ` ${nc} item(ns) não conforme(s) vão gerar tarefas de plano de ação para a unidade.` : ""}`)) return; const out = await api(`/checklists/runs/${r.id}/finish`, { method: "POST", body: {} }); toast(`Checklist concluído: ${out.pct ?? "—"}%${out.tasks_created ? ` · ${out.tasks_created} tarefa(s) criada(s)` : ""}`); bg.remove(); loadView(); };
  const del = bg.querySelector("#runDel"); if (del) del.onclick = async () => { if (!confirm("Excluir este checklist? Esta ação não pode ser desfeita.")) return; await api(`/checklists/runs/${r.id}`, { method: "DELETE" }); toast("Checklist excluído"); bg.remove(); loadView(); };
}

/* =====================================================================
   UNIVERSIDADE
   ===================================================================== */
const AUD = { all: "Toda a rede", units: "Unidades selecionadas", franqueado: "Todos os franqueados", tecnico: "Todos os técnicos", unidade: "Todas as unidades (franqueado + técnico)", franqueadora: "Equipe da franqueadora" };
const MAX_VIDEO = 2 * 1024 * 1024 * 1024; // 2 GB
const LK = { video: "Vídeo", text: "Texto", pdf: "PDF / imagem", link: "Link" };
views.uni = async () => {
  const sub = state.uniTab || "lib";
  const courses = await api(`/courses${isNet() && sub === "manage" ? "?all=1" : ""}`);
  const tabs = [["lib", "Biblioteca"], ["courses", "Cursos"], ...(isNet() && can("university", 2) ? [["manage", "Gerenciar"], ["report", "Relatório"]] : [])];
  const folders = [...new Set(courses.map(c => c.category || "Geral"))].sort((a, b) => a.localeCompare(b));
  $("#view").innerHTML = hd("Universidade Corporativa", isNet() ? "Treinamentos por pasta: vídeos, textos e arquivos, com prova e acompanhamento de conclusão." : "Seus treinamentos. Conclua as aulas e faça a prova quando houver.",
    `${isNet() && can("university", 1) && sub !== "lib" ? '<button class="btn p" id="newCourse">+ Novo curso</button>' : ""}`) +
    `<div class="tabs">${tabs.map(([k, n]) => `<button class="tab ${k === sub ? "on" : ""}" data-tab="${k}">${n}</button>`).join("")}</div><div id="uniBody"></div>`;
  $("#view").querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { state.uniTab = b.dataset.tab; loadView(); });
  const body = $("#uniBody");
  const card = c => `<div class="course ${c.completed ? "done" : ""}" data-course="${c.id}"><div class="row" style="justify-content:space-between;align-items:flex-start"><b>${esc(c.title)}</b><span>${c.mandatory ? '<span class="pill brand">obrigatório</span> ' : ""}${isNet() && c.audience === "units" ? `<span class="pill n" title="Unidades selecionadas">${(c.unit_ids || []).length} unid.</span>` : ""}</span></div>
    <p class="small muted" style="margin:4px 0 8px">${esc(c.description || "")}</p>
    <div class="row small" style="gap:10px"><span>${c.lessons} aula${c.lessons === 1 ? "" : "s"}</span>${c.questions ? `<span>prova${c.passed ? " (aprovado)" : ""}</span>` : ""}${!c.active ? '<span class="pill n">inativo</span>' : ""}<span style="margin-left:auto">${c.completed ? '<span class="pill ok">concluído</span>' : `${c.pct}%`}</span></div>
    <div class="bar" style="margin-top:6px"><i class="${c.completed ? "ok" : ""}" style="width:${c.pct}%"></i></div></div>`;
  if (sub === "lib") { await libView(body); }
  else if (sub === "courses" || sub === "manage") {
    body.innerHTML = courses.length ? folders.map(f => `<div class="folder"><h3>${IC.folder} ${esc(f)} <span class="sub">${courses.filter(c => (c.category || "Geral") === f).length} curso(s)</span></h3><div class="courses">${courses.filter(c => (c.category || "Geral") === f).map(card).join("")}</div></div>`).join("")
      : `<div class="card"><div class="empty">${isNet() ? "Nenhum curso ainda. Crie o primeiro em “Novo curso” — ele entra na pasta que você digitar (ex.: Treinamento Operacional, Comercial)." : "Nenhum treinamento disponível para o seu perfil ainda."}</div></div>`;
    body.querySelectorAll("[data-course]").forEach(el => el.onclick = () => sub === "manage" ? courseEditor(+el.dataset.course) : courseModal(+el.dataset.course));
  }
  if (sub === "report") {
    const rep = await api("/courses/report"); const byUser = {};
    for (const u of rep.users) byUser[u.id] = { ...u, folders: rep.folders.filter(f => f.user_id === u.id), rows: rep.rows.filter(r => r.user_id === u.id) };
    const list = Object.values(byUser).filter(u => u.rows.length);
    body.innerHTML = `<div class="card"><h3>Acompanhamento por usuário <span class="sub">${rep.rows.filter(r => r.completed).length}/${rep.rows.length} curso-usuário concluídos · clique no usuário para detalhar</span></h3><div class="tw"><table><tr><th>Usuário</th><th>Unidade</th><th>% por pasta</th><th>Obrig. pendentes</th><th>Onde parou</th><th>Último acesso</th></tr>
      ${list.map(u => `<tr class="rowc" data-u="${u.id}"><td><b>${esc(u.name)}</b></td><td class="small">${esc(u.unit_name || "Franqueadora")}</td>
        <td>${u.folders.map(f => `<div class="row small" style="gap:6px;margin:2px 0"><span style="min-width:150px">${IC.folder} ${esc(f.category)}</span><div class="bar" style="width:90px"><i class="${f.pct === 100 ? "ok" : ""}" style="width:${f.pct}%"></i></div><span class="num">${f.pct}%</span></div>`).join("")}</td>
        <td>${(() => { const n = u.rows.filter(r => r.mandatory && !r.completed).length; return n ? `<span class="pill bad">${n}</span>` : '<span class="pill ok">0</span>'; })()}</td>
        <td class="small">${u.last_where ? esc(u.last_where) : '<span class="muted">não iniciou</span>'}</td><td class="small num">${dt(u.last_at)}</td></tr>`).join("") || '<tr><td colspan="6"><div class="empty">Sem usuários/cursos.</div></td></tr>'}</table></div></div>`;
    body.querySelectorAll("[data-u]").forEach(tr => tr.onclick = () => { const u = byUser[+tr.dataset.u];
      openModal(`${esc(u.name)} <span class="sub">${esc(u.unit_name || "Franqueadora")}</span>`, u.folders.map(f => `<div class="folder"><h3>${IC.folder} ${esc(f.category)} <span class="sub">${f.pct}% · ${f.done}/${f.lessons} aulas · ${f.courses_done}/${f.courses} cursos${f.last_where ? ` · parou em: ${esc(f.last_where)} (${dt(f.last_at)})` : ""}</span></h3>
        <div class="tw"><table><tr><th>Curso</th><th>Aulas</th><th>Prova</th><th>Última aula vista</th><th>Visto em</th><th>Status</th></tr>${u.rows.filter(r => r.category === f.category).map(r => `<tr><td>${esc(r.course_title)}${r.mandatory ? ' <span class="pill brand">obrig.</span>' : ""}</td><td><div class="row small" style="gap:6px"><div class="bar" style="width:80px"><i class="${r.pct === 100 ? "ok" : ""}" style="width:${r.pct}%"></i></div>${r.done}/${r.lessons}</div></td><td class="small">${r.quiz ? (r.passed ? `<span class="pill ok">aprovado ${r.score}%</span>` : r.score != null ? `<span class="pill bad">reprovado ${r.score}%</span>` : '<span class="pill n">pendente</span>') : "—"}</td><td class="small">${esc(r.last_lesson || "—")}</td><td class="small num">${dt(r.last_at)}</td><td>${r.completed ? '<span class="pill ok">concluído</span>' : r.started ? '<span class="pill warn">em andamento</span>' : '<span class="pill n">não iniciou</span>'}</td></tr>`).join("")}</table></div></div>`).join("")); });
  }
  $("#newCourse") && ($("#newCourse").onclick = () => courseEditor(null, folders));
};

/* --- Visualização protegida: sem download para o franqueado, marca d'água em tudo --- */
const wmOverlay = () => `<div class="wm-id" aria-hidden="true">${esc(state.me.name)} · ${esc(state.me.email)}</div>`;
const procMsg = (l) => l.file_status === "erro" ? `<div class="empty">Falha ao processar este material.${l.file_error ? `<br><span class="small">${esc(l.file_error)}</span>` : ""}</div>`
  : `<div class="empty">Preparando o material com marca d'água… <br><span class="small">Pode levar alguns minutos em vídeos longos. Volte daqui a pouco.</span></div>`;
function protectedContent(l, c) {
  const dl = c.can_download && l.file_id ? `<p class="small" style="margin-top:8px"><a class="btn s" href="/api/files/${l.file_id}?dl=1">${IC.dl} Baixar original (somente franqueadora)</a></p>` : "";
  const m = l.file_mime || "";
  if (l.kind === "video" && l.embed) return `<div class="secure"><div class="vid"><iframe src="${l.embed}" allow="accelerometer; autoplay; encrypted-media; gyroscope" referrerpolicy="strict-origin"></iframe></div><img class="wm-logo" src="/logo-detecta.png" alt="">${wmOverlay()}</div>${c.can_download ? '<p class="small muted">Vídeo externo (YouTube/Vimeo): a marca d\'água aparece só sobre o player. Para gravar o logo no arquivo, envie o MP4.</p>' : ""}`;
  if (l.kind === "video" && !l.file_id) return `<a class="btn" href="${esc(l.content)}" target="_blank" rel="noopener">Abrir vídeo</a>`;
  if (l.kind === "link") return `<p><a class="btn p" href="${esc(l.content)}" target="_blank" rel="noopener">Abrir material ${IC.ext}</a></p><p class="small muted">${esc(l.content)}</p>`;
  if (l.kind === "text") return `<div class="md" style="line-height:1.6">${esc(l.content || "")}</div>`;
  if (!l.file_id) return '<div class="empty">Arquivo não enviado.</div>';
  if (/^audio\//.test(m)) return `<div class="secure"><audio controls controlsList="nodownload" style="width:100%" src="/api/lm/${l.file_id}"></audio></div>${dl}`;
  if (/^video\//.test(m)) return l.file_status === "pronto"
    ? `<div class="secure" data-fs><video controls controlsList="nodownload nofullscreen noremoteplayback" disablePictureInPicture disableRemotePlayback preload="metadata" playsinline src="/api/lm/${l.file_id}"></video>${wmOverlay()}<button type="button" class="fs-btn" data-fsbtn title="Tela cheia">${IC.expand}</button></div>${dl}` : procMsg(l) + dl;
  if (m === "application/pdf" || /^image\//.test(m)) return l.file_status === "pronto" && l.file_pages
    ? `<div class="secure pages" data-fs>${Array.from({ length: l.file_pages }, (_, i) => `<div class="pg"><img loading="lazy" draggable="false" src="/api/lp/${l.file_id}/${i + 1}" alt="Página ${i + 1}">${wmOverlay()}</div>`).join("")}<button type="button" class="fs-btn" data-fsbtn title="Tela cheia">${IC.expand}</button></div><p class="small muted">${l.file_pages} página(s)</p>${dl}` : procMsg(l) + dl;
  return `<div class="empty">Este formato não pode ser exibido na plataforma.${c.can_download ? " Converta para PDF e envie novamente." : ""}</div>${dl}`;
}
/* Bloqueios dentro da área protegida: botão direito, arrastar, Ctrl+S/P/U, impressão (CSS @media print). */
document.addEventListener("contextmenu", (e) => { if (e.target.closest(".secure")) e.preventDefault(); });
document.addEventListener("dragstart", (e) => { if (e.target.closest(".secure")) e.preventDefault(); });
document.addEventListener("keydown", (e) => { if (!document.querySelector(".secure")) return; const k = (e.key || "").toLowerCase(); if ((e.ctrlKey || e.metaKey) && ["s", "p", "u"].includes(k)) { e.preventDefault(); toast("Download e impressão não são permitidos."); } });
document.addEventListener("click", (e) => { const b = e.target.closest("[data-fsbtn]"); if (!b) return; const box = b.closest("[data-fs]"); if (document.fullscreenElement) document.exitFullscreen(); else box.requestFullscreen?.(); });

/* --- assistir curso --- */
async function courseModal(id) {
  const c = await api(`/courses/${id}`); let cur = state.lesson?.[id] ?? (c.lessons.find(l => !l.done)?.id ?? c.lessons[0]?.id);
  const locked = (l) => { if (!c.sequential) return false; const i = c.lessons.indexOf(l); return c.lessons.slice(0, i).some(x => !x.done); };
  const lockAll = () => bg.querySelectorAll("[data-l]").forEach(b => { const l = c.lessons.find(x => x.id === +b.dataset.l); b.classList.toggle("lk", locked(l)); b.querySelector("i").textContent = l.done ? "feita" : locked(l) ? "🔒" : ""; });
  const render = () => {
    const l = c.lessons.find(x => x.id === cur);
    if (l && locked(l)) { const prev = c.lessons.find(x => !x.done); bg.querySelector("#lesson").innerHTML = `<div class="empty">🔒 Esta aula é liberada em sequência.<br>Conclua antes: <b>${esc(prev.title)}</b><br><button class="btn p s" style="margin-top:10px" id="goPrev">Ir para essa aula</button></div>`; bg.querySelector("#goPrev").onclick = () => { cur = prev.id; render(); }; bg.querySelectorAll("[data-l]").forEach(b => b.classList.toggle("on", +b.dataset.l === cur)); return; }
    const content = !l ? '<div class="empty">Este curso ainda não tem aulas.</div>' : protectedContent(l, c);
    bg.querySelector("#lesson").innerHTML = l ? `<h3 style="margin-bottom:8px">${esc(l.title)} <span class="sub">${LK[l.kind]}${l.duration_min ? ` · ${l.duration_min} min` : ""}</span></h3>${content}
      <div class="row" style="margin-top:12px"><button class="btn ${l.done ? "" : "p"}" id="lessonDone">${l.done ? `${IC.check} Concluída (desfazer)` : "Marcar aula como concluída"}</button>${c.lessons[c.lessons.findIndex(x => x.id === l.id) + 1] ? '<button class="btn" id="lessonNext">Próxima aula →</button>' : ""}</div>` : content;
    bg.querySelectorAll("[data-l]").forEach(b => b.classList.toggle("on", +b.dataset.l === cur));
    if (l) fetch(`/api/courses/${c.id}/lessons/${l.id}/view`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
    clearTimeout(bg._poll);
    if (l && l.file_id && ["na_fila", "processando", null].includes(l.file_status) && /^(video|image)\/|pdf/.test(l.file_mime || "")) bg._poll = setTimeout(async () => {
      if (!document.body.contains(bg)) return; const st = await api(`/lm-status/${l.file_id}`).catch(() => null);
      if (st && st.proc_status !== l.file_status) { l.file_status = st.proc_status; l.file_pages = st.pages; l.file_error = st.error; } if (document.body.contains(bg) && cur === l.id) render(); }, 8000);
    const d = bg.querySelector("#lessonDone"); if (d) d.onclick = async () => { const upd = await api(`/courses/${c.id}/lessons/${l.id}/done`, { method: "POST", body: { undo: l.done } }); Object.assign(c, upd); bg.querySelector("#progress").innerHTML = progressHtml(); lockAll(); const cb = bg.querySelector("#certBtn"); if (cb) cb.onclick = () => certificate(c); const ni = c.lessons.findIndex(x => x.id === l.id) + 1; if (!l.done && c.lessons[ni]) cur = c.lessons[ni].id; render(); if (upd.progress.completed) toast("Curso concluído!"); };
    const nx = bg.querySelector("#lessonNext"); if (nx) nx.onclick = () => { cur = c.lessons[c.lessons.findIndex(x => x.id === l.id) + 1].id; render(); };
    const qz = bg.querySelector("#quizBtn"); if (qz) qz.onclick = () => quizModal(c, () => { bg.remove(); courseModal(id); });
    const cb = bg.querySelector("#certBtn"); if (cb) cb.onclick = () => certificate(c);
  };
  const progressHtml = () => `<div class="bar" style="margin:6px 0"><i class="${c.progress.completed ? "ok" : ""}" style="width:${c.progress.pct}%"></i></div><div class="small muted">${c.progress.done}/${c.progress.total} aulas${c.progress.quiz_required ? ` · prova: ${c.best?.passed ? `aprovado (${c.best.score}%)` : c.best?.attempts ? `reprovado (${c.best.score}%), tente de novo` : "pendente"}` : ""}${c.progress.completed ? ' · <span class="pill ok">concluído</span>' : ""}${c.sequential ? ' · <span class="muted">aulas em sequência</span>' : ""}</div>
    ${c.progress.completed ? `<button class="btn p s" id="certBtn" style="margin:6px 6px 0 0">🎓 Ver certificado</button>` : ""}
    ${c.progress.quiz_required ? `<button class="btn ${c.progress.done === c.progress.total && !c.best?.passed ? "p" : ""} s" id="quizBtn" ${c.progress.done < c.progress.total ? "disabled title='Conclua as aulas antes'" : ""}>${c.best?.passed ? "Refazer prova" : "Fazer prova"} (${c.questions.length} questões, mínimo ${c.pass_score}%)</button>` : ""}`;
  const bg = openModal(`${esc(c.title)} <span class="sub">${IC.folder} ${esc(c.category || "Geral")}${c.mandatory ? " · obrigatório" : ""}</span>`,
    `${c.description ? `<p class="small muted">${esc(c.description)}</p>` : ""}<div id="progress">${progressHtml()}</div>
     <div class="uni"><div class="llist">${c.lessons.map((l, i) => `<button class="li" data-l="${l.id}"><span class="n">${i + 1}</span><span>${esc(l.title)}<small>${LK[l.kind]}${l.duration_min ? ` · ${l.duration_min} min` : ""}</small></span><i></i></button>`).join("")}</div><div id="lesson" class="card"></div></div>`);
  lockAll();
  bg.querySelectorAll("[data-l]").forEach(b => b.onclick = () => { cur = +b.dataset.l; (state.lesson ||= {})[id] = cur; render(); });
  render();
}
function certificate(c) {
  const p = c.progress; const d = p.completed_at ? new Date(p.completed_at.replace(" ", "T") + "Z") : new Date();
  const h = c.workload_min ? (c.workload_min >= 60 ? `${Math.floor(c.workload_min / 60)}h${c.workload_min % 60 ? String(c.workload_min % 60).padStart(2, "0") : ""}` : `${c.workload_min} min`) : null;
  const w = window.open("", "_blank"); if (!w) return toast("Libere as janelas pop-up para ver o certificado.");
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Certificado — ${esc(c.title)}</title><style>
    @page{size:A4 landscape;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Inter,Segoe UI,Arial,sans-serif;background:#eef0f4;color:#1B1F66}
    .pg{width:297mm;height:210mm;margin:0 auto;background:#fff;padding:14mm;position:relative}
    .fr{height:100%;border:3px solid #1B1F66;outline:1px solid #00A651;outline-offset:-9px;border-radius:6px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16mm 22mm}
    .lg{height:70px;margin-bottom:6mm}.k{letter-spacing:.35em;font-size:13px;color:#00A651;font-weight:700}h1{font-size:44px;margin:4mm 0 8mm;letter-spacing:.04em}
    .nm{font-size:34px;font-weight:800;border-bottom:2px solid #00A651;padding:0 12mm 3mm;margin:3mm 0 6mm}.tx{font-size:17px;line-height:1.6;max-width:200mm;color:#333}
    .ft{display:flex;justify-content:space-between;width:100%;margin-top:14mm;font-size:13px;color:#555}.ft b{display:block;color:#1B1F66;font-size:15px}
    .bt{position:fixed;top:12px;right:12px;padding:10px 16px;border:0;border-radius:8px;background:#00A651;color:#fff;font:600 14px sans-serif;cursor:pointer}
    @media print{body{background:#fff}.bt{display:none}.pg{margin:0}}</style></head><body><button class="bt" onclick="print()">Imprimir / salvar PDF</button><div class="pg"><div class="fr">
    <img class="lg" src="${location.origin}/logo-detecta.png" onerror="this.remove()"><div class="k">UNIVERSIDADE DETECTA</div><h1>CERTIFICADO</h1>
    <div class="tx">Certificamos que</div><div class="nm">${esc(p.user_name || state.me?.name || "")}</div>
    <div class="tx">concluiu o curso <b>${esc(c.title)}</b>${c.category ? ` (${esc(c.category)})` : ""}${h ? `, com carga horária de <b>${h}</b>` : ""}${c.best?.passed ? `, com aproveitamento de <b>${c.best.score}%</b> na avaliação` : ""}.</div>
    <div class="ft"><div><b>${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })}</b>Data de conclusão</div><div><b>Detecta Rede de Franquias</b>Franqueadora</div><div><b>${esc(p.cert_code || "")}</b>Código de verificação</div></div>
    </div></div></body></html>`); w.document.close();
}
function quizModal(c, after) {
  const bg = modal(`Prova — ${esc(c.title)}`, `<p class="small muted">${c.questions.length} questões · aprovação com ${c.pass_score}% de acertos.</p><div class="fg">${c.questions.map((q, i) => `<div class="card" style="padding:12px"><b>${i + 1}. ${esc(q.text)}</b><div class="fg" style="margin-top:6px;gap:4px">${q.options.map((o, j) => `<label class="small"><input type="radio" name="q${q.id}" value="${j}" required> ${esc(o)}</label>`).join("")}</div></div>`).join("")}</div>`,
    async o => { const answers = {}; c.questions.forEach(q => answers[q.id] = o[`q${q.id}`]); const r = await api(`/courses/${c.id}/quiz`, { method: "POST", body: { answers } });
      openModal(r.passed ? "Aprovado!" : "Não foi dessa vez", `<p>Você acertou <b>${r.hits}/${r.total}</b> (${r.score}%). Mínimo: ${r.pass_score}%.</p>${r.passed ? "" : "<p class='small muted'>Revise as aulas e tente novamente quando quiser.</p>"}
        <ol class="small" style="margin:8px 0 0 18px">${c.questions.map(q => { const rv = r.review.find(x => x.id === q.id); return `<li>${esc(q.text)} — ${rv.yours === rv.correct ? '<span class="pill ok">certo</span>' : `<span class="pill bad">errado</span> <span class="muted">correta: ${esc(q.options[rv.correct])}</span>`}</li>`; }).join("")}</ol>`);
      after && after(); }, "Enviar respostas");
}

/* --- editor de curso (franqueadora) --- */
async function courseEditor(id, folders = []) {
  const [c, units] = await Promise.all([id ? api(`/courses/${id}?edit=1`) : Promise.resolve({ title: "", category: "", audience: "all", mandatory: 0, pass_score: 70, active: 1, lessons: [], questions: [], unit_ids: [] }), api("/units")]);
  const lessons = c.lessons.filter(l => l.active !== 0).map(l => ({ ...l })); const questions = c.questions.map(q => ({ ...q }));
  const lrow = (l, i) => `<tr data-i="${i}"><td><input class="in" name="title" value="${esc(l.title || "")}" placeholder="Título da aula" style="min-width:180px" required></td>
    <td><select class="in" name="kind">${Object.entries(LK).map(([k, n]) => `<option value="${k}" ${l.kind === k ? "selected" : ""}>${n}</option>`).join("")}</select></td>
    <td class="lcontent" style="min-width:260px">${lcontent(l)}</td><td><input class="in num" name="duration_min" type="number" min="0" value="${l.duration_min ?? ""}" placeholder="min" style="width:64px"></td>
    <td style="white-space:nowrap"><button type="button" class="btn s" data-up aria-label="Subir">${IC.up}</button><button type="button" class="btn s" data-dn aria-label="Descer">${IC.down}</button><button type="button" class="btn s" data-del aria-label="Remover">${IC.x}</button></td></tr>`;
  function lcontent(l) {
    if (l.kind === "video") return `<input class="in" name="content" value="${esc(l.content || "")}" placeholder="Link YouTube/Vimeo (ou envie o arquivo →)"><div class="row small" style="gap:6px;margin-top:4px"><label class="btn s">${IC.upl} Enviar MP4<input type="file" accept="video/mp4,video/webm,video/quicktime" data-file style="display:none"></label><span data-fname class="muted">${l.file_id ? `arquivo: ${esc(l.file_name || "enviado")}` : ""}</span><input type="hidden" name="file_id" value="${l.file_id || ""}"></div>`;
    if (l.kind === "pdf") return `<div class="row small" style="gap:6px"><label class="btn s">${IC.upl} Enviar arquivo<input type="file" accept=".pdf,image/*,video/mp4,video/webm,video/quicktime,audio/mpeg" data-file style="display:none"></label><span data-fname class="muted">${l.file_id ? `arquivo: ${esc(l.file_name || "enviado")}${l.file_status && l.file_status !== "pronto" ? ` · ${l.file_status === "erro" ? "erro no processamento" : "processando"}` : ""}` : "PDF, imagem, vídeo ou áudio"}</span><input type="hidden" name="file_id" value="${l.file_id || ""}"><input type="hidden" name="content" value=""></div>`;
    if (l.kind === "link") return `<input class="in" name="content" value="${esc(l.content || "")}" placeholder="https://…">`;
    return `<textarea class="in" name="content" rows="3" placeholder="Texto da aula">${esc(l.content || "")}</textarea>`;
  }
  const qrow = (q, i) => `<div class="card" data-q="${i}" style="padding:10px"><div class="row"><input class="in" name="qtext" value="${esc(q.text || "")}" placeholder="Pergunta" style="flex:1" required><button type="button" class="btn s" data-qdel aria-label="Remover">${IC.x}</button></div>
    <div class="fg" style="margin-top:6px;gap:4px">${[0, 1, 2, 3].map(j => `<label class="row small" style="gap:6px"><input type="radio" name="qc${i}" value="${j}" ${(q.correct ?? 0) === j ? "checked" : ""} title="Correta"><input class="in" name="qo${j}" value="${esc(q.options?.[j] || "")}" placeholder="Alternativa ${j + 1}${j > 1 ? " (opcional)" : ""}" style="flex:1"></label>`).join("")}</div><div class="small muted">Marque a alternativa correta.</div></div>`;
  const bg = modal(id ? "Editar curso" : "Novo curso", `<div class="fg"><div class="grid g2"><div><label class="f">Título</label><input class="in" name="ctitle" value="${esc(c.title)}" required></div>
    <div><label class="f">Pasta</label><input class="in" name="category" list="folders" value="${esc(c.category || "")}" placeholder="Ex.: Treinamento Operacional, Comercial" required><datalist id="folders">${folders.map(f => `<option value="${esc(f)}">`).join("")}</datalist></div></div>
    <div><label class="f">Descrição</label><textarea class="in" name="description" rows="2">${esc(c.description || "")}</textarea></div>
    <div class="grid g2"><div><label class="f">Público</label><select class="in" name="audience">${Object.entries(AUD).map(([k, n]) => `<option value="${k}" ${c.audience === k ? "selected" : ""}>${n}</option>`).join("")}</select></div><div><label class="f">Nota mínima na prova (%)</label><input class="in num" name="pass_score" type="number" min="0" max="100" value="${c.pass_score}"></div></div>
    <div id="unitPick" style="${c.audience === "units" ? "" : "display:none"}"><label class="f">Unidades que recebem este curso</label><div class="row" style="gap:6px 14px">${units.filter(u => !u.is_hq).map(u => `<label class="small" style="white-space:nowrap"><input type="checkbox" name="unit_ids" value="${u.id}" ${(c.unit_ids || []).includes(u.id) ? "checked" : ""}> ${esc(u.name)}</label>`).join("")}</div></div>
    <div class="row"><label class="small"><input type="checkbox" name="mandatory" ${c.mandatory ? "checked" : ""}> Curso obrigatório <span class="muted">(lembrete por e-mail toda segunda até concluir)</span></label><label class="small"><input type="checkbox" name="sequential" ${c.sequential ? "checked" : ""}> Aulas em sequência <span class="muted">(só libera a próxima depois de concluir a anterior)</span></label>${id ? `<label class="small"><input type="checkbox" name="active" ${c.active ? "checked" : ""}> Curso ativo (visível)</label>` : ""}</div>
    <h3 style="margin-top:6px">Aulas</h3><div class="tw"><table id="lessons"><tr><th>Título</th><th>Tipo</th><th>Conteúdo</th><th>Duração</th><th></th></tr>${lessons.map(lrow).join("")}</table></div><div class="row"><button type="button" class="btn s" id="addLesson">+ Adicionar aula</button><button type="button" class="btn s" id="addFromLib">📚 Adicionar da Biblioteca</button><label class="btn s p">${IC.upl} Enviar vários arquivos<input type="file" id="multiVideo" multiple accept=".pdf,image/*,video/mp4,video/webm,video/quicktime,audio/mpeg" style="display:none"></label><span class="small muted">Selecione 1 ou vários (vídeos, PDFs, imagens): cada arquivo vira uma aula, na ordem dos nomes. Até 2 GB por arquivo; aguarde 100% antes de salvar. O sistema grava o logo Detecta em cada vídeo e página (leva alguns minutos) e o franqueado só assiste na plataforma, sem baixar. PowerPoint/Word: salve como PDF antes.</span></div><div id="multiStatus" class="small muted"></div>
    <h3 style="margin-top:6px">Prova (opcional)</h3><div id="questions" class="fg">${questions.map(qrow).join("")}</div><div><button type="button" class="btn s" id="addQ">+ Adicionar questão</button></div></div>`,
    async (o, f) => {
      const ls = [...f.querySelectorAll("#lessons tr[data-i]")].map(tr => { const g = n => tr.querySelector(`[name=${n}]`); return { id: lessons[+tr.dataset.i]?.id, title: g("title").value, kind: g("kind").value, content: g("content")?.value || "", file_id: g("file_id")?.value || null, duration_min: g("duration_min").value || null }; });
      const qs = [...f.querySelectorAll("#questions [data-q]")].map(d => ({ id: questions[+d.dataset.q]?.id, text: d.querySelector("[name=qtext]").value, options: [0, 1, 2, 3].map(j => d.querySelector(`[name=qo${j}]`).value).filter(Boolean), correct: +(d.querySelector("input[type=radio]:checked")?.value ?? 0) }));
      if (ls.some(l => l.kind === "video" && !l.content && !l.file_id)) throw (toast("Aula de vídeo sem link nem arquivo."), new Error("x"));
      if (ls.some(l => l.kind === "pdf" && !l.file_id)) throw (toast("Aula de arquivo sem arquivo enviado."), new Error("x"));
      const unit_ids = [...f.querySelectorAll("[name=unit_ids]:checked")].map(i => +i.value);
      await api(id ? `/courses/${id}` : "/courses", { method: id ? "PUT" : "POST", body: { title: o.ctitle, category: o.category, description: o.description, audience: o.audience, unit_ids, pass_score: +o.pass_score, mandatory: !!o.mandatory, sequential: !!o.sequential, active: id ? !!o.active : true, lessons: ls, questions: qs } });
      toast(id ? "Curso atualizado" : "Curso criado"); state.uniTab = "manage"; loadView();
    });
  bg.querySelector(".modal").style.maxWidth = "960px";
  if (id && can("university", 3)) { const del = document.createElement("button"); del.type = "button"; del.className = "btn"; del.style.color = "var(--bad)"; del.style.marginRight = "auto"; del.textContent = "Excluir curso";
    del.onclick = async () => { if (!confirm(`Excluir o curso "${c.title}"? Apaga aulas, vídeos enviados só para o curso, prova e o progresso dos alunos (arquivos da Biblioteca continuam lá). Não pode ser desfeito.`)) return; await api(`/courses/${id}`, { method: "DELETE" }); toast("Curso excluído"); bg.remove(); loadView(); };
    bg.querySelector(".acts").prepend(del); }
  bg.querySelector("[name=audience]").onchange = e => { bg.querySelector("#unitPick").style.display = e.target.value === "units" ? "" : "none"; };
  const tbl = bg.querySelector("#lessons"), qdiv = bg.querySelector("#questions");
  bg.querySelector("#addLesson").onclick = () => { lessons.push({ title: "", kind: "video" }); tbl.insertAdjacentHTML("beforeend", lrow(lessons[lessons.length - 1], lessons.length - 1)); };
  const setProgress = (nm, file, p) => { nm.innerHTML = `<span class="up"><span class="bar" style="width:140px;display:inline-block;vertical-align:middle"><i style="width:${p}%"></i></span> <b>${p}%</b> ${esc(file.name)} (${(file.size / 1048576).toFixed(0)} MB)</span>`; };
  bg.querySelector("#multiVideo").onchange = async (e) => {
    const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true })); if (!files.length) return;
    const saveBtn = bg.querySelector(".acts .btn.p"); const st = bg.querySelector("#multiStatus"); saveBtn.disabled = true; let ok = 0;
    for (let k = 0; k < files.length; k++) {
      const file = files[k]; const title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      const isVideo = /^video\//.test(file.type) || /\.(mp4|webm|mov)$/i.test(file.name);
      lessons.push({ title, kind: isVideo ? "video" : "pdf" }); const idx = lessons.length - 1; tbl.insertAdjacentHTML("beforeend", lrow(lessons[idx], idx));
      const tr = tbl.querySelector(`tr[data-i="${idx}"]`); const nm = tr.querySelector("[data-fname]"); st.textContent = `Enviando vídeo ${k + 1} de ${files.length}: ${file.name}`; setProgress(nm, file, 0);
      const up = await uploadFile(file, "lesson", null, MAX_VIDEO, (p) => { const i = nm.querySelector("i"), b = nm.querySelector("b"); if (i) i.style.width = p + "%"; if (b) b.textContent = p + "%"; });
      if (up) { tr.querySelector("[name=file_id]").value = up.id; nm.textContent = `arquivo: ${up.filename} (${(up.size / 1048576).toFixed(0)} MB)`; ok++; } else nm.textContent = "falha no envio — remova a linha ou tente de novo";
    }
    st.textContent = `${ok} de ${files.length} vídeo(s) enviado(s). Confira os títulos e clique em Salvar.`; saveBtn.disabled = false; e.target.value = "";
  };
  bg.querySelector("#addFromLib").onclick = async () => {
    const pk = openModal("Adicionar aulas da Biblioteca", `<input class="in" id="lfq" placeholder="Buscar por nome ou pasta…" style="margin-bottom:8px"><div id="lfl" class="fg" style="max-height:55vh;overflow:auto;gap:4px"><div class="empty small">Carregando…</div></div>`, `<button type="button" class="btn p" id="lfOk">Adicionar selecionados</button>`);
    let files = []; const icon = m => /^video\//.test(m || "") ? "🎬" : /pdf/.test(m || "") ? "📄" : /^image\//.test(m || "") ? "🖼️" : /^audio\//.test(m || "") ? "🎧" : "📎";
    const draw = () => { const q = pk.querySelector("#lfq").value.toLowerCase(); const fl = files.filter(f => !q || (f.name + " " + f.path).toLowerCase().includes(q));
      pk.querySelector("#lfl").innerHTML = fl.length ? fl.map(f => `<label class="row small" style="gap:8px;padding:6px 8px;border:1px solid var(--line);border-radius:8px"><input type="checkbox" value="${f.file_id}" ${lessons.some(l => +l.file_id === f.file_id) ? "disabled checked" : ""}><span>${icon(f.mime)}</span><span style="flex:1"><b>${esc(f.name)}</b><br><span class="muted">${esc(f.path || "Biblioteca")}</span></span></label>`).join("") : '<div class="empty small">Nada encontrado.</div>'; };
    files = await api("/lib-files"); draw(); pk.querySelector("#lfq").oninput = draw;
    pk.querySelector("#lfOk").onclick = () => { const ids = [...pk.querySelectorAll("#lfl input:checked:not(:disabled)")].map(i => +i.value); 
      for (const fid of ids) { const f = files.find(x => x.file_id === fid); lessons.push({ title: f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim(), kind: /^video\//.test(f.mime || "") ? "video" : "pdf", file_id: f.file_id, file_name: f.name + " (Biblioteca)", file_status: f.status });
        tbl.insertAdjacentHTML("beforeend", lrow(lessons[lessons.length - 1], lessons.length - 1)); }
      pk.remove(); if (ids.length) toast(`${ids.length} aula(s) adicionada(s). Confira os títulos e salve.`); };
  };
  bg.querySelector("#addQ").onclick = () => { questions.push({ text: "", options: [], correct: 0 }); qdiv.insertAdjacentHTML("beforeend", qrow(questions[questions.length - 1], questions.length - 1)); };
  tbl.addEventListener("change", async e => {
    const tr = e.target.closest("tr[data-i]"); if (!tr) return;
    if (e.target.name === "kind") { const l = lessons[+tr.dataset.i] || {}; l.kind = e.target.value; tr.querySelector(".lcontent").innerHTML = lcontent({ ...l, content: "", file_id: null }); }
    if (e.target.matches("[data-file]")) { const file = e.target.files[0]; if (!file) return; const nm = tr.querySelector("[data-fname]"); const saveBtn = bg.querySelector(".acts .btn.p"); saveBtn.disabled = true;
      nm.innerHTML = `<span class="up"><span class="bar" style="width:140px;display:inline-block;vertical-align:middle"><i style="width:0%"></i></span> <b>0%</b> ${esc(file.name)} (${(file.size / 1048576).toFixed(0)} MB)</span>`;
      const up = await uploadFile(file, "lesson", null, MAX_VIDEO, (p) => { const i = nm.querySelector("i"), b = nm.querySelector("b"); if (i) i.style.width = p + "%"; if (b) b.textContent = p + "%"; });
      saveBtn.disabled = false; if (up) { tr.querySelector("[name=file_id]").value = up.id; nm.textContent = `arquivo: ${up.filename} (${(up.size / 1048576).toFixed(0)} MB)`; } else nm.textContent = "falha no envio"; }
  });
  tbl.addEventListener("click", e => { const tr = e.target.closest("tr[data-i]"); if (!tr) return; if (e.target.closest("[data-del]")) tr.remove(); else if (e.target.closest("[data-up]") && tr.previousElementSibling?.dataset.i) tr.parentNode.insertBefore(tr, tr.previousElementSibling); else if (e.target.closest("[data-dn]") && tr.nextElementSibling) tr.parentNode.insertBefore(tr.nextElementSibling, tr); });
  qdiv.addEventListener("click", e => { if (e.target.closest("[data-qdel]")) e.target.closest("[data-q]").remove(); });
}

/* =====================================================================
   E-MAIL (configuração) — card dentro de Usuários e segurança
   ===================================================================== */
async function mailCard() {
  if (!isNet() || !can("security", 2)) return;
  const grid = $("#view .grid"); if (!grid) return;
  const m = await api("/settings/mail");
  const card = document.createElement("div"); card.className = "card"; card.style.gridColumn = "1 / -1";
  card.innerHTML = `<h3>E-mail de notificações <span class="sub">${m.ready ? (m.enabled ? '<span class="pill ok">ativo</span>' : '<span class="pill n">desligado</span>') : '<span class="pill warn">não configurado</span>'} · ${m.pending} na fila</span></h3>
    <p class="small muted" style="margin-bottom:10px">Avisa por e-mail: comunicados (para o público escolhido), novos cursos, chamados abertos e respondidos, solicitações e aprovações de usuário. Use uma conta SMTP da empresa (Google Workspace: smtp.gmail.com, porta 587, senha de app; HostGator: mail.seudominio, porta 465) ou um serviço de envio.</p>
    <form id="mailForm" class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
      <div><label class="f">Servidor SMTP</label><input class="in" name="smtp_host" value="${esc(m.host)}" placeholder="smtp.gmail.com"></div>
      <div><label class="f">Porta</label><input class="in num" name="smtp_port" type="number" value="${m.port}"></div>
      <div><label class="f">Conexão</label><select class="in" name="smtp_secure"><option value="0" ${!m.secure ? "selected" : ""}>STARTTLS (587)</option><option value="1" ${m.secure ? "selected" : ""}>SSL/TLS (465)</option></select></div>
      <div><label class="f">Usuário</label><input class="in" name="smtp_user" value="${esc(m.user)}" placeholder="sistema@detecta.com.br"></div>
      <div><label class="f">Senha ${m.has_pass ? '<span class="muted">(salva — deixe em branco para manter)</span>' : ""}</label><input class="in" name="smtp_pass" type="password" autocomplete="new-password"></div>
      <div><label class="f">Remetente (e-mail)</label><input class="in" name="mail_from" value="${esc(m.from)}" placeholder="sistema@detecta.com.br"></div>
      <div><label class="f">Nome do remetente</label><input class="in" name="mail_from_name" value="${esc(m.from_name)}"></div>
      <div><label class="f">Endereço do sistema (link nos e-mails)</label><input class="in" name="site_url" value="${esc(m.site)}" placeholder="https://sistema.detecta.eco.br"></div>
      <div style="display:flex;align-items:end"><label class="small"><input type="checkbox" name="mail_enabled" ${m.enabled ? "checked" : ""}> Envio ativo</label></div>
    </form>
    <div class="row" style="margin-top:10px"><button class="btn p" id="mailSave">Salvar</button><input class="in" id="mailTestTo" type="email" value="${esc(state.me.email)}" placeholder="destinatário do teste" style="width:260px"><button class="btn" id="mailTest">Enviar e-mail de teste</button>${m.outbox.some(o => o.status !== "enviado" && o.error) ? '<button class="btn" id="mailRetry">Tentar reenviar agora</button>' : ""}</div>
    ${m.outbox.length ? `<details style="margin-top:10px"><summary class="small" style="cursor:pointer">Últimos envios (${m.outbox.length})</summary><div class="tw"><table><tr><th>Para</th><th>Assunto</th><th>Status</th><th>Data</th><th>Erro</th></tr>${m.outbox.map(o => `<tr><td class="small">${esc(o.to_email)}</td><td class="small">${esc(o.subject)}</td><td>${o.status === "enviado" ? '<span class="pill ok">enviado</span>' : o.status === "falhou" ? '<span class="pill bad">falhou</span>' : `<span class="pill warn">pendente (${o.attempts})</span>`}</td><td class="small num">${dt(o.sent_at || o.created_at)}</td><td class="small muted">${esc(o.error || "")}</td></tr>`).join("")}</table></div></details>` : ""}`;
  grid.appendChild(card);
  const collect = () => { const f = $("#mailForm"); const o = Object.fromEntries(new FormData(f)); o.mail_enabled = f.querySelector("[name=mail_enabled]").checked ? "1" : "0"; return o; };
  $("#mailSave").onclick = async () => { await api("/settings/mail", { method: "PUT", body: collect() }); toast("Configuração de e-mail salva"); loadView(); };
  $("#mailTest").onclick = async () => { await api("/settings/mail", { method: "PUT", body: collect() }); $("#mailTest").disabled = true; $("#mailTest").textContent = "Enviando…"; try { const r = await api("/settings/mail/test", { method: "POST", body: { to: $("#mailTestTo").value } }); toast(`E-mail de teste enviado para ${r.to}`); } finally { loadView(); } };
  const rt = $("#mailRetry"); if (rt) rt.onclick = async () => { await api("/settings/mail/retry", { method: "POST", body: {} }); toast("Reenvio agendado"); setTimeout(loadView, 1500); };
}
async function secCard() { // login seguro (só administrador)
  if (!isNet() || state.me.role !== "admin") return;
  const grid = $("#view .grid"); if (!grid) return;
  let c; try { c = await api("/auth/security"); } catch { return; }
  const card = document.createElement("div"); card.className = "card"; card.style.gridColumn = "1 / -1";
  card.innerHTML = `<h3>Login seguro</h3>
    <p class="small" style="margin:0 0 10px">✅ <b>Não sou um robô</b>: ativo no login e no "Esqueci minha senha"${c.turnstile ? " (Cloudflare)" : ""}. ✅ Bloqueio de 15 min após 5 senhas erradas.</p>
    <label class="f">Confirmação em 2 etapas (código por e-mail)</label>
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><select class="in" id="tfa" style="max-width:360px">
      <option value="off" ${c.twofa === "off" ? "selected" : ""}>Desligada</option><option value="hq" ${c.twofa === "hq" ? "selected" : ""}>Só para a equipe da franqueadora</option><option value="all" ${c.twofa === "all" ? "selected" : ""}>Para todos (franqueadora e franqueados)</option></select>
      <button class="btn p s" id="tfaSave">Salvar</button></div>
    <p class="small muted" style="margin:8px 0 0">Depois da senha, o sistema manda um código de 6 números para o e-mail da pessoa. Quem marcar "Lembrar este computador" só recebe o código de novo depois de 30 dias ou em outro aparelho.${c.mail_ready ? "" : ' <b style="color:#b45309">Configure o e-mail abaixo antes de ligar.</b>'}</p>`;
  grid.prepend(card);
  card.querySelector("#tfaSave").onclick = async () => { try { await api("/auth/security", { method: "PUT", body: { twofa: card.querySelector("#tfa").value } }); toast("Login seguro atualizado"); } catch {} };
}
const _sec = views.sec; views.sec = async () => { await _sec(); await mailCard(); await secCard(); };

/* =====================================================================
   UNIVERSIDADE › BIBLIOTECA — pastas e arquivos iguais ao computador
   ===================================================================== */
const LIB_SKIP = /\.(md|cdr|zip|rar|7z|db|ini|lnk|tmp|exe|psd|ai)$/i;
const LIB_OFFICE = /\.(pptx?|docx?)$/i;
const LIB_SHEET = /\.(xlsx|xls|xlsm|csv)$/i; // planilhas: o franqueado pode baixar
const isSheet = it => it.type === "file" && /sheet|excel|csv/.test(it.mime || "");
const LIB_OK = /\.(pdf|mp4|webm|mov|mp3|jpe?g|png|webp|gif)$/i;
const libBase = n => n.replace(/\.[^.]+$/, "");
const libType = it => it.type === "folder" ? "Pasta de arquivos" : isSheet(it) ? "Planilha Excel · pode baixar" : /^video\//.test(it.mime || "") ? "Vídeo" : /^audio\//.test(it.mime || "") ? "Áudio" : /^image\//.test(it.mime || "") ? "Imagem" : /pdf/.test(it.mime || "") ? "Documento PDF" : "Arquivo";
const libIcon = it => it.type === "folder" ? `<span class="li-ic fo">${IC.folder}</span>` : isSheet(it) ? `<span class="li-ic xl">${IC.dl}</span>` : /^video\//.test(it.mime || "") ? `<span class="li-ic vi">${IC.video}</span>` : /^image\//.test(it.mime || "") ? `<span class="li-ic im">${IC.cam}</span>` : `<span class="li-ic pd">${IC.file}</span>`;
const libSize = n => !n ? "" : n >= 1073741824 ? (n / 1073741824).toFixed(1) + " GB" : n >= 1048576 ? Math.round(n / 1048576) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const libSort = (a, b) => (a.type === b.type ? 0 : a.type === "folder" ? -1 : 1) || a.name.localeCompare(b.name, "pt", { numeric: true, sensitivity: "base" });

async function libView(body) {
  const parent = state.libFolder || null;
  let d; try { d = await api(`/lib${parent ? `?parent=${parent}` : ""}`); } catch { state.libFolder = null; return; }
  const items = d.items.sort(libSort);
  const crumbs = [{ id: null, name: "Biblioteca" }, ...d.path];
  body.innerHTML = `<div class="card lib">
    <div class="lib-bar"><div class="crumbs">${crumbs.map((c, i) => i === crumbs.length - 1 ? `<b>${esc(c.name)}</b>` : `<button class="linkbtn" data-go="${c.id ?? ""}">${esc(c.name)}</button><span class="muted">›</span>`).join(" ")}</div>
      ${d.can_manage ? `<div class="row" style="gap:6px"><button class="btn s" id="libRep">${IC.eye} Visualizações</button><button class="btn s" id="libNew">${IC.plus} Nova pasta</button>
        <label class="btn s">${IC.upl} Enviar arquivos<input type="file" id="libFiles" multiple style="display:none"></label>
        <label class="btn s p">${IC.folder} Enviar pasta<input type="file" id="libDir" webkitdirectory directory multiple style="display:none"></label></div>` : ""}</div>
    ${items.length ? `<table class="fit lib-t"><thead><tr><th>Nome</th><th style="width:140px">Tipo</th><th style="width:80px">Tamanho</th><th style="width:130px">Visto</th>${d.can_manage ? '<th style="width:150px"></th>' : ""}</tr></thead><tbody>
      ${items.map(it => `<tr data-it="${it.id}"><td><button class="lib-n" data-open="${it.id}">${libIcon(it)}<span class="ell">${esc(it.type === "folder" ? it.name : libBase(it.name))}</span>${it.type === "file" && it.file_status && it.file_status !== "pronto" ? ` <span class="pill ${it.file_status === "erro" ? "bad" : "n"}">${it.file_status === "erro" ? "erro" : "preparando"}</span>` : ""}</button></td>
        <td class="small muted">${libType(it)}${it.type === "folder" ? ` · ${it.children} item(s)` : ""}</td><td class="small muted">${libSize(it.size)}</td><td>${it.type === "file" ? libPctCell(it) : ""}</td>
        ${d.can_manage ? `<td style="text-align:right;white-space:nowrap">${it.type === "file" ? `<button class="btn s ghost" data-vw="${it.id}" title="Quem viu e quanto">${IC.eye} ${it.viewers}</button>` : ""}<button class="btn s ghost" data-ren="${it.id}" title="Renomear">✎</button><button class="btn s ghost" data-del="${it.id}" title="Excluir" style="color:var(--bad)">${IC.x}</button></td>` : ""}</tr>`).join("")}
    </tbody></table>` : `<div class="empty">${d.can_manage ? (parent ? "Pasta vazia. Use “Enviar arquivos” ou “Enviar pasta”." : "A Biblioteca está vazia. Clique em “Enviar pasta” e escolha, por exemplo, a pasta “1. Manual- Abertura legal e da Unidade Física”: ela aparece aqui igualzinha, com subpastas e arquivos.") : "Nenhum material nesta pasta ainda."}</div>`}
  </div>`;
  const go = id => { state.libFolder = id || null; loadView(); };
  body.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go(b.dataset.go ? +b.dataset.go : null));
  body.querySelectorAll("[data-open]").forEach(b => b.onclick = () => { const it = items.find(x => x.id === +b.dataset.open); if (it.type === "folder") go(it.id); else if (isSheet(it)) libSheet(it); else libOpen(it, items.filter(x => x.type === "file" && !isSheet(x)), d); });
  body.querySelectorAll("[data-ren]").forEach(b => b.onclick = async () => { const it = items.find(x => x.id === +b.dataset.ren); const n = prompt("Novo nome:", it.name); if (!n || n === it.name) return; await api(`/lib/${it.id}`, { method: "PATCH", body: { name: n } }); loadView(); });
  body.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => { const it = items.find(x => x.id === +b.dataset.del); if (!confirm(`Excluir "${it.name}"${it.type === "folder" ? " e tudo que está dentro" : ""}? Não dá para desfazer.`)) return; await api(`/lib/${it.id}`, { method: "DELETE" }); toast("Excluído."); loadView(); });
  if (d.can_manage && !parent) { body.insertAdjacentHTML("beforeend", await libPeopleHtml()); body.querySelectorAll("[data-pu]").forEach(t => t.onclick = () => libPerson(+t.dataset.pu)); }
  body.querySelectorAll("[data-vw]").forEach(b => b.onclick = () => libViewers(+b.dataset.vw));
  const rb = body.querySelector("#libRep"); if (rb) rb.onclick = libReport;
  if (state.libAutoOpen) { const b = body.querySelector(`[data-open="${state.libAutoOpen}"]`); state.libAutoOpen = null; if (b) b.click(); }
  const nb = body.querySelector("#libNew"); if (nb) nb.onclick = async () => { const n = prompt("Nome da nova pasta:"); if (!n?.trim()) return; await api("/lib/folders", { method: "POST", body: { parent_id: parent, name: n.trim() } }); loadView(); };
  const fi = body.querySelector("#libFiles"); if (fi) fi.onchange = e => libUpload([...e.target.files], parent, false);
  const di = body.querySelector("#libDir"); if (di) di.onchange = e => libUpload([...e.target.files], parent, true);
}

const mmss = n => { n = Math.max(0, Math.round(n || 0)); const h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), x = n % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
async function libSheet(it) { // planilha: baixa o arquivo original e registra
  const a = document.createElement("a"); a.href = `/api/files/${it.file_id}?dl=1`; a.download = it.name; document.body.appendChild(a); a.click(); a.remove();
  await fetch(`/api/lib/${it.id}/progress`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
  toast("Baixando a planilha…"); setTimeout(loadView, 800);
}
const libPctCell = it => { if (isSheet(it)) return `<span class="small ${it.my_pct ? "" : "muted"}">${it.my_pct ? `${IC.check} baixada` : "não baixada"}</span>`; const p = it.my_pct || 0; const tone = p >= 90 ? "ok" : p > 0 ? "" : "";
  return `<div class="small" title="${it.my_pct == null ? "Ainda não aberto" : `Você viu ${p}%${it.my_secs ? ` (${mmss(it.my_secs)})` : ""}`}"><div class="bar" style="height:6px;margin:0 0 3px"><i class="${tone}" style="width:${p}%"></i></div><span class="muted">${it.my_pct == null ? "não aberto" : p >= 90 ? `${IC.check} ${p}%` : p + "%"}</span></div>`; };

/* visualizar um arquivo (mesma proteção das aulas: sem download, marca d'água) e contar quanto foi visto */
function libOpen(it, siblings, d) {
  let cur = it, trk = null;
  const bg = openModal(`<span id="libTitle"></span>`, `<div id="libSeen" class="small" style="margin:-4px 0 8px"></div><div id="libBody"></div>`, `<button type="button" class="btn" id="libPrev">← Anterior</button><button type="button" class="btn" id="libNext">Próximo →</button>`);
  bg.querySelector(".modal").style.maxWidth = "1000px";
  const seenLine = (p, secs, dur, pages) => { const el = bg.querySelector("#libSeen"); if (!el) return;
    el.innerHTML = `<div class="row" style="gap:10px;align-items:center"><div class="bar" style="flex:1;max-width:320px;height:8px;margin:0"><i class="${p >= 90 ? "ok" : ""}" style="width:${p}%"></i></div><b>${p}%</b><span class="muted">${dur ? `você assistiu ${mmss(secs)} de ${mmss(dur)}` : pages ? `você viu ${Math.round(p * pages / 100)} de ${pages} página(s)` : ""}</span></div>`; };
  const stop = () => { if (trk) { trk.flush(true); trk.end(); trk = null; } };
  const draw = async () => {
    stop();
    bg.querySelector("#libTitle").innerHTML = `${esc(libBase(cur.name))} <span class="sub">${libType(cur)}</span>`;
    const isVid = /^(video|audio)\//.test(cur.mime || "");
    const l = { kind: isVid ? "video" : "pdf", file_id: cur.file_id, file_mime: cur.mime, file_status: cur.file_status, file_pages: cur.file_pages, file_error: cur.file_error };
    bg.querySelector("#libBody").innerHTML = protectedContent(l, { can_download: d.can_download });
    bg.querySelector("#libSeen").innerHTML = "";
    const i = siblings.findIndex(x => x.id === cur.id);
    bg.querySelector("#libPrev").disabled = i <= 0; bg.querySelector("#libNext").disabled = i >= siblings.length - 1;
    clearTimeout(bg._poll);
    if (cur.file_status !== "pronto" && cur.file_status !== "erro") { bg._poll = setTimeout(async () => {
      if (!document.body.contains(bg)) return; const st = await api(`/lm-status/${cur.file_id}`).catch(() => null);
      if (st) { cur.file_status = st.proc_status; cur.file_pages = st.pages; cur.file_error = st.error; } if (document.body.contains(bg)) draw(); }, 8000); return; }
    const me = cur; const prog = await api(`/lib/${me.id}/progress`).catch(() => ({ seen: "", pct: 0, secs: 0, last_pos: 0 }));
    if (me !== cur || !document.body.contains(bg)) return;
    trk = libTracker(me, bg, prog, (r, dur, pages) => { me.my_pct = r.pct; me.my_secs = r.secs; seenLine(r.pct, r.secs, dur, pages); });
  };
  const closeBtn = bg.querySelector("[data-x]"); const oldClose = closeBtn.onclick;
  closeBtn.onclick = () => { stop(); clearTimeout(bg._poll); bg.remove(); loadView(); };
  bg.addEventListener("click", e => { if (e.target === bg) { stop(); loadView(); } });
  bg.querySelector("#libPrev").onclick = () => { cur = siblings[siblings.findIndex(x => x.id === cur.id) - 1]; draw(); };
  bg.querySelector("#libNext").onclick = () => { cur = siblings[siblings.findIndex(x => x.id === cur.id) + 1]; draw(); };
  draw();
}
/* registra trechos assistidos (5 s) do vídeo e páginas vistas do PDF; envia a cada 15 s e ao fechar */
function libTracker(it, bg, prog, onUpd) {
  const marks = new Set(); let timer, obs, dur = 0, pos = 0, pages = it.file_pages || 0, opened = true;
  const known = new Set([...(prog.seen || "")].map((c, i) => c === "1" ? i : -1).filter(i => i >= 0));
  const send = (keep) => {
    if (!marks.size && !opened) return; const body = JSON.stringify({ marks: [...marks], duration: dur, pos, pages, open: opened });
    marks.forEach(m => known.add(m)); marks.clear(); opened = false;
    const req = fetch(`/api/lib/${it.id}/progress`, { method: "POST", credentials: "same-origin", keepalive: !!keep, headers: { "Content-Type": "application/json" }, body });
    if (!keep) req.then(r => r.json()).then(r => onUpd(r, dur, pages)).catch(() => {});
  };
  const vid = bg.querySelector("#libBody video, #libBody audio");
  if (vid) {
    let last = null;
    vid.addEventListener("loadedmetadata", () => { dur = vid.duration || 0; const total = Math.ceil(dur / 5);
      if (prog.last_pos > 5 && prog.last_pos < dur - 10) { vid.currentTime = prog.last_pos; toast(`Continuando de onde parou (${mmss(prog.last_pos)})`); }
      const pct = total ? Math.round(known.size / total * 100) : 0; onUpd({ pct, secs: Math.min(dur, known.size * 5) }, dur, 0); send(false); });
    vid.addEventListener("timeupdate", () => { const t = vid.currentTime; pos = t;
      if (last !== null && !vid.seeking && t >= last && t - last < 2.5) { for (let s = Math.floor(last / 5); s <= Math.floor(t / 5); s++) if (!known.has(s)) marks.add(s); }
      last = t; });
    vid.addEventListener("seeking", () => { last = null; });
    vid.addEventListener("pause", () => send(false)); vid.addEventListener("ended", () => { marks.add(Math.floor((dur - 0.1) / 5)); send(false); });
  } else {
    const pgs = [...bg.querySelectorAll("#libBody .pg")]; pages = pgs.length || pages; const tm = new Map();
    const pct0 = pages ? Math.round(known.size / pages * 100) : 0; onUpd({ pct: pct0, secs: 0 }, 0, pages);
    obs = new IntersectionObserver(es => es.forEach(e => { const idx = pgs.indexOf(e.target);
      if (e.isIntersecting && (e.intersectionRatio >= 0.5 || e.intersectionRect.height >= window.innerHeight * 0.4)) { if (!tm.has(idx)) tm.set(idx, setTimeout(() => { if (!known.has(idx)) { marks.add(idx); send(false); } pos = idx; }, 1500)); }
      else { clearTimeout(tm.get(idx)); tm.delete(idx); } }), { threshold: [0, 0.1, 0.25, 0.4, 0.5, 0.75, 1] });
    pgs.forEach(p => obs.observe(p));
    if (pages === 1) setTimeout(() => { if (!known.has(0)) { marks.add(0); send(false); } }, 1500);
  }
  timer = setInterval(() => { if (marks.size) send(false); }, 15000);
  return { flush: (keep) => send(keep), end: () => { clearInterval(timer); obs && obs.disconnect(); } };
}
async function libViewers(id) {
  const r = await api(`/lib/${id}/viewers`); const vid = /^(video|audio)\//.test(r.item.mime || "");
  openModal(`${IC.eye} Quem viu: ${esc(libBase(r.item.name))}`, r.rows.length ? `<table class="fit"><thead><tr><th>Pessoa</th><th>Unidade</th><th style="width:150px">Visto</th><th style="width:80px">Aberturas</th><th style="width:130px">Último acesso</th></tr></thead><tbody>
    ${r.rows.map(x => `<tr><td><b class="ell">${esc(x.user_name)}</b></td><td class="small"><span class="ell">${esc(x.unit_name || "Franqueadora")}</span></td>
      <td><div class="bar" style="height:6px;margin:0 0 3px"><i class="${x.pct >= 90 ? "ok" : ""}" style="width:${x.pct}%"></i></div><span class="small">${x.pct}%${vid && x.secs ? ` · ${mmss(x.secs)}` : ""}</span></td>
      <td class="small">${x.opens}</td><td class="small muted">${fmtDate(x.last_at)}</td></tr>`).join("")}</tbody></table>` : '<div class="empty">Ninguém abriu este arquivo ainda.</div>');
}
async function libPeopleHtml() {
  const r = await api("/lib-report").catch(() => null); if (!r) return "";
  return `<div class="card" style="margin-top:14px"><div class="row" style="justify-content:space-between;align-items:baseline;margin-bottom:8px"><h3>${IC.eye} Acompanhamento da rede</h3><span class="small muted">${r.files} arquivo(s) na Biblioteca · % de tudo que existe nela · clique na pessoa para ver arquivo por arquivo</span></div>
    ${r.rows.length ? `<table class="fit"><thead><tr><th>Pessoa</th><th>Unidade</th><th style="width:28%">Visto do total</th><th style="width:90px">Abertos</th><th style="width:100px">Concluídos</th><th style="width:90px">Tempo</th><th style="width:110px">Último acesso</th></tr></thead><tbody>
    ${r.rows.map(x => `<tr data-pu="${x.user_id}" style="cursor:pointer"><td><b class="ell">${esc(x.user_name)}</b></td><td class="small"><span class="ell">${esc(x.unit_name || "Franqueadora")}</span></td>
      <td><div class="row" style="gap:8px;align-items:center"><div class="bar" style="flex:1;height:8px;margin:0"><i class="${x.pct >= 90 ? "ok" : ""}" style="width:${x.pct}%"></i></div><b style="width:40px;text-align:right">${x.pct}%</b></div></td>
      <td class="small">${x.opened} de ${r.files}</td><td class="small">${x.done}</td><td class="small">${x.secs ? mmss(x.secs) : "—"}</td><td class="small muted">${x.last_at ? fmtDate(x.last_at) : "nunca"}</td></tr>`).join("")}</tbody></table>` : '<div class="empty">Nenhuma pessoa cadastrada.</div>'}</div>`;
}
async function libPerson(uid) {
  const r = await api(`/lib-report/${uid}`);
  openModal(`${IC.eye} ${esc(r.user.name)} <span class="sub">${esc(r.user.unit_name || "Franqueadora")}</span>`, r.items.length ? `<table class="fit"><thead><tr><th>Arquivo</th><th style="width:170px">Visto</th><th style="width:110px">Último acesso</th></tr></thead><tbody>
    ${r.items.map(x => `<tr><td><span class="small muted ell">${esc(x.path.join(" › "))}</span><b class="ell">${esc(libBase(x.name))}</b></td>
      <td><div class="bar" style="height:6px;margin:0 0 3px"><i class="${(x.pct || 0) >= 90 ? "ok" : ""}" style="width:${x.pct || 0}%"></i></div><span class="small">${x.pct == null ? "não abriu" : x.pct + "%"}${x.secs ? ` · ${mmss(x.secs)}` : ""}</span></td>
      <td class="small muted">${x.last_at ? fmtDate(x.last_at) : "—"}</td></tr>`).join("")}</tbody></table>` : '<div class="empty">A Biblioteca está vazia.</div>');
}
async function libReport() { const h = await libPeopleHtml(); const bg = openModal(`${IC.eye} Visualizações da Biblioteca`, h); bg.querySelectorAll("[data-pu]").forEach(t => t.onclick = () => libPerson(+t.dataset.pu)); }

/* enviar arquivos ou uma pasta inteira (mantém nomes e subpastas) */
function libPlan(files, isDir) {
  const send = [], skipped = [];
  const rel = f => (isDir ? f.webkitRelativePath : f.name) || f.name;
  const all = new Set(files.map(f => rel(f).toLowerCase()));
  for (const f of files) {
    const r = rel(f), name = r.split("/").pop();
    if (name.startsWith("~$") || name.startsWith(".") || /^thumbs\.db$/i.test(name)) continue;
    if (LIB_SKIP.test(name)) { skipped.push([r, "formato ignorado"]); continue; }
    if (LIB_SHEET.test(name)) { if (f.size > 60e6) { skipped.push([r, "planilha maior que 60 MB"]); continue; } send.push({ f, dirs: r.split("/").slice(0, -1), name, sheet: true }); continue; }
    if (/\.pdf$/i.test(name) && [".xlsx", ".xls", ".xlsm"].some(x => all.has(r.replace(/\.pdf$/i, x).toLowerCase()))) continue; // PDF de planilha: fica só o Excel (que pode baixar)
    if (LIB_OFFICE.test(name)) { const pdf = r.replace(/\.[^.]+$/, ".pdf").toLowerCase(); if (!all.has(pdf)) skipped.push([r, "Office sem PDF — salve como PDF"]); continue; } // já existe o PDF: mostra só ele
    if (!LIB_OK.test(name)) { skipped.push([r, "formato não suportado"]); continue; }
    if (f.size > MAX_VIDEO) { skipped.push([r, "maior que 2 GB"]); continue; }
    send.push({ f, dirs: r.split("/").slice(0, -1), name });
  }
  send.sort((a, b) => (a.dirs.join("/") + "/" + a.name).localeCompare(b.dirs.join("/") + "/" + b.name, "pt", { numeric: true }));
  return { send, skipped };
}
async function libUpload(files, parent, isDir) {
  if (!files.length) return;
  const { send, skipped } = libPlan(files, isDir);
  const total = send.reduce((s, x) => s + x.f.size, 0);
  const top = isDir ? (files[0].webkitRelativePath || "").split("/")[0] : null;
  const bg = openModal(`${IC.upl} Enviar para a Biblioteca`, `
    <p>${isDir ? `Pasta <b>${esc(top)}</b>: ` : ""}<b>${send.length}</b> arquivo(s) · ${libSize(total)}${skipped.length ? ` · <span class="muted">${skipped.length} ignorado(s)</span>` : ""}</p>
    <p class="small muted">Os nomes e as subpastas ficam iguais aos do computador. PowerPoint e Word entram pela versão em PDF que está ao lado deles. Planilhas Excel entram como Excel, e o franqueado pode baixar. Arquivos que já estão na Biblioteca com o mesmo nome e tamanho são pulados.</p>
    ${skipped.length ? `<details class="small"><summary class="muted">Ver ignorados</summary><div class="muted" style="max-height:140px;overflow:auto">${skipped.map(([r, why]) => `${esc(r)} — ${why}`).join("<br>")}</div></details>` : ""}
    <div id="libProg" style="margin-top:10px"></div>`, `<button type="button" class="btn p" id="libGo" ${send.length ? "" : "disabled"}>Enviar</button>`);
  bg.querySelector("#libGo").onclick = async () => {
    const go = bg.querySelector("#libGo"), x = bg.querySelector("[data-x]"), pr = bg.querySelector("#libProg"); go.disabled = true; x.disabled = true;
    const warn = e => { e.preventDefault(); e.returnValue = ""; }; window.addEventListener("beforeunload", warn);
    const folderIds = new Map(), listing = new Map(); let done = 0, ok = 0, skip = 0; const fails = [];
    const ensure = async dirs => { let p = parent; for (let i = 0; i < dirs.length; i++) { const k = dirs.slice(0, i + 1).join("/"); if (!folderIds.has(k)) folderIds.set(k, (await api("/lib/folders", { method: "POST", body: { parent_id: p, name: dirs[i] } })).id); p = folderIds.get(k); } return p; };
    const existing = async fid => { const k = String(fid); if (!listing.has(k)) listing.set(k, (await api(`/lib${fid ? `?parent=${fid}` : ""}`)).items.filter(i => i.type === "file")); return listing.get(k); };
    for (let n = 0; n < send.length; n++) {
      const { f, dirs, name, sheet } = send[n];
      const paint = p => { pr.innerHTML = `<div class="small">${n + 1} de ${send.length} · ${esc([...dirs, name].join(" › "))}</div><div class="bar" style="margin:6px 0"><i style="width:${Math.round((done + f.size * p / 100) / Math.max(1, total) * 100)}%"></i></div><div class="small muted">${libSize(done + f.size * p / 100)} de ${libSize(total)} · arquivo atual ${p}%</div>`; };
      paint(0);
      try {
        const fid = await ensure(dirs);
        if ((await existing(fid)).some(i => i.name === name && i.size === f.size)) { skip++; done += f.size; continue; }
        const up = await uploadFile(f, sheet ? "sheet" : "lesson", null, MAX_VIDEO, paint);
        if (!up) { fails.push(name); done += f.size; continue; }
        await api("/lib/files", { method: "POST", body: { folder_id: fid, name, file_id: up.id } }); ok++;
      } catch (e) { fails.push(name); }
      done += f.size;
    }
    window.removeEventListener("beforeunload", warn); x.disabled = false; go.style.display = "none";
    pr.innerHTML = `<div class="okmsg">Pronto: ${ok} enviado(s)${skip ? `, ${skip} já estavam lá` : ""}${fails.length ? `. <b>${fails.length} falharam</b> (envie de novo: só os que faltam sobem)` : ""}.</div>${fails.length ? `<div class="small muted" style="max-height:120px;overflow:auto">${fails.map(esc).join("<br>")}</div>` : ""}<p class="small muted">Vídeos e PDFs ficam “preparando” alguns minutos enquanto o sistema aplica a marca d'água.</p>`;
    x.onclick = () => { bg.remove(); loadView(); };
  };
}
