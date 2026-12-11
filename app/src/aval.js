/* Avaliações das unidades por link — formulários com evidência (foto da câmera, documento, validade, assinatura)
   Fluxo: franqueadora cria a avaliação (unidade + formulários) -> link /f/<token> -> franqueado responde no celular
   -> envia para revisão -> franqueadora aceita / pede nova foto / marca Não -> fecha -> nota e plano de ação. */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db, all, get, run, log, UPLOAD_DIR } from "./db.js";
import { HttpError } from "./server.js";
import { isNetwork } from "./auth.js";
import { route, bad, scoped } from "./routes.js";
import { enqueue, layout, recipients, mailConfig } from "./mail.js";

const E = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const int = (v, d = 0) => Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d;
const onlyHQ = (ctx) => { if (!isNetwork(ctx.user)) throw new HttpError(403, "Apenas a franqueadora pode fazer isso."); };

/* ---------------- schema ---------------- */
export function initAval() {
db.exec(`
CREATE TABLE IF NOT EXISTS aval_forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, ord INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, description TEXT,
  per TEXT NOT NULL DEFAULT 'unidade', subject_label TEXT, frequency TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS aval_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, form_id INTEGER NOT NULL REFERENCES aval_forms(id) ON DELETE CASCADE, ord INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL, hint TEXT, answer TEXT NOT NULL DEFAULT 'simnao', evidence TEXT NOT NULL DEFAULT 'foto',
  needs_validity INTEGER NOT NULL DEFAULT 0, critical INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS aval_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL UNIQUE, unit_id INTEGER NOT NULL REFERENCES units(id), period TEXT,
  status TEXT NOT NULL DEFAULT 'enviado', created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), due_at TEXT NOT NULL,
  opened_at TEXT, submitted_at TEXT, closed_at TEXT, signer_name TEXT, signed_at TEXT, pct REAL, critical_fail INTEGER NOT NULL DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS aval_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL REFERENCES aval_requests(id) ON DELETE CASCADE,
  form_id INTEGER NOT NULL REFERENCES aval_forms(id), subject TEXT, ord INTEGER NOT NULL DEFAULT 0, pct REAL);
CREATE TABLE IF NOT EXISTS aval_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sheet_id INTEGER NOT NULL REFERENCES aval_sheets(id) ON DELETE CASCADE, item_id INTEGER NOT NULL,
  value TEXT, text_value TEXT, note TEXT, valid_until TEXT, review TEXT, review_comment TEXT, reviewed_by INTEGER, reviewed_at TEXT,
  updated_at TEXT, UNIQUE(sheet_id, item_id));
CREATE INDEX IF NOT EXISTS idx_aval_req_unit ON aval_requests(unit_id);
CREATE INDEX IF NOT EXISTS idx_aval_ans_valid ON aval_answers(valid_until);
`);
{ const fc = all("pragma table_info(files)").map(c => c.name); if (!fc.includes("meta")) db.exec("alter table files add column meta TEXT"); }
seedForms();
}

