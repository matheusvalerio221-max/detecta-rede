/* Manual de Gestão de Franqueados — nota mensal por pilares, nível da unidade e histórico */
import { db, all, get, run, log } from "./db.js";
import { HttpError } from "./server.js";
import { isNetwork, can } from "./auth.js";
import { route, bad } from "./routes.js";
import { avalSummary, validades } from "./aval.js";

const DEFAULT_CONFIG = {
  // nomes e pesos editáveis em Gestão > Configurar (confirmar com o Manual de Gestão)
  pilares: [
    { key: "p1", name: "Vendas", weight: 25, desc: "Meta de vendas e propostas do mês" },
    { key: "p2", name: "Atendimento", weight: 20, desc: "Satisfação dos clientes e reclamações" },
    { key: "p3", name: "Tempo de resposta", weight: 20, desc: "Resposta a leads, chamados e reporte até o dia 5" },
    { key: "p4", name: "Resolução de problemas", weight: 15, desc: "Planos de ação e chamados resolvidos no prazo" },
    { key: "p5", name: "Padrão", weight: 20, desc: "Auditoria com evidências e treinamentos obrigatórios" },
  ],
  niveis: { diamante: 90, ouro: 80, prata: 70 },
};
export function initGestao() {
  db.exec(`CREATE TABLE IF NOT EXISTS gestao_notas (
    unit_id INTEGER NOT NULL REFERENCES units(id), month TEXT NOT NULL, scores TEXT NOT NULL DEFAULT '{}', nota REAL, obs TEXT,
    updated_by INTEGER, updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (unit_id, month));`);
}
export function gestaoConfig() {
  const row = get("select value from settings where key='gestao_config'");
  try { const c = JSON.parse(row?.value || "null"); if (c?.pilares?.length) return { ...DEFAULT_CONFIG, ...c, niveis: { ...DEFAULT_CONFIG.niveis, ...(c.niveis || {}) } }; } catch {}
  return DEFAULT_CONFIG;
}
export const nivelOf = (nota, cfg = gestaoConfig()) => nota == null ? null : nota >= cfg.niveis.diamante ? "diamante" : nota >= cfg.niveis.ouro ? "ouro" : nota >= cfg.niveis.prata ? "prata" : "atencao";
const calcNota = (scores, cfg) => {
  let s = 0, w = 0;
  for (const p of cfg.pilares) { const v = scores[p.key]; if (v === null || v === undefined || v === "" || !Number.isFinite(+v)) continue; s += Math.max(0, Math.min(100, +v)) * p.weight; w += p.weight; }
  return w ? Math.round(s / w * 10) / 10 : null;
};
const monthOk = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");
const prevMonth = (m) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 2, 1)); return d.toISOString().slice(0, 7); };
const thisMonth = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);

export function ranking(month = null, unitId = null) {
  const cfg = gestaoConfig();
  const m = month || get("select max(month) m from gestao_notas")?.m || null;
  if (!m) return { month: null, rows: [], pilares: cfg.pilares.map(p => ({ ...p, avg: null })), config: cfg };
  const pm = prevMonth(m);
  const units = all(`select id, name, city from units where is_hq=0 and status<>'inativa' ${unitId ? "and id=" + Number(unitId) : ""} order by name`);
  const notas = Object.fromEntries(all("select * from gestao_notas where month in (?,?)", m, pm).map(n => [`${n.unit_id}|${n.month}`, { ...n, scores: JSON.parse(n.scores || "{}") }]));
  const rows = units.map(u => {
    const n = notas[`${u.id}|${m}`], p = notas[`${u.id}|${pm}`];
    const weakest = n ? cfg.pilares.filter(pl => Number.isFinite(+n.scores[pl.key]) && n.scores[pl.key] !== "").sort((a, b) => n.scores[a.key] - n.scores[b.key])[0] : null;
    return { unit_id: u.id, unit_name: u.name, city: u.city, nota: n?.nota ?? null, prev: p?.nota ?? null, nivel: nivelOf(n?.nota, cfg), scores: n?.scores || {}, weakest: weakest?.name || null, obs: n?.obs || null };
  }).sort((a, b) => (b.nota ?? -1) - (a.nota ?? -1));
  const pilares = cfg.pilares.map(p => { const v = rows.map(r => +r.scores[p.key]).filter(x => Number.isFinite(x) && x >= 0); return { ...p, avg: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null }; });
  return { month: m, rows, pilares, config: cfg };
}

