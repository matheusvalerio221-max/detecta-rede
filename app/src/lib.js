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
  CREATE INDEX IF NOT EXISTS idx_lib_file ON lib_items(file_id);`);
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
      (select count(*) from lib_items c where c.parent_id=i.id) children
    from lib_items i left join files f on f.id=i.file_id where i.${sameParent(parent)}`);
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
  if (!get("select 1 from files where id=? and kind='lesson'", fid)) bad("Arquivo não encontrado.");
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
  files.forEach(dropFile);
  log(ctx.user.id, null, "universidade", `Biblioteca: removido "${it.name}" (${ids.length} item(s))`);
  return { removed: ids.length };
});