/* ---------------- formulários padrão (Formulários de Avaliação das Unidades Detecta) ---------------- */
// [texto, evidência, crítico, extra]  evidência: foto | documento | nenhuma ; extra: {answer, validity, hint}
const F = (t, ev = "foto", c = 0, x = {}) => ({ t, ev, c, ...x });
const DEFAULT_FORMS = [
  { code: "veiculo", name: "Veículo", per: "veiculo", subject_label: "Placa do veículo", frequency: "Todo trimestre",
    description: "Um formulário por veículo da unidade. Base: Manual de Abertura Legal (veículo) e auditoria do Manual de Gestão.", items: [
    F("Foto da frente com a placa legível"), F("Lateral com identificação visual Detecta (adesivo ou envelopamento)"),
    F("Compartimento de produtos fechado e separado da cabine", "foto", 1), F("Nenhum produto químico na cabine", "foto", 1),
    F("Produtos presos e embalagens fechadas no compartimento"), F("Kit de emergência: material absorvente, saco para resíduo, luvas"),
    F("Extintor dentro da validade"), F("Fichas de emergência (FDS) dos produtos transportados no veículo"), F("Pneus, lataria e limpeza interna em bom estado"),
    F("Licenciamento (CRLV) do ano", "documento", 0, { validity: 1 }), F("Seguro do veículo", "documento", 0, { validity: 1 }), F("CNH do motorista válida", "documento", 1, { validity: 1 })] },
  { code: "fachada", name: "Fachada e identificação", per: "unidade", frequency: "Todo trimestre",
    description: "Mostra se a unidade está no padrão da marca e fácil de achar pelo cliente.", items: [
    F("Fachada inteira, de frente, com a rua"), F("Placa ou letreiro Detecta no padrão da marca, limpo e legível"), F("Número do imóvel visível"),
    F("Licença sanitária afixada em local visível", "foto", 1), F("Recepção ou escritório limpo e organizado"),
    F("Endereço igual ao do Perfil da Empresa no Google", "foto", 0, { hint: "Foto da tela do perfil no Google" }), F("Horário de atendimento informado na porta ou no perfil")] },
  { code: "armazem", name: "Armazém de inseticidas", per: "unidade", frequency: "Todo trimestre",
    description: "Requisitos mínimos do Manual de Abertura Legal, da Portaria CVS 9/2000 e da RDC Anvisa 622/2022.", items: [
    F("Armazém exclusivo para produtos, separado do escritório e da copa", "foto", 1), F("Porta com tranca e placa de identificação e de perigo"), F("Ventilação e iluminação adequadas"),
    F("Prateleiras organizadas, produtos fora do chão"), F("Só produtos registrados e aprovados pela franqueadora", "foto", 1, { hint: "Foto dos rótulos" }), F("Nenhum produto vencido", "foto", 1),
    F("Inflamáveis em recinto separado"), F("FDS de todos os produtos acessíveis no local"), F("Material para conter vazamento (absorvente, pá, saco)"),
    F("Controle de entrada e saída de produtos atualizado", "foto", 0, { hint: "Foto da planilha ou do sistema" }), F("Equipamentos de aplicação guardados limpos, fora do armazém de produtos"),
    F("Embalagens vazias lavadas conforme o fabricante e separadas para devolução"), F("Comprovante de devolução das embalagens vazias", "documento")] },
  { code: "lavagem", name: "Área de lavagem e diluição", per: "unidade", frequency: "Todo trimestre",
    description: "Área onde os produtos são diluídos e os equipamentos lavados, conforme o Manual de Abertura Legal.", items: [
    F("Bancada lisa, impermeável e resistente a solventes"), F("Tanque com parede lisa e piso impermeável, revestidos até 2 m"),
    F("Chuveiro com lava-olhos de emergência funcionando", "foto", 1, { hint: "Vídeo curto ou foto com a água saindo" }), F("Água de lavagem recolhida e destinada como no projeto da unidade"),
    F("Copos medidores e balança limpos e identificados"), F("EPI de diluição disponível no local (luva, óculos, avental, máscara)"),
    F("Vestiário com chuveiro e armário de 2 compartimentos (roupa limpa e roupa de trabalho)"), F("Sem alimento, bebida ou objeto pessoal na área")] },
  { code: "epi", name: "Entrega de EPI", per: "colaborador", subject_label: "Nome do colaborador", frequency: "Na admissão e em cada troca",
    description: "Uma ficha por colaborador de campo. Substitui a ficha de papel: o colaborador assina na tela do celular.", items: [
    F("Função e data de admissão do colaborador", "nenhuma", 0, { answer: "texto" }),
    F("EPIs entregues: respirador, filtros, óculos, luvas, macacão ou uniforme, botina, avental", "foto", 1, { hint: "Foto do colaborador equipado" }),
    F("Número do CA de cada EPI", "nenhuma", 0, { answer: "texto" }), F("Data da próxima troca (filtros e luvas)", "nenhuma", 0, { answer: "data" }),
    F("Assinatura do colaborador", "nenhuma", 1, { answer: "assinatura" }), F("Treinamento de uso e conservação do EPI feito", "nenhuma"),
    F("EPIs atuais em bom estado (sem rasgo, filtro na validade)")] },
  { code: "documentos", name: "Documentos da unidade", per: "unidade", frequency: "Na abertura e quando vencer",
    description: "Cada documento entra com a data de validade. O sistema avisa 30 dias antes de vencer.", items: [
    F("Licença sanitária para controle de vetores e pragas", "documento", 1, { validity: 1 }), F("Certidão de responsabilidade técnica no conselho (PF e PJ)", "documento", 1, { validity: 1 }),
    F("Licença ou dispensa da Cetesb", "documento", 0, { validity: 1 }), F("AVCB ou CLCB do Corpo de Bombeiros", "documento", 0, { validity: 1 }),
    F("Alvará de funcionamento", "documento", 0, { validity: 1 }), F("Cartão CNPJ com os CNAEs da rede", "documento"), F("Contrato social atualizado", "documento"),
    F("Certificado digital A1", "nenhuma", 0, { validity: 1 }), F("PGR e PCMSO da empresa de segurança do trabalho", "documento", 0, { validity: 1 })] },
  { code: "treinamentos", name: "Treinamentos dos colaboradores", per: "colaborador", subject_label: "Nome do colaborador", frequency: "Na admissão e todo trimestre",
    description: "Uma ficha por colaborador. O que foi feito na Universidade Detecta a franqueadora confere no sistema; o resto o franqueado comprova.", items: [
    F("Trilha obrigatória da Universidade concluída", "nenhuma", 1, { hint: "A franqueadora confere no relatório da Universidade" }),
    F("Treinamento de segurança do trabalho e uso de EPI", "documento", 1, { hint: "Certificado ou lista de presença" }), F("Ordem de serviço da NR-1 da função, assinada", "documento"),
    F("Treinamento nos POPs dos serviços que executa", "documento", 0, { hint: "Lista de presença" }), F("Reciclagem do trimestre (Manual de Gestão)", "nenhuma", 0, { hint: "A franqueadora confere no relatório da Universidade" }),
    F("Direção defensiva ou transporte de produtos, para quem dirige", "documento", 0, { hint: "Certificado. Marque N/A se o colaborador não dirige." })] },
  { code: "aso", name: "ASO e saúde ocupacional", per: "colaborador", subject_label: "Nome do colaborador", frequency: "Na admissão e no vencimento",
    description: "Uma ficha por colaborador. Resultados de saúde não entram no sistema: só apto e a validade (LGPD).", items: [
    F("ASO admissional com \"apto\" para a função", "documento", 1), F("ASO periódico dentro do prazo do PCMSO", "documento", 1, { validity: 1 }),
    F("Exames complementares pedidos no PCMSO feitos", "nenhuma"), F("ASO de retorno ao trabalho, quando houve afastamento", "documento", 0, { hint: "Marque N/A se não houve afastamento." }),
    F("Eventos de SST enviados ao eSocial", "documento", 0, { hint: "Comprovante da contabilidade ou da empresa de SST" })] },
];
function seedForms() {
  DEFAULT_FORMS.forEach((f, i) => {
    if (get("select 1 from aval_forms where code=?", f.code)) return;
    const id = run("insert into aval_forms(code,ord,name,description,per,subject_label,frequency) values(?,?,?,?,?,?,?)", f.code, i + 1, f.name, f.description, f.per, f.subject_label || null, f.frequency).lastInsertRowid;
    f.items.forEach((it, j) => run("insert into aval_items(form_id,ord,text,hint,answer,evidence,needs_validity,critical) values(?,?,?,?,?,?,?,?)",
      id, j + 1, it.t, it.hint || null, it.answer || "simnao", it.ev, it.validity ? 1 : 0, it.c ? 1 : 0));
  });
}

