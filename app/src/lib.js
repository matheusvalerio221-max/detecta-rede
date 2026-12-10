/* Universidade › Biblioteca: pastas e arquivos exatamente como no computador da franqueadora.
   Franqueado só visualiza (vídeo e páginas com marca d'água, mesma proteção das aulas). */
import fs from "node:fs";
import path from "node:path";
import { db, all, get, run, log, UPLOAD_DIR } from "./db.js";
import { HttpError } from "./server.js";
import { isNetwork, can } from "./auth.js";
import { removeDerived } from "./media.js";
import { route, need, bad } from "./routes.js";

export function initLib() {
  db.exec(`CREATE TABLE IF NOT EXISTS lib_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER, type TEXT NOT NULL, name TEXT NOT NULL, file_id INTEGER,
    created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE INDEX IF NOT EXISTS idx_lib_parent ON lib_items(parent_id);
  CREATE INDEX IF NOT EXISTS idx_lib_file ON lib_items(file_id);
  CREATE TABLE IF NOT EXISTS lib_progress (
    user_id INTEGER NOT NULL, item_id INTEGER NOT NULL, kind TEXT NOT NULL, seen TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0,
    pct INTEGER NOT NULL DEFAULT 0, secs INTEGER NOT NULL DEFAULT 0, last_pos REAL NOT NULL DEFAULT 0, opens INTEGER NOT NULL DEFAULT 1,
    first_at TEXT NOT NULL DEFAULT (datetime('now')), last_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, item_id));`);
}
const manage = (ctx) => { if (!isNetwork(ctx.user) || !can(ctx.user, "university", 1)) throw new HttpError(403, "Apenas a franqueadora organiza a Biblioteca."); };
const cleanName = (s) => String(s || "").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+$/g, "").slice(0, 200);
const pid = (v) => (v === null || v === undefined || v === "" || v === "null" || Number(v) === 0) ? null : Number(v);
const sameParent = (p) => p === null ? "parent_id is null" : "parent_id=" + Number(p);
export const libHasFile = (fileId) => !!get("select 1 from lib_items where type='file' and file_id=? limit 1", fileId);

