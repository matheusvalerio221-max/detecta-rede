/* Assistente IA — configurações: quem recebe as dúvidas sem resposta (por assunto) e quem pode falar com a assistente.
   A ligação com o WhatsApp (Evolution API) e o cérebro (Groq) entram na próxima etapa. */
import { db, all, get, run, log } from "./db.js";
import { HttpError } from "./server.js";
import { isNetwork, can } from "./auth.js";
import { route, bad, fmtPhone, phoneOk, titleCity } from "./routes.js";

export const IA_TOPICS = { todos: "Todos os assuntos", comercial: "Comercial e preço", tecnico: "Técnico e produto", juridico: "Contrato e jurídico", financeiro: "Financeiro e royalties", emergencia: "Emergência e fiscalização", sistema: "Sistema e acesso" };
const onlyHQ = (ctx, edit) => { if (!isNetwork(ctx.user) || (edit && !can(ctx.user, "users", 2))) throw new HttpError(403, "Apenas a franqueadora configura a assistente."); };
const digits = (s) => String(s || "").replace(/\D/g, "");

export function initIa() {
  db.exec(`CREATE TABLE IF NOT EXISTS ia_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, whatsapp TEXT NOT NULL, email TEXT, topics TEXT NOT NULL DEFAULT '["todos"]',
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));`);
  // padroniza telefones já cadastrados: (19) 99999-9999
  try {
    for (const c of all("select id, whatsapp from ia_contacts")) { const f = fmtPhone(c.whatsapp); if (f !== c.whatsapp) run("update ia_contacts set whatsapp=? where id=?", f, c.id); }
    for (const u of all("select id, city from units where city is not null")) { const c = titleCity(u.city); if (c !== u.city) run("update units set city=? where id=?", c, u.id); } // corrige "AMericana", "PEderneiras"
    for (const u of all("select id, phone, contacts from units")) {
      let cs = []; try { cs = JSON.parse(u.contacts || "[]"); } catch {}
      const ns = cs.map(c => ({ ...c, whatsapp: c.whatsapp ? fmtPhone(c.whatsapp) : c.whatsapp })); const ph = u.phone ? fmtPhone(u.phone) : u.phone;
      if (JSON.stringify(ns) !== JSON.stringify(cs) || ph !== u.phone) run("update units set contacts=?, phone=? where id=?", JSON.stringify(ns), ph, u.id);
    }
  } catch (e) { console.error("padronizar telefones", e.message); }
}
const row = (c) => ({ ...c, topics: JSON.parse(c.topics || "[]") });
/* quem recebe uma dúvida de determinado assunto (usado pela assistente) */
export const contactsFor = (topic) => all("select * from ia_contacts where active=1").map(row).filter(c => c.topics.includes("todos") || c.topics.includes(topic));
/* números liberados para falar com a assistente: contatos das unidades marcados "Usa a Assistente IA" */
export function allowedNumbers() {
  const out = [];
  for (const u of all("select id, name, contacts, status from units where status<>'inativa'")) {
    let cs = []; try { cs = JSON.parse(u.contacts || "[]"); } catch {}
    for (const c of cs) if (c.ia && digits(c.whatsapp).length >= 10) out.push({ unit_id: u.id, unit_name: u.name, name: c.name, role: c.role, whatsapp: c.whatsapp, digits: digits(c.whatsapp) });
  }
  return out;
}

const body = (b) => {
  const name = String(b.name || "").trim(); if (!name) bad("Informe o nome.");
  if (!phoneOk(b.whatsapp)) bad("WhatsApp incompleto. Use DDD + número, ex.: (19) 99999-9999.");
  const topics = (Array.isArray(b.topics) ? b.topics : []).filter(t => IA_TOPICS[t]); if (!topics.length) bad("Escolha ao menos um assunto.");
  return [name.slice(0, 80), fmtPhone(b.whatsapp).slice(0, 30), String(b.email || "").trim().slice(0, 120) || null, JSON.stringify(topics.includes("todos") ? ["todos"] : topics), b.active === false ? 0 : 1];
};
route("GET", "/ia", (ctx) => {
  onlyHQ(ctx);
  return { topics: IA_TOPICS, contacts: all("select * from ia_contacts order by active desc, name").map(row), allowed: allowedNumbers(),
    whatsapp: { connected: false, number: null }, can_edit: can(ctx.user, "users", 2) };
});
route("POST", "/ia/contacts", (ctx) => {
  onlyHQ(ctx, true); const v = body(ctx.body);
  const id = run("insert into ia_contacts(name,whatsapp,email,topics,active) values(?,?,?,?,?)", ...v).lastInsertRowid;
  log(ctx.user.id, null, "assistente", `Responsável por dúvidas cadastrado: ${v[0]}`);
  return row(get("select * from ia_contacts where id=?", id));
});
route("PUT", "/ia/contacts/:id", (ctx) => {
  onlyHQ(ctx, true); const c = get("select * from ia_contacts where id=?", ctx.params.id); if (!c) throw new HttpError(404, "Não encontrado.");
  const v = body({ ...row(c), ...ctx.body });
  run("update ia_contacts set name=?, whatsapp=?, email=?, topics=?, active=? where id=?", ...v, c.id);
  return row(get("select * from ia_contacts where id=?", c.id));
});
route("DELETE", "/ia/contacts/:id", (ctx) => {
  onlyHQ(ctx, true); const c = get("select * from ia_contacts where id=?", ctx.params.id); if (!c) throw new HttpError(404, "Não encontrado.");
  run("delete from ia_contacts where id=?", c.id); log(ctx.user.id, null, "assistente", `Responsável por dúvidas removido: ${c.name}`);
});