/* ---------------- regras ---------------- */
const STATUS = { enviado: "Link enviado", respondendo: "Respondendo", em_revisao: "Em revisão", correcao: "Correção pedida", fechado: "Fechada" };
const expired = (r) => ["enviado", "respondendo", "correcao"].includes(r.status) && get("select datetime('now') > ? x", r.due_at).x;
const scoreable = (it) => it.answer === "simnao";

function loadRequest(id) {
  const r = get("select r.*, un.name unit_name, un.city unit_city, u.name created_by_name from aval_requests r join units un on un.id=r.unit_id left join users u on u.id=r.created_by where r.id=?", id);
  if (!r) throw new HttpError(404, "Avaliação não encontrada.");
  r.expired = !!expired(r);
  const sheets = all("select s.*, f.code, f.name form_name, f.per, f.subject_label, f.description form_description, f.ord form_ord from aval_sheets s join aval_forms f on f.id=s.form_id where s.request_id=? order by f.ord, s.ord, s.id", r.id);
  const items = all("select * from aval_items where form_id in (select form_id from aval_sheets where request_id=?) order by ord, id", r.id);
  const answers = all("select a.* from aval_answers a join aval_sheets s on s.id=a.sheet_id where s.request_id=?", r.id);
  const files = all("select id, ref_id, filename, mime, size, meta, created_at from files where kind='aval' and ref_id in (select a.id from aval_answers a join aval_sheets s on s.id=a.sheet_id where s.request_id=?) order by id", r.id)
    .map(f => ({ ...f, meta: f.meta ? JSON.parse(f.meta) : null }));
  for (const s of sheets) {
    s.items = items.filter(i => i.form_id === s.form_id && (i.active || answers.some(a => a.sheet_id === s.id && a.item_id === i.id))).map(i => {
      const a = answers.find(x => x.sheet_id === s.id && x.item_id === i.id) || {};
      return { ...i, answer_id: a.id, value: a.value ?? null, text_value: a.text_value ?? null, note: a.note ?? null, valid_until: a.valid_until ?? null,
        review: a.review ?? null, review_comment: a.review_comment ?? null, files: files.filter(f => f.ref_id === a.id) };
    });
  }
  r.sheets = sheets;
  r.progress = progressOf(r);
  return r;
}
function itemDone(it) {
  if (it.answer === "texto" || it.answer === "data") return !!(it.text_value && String(it.text_value).trim());
  if (it.answer === "assinatura") return it.files.length > 0;
  if (!it.value) return false;
  if (it.value === "sim" && it.evidence !== "nenhuma" && !it.files.length) return false;
  if (it.value === "sim" && it.needs_validity && !it.valid_until) return false;
  if (it.value === "nao" && !(it.note && it.note.trim())) return false;
  return true;
}
function progressOf(r) {
  let total = 0, done = 0, sim = 0, nao = 0, review = { aceito: 0, nova_foto: 0, nao: 0, pendente: 0 }, critNao = 0;
  for (const s of r.sheets) for (const it of s.items) {
    if (!it.active && !it.answer_id) continue;
    total++; if (itemDone(it)) done++;
    const v = finalValue(it);
    if (scoreable(it)) { if (v === "sim") sim++; if (v === "nao") { nao++; if (it.critical) critNao++; } }
    if (it.answer_id && (it.value || it.text_value || it.files.length)) review[!it.review || it.review === "corrigido" ? "pendente" : it.review]++;
  }
  return { total, done, pct: (sim + nao) ? Math.round(sim / (sim + nao) * 1000) / 10 : null, sim, nao, critical_nao: critNao, review };
}
const finalValue = (it) => it.review === "nao" ? "nao" : it.value;
function sheetPct(s) {
  let sim = 0, nao = 0;
  for (const it of s.items) if (scoreable(it)) { const v = finalValue(it); if (v === "sim") sim++; else if (v === "nao") nao++; }
  return (sim + nao) ? Math.round(sim / (sim + nao) * 1000) / 10 : null;
}
function ensureAnswers(sheetId, formId) {
  for (const it of all("select id from aval_items where form_id=? and active=1", formId)) run("insert or ignore into aval_answers(sheet_id,item_id) values(?,?)", sheetId, it.id);
}
const baseUrl = (ctx) => {
  const host = String(ctx.headers?.host || "").replace(/[^\w.:-]/g, "");
  return (host && !/^(localhost|127\.)/.test(host) ? `https://${host}` : (mailConfig().site || `http://${host}`)).replace(/\/$/, "");
};
const linkOf = (ctx, r) => `${baseUrl(ctx)}/f/${r.token}`;