function crumbs(id) {
  const out = []; let cur = id ? get("select id, parent_id, name from lib_items where id=? and type='folder'", id) : null;
  if (id && !cur) throw new HttpError(404, "Pasta não encontrada.");
  while (cur) { out.unshift({ id: cur.id, name: cur.name }); cur = cur.parent_id ? get("select id, parent_id, name from lib_items where id=?", cur.parent_id) : null; }
  return out;
}
route("GET", "/lib", (ctx) => {
  need(ctx, "university", 0); const parent = pid(ctx.query.parent);
  const items = all(`select i.id, i.type, i.name, i.file_id, i.created_at, f.mime, f.size, f.proc_status file_status, f.pages file_pages, f.proc_error file_error,
      (select count(*) from lib_items c where c.parent_id=i.id) children,
      p.pct my_pct, p.secs my_secs, p.last_pos my_pos, p.total my_total,
      (select count(*) from lib_progress x where x.item_id=i.id) viewers
    from lib_items i left join files f on f.id=i.file_id left join lib_progress p on p.item_id=i.id and p.user_id=?
    where i.${sameParent(parent)}`, ctx.user.id);
  return { path: crumbs(parent), items, can_manage: isNetwork(ctx.user) && can(ctx.user, "university", 1), can_download: isNetwork(ctx.user) && can(ctx.user, "university", 2) };
});
/* acha ou cria a pasta pelo nome (envio de pasta inteira) */
route("POST", "/lib/folders", (ctx) => {
  manage(ctx); const parent = pid(ctx.body.parent_id); const name = cleanName(ctx.body.name); if (!name) bad("Informe o nome da pasta.");
  if (parent && !get("select 1 from lib_items where id=? and type='folder'", parent)) bad("Pasta de destino não existe.");
  const ex = get(`select id from lib_items where ${sameParent(parent)} and type='folder' and name=?`, name);
  if (ex) return { id: ex.id, created: false };
  return { id: Number(run("insert into lib_items(parent_id,type,name,created_by) values(?,?,?,?)", parent, "folder", name, ctx.user.id).lastInsertRowid), created: true };
});
/* coloca um arquivo já enviado (/files?kind=lesson) na pasta; mesmo nome substitui */
route("POST", "/lib/files", (ctx) => {
  manage(ctx); const parent = pid(ctx.body.folder_id); const name = cleanName(ctx.body.name); const fid = Number(ctx.body.file_id);
  if (!name || !fid) bad("Arquivo inválido.");
  if (!get("select 1 from files where id=? and kind in ('lesson','sheet')", fid)) bad("Arquivo não encontrado.");
  const ex = get(`select * from lib_items where ${sameParent(parent)} and type='file' and name=?`, name);
  if (ex) { const old = ex.file_id; run("update lib_items set file_id=? where id=?", fid, ex.id); if (old && old !== fid) dropFile(old); return { id: ex.id, replaced: true }; }
  return { id: Number(run("insert into lib_items(parent_id,type,name,file_id,created_by) values(?,?,?,?,?)", parent, "file", name, fid, ctx.user.id).lastInsertRowid) };
});
route("PATCH", "/lib/:id", (ctx) => {
  manage(ctx); const it = get("select * from lib_items where id=?", ctx.params.id); if (!it) throw new HttpError(404, "Não encontrado.");
  const name = cleanName(ctx.body.name); if (!name) bad("Informe o nome.");
  if (get(`select 1 from lib_items where ${sameParent(it.parent_id)} and type=? and name=? and id<>?`, it.type, name, it.id)) bad("Já existe um item com esse nome nesta pasta.");
  run("update lib_items set name=? where id=?", name, it.id); return { ok: true };
});
function dropFile(fileId) {
  if (get("select 1 from lib_items where file_id=? limit 1", fileId) || get("select 1 from lessons where file_id=? limit 1", fileId)) return; // ainda usado
  const f = get("select * from files where id=?", fileId); if (!f) return;
  run("delete from files where id=?", f.id); try { fs.unlinkSync(path.join(UPLOAD_DIR, f.stored)); } catch {} try { removeDerived(f); } catch {}
}
route("DELETE", "/lib/:id", (ctx) => {
  manage(ctx); const it = get("select * from lib_items where id=?", ctx.params.id); if (!it) throw new HttpError(404, "Não encontrado.");
  const ids = [], files = [];
  (function walk(x) { ids.push(x.id); if (x.file_id) files.push(x.file_id); for (const c of all("select * from lib_items where parent_id=?", x.id)) walk(c); })(it);
  run(`delete from lib_items where id in (${ids.map(() => "?").join(",")})`, ...ids);
  run(`delete from lib_progress where item_id in (${ids.map(() => "?").join(",")})`, ...ids);
  files.forEach(dropFile);
  log(ctx.user.id, null, "universidade", `Biblioteca: removido "${it.name}" (${ids.length} item(s))`);
  return { removed: ids.length };
});