route("GET", "/gestao", (ctx) => {
  const net = isNetwork(ctx.user); const month = monthOk(ctx.query.month) ? ctx.query.month : thisMonth();
  const r = ranking(month, net ? null : ctx.user.unit_id);
  // sugestão do pilar Padrão: nota da última avaliação fechada (formulários com evidência)
  const last = Object.fromEntries(avalSummary(net ? null : ctx.user.unit_id).last_closed.map(x => [x.unit_id, x.pct]));
  r.rows.forEach(x => x.padrao_sugerido = last[x.unit_id] ?? null);
  r.months = all(`select distinct month from gestao_notas ${net ? "" : "where unit_id=" + Number(ctx.user.unit_id)} order by month desc limit 24`).map(x => x.month);
  return { ...r, month, can_edit: net && can(ctx.user, "units", 2) };
});
route("GET", "/gestao/history/:unit", (ctx) => {
  const uid = Number(ctx.params.unit); if (!isNetwork(ctx.user) && uid !== Number(ctx.user.unit_id)) throw new HttpError(403, "Sem acesso.");
  const cfg = gestaoConfig();
  return all("select month, nota, scores, obs from gestao_notas where unit_id=? order by month desc limit 12", uid).map(n => ({ ...n, scores: JSON.parse(n.scores || "{}"), nivel: nivelOf(n.nota, cfg) })).reverse();
});
route("PUT", "/gestao/:unit/:month", (ctx) => {
  if (!isNetwork(ctx.user) || !can(ctx.user, "units", 2)) throw new HttpError(403, "Apenas a franqueadora lança a nota mensal.");
  const uid = Number(ctx.params.unit), m = ctx.params.month; if (!monthOk(m)) bad("Mês inválido.");
  const u = get("select * from units where id=?", uid); if (!u) bad("Unidade não encontrada.");
  const cfg = gestaoConfig(); const scores = {};
  for (const p of cfg.pilares) { const v = ctx.body.scores?.[p.key]; if (v === "" || v === null || v === undefined) continue; const n = +v; if (!Number.isFinite(n) || n < 0 || n > 100) bad(`${p.name}: nota de 0 a 100.`); scores[p.key] = Math.round(n * 10) / 10; }
  const nota = calcNota(scores, cfg);
  run(`insert into gestao_notas(unit_id,month,scores,nota,obs,updated_by,updated_at) values(?,?,?,?,?,?,datetime('now'))
    on conflict(unit_id,month) do update set scores=excluded.scores, nota=excluded.nota, obs=excluded.obs, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
    uid, m, JSON.stringify(scores), nota, ctx.body.obs?.trim() || null, ctx.user.id);
  log(ctx.user.id, uid, "gestao", `Nota de ${m.split("-").reverse().join("/")} lançada para ${u.name}: ${nota ?? "—"}`);
  return { nota, nivel: nivelOf(nota, cfg) };
});
route("PUT", "/gestao/config", (ctx) => {
  if (!isNetwork(ctx.user) || !can(ctx.user, "security", 2)) throw new HttpError(403, "Apenas o administrador altera os pilares.");
  const b = ctx.body; const pil = (b.pilares || []).slice(0, 8).map((p, i) => ({ key: "p" + (i + 1), name: String(p.name || "").trim().slice(0, 40), weight: Math.max(0, Math.min(100, +p.weight || 0)), desc: String(p.desc || "").slice(0, 160) })).filter(p => p.name);
  if (pil.length < 2) bad("Informe ao menos 2 pilares.");
  const nv = { diamante: +b.niveis?.diamante || 90, ouro: +b.niveis?.ouro || 80, prata: +b.niveis?.prata || 70 };
  if (!(nv.diamante > nv.ouro && nv.ouro > nv.prata)) bad("As faixas precisam ser Diamante > Ouro > Prata.");
  run("insert into settings(key,value) values('gestao_config',?) on conflict(key) do update set value=excluded.value", JSON.stringify({ pilares: pil, niveis: nv }));
  log(ctx.user.id, null, "gestao", "Pilares e níveis do Manual de Gestão atualizados");
  return gestaoConfig();
});

/* painel: o que precisa de atenção (complementa /dashboard) */
route("GET", "/painel", (ctx) => {
  const net = isNetwork(ctx.user); const uid = net ? null : ctx.user.unit_id;
  const uf = uid ? ` and t.unit_id=${Number(uid)}` : "";
  return {
    ranking: ranking(null, uid),
    aval: avalSummary(uid),
    validades: validades(uid, 30).slice(0, 12),
    lateTickets: all(`select t.id, t.title, t.sla_due, un.name unit_name from tickets t join units un on un.id=t.unit_id where t.status<>'resolvido' and t.sla_due<datetime('now') ${uf} order by t.sla_due limit 6`),
    lateTasks: get(`select count(*) n from tasks t where t.status<>'concluida' and t.due_date is not null and t.due_date<date('now') ${uid ? ` and (t.unit_id=${Number(uid)} or t.assigned_to=${Number(ctx.user.id)})` : ""}`).n,
    unitsByStatus: net ? all("select status, count(*) n from units where is_hq=0 group by status") : [],
  };
});