/* ---------------- franqueadora ---------------- */
route("GET", "/aval/forms", (ctx) => {
  const forms = all("select * from aval_forms order by ord, id");
  const items = all("select * from aval_items where active=1 order by ord, id");
  return forms.map(f => ({ ...f, items: items.filter(i => i.form_id === f.id) }));
});
route("POST", "/aval/forms", (ctx) => { // novo formulário (franqueadora)
  onlyHQ(ctx); const b = ctx.body; if (!b.name?.trim()) bad("Informe o nome do formulário.");
  const per = ["unidade", "veiculo", "colaborador"].includes(b.per) ? b.per : "unidade";
  const ord = (get("select max(ord) m from aval_forms").m || 0) + 1;
  const id = run("insert into aval_forms(code,ord,name,description,per,subject_label,frequency) values(?,?,?,?,?,?,?)", "custom-" + Date.now(), ord, b.name.trim(), b.description || null, per,
    per === "veiculo" ? "Placa do veículo" : per === "colaborador" ? "Nome do colaborador" : null, b.frequency || null).lastInsertRowid;
  run("insert into aval_items(form_id,ord,text,answer,evidence) values(?,1,?,'simnao','foto')", id, "Primeiro item (edite este texto)");
  log(ctx.user.id, null, "avaliacao", `Formulário de avaliação criado: ${b.name.trim()}`);
  return get("select * from aval_forms where id=?", id);
});
route("PUT", "/aval/forms/:id", (ctx) => { // edição dos itens de um formulário (franqueadora)
  onlyHQ(ctx); const f = get("select * from aval_forms where id=?", ctx.params.id); if (!f) throw new HttpError(404, "Formulário não encontrado.");
  const b = ctx.body; if (!b.name?.trim()) bad("Informe o nome do formulário.");
  run("update aval_forms set name=?, description=?, frequency=?, active=? where id=?", b.name.trim(), b.description || null, b.frequency || null, b.active === false ? 0 : 1, f.id);
  if (Array.isArray(b.items)) {
    const keep = [];
    b.items.forEach((it, i) => {
      if (!it.text?.trim()) return;
      const v = [i + 1, it.text.trim(), it.hint?.trim() || null, ["simnao", "texto", "data", "assinatura"].includes(it.answer) ? it.answer : "simnao",
        ["foto", "documento", "nenhuma"].includes(it.evidence) ? it.evidence : "foto", it.needs_validity ? 1 : 0, it.critical ? 1 : 0];
      if (it.id && get("select 1 from aval_items where id=? and form_id=?", it.id, f.id)) { run("update aval_items set ord=?,text=?,hint=?,answer=?,evidence=?,needs_validity=?,critical=?,active=1 where id=?", ...v, it.id); keep.push(it.id); }
      else keep.push(run("insert into aval_items(form_id,ord,text,hint,answer,evidence,needs_validity,critical) values(?,?,?,?,?,?,?,?)", f.id, ...v).lastInsertRowid);
    });
    if (!keep.length) bad("O formulário precisa de ao menos um item.");
    run(`update aval_items set active=0 where form_id=? and id not in (${keep.map(() => "?").join(",")})`, f.id, ...keep);
  }
  log(ctx.user.id, null, "avaliacao", `Formulário de avaliação editado: ${b.name.trim()}`);
  return { ok: true };
});

