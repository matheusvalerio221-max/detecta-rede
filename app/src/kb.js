/* Central de Conhecimento — base de texto da Assistente IA.
   Não duplica arquivos: lê os materiais da Universidade (PDF, texto) e guarda só o texto, em trechos pesquisáveis (FTS5).
   Documentos "só para a IA" (leis, POPs, modelos, roteiros) sobem direto aqui e nunca aparecem para o franqueado. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { db, all, get, run, log, UPLOAD_DIR } from "./db.js";
import { HttpError } from "./server.js";
import { isNetwork, can } from "./auth.js";
import { route, bad } from "./routes.js";

const sh = promisify(execFile);
const int = (v, d = 0) => Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d;
const onlyHQ = (ctx) => { if (!isNetwork(ctx.user)) throw new HttpError(403, "Apenas a franqueadora acessa a Central de Conhecimento."); };

export function initKb() {
  try { db.exec("ALTER TABLE kb_docs ADD COLUMN note TEXT"); } catch {}
  db.exec(`
  CREATE TABLE IF NOT EXISTS kb_docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, lesson_id INTEGER, file_id INTEGER, title TEXT NOT NULL, category TEXT,
    use_ai INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'pendente', error TEXT, chars INTEGER NOT NULL DEFAULT 0, chunks INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE UNIQUE INDEX IF NOT EXISTS idx_kb_lesson ON kb_docs(lesson_id) WHERE lesson_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS kb_chunks (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL REFERENCES kb_docs(id) ON DELETE CASCADE, ord INTEGER NOT NULL, ref TEXT, text TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_kb_chunks_doc ON kb_chunks(doc_id);
  CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts USING fts5(text, title, tokenize='unicode61 remove_diacritics 2');
  `);
  setTimeout(() => { try { importSeed(); } catch (e) { console.error("kb seed", e.message); } }, 3000);
  const tick = () => { try { syncUniversity(); } catch (e) { console.error("kb sync", e.message); } };
  setTimeout(tick, 4000); setInterval(tick, 10 * 60e3);
  setTimeout(() => transcribePump().catch(e => console.error("stt", e.message)), 20e3); setInterval(() => transcribePump().catch(e => console.error("stt", e.message)), 5 * 60e3);
  // imagens e PDFs escaneados lidos antes de existir o OCR: voltam para a fila
  setTimeout(() => { try { run("delete from kb_fts where rowid in (select c.id from kb_chunks c join kb_docs d on d.id=c.doc_id where d.source='nota' and d.title like '%(texto lido do PDF)')"); run("delete from kb_chunks where doc_id in (select id from kb_docs where source='nota' and title like '%(texto lido do PDF)')"); run("delete from kb_docs where source='nota' and title like '%(texto lido do PDF)'"); /* o próprio sistema agora lê esses PDFs */ run("update kb_docs set status='pendente', error=null where status='erro' and (error like 'Formato sem leitura%' or error like 'Nenhum texto encontrado%') and file_id in (select id from files where mime like 'image/%' or mime='application/pdf')"); pump(); } catch {} }, 8000);
}