/* ---------- quanto cada pessoa viu: vídeo por trechos de 5 s, PDF por página ---------- */
const BUCKET = 5;
route("POST", "/lib/:id/progress", (ctx) => {
  need(ctx, "university", 0);
  const it = get("select i.*, f.mime, f.pages from lib_items i join files f on f.id=i.file_id where i.id=? and i.type='file'", ctx.params.id); if (!it) throw new HttpError(404, "Arquivo não encontrado.");
  const video = /^(video|audio)\//.test(it.mime || "");
  if (it.mime && /sheet|excel|csv/.test(it.mime)) { // planilha: baixou = 100%
    const ex = get("select 1 from lib_progress where user_id=? and item_id=?", ctx.user.id, it.id);
    if (ex) run("update lib_progress set pct=100, opens=opens+1, last_at=datetime('now') where user_id=? and item_id=?", ctx.user.id, it.id);
    else run("insert into lib_progress(user_id,item_id,kind,seen,total,pct) values(?,?,'sheet','1',1,100)", ctx.user.id, it.id);
    return { pct: 100, secs: 0 };
  }
  const b = ctx.body || {};
  const total = video ? Math.max(1, Math.ceil(Number(b.duration || 0) / BUCKET)) : Math.max(1, Number(it.pages || b.pages || 1));
  if (!Number.isFinite(total) || total > 20000) bad("Duração inválida.");
  const marks = (Array.isArray(b.marks) ? b.marks : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < total);
  const ex = get("select * from lib_progress where user_id=? and item_id=?", ctx.user.id, it.id);
  let seen = (ex && ex.total === total ? ex.seen : "").padEnd(total, "0").slice(0, total).split("");
  for (const m of marks) seen[m] = "1";
  seen = seen.join(""); const ones = (seen.match(/1/g) || []).length;
  const pct = Math.min(100, Math.round(ones / total * 100)); const secs = video ? Math.min(Math.round(Number(b.duration || 0)), ones * BUCKET) : 0;
  const pos = video ? Math.max(0, Number(b.pos || 0)) : Math.max(0, Number(b.pos || 0));
  if (ex) run("update lib_progress set kind=?, seen=?, total=?, pct=?, secs=?, last_pos=?, opens=opens+?, last_at=datetime('now') where user_id=? and item_id=?", video ? "video" : "pdf", seen, total, pct, secs, pos, b.open ? 1 : 0, ctx.user.id, it.id);
  else run("insert into lib_progress(user_id,item_id,kind,seen,total,pct,secs,last_pos) values(?,?,?,?,?,?,?,?)", ctx.user.id, it.id, video ? "video" : "pdf", seen, total, pct, secs, pos);
  return { pct, secs, total, seen };
});
route("GET", "/lib/:id/info", (ctx) => { // usado pelo link do WhatsApp (#lib=ID)
  need(ctx, "university", 0);
  const it = get("select id, parent_id, type, name from lib_items where id=?", ctx.params.id); if (!it) throw new HttpError(404, "Material não encontrado."); return it;
});
route("GET", "/lib/:id/progress", (ctx) => { // o que eu já vi (para retomar)
  need(ctx, "university", 0);
  return get("select pct, secs, total, seen, last_pos from lib_progress where user_id=? and item_id=?", ctx.user.id, ctx.params.id) || { pct: 0, secs: 0, total: 0, seen: "", last_pos: 0 };
});
route("GET", "/lib/:id/viewers", (ctx) => { // franqueadora: quem viu e quanto
  manage(ctx);
  const it = get("select i.id, i.name, f.mime, f.pages from lib_items i join files f on f.id=i.file_id where i.id=?", ctx.params.id); if (!it) throw new HttpError(404, "Não encontrado.");
  const rows = all(`select p.pct, p.secs, p.opens, p.first_at, p.last_at, p.kind, u.name user_name, u.role_key, un.name unit_name
    from lib_progress p join users u on u.id=p.user_id left join units un on un.id=u.unit_id where p.item_id=? order by p.last_at desc`, it.id);
  return { item: it, rows };
});
function libPath(id) { const parts = []; let p = id; while (p) { const x = get("select name, parent_id from lib_items where id=?", p); if (!x) break; parts.unshift(x.name); p = x.parent_id; } return parts; }
route("GET", "/lib-report", (ctx) => { // franqueadora: todas as pessoas cadastradas e quanto viram de TODA a Biblioteca
  manage(ctx);
  const files = get("select count(*) n from lib_items where type='file'").n;
  const rows = all(`select u.id user_id, u.name user_name, u.role_key, un.name unit_name,
      count(p.item_id) opened, coalesce(sum(p.pct),0) sum_pct, coalesce(sum(p.pct>=90),0) done, coalesce(sum(p.secs),0) secs, max(p.last_at) last_at
    from users u left join units un on un.id=u.unit_id left join lib_progress p on p.user_id=u.id and p.item_id in (select id from lib_items where type='file')
    where u.active=1 and u.approval='aprovado' group by u.id order by un.name is not null, un.name, u.name`);
  return { files, rows: rows.map(r => ({ ...r, pct: files ? Math.round(r.sum_pct / files) : 0 })) };
});
route("GET", "/lib-report/:user", (ctx) => { // detalhe de uma pessoa: cada arquivo
  manage(ctx); const u = get("select u.id, u.name, un.name unit_name from users u left join units un on un.id=u.unit_id where u.id=?", ctx.params.user); if (!u) throw new HttpError(404, "Usuário não encontrado.");
  const items = all(`select i.id, i.name, i.parent_id, f.mime, p.pct, p.secs, p.opens, p.last_at from lib_items i join files f on f.id=i.file_id
    left join lib_progress p on p.item_id=i.id and p.user_id=? where i.type='file'`, u.id).map(x => ({ ...x, path: libPath(x.parent_id) }));
  items.sort((a, b) => (a.path.join("/") + "/" + a.name).localeCompare(b.path.join("/") + "/" + b.name, "pt", { numeric: true }));
  return { user: u, items };
});