route("GET", "/aval/requests", (ctx) => {
  const net = isNetwork(ctx.user);
  const rows = all(`select r.*, un.name unit_name, (select group_concat(f.ord) from (select distinct form_id from aval_sheets where request_id=r.id) x join aval_forms f on f.id=x.form_id) forms
    from aval_requests r join units un on un.id=r.unit_id ${net ? "" : "where r.unit_id=?"} order by case r.status when 'em_revisao' then 0 when 'correcao' then 1 when 'respondendo' then 2 when 'enviado' then 3 else 4 end, r.created_at desc, r.id desc limit 300`, ...(net ? [] : [ctx.user.unit_id]));
  return rows.map(r => { const full = loadRequest(r.id); return { ...r, token: net || r.unit_id === ctx.user.unit_id ? r.token : undefined, expired: full.expired, progress: full.progress, forms: (r.forms || "").split(",").map(Number).sort((a, b) => a - b) }; });
});
route("GET", "/aval/requests/:id", (ctx) => {
  const r = loadRequest(int(ctx.params.id)); scoped(ctx, r.unit_id); r.link = linkOf(ctx, r); return r;
});
route("POST", "/aval/requests", (ctx) => {
  onlyHQ(ctx); const b = ctx.body;
  const unit = get("select * from units where id=?", int(b.unit_id)); if (!unit) bad("Escolha a unidade.");
  const forms = (b.form_ids || []).map(Number).filter(Boolean); if (!forms.length) bad("Escolha ao menos um formulário.");
  const days = Math.max(1, Math.min(60, int(b.due_days, 7)));
  const token = crypto.randomBytes(18).toString("base64url");
  const id = run("insert into aval_requests(token,unit_id,period,created_by,due_at,note) values(?,?,?,?,datetime('now',?),?)", token, unit.id, b.period || null, ctx.user.id, `+${days} days`, b.note || null).lastInsertRowid;
  for (const fid of forms) {
    const f = get("select * from aval_forms where id=? and active=1", fid); if (!f) continue;
    const s = run("insert into aval_sheets(request_id,form_id,ord) values(?,?,0)", id, f.id).lastInsertRowid; ensureAnswers(s, f.id);
  }
  const r = loadRequest(id); const link = linkOf(ctx, r);
  log(ctx.user.id, unit.id, "avaliacao", `Avaliação enviada para ${unit.name} (${r.sheets.length} formulário${r.sheets.length > 1 ? "s" : ""})`, `aval:${id}`);
  if (b.email !== false) {
    const to = [...recipients.unit(unit.id), unit.email].filter(Boolean);
    enqueue(to, `Avaliação da unidade — responda até ${new Date(r.due_at.replace(" ", "T") + "Z").toLocaleDateString("pt-BR")}`,
      layout("Avaliação da unidade", `<p>A franqueadora enviou a avaliação <b>${E(b.period || "da unidade")}</b> para a <b>${E(unit.name)}</b>, com ${r.sheets.map(s => E(s.form_name)).join(", ")}.</p>
      <p>Abra o link no celular, marque cada item e tire as fotos na hora. Não precisa instalar nada.</p>
      <p style="margin:20px 0"><a href="${link}" style="background:#00A651;color:#fff;text-decoration:none;padding:12px 18px;border-radius:10px;display:inline-block;font-weight:bold">Responder avaliação</a></p>
      <p style="font-size:12px;color:#5A6380">Se o botão não abrir, copie no navegador: ${E(link)}</p>`), `Avaliação da unidade: ${link}`, `aval:${id}`);
  }
  let wa = null;
  if (b.whatsapp) { // manda o link pela assistente: grupo da unidade (se ativo) ou WhatsApp dos contatos
    const msg = `📋 *Avaliação da unidade — ${unit.name}*\n\nA franqueadora enviou a avaliação ${b.period || "da unidade"} (${r.sheets.map(s => s.form_name).join(", ")}).\nAbra no celular, marque cada item e tire as fotos na hora (não precisa instalar nada).\nPrazo: ${new Date(r.due_at.replace(" ", "T") + "Z").toLocaleDateString("pt-BR")}.\n\n${link}`;
    const grp = (() => { try { return get("select jid from wa_groups where unit_id=? and active=1 limit 1", unit.id); } catch { return null; } })();
    let cs = []; try { cs = JSON.parse(unit.contacts || "[]"); } catch {}
    const phones = grp ? [grp.jid] : [...new Set([...cs.map(c => c.whatsapp), unit.phone].map(p => String(p || "").replace(/\D/g, "")).filter(p => p.length >= 10))];
    wa = phones.length ? (grp ? "grupo" : "contatos") : "sem_numero";
    if (phones.length) import("./whatsapp.js").then(async ({ sendText }) => { for (const n of phones) { try { await sendText(n, msg); } catch (e) { console.error("aval whatsapp", e.message); } } });
  }
  return { ...r, link, wa };
});
route("PATCH", "/aval/requests/:id", (ctx) => { // prorrogar, devolver para correção, reabrir
  onlyHQ(ctx); const r = loadRequest(int(ctx.params.id)); const b = ctx.body;
  if (b.extend_days) { const d = Math.max(1, Math.min(60, int(b.extend_days))); run("update aval_requests set due_at=datetime(max(due_at, datetime('now')), ?) where id=?", `+${d} days`, r.id); log(ctx.user.id, r.unit_id, "avaliacao", `Prazo da avaliação prorrogado em ${d} dia(s)`, `aval:${r.id}`); }
  if (b.action === "correcao") {
    if (r.status !== "em_revisao") bad("Só é possível devolver uma avaliação em revisão.");
    if (!r.progress.review.nova_foto) bad("Marque ao menos um item com \"Pedir nova foto\" antes de devolver.");
    run("update aval_requests set status='correcao', due_at=max(due_at, datetime('now','+3 days')) where id=?", r.id);
    log(ctx.user.id, r.unit_id, "avaliacao", `Avaliação devolvida para correção (${r.progress.review.nova_foto} item(ns))`, `aval:${r.id}`);
    const unit = get("select * from units where id=?", r.unit_id); const link = linkOf(ctx, r);
    enqueue([...recipients.unit(unit.id), unit.email].filter(Boolean), "Avaliação: a franqueadora pediu nova foto",
      layout("Correção na avaliação", `<p>A franqueadora pediu nova evidência em <b>${r.progress.review.nova_foto}</b> item(ns) da avaliação da <b>${E(unit.name)}</b>. Os itens estão marcados em amarelo, com o comentário.</p><p><a href="${link}" style="background:#00A651;color:#fff;text-decoration:none;padding:12px 18px;border-radius:10px;display:inline-block;font-weight:bold">Corrigir agora</a></p>`), `Correção pedida: ${link}`, `aval:${r.id}`);
  }
  if (b.action === "reabrir" && r.status === "fechado") { run("update aval_requests set status='em_revisao', closed_at=null where id=?", r.id); run("delete from tasks where source='avaliacao' and source_ref=? and status<>'concluida'", `aval:${r.id}`); }
  return loadRequest(r.id);
});
route("POST", "/aval/answers/:id/review", (ctx) => {
  onlyHQ(ctx); const a = get("select a.*, s.request_id from aval_answers a join aval_sheets s on s.id=a.sheet_id where a.id=?", int(ctx.params.id)); if (!a) throw new HttpError(404, "Item não encontrado.");
  const r = get("select * from aval_requests where id=?", a.request_id); if (r.status === "fechado") bad("Avaliação fechada. Reabra para alterar.");
  const rv = ctx.body.review; if (![null, "aceito", "nova_foto", "nao"].includes(rv)) bad("Revisão inválida.");
  if (rv === "nova_foto" && !ctx.body.comment?.trim()) bad("Escreva o que o franqueado precisa corrigir.");
  run("update aval_answers set review=?, review_comment=?, reviewed_by=?, reviewed_at=datetime('now') where id=?", rv, ctx.body.comment?.trim() || null, ctx.user.id, a.id);
  return { ok: true };
});
route("POST", "/aval/requests/:id/accept-pending", (ctx) => { // aceita de uma vez tudo que ainda não foi revisado
  onlyHQ(ctx); const r = loadRequest(int(ctx.params.id)); if (r.status !== "em_revisao") bad("A avaliação precisa estar em revisão.");
  let n = 0;
  for (const s of r.sheets) for (const it of s.items) if (it.answer_id && (!it.review || it.review === "corrigido") && (it.value || it.text_value || it.files.length)) { run("update aval_answers set review='aceito', reviewed_by=?, reviewed_at=datetime('now') where id=?", ctx.user.id, it.answer_id); n++; }
  return { accepted: n };
});
route("POST", "/aval/requests/:id/close", (ctx) => {
  onlyHQ(ctx); const r = loadRequest(int(ctx.params.id));
  if (r.status !== "em_revisao") bad("Só é possível fechar uma avaliação que o franqueado já enviou.");
  if (r.progress.review.nova_foto) bad("Há itens com nova foto pedida. Devolva ao franqueado ou mude a revisão.");
  if (r.progress.review.pendente) bad(`Revise todos os itens antes de fechar (${r.progress.review.pendente} pendente${r.progress.review.pendente > 1 ? "s" : ""}). Use "Aceitar pendentes" se estiver tudo certo.`);
  for (const s of r.sheets) run("update aval_sheets set pct=? where id=?", sheetPct(s), s.id);
  const p = r.progress;
  run("update aval_requests set status='fechado', closed_at=datetime('now'), pct=?, critical_fail=? where id=?", p.pct, p.critical_nao ? 1 : 0, r.id);
  // plano de ação: cada item crítico com Não vira tarefa (30 dias, Manual de Gestão seção 7); demais Não ficam listados na avaliação
  const owner = get("select id from users where unit_id=? and role_key='franqueado' and active=1 order by id limit 1", r.unit_id)?.id || ctx.user.id;
  let tasks = 0;
  for (const s of r.sheets) for (const it of s.items) if (finalValue(it) === "nao" && (it.critical || ctx.body.all_tasks)) {
    run("insert into tasks(title,description,source,source_ref,unit_id,assigned_to,created_by,priority,due_date) values(?,?,?,?,?,?,?,?,date('now','+30 days'))",
      `Plano de ação: ${it.text}`.slice(0, 140), `Avaliação "${s.form_name}"${s.subject ? " · " + s.subject : ""}${it.critical ? " · item crítico" : ""}. ${it.note ? "Obs. do franqueado: " + it.note + ". " : ""}${it.review_comment ? "Franqueadora: " + it.review_comment : ""}`.trim(),
      "avaliacao", `aval:${r.id}`, r.unit_id, owner, ctx.user.id, it.critical ? "alta" : "media");
    tasks++;
  }
  log(ctx.user.id, r.unit_id, "avaliacao", `Avaliação fechada: ${p.pct ?? "—"}%${p.critical_nao ? ` · ${p.critical_nao} item crítico com Não` : ""}${tasks ? ` · ${tasks} ação(ões) no plano` : ""}`, `aval:${r.id}`);
  return { ...loadRequest(r.id), tasks_created: tasks };
});
route("DELETE", "/aval/requests/:id", (ctx) => {
  onlyHQ(ctx); const r = get("select * from aval_requests where id=?", int(ctx.params.id)); if (!r) throw new HttpError(404, "Avaliação não encontrada.");
  for (const f of all("select * from files where kind='aval' and ref_id in (select a.id from aval_answers a join aval_sheets s on s.id=a.sheet_id where s.request_id=?)", r.id)) { run("delete from files where id=?", f.id); try { fs.unlinkSync(path.join(UPLOAD_DIR, f.stored)); } catch {} }
  run("delete from aval_answers where sheet_id in (select id from aval_sheets where request_id=?)", r.id); run("delete from aval_sheets where request_id=?", r.id); run("delete from aval_requests where id=?", r.id);
  log(ctx.user.id, r.unit_id, "avaliacao", "Avaliação excluída", `aval:${r.id}`);
});
route("GET", "/aval/files/:id", (ctx) => { // evidência vista no sistema (login)
  const f = get("select f.*, s.request_id from files f join aval_answers a on a.id=f.ref_id join aval_sheets s on s.id=a.sheet_id where f.id=? and f.kind='aval'", int(ctx.params.id));
  if (!f) throw new HttpError(404, "Arquivo não encontrado."); scoped(ctx, get("select unit_id from aval_requests where id=?", f.request_id).unit_id);
  return { __file: path.join(UPLOAD_DIR, f.stored), mime: f.mime, filename: f.filename, inline: ctx.query.dl === undefined, cache: "private, max-age=600" };
});

