// Tarefas recorrentes: a franqueadora agenda (todo mês, a cada 2, 3, 6 ou 12 meses) e o sistema cria a tarefa
// para cada unidade no dia marcado, avisa por e-mail + WhatsApp e cobra o comprovante até ser enviado.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db, all, get, run, log, UPLOAD_DIR } from "./db.js";
import { HttpError } from "./server.js";
import { isNetwork } from "./auth.js";
import { route, bad, need } from "./routes.js";
import { enqueue, layout, recipients, mailConfig } from "./mail.js";

const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const todayBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const addMonths = (d, n, day) => { const [y, m] = d.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1, 12)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(day, last)); return t.toISOString().slice(0, 10); };
const daysTo = (d) => Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(todayBR() + "T12:00:00Z")) / 864e5);
const br = (d) => String(d || "").slice(0, 10).split("-").reverse().join("/");
const periodOf = (d, every) => { const [y, m] = d.split("-").map(Number); return every === 1 ? `${MES[m - 1]}/${y}` : `${MES[m - 1]}–${MES[(m - 2 + every) % 12]}/${y}`; };
const EVERY = { 1: "todo mês", 2: "a cada 2 meses", 3: "a cada 3 meses (trimestral)", 6: "a cada 6 meses (semestral)", 12: "uma vez por ano" };
const PROOF_EXT = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword", csv: "text/csv", txt: "text/plain" };
const site = () => (mailConfig().site || "https://portaldofranqueado.detecta.com.br").replace(/\/$/, "");