/* ---------- extração de texto ---------- */
const clean = (t) => String(t || "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const xmlText = (x) => x.replace(/<\/w:p>|<\/a:p>/g, "\n").replace(/<w:tab\/>/g, " ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n));
/* OCR (tesseract, português): imagens e PDFs escaneados */
async function ocrImage(file) { const { stdout } = await sh("tesseract", [file, "stdout", "-l", "por", "--psm", "3"], { maxBuffer: 20e6, timeout: 180e3 }); return clean(stdout); }
async function ocrPdf(filePath) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ocr-"));
  try {
    await sh("pdftoppm", ["-r", "200", "-png", "-l", "120", filePath, path.join(dir, "p")], { timeout: 600e3 }); // até 120 páginas
    const pages = fs.readdirSync(dir).filter(f => f.endsWith(".png")).sort((a, b) => parseInt(a.match(/(\d+)\.png$/)[1]) - parseInt(b.match(/(\d+)\.png$/)[1]));
    const out = [];
    for (const pg of pages) { const t = await ocrImage(path.join(dir, pg)).catch(() => ""); if (t.length > 20) out.push({ ref: `pág. ${parseInt(pg.match(/(\d+)\.png$/)[1])}`, text: t }); }
    return out;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
async function extract(filePath, ext) { // -> [{ref, text}]
  ext = ext.toLowerCase();
  if (ext === "pdf") {
    const { stdout } = await sh("pdftotext", ["-layout", "-enc", "UTF-8", filePath, "-"], { maxBuffer: 80e6 });
    const pages = stdout.split("\f").map((t, i) => ({ ref: `pág. ${i + 1}`, text: clean(t) })).filter(p => p.text.length > 20);
    if (pages.length) return pages;
    return ocrPdf(filePath); // PDF escaneado: lê as páginas como imagem
  }
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) { const t = await ocrImage(filePath); return t.length > 15 ? [{ ref: "imagem", text: t }] : []; }
  if (ext === "docx") { const { stdout } = await sh("unzip", ["-p", filePath, "word/document.xml"], { maxBuffer: 80e6 }); return [{ ref: null, text: clean(xmlText(stdout)) }]; }
  if (ext === "pptx") {
    const { stdout: list } = await sh("unzip", ["-l", filePath], { maxBuffer: 10e6 }); // funciona no unzip do Alpine (busybox) e no Info-ZIP
    const slides = [...new Set(list.match(/ppt\/slides\/slide\d+\.xml/g) || [])].sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const out = [];
    for (const s of slides) { const { stdout } = await sh("unzip", ["-p", filePath, s], { maxBuffer: 20e6 }); const t = clean(xmlText(stdout)); if (t) out.push({ ref: `slide ${s.match(/\d+/)[0]}`, text: t }); }
    return out;
  }
  if (ext === "xlsx" || ext === "xlsm") { // planilha: cada linha vira "célula | célula | ..."
    const { stdout: list } = await sh("unzip", ["-l", filePath], { maxBuffer: 10e6 });
    let shared = []; if (/xl\/sharedStrings\.xml/.test(list)) { const { stdout } = await sh("unzip", ["-p", filePath, "xl/sharedStrings.xml"], { maxBuffer: 80e6 }); shared = [...stdout.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlText(m[1]).trim()); }
    const sheets = [...new Set(list.match(/xl\/worksheets\/sheet\d+\.xml/g) || [])].sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const out = [];
    for (const sh_ of sheets) {
      const { stdout } = await sh("unzip", ["-p", filePath, sh_], { maxBuffer: 80e6 });
      const rows = [...stdout.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(r => [...r[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(c => {
        const attrs = c[1], inner = c[2] || ""; const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1]; const is = (inner.match(/<is>([\s\S]*?)<\/is>/) || [])[1];
        if (/t="s"/.test(attrs) && v != null) return shared[+v] || ""; if (is) return xmlText(is).trim(); return v != null ? xmlText(v).trim() : "";
      }).filter(Boolean).join(" | ")).filter(Boolean);
      if (rows.length) out.push({ ref: `planilha ${sh_.match(/\d+/)[0]}`, text: clean(rows.join("\n")) });
    }
    return out;
  }
  if (["txt", "md", "csv", "vtt", "srt"].includes(ext)) return [{ ref: null, text: clean(fs.readFileSync(filePath, "utf8")) }];
  throw new Error("Formato sem leitura automática.");
}
function chunk(parts, size = 1100) { // trechos de ~1100 caracteres, quebrando em parágrafo, mantendo a referência (página/slide)
  const out = [];
  for (const p of parts) {
    const paras = p.text.split(/\n\s*\n|\n(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9•\-–])/); let cur = "";
    for (const para of paras) {
      if ((cur + "\n" + para).length > size && cur) { out.push({ ref: p.ref, text: cur.trim() }); cur = ""; }
      if (para.length > size) { for (let i = 0; i < para.length; i += size) out.push({ ref: p.ref, text: para.slice(i, i + size).trim() }); continue; }
      cur += (cur ? "\n" : "") + para;
    }
    if (cur.trim()) out.push({ ref: p.ref, text: cur.trim() });
  }
  return out.filter(c => c.text.length > 15);
}
function saveChunks(doc, chunks) {
  run("delete from kb_fts where rowid in (select id from kb_chunks where doc_id=?)", doc.id);
  run("delete from kb_chunks where doc_id=?", doc.id);
  chunks.forEach((c, i) => { const r = run("insert into kb_chunks(doc_id,ord,ref,text) values(?,?,?,?)", doc.id, i, c.ref, c.text); run("insert into kb_fts(rowid,text,title) values(?,?,?)", r.lastInsertRowid, c.text, doc.title); });
  const chars = chunks.reduce((a, c) => a + c.text.length, 0);
  run("update kb_docs set status=?, error=null, chars=?, chunks=?, updated_at=datetime('now') where id=?", chunks.length ? "pronto" : "erro", chars, chunks.length, doc.id);
  if (!chunks.length) run("update kb_docs set error='Nenhum texto encontrado (PDF escaneado como imagem?)' where id=?", doc.id);
}
function rebuildFts() {
  db.exec("delete from kb_fts");
  for (const c of all("select k.id, k.text, d.title from kb_chunks k join kb_docs d on d.id=k.doc_id")) run("insert into kb_fts(rowid,text,title) values(?,?,?)", c.id, c.text, c.title);
}

/* ---------- transcrição de vídeos/áudios (Groq Whisper, grátis) ----------
   Extrai o áudio (mono, 16 kHz, 32 kbps), corta em pedaços de 10 min e transcreve com marcação de tempo.
   Respeita o limite gratuito do Groq: se ele pedir para esperar, tenta de novo mais tarde. */
const GROQ_KEY = process.env.GROQ_API_KEY || "";
let tBusy = false, tPauseUntil = 0;
const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
async function whisper(file) {
  const fd = new FormData(); fd.append("file", new Blob([fs.readFileSync(file)], { type: "audio/mpeg" }), "audio.mp3");
  fd.append("model", "whisper-large-v3-turbo"); fd.append("language", "pt"); fd.append("response_format", "verbose_json");
  const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${GROQ_KEY}` }, body: fd, signal: AbortSignal.timeout(180e3) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 429) { const e = new Error("limite"); e.retry = Number(r.headers.get("retry-after")) || 900; throw e; }
  if (!r.ok) throw new Error(j?.error?.message || `Groq ${r.status}`);
  return j;
}
export async function transcribePump() {
  if (tBusy || !GROQ_KEY || Date.now() < tPauseUntil) return; tBusy = true;
  try {
    for (;;) {
      const d = get("select d.*, f.stored, f.mime from kb_docs d join files f on f.id=d.file_id where d.status in ('transcrever','transcrevendo') and d.use_ai=1 order by d.status='transcrevendo' desc, d.id limit 1"); if (!d) break;
      run("update kb_docs set status='transcrevendo', error=null where id=?", d.id);
      const src = path.join(UPLOAD_DIR, d.stored); if (!fs.existsSync(src)) { run("update kb_docs set status='erro', error='Vídeo não encontrado no servidor.' where id=?", d.id); continue; }
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stt-"));
      try {
        await sh("ffmpeg", ["-y", "-v", "error", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", "-f", "segment", "-segment_time", "600", path.join(dir, "a%03d.mp3")], { timeout: 1800e3 });
        const parts = fs.readdirSync(dir).filter(f => f.endsWith(".mp3")).sort();
        const prev = (() => { try { return JSON.parse(get("select note from kb_docs where id=?", d.id)?.note || "null"); } catch { return null; } })();
        const done = prev && prev.parts === parts.length ? prev.segs : []; let start = prev && prev.parts === parts.length ? prev.next : 0;
        for (let i = start; i < parts.length; i++) {
          const j = await whisper(path.join(dir, parts[i]));
          for (const sg of j.segments || []) done.push({ t: i * 600 + sg.start, text: String(sg.text || "").trim() });
          if (!(j.segments || []).length && j.text) done.push({ t: i * 600, text: j.text.trim() });
          run("update kb_docs set note=? where id=?", JSON.stringify({ parts: parts.length, next: i + 1, segs: done }), d.id); // progresso salvo (retoma se parar)
        }
        // agrupa em blocos de ~1100 caracteres com o minuto inicial
        const chunks = []; let cur = "", t0 = 0;
        for (const sg of done) { if (!cur) t0 = sg.t; cur += (cur ? " " : "") + sg.text; if (cur.length > 1000) { chunks.push({ ref: `vídeo ${mmss(t0)}`, text: cur }); cur = ""; } }
        if (cur.trim()) chunks.push({ ref: `vídeo ${mmss(t0)}`, text: cur });
        run("update kb_docs set note=null where id=?", d.id);
        saveChunks(d, chunks.filter(c => c.text.length > 15));
        if (!chunks.length) run("update kb_docs set error='Vídeo sem fala para transcrever.' where id=?", d.id);
      } catch (e) {
        if (e.retry) { run("update kb_docs set status='transcrevendo', error=? where id=?", `Aguardando o limite gratuito do Groq (retoma sozinho)`, d.id); tPauseUntil = Date.now() + Math.min(3600, e.retry) * 1000; break; }
        run("update kb_docs set status='erro', error=? where id=?", String(e.message || e).slice(0, 300), d.id);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  } finally { tBusy = false; }
}

/* ---------- fila de leitura ---------- */
let busy = false;
async function pump() {
  if (busy) return; busy = true;
  try {
    for (;;) {
      const d = get("select * from kb_docs where status='pendente' order by id limit 1"); if (!d) break;
      run("update kb_docs set status='lendo' where id=?", d.id);
      try { await processDoc(d); } catch (e) { run("update kb_docs set status='erro', error=?, updated_at=datetime('now') where id=?", String(e.message || e).slice(0, 300), d.id); }
    }
  } finally { busy = false; }
}
async function processDoc(d) {
  if (d.lesson_id > 0) { // aula de curso (Biblioteca usa lesson_id negativo: vai direto ao arquivo)
    const l = get("select l.*, c.title course_title from lessons l join courses c on c.id=l.course_id where l.id=?", d.lesson_id);
    if (!l) throw new Error("Aula não existe mais.");
    if (l.kind === "text") return saveChunks(d, chunk([{ ref: null, text: clean(l.content) }]));
  }
  if (!d.file_id) throw new Error("Sem arquivo.");
  const f = get("select * from files where id=?", d.file_id); if (!f) throw new Error("Arquivo não encontrado.");
  if (/^video\//.test(f.mime) || /^audio\//.test(f.mime)) { run("update kb_docs set status='transcrever', error=null, updated_at=datetime('now') where id=?", d.id); setTimeout(transcribePump, 2000); return; }
  let ext = (f.filename.split(".").pop() || "").toLowerCase();
  if (/^image\//.test(f.mime)) ext = (f.stored.split(".").pop() || "png").toLowerCase();
  const p = path.join(UPLOAD_DIR, f.stored); if (!fs.existsSync(p)) throw new Error("Arquivo não encontrado no servidor.");
  saveChunks(d, chunk(await extract(p, ext)));
}

/* ---------- sincronizar com a Universidade (sem copiar arquivos) ---------- */
/* textos preparados fora do sistema (OCR de PDFs escaneados, planilhas antigas) entram uma vez como "Escrito no painel" */
function importSeed() {
  const f = path.join(path.dirname(new URL(import.meta.url).pathname), "kb-seed.json"); if (!fs.existsSync(f)) return;
  let list = []; try { list = JSON.parse(fs.readFileSync(f, "utf8")); } catch { return; }
  for (const n of list) {
    if (!n.title || !n.text || get("select 1 from kb_docs where source='nota' and title=?", n.title)) continue;
    const id = run("insert into kb_docs(source,title,category,status,note) values('nota',?,?,'lendo',?)", n.title.slice(0, 160), (n.category || "Informações da franqueadora").slice(0, 80), n.text).lastInsertRowid;
    saveChunks(get("select * from kb_docs where id=?", id), chunk([{ ref: null, text: clean(n.text) }]));
  }
}
export function syncUniversity() {
  run("update kb_docs set status='pendente', error=null where source='universidade' and status='erro' and lesson_id<0 and error='Aula não existe mais.'"); // corrige os da Biblioteca lidos com a regra antiga
  const lessons = all(`select l.id, l.title, l.kind, l.file_id, l.content, c.title course_title, c.category, f.mime from lessons l join courses c on c.id=l.course_id
    left join files f on f.id=l.file_id where l.active=1 and c.active=1 and (l.kind='text' or l.file_id is not null)`);
  // Biblioteca: cada arquivo entra com lesson_id negativo (-id do item), título = caminho das pastas
  try {
    for (const it of all("select i.id, i.name, i.file_id, i.parent_id, f.mime from lib_items i join files f on f.id=i.file_id where i.type='file'")) {
      const parts = []; let p = it.parent_id; while (p) { const x = get("select name, parent_id from lib_items where id=?", p); if (!x) break; parts.unshift(x.name); p = x.parent_id; }
      lessons.push({ id: -it.id, title: it.name.replace(/\.[^.]+$/, ""), kind: "pdf", file_id: it.file_id, course_title: parts.slice(1).join(" › ") || parts[0] || "Biblioteca", category: parts[0] || "Biblioteca", mime: it.mime });
    }
  } catch {}
  let added = 0;
  for (const l of lessons) {
    const title = `${l.course_title} › ${l.title}`;
    const ex = get("select * from kb_docs where lesson_id=?", l.id);
    if (!ex) { run("insert into kb_docs(source,lesson_id,file_id,title,category,status) values('universidade',?,?,?,?,'pendente')", l.id, l.file_id || null, title, l.category || "Geral"); added++; }
    else if (ex.file_id !== (l.file_id || null) || ex.title !== title) run("update kb_docs set file_id=?, title=?, category=?, status='pendente' where id=?", l.file_id || null, title, l.category || "Geral", ex.id);
  }
  // aulas removidas da Universidade saem da base
  const ids = new Set(lessons.map(l => l.id)); let removed = 0;
  for (const d of all("select id, lesson_id from kb_docs where source='universidade'")) if (!ids.has(d.lesson_id)) { run("delete from kb_fts where rowid in (select id from kb_chunks where doc_id=?)", d.id); run("delete from kb_chunks where doc_id=?", d.id); run("delete from kb_docs where id=?", d.id); removed++; }

  pump();
  return { added, removed, total: lessons.length };
}

/* ---------- busca (usada pela Assistente e pelo teste na tela) ---------- */
/* busca: tira saudações/palavras vazias, reduz plural ("moscas" -> "mosca*") e dá peso 4x ao título do material */
const stem = (w) => w.length > 4 && /ns$/.test(w) ? w.slice(0, -2) + "m" : w.length > 4 && /oes$/.test(w) ? w.slice(0, -3) : w.length > 4 && /aes$/.test(w) ? w.slice(0, -3) : w.length > 4 && /res$|zes$|ses$/.test(w) ? w.slice(0, -2) : w.length > 3 && /s$/.test(w) ? w.slice(0, -1) : w;
export function searchKb(q, limit = 8) {
  const terms = [...new Set(String(q || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w\s]/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(stem))];
  if (!terms.length) return [];
  const alts = terms.flatMap(t => /m$/.test(t) && t.length > 3 ? [t, t.slice(0, -1) + "n"] : /ao$/.test(t) && t.length > 4 ? [t, t.slice(0, -2) + "o"] : [t]); // cupim/cupins, escorpião/escorpiões
  const match = [...new Set(alts)].map(t => `"${t}"*`).join(" OR ");
  return all(`select k.id, k.ref, k.text, d.id doc_id, d.title, d.source, bm25(kb_fts, 1.0, 4.0) score, snippet(kb_fts, 0, '[[', ']]', ' … ', 24) snip
    from kb_fts join kb_chunks k on k.id=kb_fts.rowid join kb_docs d on d.id=k.doc_id where kb_fts match ? and d.use_ai=1 order by score limit ?`, match, limit);
}
const STOP = new Set(("que para com uma por como mais mas dos das nos nas sao ser tem foi esta este essa esse isso qual quais quando onde porque pra pro ate sem sobre entre tambem muito pode posso devo fazer faco tenho voce voces ele ela eles elas meu minha seu sua nao sim the and " +
  "boa bom tarde dia dias noite ola oi pessoal gente favor por obrigado obrigada estou estamos esta tenho temos alguem sabe ajuda ajudar preciso precisamos gostaria queria quero indica indicam indicar recomenda recomendam melhor melhores fica ficam proximo proxima perto algum alguma qualquer tipo coisa caso cliente clientes").split(/\s+/));

/* ---------- rotas ---------- */
route("GET", "/kb", (ctx) => {
  onlyHQ(ctx);
  const docs = all(`select d.*, f.filename, f.mime, f.size from kb_docs d left join files f on f.id=d.file_id order by d.source='upload' desc, d.category, d.title`);
  const st = (s) => docs.filter(d => d.status === s).length;
  return { docs, stats: { total: docs.length, pronto: st("pronto"), lendo: st("pendente") + st("lendo"), transcrever: st("transcrever") + st("transcrevendo"), erro: st("erro"), chunks: docs.reduce((a, d) => a + d.chunks, 0), chars: docs.reduce((a, d) => a + d.chars, 0), ai: docs.filter(d => d.use_ai).length } };
});
route("POST", "/kb/sync", (ctx) => { onlyHQ(ctx); return syncUniversity(); });
const KB_EXT = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  txt: "text/plain", md: "text/markdown", csv: "text/csv", vtt: "text/vtt", srt: "text/plain", mp4: "video/mp4", mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg" };
route("POST", "/kb/upload", (ctx) => {
  onlyHQ(ctx); if (!can(ctx.user, "university", 1)) throw new HttpError(403, "Sem permissão.");
  const filename = decodeURIComponent(ctx.query.filename || "documento").replace(/[\\/:*?"<>|]/g, "_").slice(0, 160);
  const ext = filename.split(".").pop().toLowerCase(); const mime = KB_EXT[ext];
  if (!mime) bad(ext === "doc" || ext === "ppt" || ext === "xls" ? "Formato antigo do Office: abra o arquivo e salve como .docx / .pptx / .xlsx (ou PDF) antes de enviar." : "Envie PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), TXT, MD, CSV ou legenda (.vtt/.srt).");
  if (!ctx.rawFile?.size) bad("Arquivo vazio.");
  const stored = crypto.randomUUID() + "." + ext; fs.copyFileSync(ctx.rawFile.path, path.join(UPLOAD_DIR, stored));
  const f = run("insert into files(kind,ref_id,user_id,filename,mime,size,stored) values('kb',null,?,?,?,?,?)", ctx.user.id, filename, mime, ctx.rawFile.size, stored).lastInsertRowid;
  const title = (ctx.query.title ? decodeURIComponent(ctx.query.title) : filename.replace(/\.\w+$/, "")).slice(0, 160);
  const id = run("insert into kb_docs(source,file_id,title,category,created_by) values('upload',?,?,?,?)", f, title, (decodeURIComponent(ctx.query.category || "") || "Documentos da franqueadora").slice(0, 80), ctx.user.id).lastInsertRowid;
  run("update files set ref_id=? where id=?", id, f);
  log(ctx.user.id, null, "conhecimento", `Documento enviado à Central de Conhecimento: ${title}`);
  pump();
  return get("select * from kb_docs where id=?", id);
}, { raw: true, stream: true, max: 300e6 });
/* informação escrita direto no painel (sem arquivo) */
route("POST", "/kb/note", (ctx) => {
  onlyHQ(ctx); if (!can(ctx.user, "university", 1)) throw new HttpError(403, "Sem permissão.");
  const title = String(ctx.body.title || "").trim().slice(0, 160), text = String(ctx.body.text || "").trim().slice(0, 60000);
  if (!title) bad("Dê um título (ex.: Horário da franqueadora)."); if (text.length < 10) bad("Escreva a informação.");
  const id = ctx.body.id ? Number(ctx.body.id) : null;
  if (id) { const d = get("select * from kb_docs where id=? and source='nota'", id); if (!d) throw new HttpError(404, "Informação não encontrada."); run("update kb_docs set title=?, error=null where id=?", title, id); }
  const docId = id || run("insert into kb_docs(source,title,category,status,created_by) values('nota',?,?,'lendo',?)", title, String(ctx.body.category || "Informações da franqueadora").slice(0, 80), ctx.user.id).lastInsertRowid;
  run("update kb_docs set note=? where id=?", text, docId);
  saveChunks(get("select * from kb_docs where id=?", docId), chunk([{ ref: null, text: clean(text) }]));
  log(ctx.user.id, null, "conhecimento", `Informação ${id ? "editada" : "escrita"} na Central: ${title}`);
  return get("select * from kb_docs where id=?", docId);
});
route("PATCH", "/kb/:id", (ctx) => {
  onlyHQ(ctx); const d = get("select * from kb_docs where id=?", int(ctx.params.id)); if (!d) throw new HttpError(404, "Material não encontrado.");
  const b = ctx.body;
  if (b.use_ai !== undefined) run("update kb_docs set use_ai=? where id=?", b.use_ai ? 1 : 0, d.id);
  if (b.title?.trim() && d.source === "upload") { run("update kb_docs set title=? where id=?", b.title.trim().slice(0, 160), d.id); run("update kb_fts set title=? where rowid in (select id from kb_chunks where doc_id=?)", b.title.trim().slice(0, 160), d.id); }
  if (b.category !== undefined && d.source === "upload") run("update kb_docs set category=? where id=?", String(b.category).slice(0, 80) || null, d.id);
  if (b.reprocess) { run("update kb_docs set status='pendente', error=null where id=?", d.id); pump(); }
  return get("select * from kb_docs where id=?", d.id);
});
route("DELETE", "/kb/:id", (ctx) => {
  onlyHQ(ctx); const d = get("select * from kb_docs where id=?", int(ctx.params.id)); if (!d) throw new HttpError(404, "Material não encontrado.");
  if (d.source === "universidade") bad("Material da Universidade: para tirar da IA, desligue a chave \"A assistente usa\". Para apagar, remova a aula na Universidade.");
  const f = get("select * from files where id=? and kind='kb'", d.file_id);
  run("delete from kb_fts where rowid in (select id from kb_chunks where doc_id=?)", d.id); run("delete from kb_chunks where doc_id=?", d.id); run("delete from kb_docs where id=?", d.id);
  if (f) { run("delete from files where id=?", f.id); try { fs.unlinkSync(path.join(UPLOAD_DIR, f.stored)); } catch {} }
  log(ctx.user.id, null, "conhecimento", `Documento removido da Central de Conhecimento: ${d.title}`);
});
route("GET", "/kb/:id/chunks", (ctx) => { onlyHQ(ctx); return all("select id, ord, ref, text from kb_chunks where doc_id=? order by ord limit 400", int(ctx.params.id)); });
route("GET", "/kb/search", (ctx) => { onlyHQ(ctx); return searchKb(ctx.query.q, 8); });