/* vencimentos: última validade lançada de cada documento/item por unidade */
export function validades(unitId = null, days = 30) {
  const rows = all(`select a.valid_until, a.id answer_id, i.text, i.id item_id, s.subject, f.name form_name, r.unit_id, un.name unit_name, r.id request_id, coalesce(r.submitted_at, r.created_at) at
    from aval_answers a join aval_items i on i.id=a.item_id join aval_sheets s on s.id=a.sheet_id join aval_forms f on f.id=s.form_id join aval_requests r on r.id=s.request_id join units un on un.id=r.unit_id
    where a.valid_until is not null and r.status in ('em_revisao','correcao','fechado') ${unitId ? "and r.unit_id=" + Number(unitId) : ""} order by at desc`);
  const seen = new Set(), out = [];
  const lim = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
  for (const x of rows) { const k = `${x.unit_id}|${x.item_id}|${(x.subject || "").toLowerCase()}`; if (seen.has(k)) continue; seen.add(k); if (x.valid_until <= lim) out.push(x); }
  for (const u of all(`select id, name, licenca_num, licenca_validade from units where licenca_validade is not null and licenca_validade<>'' and status<>'inativa' ${unitId ? "and id=" + Number(unitId) : ""}`))
    if (u.licenca_validade <= lim) out.push({ valid_until: u.licenca_validade, text: `Licença sanitária${u.licenca_num ? " nº " + u.licenca_num : ""}`, form_name: "Cadastro da unidade", subject: null, unit_id: u.id, unit_name: u.name });
  return out.sort((a, b) => a.valid_until.localeCompare(b.valid_until));
}
route("GET", "/aval/validades", (ctx) => validades(isNetwork(ctx.user) ? (ctx.query.unit_id ? int(ctx.query.unit_id) : null) : ctx.user.unit_id, int(ctx.query.days, 30)));