export function initRecur() {
  db.exec(`CREATE TABLE IF NOT EXISTS task_recur (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, every_months INTEGER NOT NULL DEFAULT 1,
    send_day INTEGER NOT NULL DEFAULT 1, due_days INTEGER NOT NULL DEFAULT 5, next_run TEXT NOT NULL, units TEXT NOT NULL DEFAULT 'all', needs_proof INTEGER NOT NULL DEFAULT 1,
    priority TEXT NOT NULL DEFAULT 'alta', active INTEGER NOT NULL DEFAULT 1, last_run TEXT, created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const cols = all("pragma table_info(tasks)").map(c => c.name);
  for (const [c, t] of [["recur_id", "INTEGER"], ["period", "TEXT"], ["needs_proof", "INTEGER NOT NULL DEFAULT 0"], ["proof_at", "TEXT"], ["reminded_on", "TEXT"]]) if (!cols.includes(c)) db.exec(`alter table tasks add column ${c} ${t}`);
  const tick = () => { const h = new Date(Date.now() - 3 * 3600e3).getUTCHours(); if (h >= 8 && h < 20) { runRecur().catch(e => console.error("recorrentes", e.message)); remindProofs().catch(e => console.error("cobrança comprovante", e.message)); } };
  setTimeout(tick, 90e3); setInterval(tick, 60 * 60e3);
}

function unitsOf(r) {
  const act = all("select id, name, contacts, email, phone from units where status<>'inativa' and coalesce(is_hq,0)=0");
  if (r.units === "all") return act;
  let ids = []; try { ids = JSON.parse(r.units); } catch {}
  return act.filter(u => ids.includes(u.id));
}
async function tell(unit, subject, html, text, waText, ref) {
  let cs = []; try { cs = JSON.parse(unit.contacts || "[]"); } catch {}
  const emails = [...new Set([...recipients.unit(unit.id), ...cs.map(c => c.email), unit.email].filter(e => /@/.test(e || "")).map(e => e.trim().toLowerCase()))];
  if (emails.length) enqueue(emails, subject, html, text, ref);
  try {
    const { sendText } = await import("./whatsapp.js");
    const grp = (() => { try { return get("select jid from wa_groups where unit_id=? and active=1 limit 1", unit.id); } catch { return null; } })();
    const to = grp ? [grp.jid] : [...new Set([...cs.map(c => c.whatsapp), unit.phone].map(p => String(p || "").replace(/\D/g, "")).filter(p => p.length >= 10))];
    for (const n of to) { try { await sendText(n, waText); } catch (e) { console.error("tarefa whatsapp", e.message); } }
  } catch {}
}

/* cria as tarefas do período para cada unidade */
async function createFor(r, sendDate) {
  const period = periodOf(sendDate, r.every_months), due = addDays(sendDate, r.due_days), n = [];
  for (const u of unitsOf(r)) {
    if (get("select 1 from tasks where recur_id=? and unit_id=? and period=?", r.id, u.id, period)) continue;
    const id = run("insert into tasks(title,description,source,source_ref,unit_id,assigned_to,created_by,priority,due_date,recur_id,period,needs_proof) values(?,?,'recorrente',?,?,null,?,?,?,?,?,?)",
      `${r.title} — ${period}`, r.description || null, `recur:${r.id}`, u.id, r.created_by, r.priority || "alta", due, r.id, period, r.needs_proof ? 1 : 0).lastInsertRowid;
    const link = `${site()}/#task=${id}`;
    const pede = r.needs_proof ? "Envie o comprovante pelo Portal do Franqueado" : "Conclua pelo Portal do Franqueado";
    await tell(u, `Nova tarefa: ${r.title} — prazo ${br(due)}`,
      layout("Nova tarefa da franqueadora", `<p>Unidade <b>${u.name}</b>:</p><p><b>${r.title}</b> (${period})</p>${r.description ? `<p>${r.description.replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>` : ""}<p>Prazo: <b>${br(due)}</b>. ${pede}.</p>`, { path: link.replace(site(), ""), label: r.needs_proof ? "Enviar comprovante" : "Abrir tarefa" }),
      `${r.title} (${period}) — prazo ${br(due)}. ${pede}: ${link}`,
      `📌 *Nova tarefa — ${u.name}*\n\n*${r.title}* (${period})${r.description ? "\n" + r.description : ""}\n\nPrazo: *${br(due)}*.\n${pede}:\n${link}`, `task:${id}`);
    n.push(u.name);
  }
  return n;
}
export async function runRecur() {
  const today = todayBR(); let total = 0;
  for (const r of all("select * from task_recur where active=1 and next_run<=?", today)) {
    const made = await createFor(r, r.next_run <= today ? today : r.next_run);
    run("update task_recur set last_run=?, next_run=? where id=?", today, (() => { let nx = r.next_run; while (nx <= today) nx = addMonths(nx, r.every_months, r.send_day); return nx; })(), r.id);
    total += made.length;
  }
  return total;
}

/* cobrança: 3 dias antes, véspera, no dia e a cada 2 dias depois de vencer (até 30 dias) */
export async function remindProofs() {
  const today = todayBR();
  const late = [];
  for (const t of all("select t.*, u.name unit_name, u.contacts, u.email, u.phone from tasks t join units u on u.id=t.unit_id where t.needs_proof=1 and t.proof_at is null and t.status<>'concluida' and t.due_date is not null")) {
    const d = daysTo(String(t.due_date).slice(0, 10));
    const hit = d === 3 || d === 1 || d === 0 || (d < 0 && d >= -30 && (-d) % 2 === 0);
    if (!hit || t.reminded_on === today) continue;
    const link = `${site()}/#task=${t.id}`;
    const quando = d > 0 ? `vence em ${d} dia${d === 1 ? "" : "s"} (${br(t.due_date)})` : d === 0 ? "vence HOJE" : `está ATRASADA há ${-d} dias (venceu ${br(t.due_date)})`;
    await tell({ id: t.unit_id, name: t.unit_name, contacts: t.contacts, email: t.email, phone: t.phone }, `${d < 0 ? "ATRASADA: " : "Lembrete: "}${t.title}`,
      layout(d < 0 ? "Comprovante atrasado" : "Lembrete de tarefa", `<p>Unidade <b>${t.unit_name}</b>:</p><p><b>${t.title}</b> ${quando}.</p><p>Envie o comprovante pelo Portal do Franqueado.</p>`, { path: link.replace(site(), ""), label: "Enviar comprovante" }),
      `${t.title} ${quando}. Envie o comprovante: ${link}`,
      `${d < 0 ? "🔴" : "⏰"} *${d < 0 ? "Comprovante atrasado" : "Lembrete"} — ${t.unit_name}*\n\n*${t.title}* ${quando}.\nEnvie o comprovante pelo portal:\n${link}`, `task-rem:${t.id}:${today}`);
    run("update tasks set reminded_on=? where id=?", today, t.id);
    if (d < 0) late.push(t);
  }
  if (late.length) enqueue(recipients.network(), `Comprovantes atrasados hoje (${late.length})`,
    layout("Comprovantes atrasados", `<p>Unidades cobradas hoje:</p><ul>${late.map(t => `<li><b>${t.unit_name}</b>: ${t.title} — venceu ${br(t.due_date)}</li>`).join("")}</ul>`),
    late.map(t => `${t.unit_name}: ${t.title} — venceu ${br(t.due_date)}`).join("\n"), `task-late:${today}`);
}

/* ---------- rotas: modelos recorrentes (franqueadora) ---------- */
const onlyHQ = (ctx) => { if (!isNetwork(ctx.user)) throw new HttpError(403, "Apenas a franqueadora."); need(ctx, "tasks", 1); };
const clean = (b) => {
  const title = String(b.title || "").trim(); if (!title) bad("Informe o título.");
  const every = [1, 2, 3, 6, 12].includes(+b.every_months) ? +b.every_months : bad("Escolha a frequência.");
  const day = Math.max(1, Math.min(28, Math.round(+b.send_day || 1))), due = Math.max(1, Math.min(31, Math.round(+b.due_days || 5)));
  const first = /^\d{4}-\d{2}-\d{2}$/.test(b.first_date || "") ? b.first_date : bad("Informe a data do primeiro envio.");
  const units = b.units === "all" ? "all" : JSON.stringify((Array.isArray(b.units) ? b.units : []).map(Number).filter(Boolean));
  if (units === "[]") bad("Escolha ao menos uma unidade.");
  return { title: title.slice(0, 140), description: String(b.description || "").trim().slice(0, 2000) || null, every, day, due, first, units, needs_proof: b.needs_proof === false ? 0 : 1, priority: ["baixa", "media", "alta"].includes(b.priority) ? b.priority : "alta", active: b.active === false ? 0 : 1 };
};
route("GET", "/tasks/recur", (ctx) => {
  onlyHQ(ctx);
  return all("select r.*, (select count(*) from tasks t where t.recur_id=r.id) created, (select count(*) from tasks t where t.recur_id=r.id and t.needs_proof=1 and t.proof_at is null and t.status<>'concluida' and t.due_date<date('now','-3 hours')) late from task_recur r order by r.active desc, r.title")
    .map(r => ({ ...r, every_label: EVERY[r.every_months] }));
});
route("POST", "/tasks/recur", (ctx) => {
  onlyHQ(ctx); const c = clean(ctx.body || {});
  const id = run("insert into task_recur(title,description,every_months,send_day,due_days,next_run,units,needs_proof,priority,active,created_by) values(?,?,?,?,?,?,?,?,?,?,?)",
    c.title, c.description, c.every, c.day, c.due, c.first, c.units, c.needs_proof, c.priority, c.active, ctx.user.id).lastInsertRowid;
  log(ctx.user.id, null, "tarefa", `Tarefa recorrente criada: ${c.title} (${EVERY[c.every]})`, `recur:${id}`);
  if (c.first <= todayBR()) runRecur().catch(() => {});
  return get("select * from task_recur where id=?", id);
});
route("PUT", "/tasks/recur/:id", (ctx) => {
  onlyHQ(ctx); const r = get("select * from task_recur where id=?", ctx.params.id); if (!r) throw new HttpError(404, "Não encontrada.");
  const c = clean(ctx.body || {});
  run("update task_recur set title=?,description=?,every_months=?,send_day=?,due_days=?,next_run=?,units=?,needs_proof=?,priority=?,active=? where id=?", c.title, c.description, c.every, c.day, c.due, c.first, c.units, c.needs_proof, c.priority, c.active, r.id);
  if (c.active && c.first <= todayBR()) runRecur().catch(() => {});
  return get("select * from task_recur where id=?", r.id);
});
route("DELETE", "/tasks/recur/:id", (ctx) => { onlyHQ(ctx); run("delete from task_recur where id=?", ctx.params.id); return { ok: true }; }); // as tarefas já criadas continuam
route("POST", "/tasks/recur/:id/now", async (ctx) => { // enviar agora (período atual), sem mudar a programação
  onlyHQ(ctx); const r = get("select * from task_recur where id=?", ctx.params.id); if (!r) throw new HttpError(404, "Não encontrada.");
  const made = await createFor(r, todayBR()); return { created: made.length, units: made };
});

/* ---------- comprovante da tarefa ---------- */
const taskFor = (ctx, id) => { const t = get("select * from tasks where id=?", id); if (!t) throw new HttpError(404, "Tarefa não encontrada."); if (!isNetwork(ctx.user) && t.unit_id !== ctx.user.unit_id && t.assigned_to !== ctx.user.id) throw new HttpError(403, "Sem acesso."); return t; };
route("GET", "/tasks/:id/files", (ctx) => { need(ctx, "tasks", 0); const t = taskFor(ctx, ctx.params.id); return all("select f.id, f.filename, f.mime, f.size, f.created_at, u.name user_name from files f left join users u on u.id=f.user_id where f.kind='task' and f.ref_id=? order by f.id", t.id); });
route("POST", "/tasks/:id/files", (ctx) => {
  need(ctx, "tasks", 0); const t = taskFor(ctx, ctx.params.id);
  const filename = decodeURIComponent(ctx.query.filename || "comprovante").replace(/[\\/:*?"<>|]/g, "_").slice(0, 140);
  const ext = filename.split(".").pop().toLowerCase(); const mime = PROOF_EXT[ext];
  if (!mime) bad("Formato não aceito. Envie PDF, foto (JPG/PNG), Excel ou Word.");
  if (!ctx.rawFile?.size) bad("Arquivo vazio."); if (ctx.rawFile.size > 25e6) bad("Arquivo muito grande (máx. 25 MB).");
  const stored = crypto.randomUUID() + "." + ext; fs.copyFileSync(ctx.rawFile.path, path.join(UPLOAD_DIR, stored));
  run("insert into files(kind,ref_id,user_id,filename,mime,size,stored) values('task',?,?,?,?,?,?)", t.id, ctx.user.id, filename, mime, ctx.rawFile.size, stored);
  run("update tasks set proof_at=datetime('now'), status='concluida', done_at=coalesce(done_at,datetime('now')) where id=?", t.id);
  log(ctx.user.id, t.unit_id, "tarefa", `Comprovante enviado: ${t.title}`, `task:${t.id}`);
  if (!isNetwork(ctx.user)) { const un = get("select name from units where id=?", t.unit_id)?.name || "";
    enqueue(recipients.network(), `Comprovante recebido: ${t.title} — ${un}`, layout("Comprovante recebido", `<p><b>${un}</b> enviou o comprovante de <b>${t.title}</b> (${filename}).</p>`, { path: `/#task=${t.id}`, label: "Ver comprovante" }), `${un} enviou o comprovante de ${t.title}.`, `task-proof:${t.id}`); }
  return { ok: true };
}, { raw: true, stream: true, max: 26e6 });
route("GET", "/tasks/files/:fid", (ctx) => {
  need(ctx, "tasks", 0); const f = get("select * from files where id=? and kind='task'", ctx.params.fid); if (!f) throw new HttpError(404, "Arquivo não encontrado.");
  taskFor(ctx, f.ref_id); const p = path.join(UPLOAD_DIR, f.stored); if (!fs.existsSync(p)) throw new HttpError(404, "Arquivo não encontrado no servidor.");
  return { __file: p, mime: f.mime, filename: f.filename, inline: ctx.query.dl === undefined && /^(application\/pdf|image\/)/.test(f.mime) };
});
route("POST", "/tasks/:id/reopen", (ctx) => { onlyHQ(ctx); const t = taskFor(ctx, ctx.params.id); run("update tasks set status='aberta', done_at=null, proof_at=null, reminded_on=null where id=?", t.id); return { ok: true }; }); // comprovante recusado