/* ---------------- link público do franqueado (sem login, só com o token) ---------------- */
function byToken(token, forWrite = false) {
  const r0 = get("select id from aval_requests where token=?", String(token || ""));
  if (!r0) throw new HttpError(404, "Link inválido. Peça um novo link à franqueadora.");
  const r = loadRequest(r0.id);
  if (forWrite) {
    if (r.status === "fechado") throw new HttpError(409, "Esta avaliação já foi fechada pela franqueadora.");
    if (r.status === "em_revisao") throw new HttpError(409, "Avaliação enviada. Aguarde a revisão da franqueadora.");
    if (r.expired) throw new HttpError(410, "O prazo deste link venceu. Peça à franqueadora para prorrogar.");
  }
  return r;
}
const canEditItem = (r, it) => r.status !== "correcao" || it.review === "nova_foto" || it.review === "corrigido";
const publicView = (r) => ({
  id: r.id, unit_name: r.unit_name, period: r.period, status: r.status, status_label: STATUS[r.status], due_at: r.due_at, expired: r.expired, note: r.note,
  signer_name: r.signer_name, signed_at: r.signed_at, progress: r.progress,
  sheets: r.sheets.map(s => ({ id: s.id, form_id: s.form_id, form_name: s.form_name, form_description: s.form_description, per: s.per, subject_label: s.subject_label, subject: s.subject, form_ord: s.form_ord,
    items: s.items.map(it => ({ id: it.id, answer_id: it.answer_id, ord: it.ord, text: it.text, hint: it.hint, answer: it.answer, evidence: it.evidence, needs_validity: it.needs_validity, critical: it.critical,
      value: it.value, text_value: it.text_value, note: it.note, valid_until: it.valid_until, review: it.review, review_comment: it.review_comment, done: itemDone(it), editable: canEditItem(r, it),
      files: it.files.map(f => ({ id: f.id, mime: f.mime, filename: f.filename, meta: f.meta })) })) })),
});
route("GET", "/pub/aval/:token", (ctx) => {
  const r = byToken(ctx.params.token);
  if (r.status === "enviado") { run("update aval_requests set status='respondendo', opened_at=datetime('now') where id=?", r.id); r.status = "respondendo"; }
  return publicView(r);
}, { auth: false });
route("PUT", "/pub/aval/:token/answers", (ctx) => {
  const r = byToken(ctx.params.token, true);
  const map = new Map(); r.sheets.forEach(s => s.items.forEach(it => it.answer_id && map.set(it.answer_id, it)));
  for (const a of ctx.body.answers || []) {
    const it = map.get(int(a.answer_id)); if (!it || !canEditItem(r, it)) continue;
    const value = ["sim", "nao", "na"].includes(a.value) ? a.value : null;
    const vu = /^\d{4}-\d{2}-\d{2}$/.test(a.valid_until || "") ? a.valid_until : null;
    const tv = a.text_value == null ? null : String(a.text_value).slice(0, 2000);
    run("update aval_answers set value=?, text_value=?, note=?, valid_until=?, updated_at=datetime('now'), review=case when review='nova_foto' then 'corrigido' else review end where id=?",
      value, tv, a.note ? String(a.note).slice(0, 2000) : null, vu, it.answer_id);
  }
  for (const s of ctx.body.subjects || []) { const sh = r.sheets.find(x => x.id === int(s.sheet_id)); if (sh && sh.per !== "unidade") run("update aval_sheets set subject=? where id=?", String(s.subject || "").slice(0, 120) || null, sh.id); }
  return publicView(loadRequest(r.id));
}, { auth: false });
route("POST", "/pub/aval/:token/sheets", (ctx) => { // + outro veículo / outro colaborador
  const r = byToken(ctx.params.token, true); if (r.status === "correcao") bad("Na correção só os itens pedidos podem ser alterados.");
  const base = r.sheets.find(s => s.form_id === int(ctx.body.form_id)); if (!base || base.per === "unidade") bad("Este formulário é único por unidade.");
  if (r.sheets.filter(s => s.form_id === base.form_id).length >= 30) bad("Limite de fichas atingido.");
  const id = run("insert into aval_sheets(request_id,form_id,ord,subject) values(?,?,?,?)", r.id, base.form_id, r.sheets.length, ctx.body.subject ? String(ctx.body.subject).slice(0, 120) : null).lastInsertRowid;
  ensureAnswers(id, base.form_id);
  return publicView(loadRequest(r.id));
}, { auth: false });
route("DELETE", "/pub/aval/:token/sheets/:sid", (ctx) => {
  const r = byToken(ctx.params.token, true); if (r.status === "correcao") bad("Na correção só os itens pedidos podem ser alterados.");
  const s = r.sheets.find(x => x.id === int(ctx.params.sid)); if (!s) throw new HttpError(404, "Ficha não encontrada.");
  if (r.sheets.filter(x => x.form_id === s.form_id).length < 2) bad("Mantenha ao menos uma ficha deste formulário.");
  for (const it of s.items) for (const f of it.files) { const fr = get("select stored from files where id=?", f.id); run("delete from files where id=?", f.id); try { fs.unlinkSync(path.join(UPLOAD_DIR, fr.stored)); } catch {} }
  run("delete from aval_answers where sheet_id=?", s.id); run("delete from aval_sheets where id=?", s.id);
  return publicView(loadRequest(r.id));
}, { auth: false });
const AVAL_MIME = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic", "image/heif": ".heif", "application/pdf": ".pdf", "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm" };
route("POST", "/pub/aval/:token/files", (ctx) => {
  const r = byToken(ctx.params.token, true);
  const aid = int(ctx.query.answer_id); let it = null; r.sheets.forEach(s => s.items.forEach(x => { if (x.answer_id === aid) it = x; }));
  if (!it) bad("Item não encontrado."); if (!canEditItem(r, it)) bad("Este item não pode ser alterado agora.");
  const mime = (ctx.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!AVAL_MIME[mime]) bad("Envie foto (JPG, PNG, HEIC), PDF ou vídeo curto (MP4/MOV).");
  if (!ctx.rawFile?.size) bad("Arquivo vazio.");
  if (/^video\//.test(mime) && ctx.rawFile.size > 60e6) bad("Vídeo muito grande (máx. 60 MB). Grave só alguns segundos.");
  if (!/^video\//.test(mime) && ctx.rawFile.size > 15e6) bad("Arquivo muito grande (máx. 15 MB).");
  if (it.files.length >= 6) bad("Máximo de 6 arquivos por item. Apague um para enviar outro.");
  const meta = { source: ["camera", "arquivo", "assinatura"].includes(ctx.query.source) ? ctx.query.source : "arquivo", received_at: new Date().toISOString() };
  const lat = parseFloat(ctx.query.lat), lng = parseFloat(ctx.query.lng), acc = parseFloat(ctx.query.acc);
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) Object.assign(meta, { lat, lng, acc: Number.isFinite(acc) ? Math.round(acc) : null });
  if (ctx.query.taken_at && !Number.isNaN(Date.parse(ctx.query.taken_at))) meta.taken_at = new Date(ctx.query.taken_at).toISOString();
  if (ctx.query.file_ts && Number.isFinite(+ctx.query.file_ts)) meta.file_ts = new Date(+ctx.query.file_ts).toISOString(); // data de modificação do arquivo no celular
  const stored = crypto.randomUUID() + AVAL_MIME[mime];
  fs.copyFileSync(ctx.rawFile.path, path.join(UPLOAD_DIR, stored));
  const filename = decodeURIComponent(ctx.query.filename || "evidencia").replace(/[\\/:*?"<>|]/g, "_").slice(0, 120);
  run("insert into files(kind,ref_id,user_id,filename,mime,size,stored,meta) values('aval',?,?,?,?,?,?,?)", it.answer_id, null, filename, mime, ctx.rawFile.size, stored, JSON.stringify(meta));
  run("update aval_answers set updated_at=datetime('now'), review=case when review='nova_foto' then 'corrigido' else review end where id=?", it.answer_id);
  return publicView(loadRequest(r.id));
}, { auth: false, raw: true, stream: true, max: 62e6 });
route("DELETE", "/pub/aval/:token/files/:fid", (ctx) => {
  const r = byToken(ctx.params.token, true);
  const f = get("select f.* from files f join aval_answers a on a.id=f.ref_id join aval_sheets s on s.id=a.sheet_id where f.id=? and f.kind='aval' and s.request_id=?", int(ctx.params.fid), r.id);
  if (!f) throw new HttpError(404, "Arquivo não encontrado.");
  let it = null; r.sheets.forEach(s => s.items.forEach(x => { if (x.answer_id === f.ref_id) it = x; })); if (!canEditItem(r, it)) bad("Este item não pode ser alterado agora.");
  run("delete from files where id=?", f.id); try { fs.unlinkSync(path.join(UPLOAD_DIR, f.stored)); } catch {}
  return publicView(loadRequest(r.id));
}, { auth: false });
route("GET", "/pub/aval/:token/files/:fid", (ctx) => {
  const r = byToken(ctx.params.token);
  const f = get("select f.* from files f join aval_answers a on a.id=f.ref_id join aval_sheets s on s.id=a.sheet_id where f.id=? and f.kind='aval' and s.request_id=?", int(ctx.params.fid), r.id);
  if (!f) throw new HttpError(404, "Arquivo não encontrado.");
  return { __file: path.join(UPLOAD_DIR, f.stored), mime: f.mime, filename: f.filename, inline: true, cache: "private, max-age=600" };
}, { auth: false });
route("POST", "/pub/aval/:token/submit", (ctx) => {
  const r = byToken(ctx.params.token, true);
  const name = String(ctx.body.signer_name || "").trim(); if (name.length < 3) bad("Informe seu nome completo para confirmar.");
  if (!ctx.body.agree) bad("Marque a confirmação de que as informações são verdadeiras.");
  const missing = [];
  for (const s of r.sheets) {
    if (s.per !== "unidade" && !(s.subject && s.subject.trim())) missing.push(`${s.form_name}: ${s.subject_label || "identificação"}`);
    for (const it of s.items) if (it.active && !itemDone(it)) missing.push(`${s.form_name}${s.subject ? " (" + s.subject + ")" : ""}: ${it.text}`);
  }
  if (missing.length) throw new HttpError(400, `Faltam ${missing.length} item(ns). Primeiro: ${missing[0]}`);
  run("update aval_requests set status='em_revisao', submitted_at=datetime('now'), signer_name=?, signed_at=datetime('now') where id=?", name.slice(0, 120), r.id);
  log(null, r.unit_id, "avaliacao", `${r.unit_name} enviou a avaliação para revisão (assinado por ${name})`, `aval:${r.id}`);
  enqueue(recipients.network(), `Avaliação enviada: ${r.unit_name}`, layout("Avaliação pronta para revisão", `<p>A <b>${E(r.unit_name)}</b> respondeu a avaliação ${E(r.period || "")} e enviou para revisão.</p>`, { label: "Revisar no sistema", path: "/" }), `${r.unit_name} enviou a avaliação para revisão.`, `aval:${r.id}`);
  return publicView(loadRequest(r.id));
}, { auth: false });

export const avalSummary = (unitId = null) => {
  const w = unitId ? "where r.unit_id=" + Number(unitId) : "";
  const rows = all(`select r.id, r.status, r.due_at, r.unit_id, r.pct, r.critical_fail, r.closed_at, un.name unit_name from aval_requests r join units un on un.id=r.unit_id ${w}`);
  const now = new Date().toISOString().replace("T", " ").slice(0, 19);
  const soon = new Date(Date.now() + 3 * 864e5).toISOString().replace("T", " ").slice(0, 19);
  const open = rows.filter(r => ["enviado", "respondendo", "correcao"].includes(r.status));
  return {
    open: open.length, review: rows.filter(r => r.status === "em_revisao").length,
    overdue: open.filter(r => r.due_at < now).map(r => ({ id: r.id, unit_name: r.unit_name, due_at: r.due_at, status: r.status })),
    due_soon: open.filter(r => r.due_at >= now && r.due_at <= soon).map(r => ({ id: r.id, unit_name: r.unit_name, due_at: r.due_at, status: r.status })),
    in_review: rows.filter(r => r.status === "em_revisao").map(r => ({ id: r.id, unit_name: r.unit_name })),
    last_closed: Object.values(rows.filter(r => r.status === "fechado").sort((a, b) => (b.closed_at || "").localeCompare(a.closed_at || "")).reduce((m, r) => (m[r.unit_id] ||= r, m), {})),
  };
};
