/* Assistente IA no WhatsApp — Evolution API (QR Code) + Groq (respostas e transcrição de áudio) + Central de Conhecimento.
   Regras: só números liberados nos cadastros das unidades; termo de uso no 1º contato; resposta só com base nos materiais,
   citando a fonte; encaminhamento por assunto com prazo de 4 horas úteis; pesquisa 1-2-3 no fim da conversa. */
import crypto from "node:crypto";
import { db, all, get, run, log } from "./db.js";
import { HttpError } from "./server.js";
import { isNetwork, can } from "./auth.js";
import { route, bad } from "./routes.js";
import { searchKb } from "./kb.js";
import { allowedNumbers, contactsFor, IA_TOPICS } from "./ia.js";
import { enqueue, layout, recipients } from "./mail.js";

const EVO = (process.env.EVOLUTION_URL || "http://detecta-rede-evolution-1:8080").replace(/\/$/, "");
const APP_URL = (process.env.APP_INTERNAL_URL || "http://detecta-rede-app-1:3000").replace(/\/$/, "");
const EVO_KEY = process.env.EVOLUTION_KEY || "";
const GROQ_KEY = process.env.GROQ_API_KEY || "";
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const GROQ_FALLBACK = process.env.GROQ_FALLBACK || "openai/gpt-oss-20b";
const CLAUDE_KEY = process.env.ANTHROPIC_API_KEY || "";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-haiku-5-5";
const PRICE = { "claude-haiku-5-5": [0.10, 0.50] }; // US$ por milhão de tokens (entrada, saída) até 100 mil tokens; acima disso a Anthropic cobra 5x
const INSTANCE = process.env.EVOLUTION_INSTANCE || "detecta-assistente";
const HOOK_TOKEN = crypto.createHash("sha256").update("wa:" + (process.env.JWT_SECRET || "dev")).digest("hex").slice(0, 32);
const onlyHQ = (ctx, edit) => { if (!isNetwork(ctx.user) || (edit && !can(ctx.user, "users", 2))) throw new HttpError(403, "Apenas a franqueadora."); };
const digits = (s) => String(s || "").replace(/\D/g, "");
const same = (a, b) => { a = digits(a); b = digits(b); const s = (x) => x.length >= 11 && x.startsWith("55") ? x.slice(2) : x; a = s(a); b = s(b); const n = (x) => x.length === 11 ? x.slice(0, 2) + x.slice(3) : x; return n(a) === n(b); };

export function initWhatsapp() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS wa_conversations (id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL, unit_id INTEGER, contact_name TEXT, status TEXT NOT NULL DEFAULT 'aberta',
    started_at TEXT NOT NULL DEFAULT (datetime('now')), last_at TEXT NOT NULL DEFAULT (datetime('now')), rating INTEGER, rating_note TEXT, awaiting TEXT, escalated INTEGER NOT NULL DEFAULT 0, not_found INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS idx_wa_conv_phone ON wa_conversations(phone);
  CREATE TABLE IF NOT EXISTS wa_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, conv_id INTEGER NOT NULL, dir TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'text', text TEXT, sources TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE INDEX IF NOT EXISTS idx_wa_msg_conv ON wa_messages(conv_id);
  CREATE TABLE IF NOT EXISTS wa_escalations (id INTEGER PRIMARY KEY AUTOINCREMENT, conv_id INTEGER, unit_id INTEGER, phone TEXT, contact_name TEXT, question TEXT NOT NULL, topic TEXT NOT NULL DEFAULT 'todos', reason TEXT,
    status TEXT NOT NULL DEFAULT 'aberta', answer TEXT, answered_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), due_at TEXT, answered_at TEXT, faq_doc_id INTEGER);
  CREATE TABLE IF NOT EXISTS wa_terms (phone TEXT PRIMARY KEY, accepted_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS wa_blocked_notice (phone TEXT PRIMARY KEY, at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS wa_groups (jid TEXT PRIMARY KEY, name TEXT, unit_id INTEGER, active INTEGER NOT NULL DEFAULT 0, intro_at TEXT, seen_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  `);
  try { db.exec("ALTER TABLE wa_escalations ADD COLUMN answered_name TEXT"); } catch {}
  try { db.exec("ALTER TABLE wa_escalations ADD COLUMN via TEXT"); } catch {}
  db.exec(`CREATE TABLE IF NOT EXISTS ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')), provider TEXT, model TEXT, purpose TEXT,
    in_tok INTEGER, out_tok INTEGER, usd REAL NOT NULL DEFAULT 0, rate REAL, brl REAL NOT NULL DEFAULT 0); CREATE INDEX IF NOT EXISTS idx_ai_usage_at ON ai_usage(at);`);
  usdBrl().catch(() => {}); setInterval(() => usdBrl().catch(() => {}), 3600e3);
  setInterval(() => { askRatings().catch(e => console.error("wa rating", e.message)); }, 60e3);
  db.exec(`CREATE TABLE IF NOT EXISTS wa_learnings (id INTEGER PRIMARY KEY AUTOINCREMENT, conv_id INTEGER, unit_id INTEGER, question TEXT NOT NULL, answer TEXT NOT NULL, topic TEXT,
    who TEXT, origin TEXT, confidence TEXT, evidence TEXT, status TEXT NOT NULL DEFAULT 'pendente', faq_doc_id INTEGER, decided_by INTEGER, decided_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_wa_learn_status ON wa_learnings(status);`);
  // análise diária das conversas (20h, horário de Brasília) — cada mensagem é lida uma vez só
  setInterval(() => { const br = new Date(Date.now() - 3 * 3600e3); const day = br.toISOString().slice(0, 10);
    if (br.getUTCHours() >= 20 && setting("wa_learn_day") !== day) { setSetting("wa_learn_day", day); runLearning().catch(e => console.error("wa learn run", e.message)); } }, 10 * 60e3);
}

/* ---------- Evolution API ---------- */
async function evo(path, method = "GET", body) {
  if (!EVO_KEY) throw new Error("WhatsApp não configurado: falta EVOLUTION_KEY no servidor.");
  const r = await fetch(EVO + path, { method, headers: { apikey: EVO_KEY, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  if (!r.ok) { const e = new Error(j?.response?.message?.toString?.() || j?.message || `Evolution ${r.status}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
export async function sendText(number, text, quoted) {
  const isGroup = String(number).includes("@g.us");
  const n = digits(number); const num = isGroup ? String(number) : (n.length <= 11 ? "55" + n : n);
  const body = { number: num, text, delay: 900 };
  if (quoted?.id) body.quoted = { key: { id: quoted.id, remoteJid: quoted.remoteJid, fromMe: false, participant: quoted.participant }, message: { conversation: quoted.text || "" } };
  return evo(`/message/sendText/${INSTANCE}`, "POST", body);
}
const EVO_SETTINGS = { rejectCall: false, msgCall: "", groupsIgnore: false, alwaysOnline: false, readMessages: true, readStatus: false, syncFullHistory: false };
const applySettings = () => evo(`/settings/set/${INSTANCE}`, "POST", EVO_SETTINGS).catch(e => console.error("wa settings", e.message));
async function state() { try { const j = await evo(`/instance/connectionState/${INSTANCE}`); return j?.instance?.state || j?.state || "close"; } catch (e) { return e.status === 404 ? "none" : "error:" + e.message; } }

/* ---------- cotação do dólar (AwesomeAPI; reserva: PTAX do Banco Central) ---------- */
const setting = (k) => get("select value from settings where key=?", k)?.value;
const setSetting = (k, v) => run("insert into settings(key,value) values(?,?) on conflict(key) do update set value=excluded.value", k, String(v));
let fx = null;
async function usdBrl(force) {
  if (!force && fx && Date.now() - fx.ts < 3600e3) return fx;
  try {
    const j = await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL", { signal: AbortSignal.timeout(8000) }).then(r => r.json());
    const v = Number(j?.USDBRL?.bid); if (v > 1) { fx = { rate: v, src: "AwesomeAPI (comercial)", when: j.USDBRL.create_date, ts: Date.now() }; setSetting("fx_last", JSON.stringify(fx)); return fx; }
  } catch (e) { console.error("fx awesome", e.message); }
  try {
    for (let d = 0; d < 7; d++) {
      const t = new Date(Date.now() - 3 * 3600e3 - d * 864e5), ds = `${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}-${t.getUTCFullYear()}`;
      const j = await fetch(`https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='${ds}'&$format=json`, { signal: AbortSignal.timeout(8000) }).then(r => r.json());
      const v = j?.value?.at(-1); if (v?.cotacaoVenda > 1) { fx = { rate: v.cotacaoVenda, src: "PTAX Banco Central", when: v.dataHoraCotacao, ts: Date.now() }; setSetting("fx_last", JSON.stringify(fx)); return fx; }
    }
  } catch (e) { console.error("fx bcb", e.message); }
  if (!fx) { try { fx = JSON.parse(setting("fx_last") || "null"); } catch {} }
  return fx || { rate: 0, src: "indisponível", when: null, ts: 0 };
}
function logUsage(provider, model, purpose, inTok, outTok) {
  const p = PRICE[model] || [0, 0], k = inTok > 100000 ? 5 : 1, usd = (inTok * p[0] + outTok * p[1]) * k / 1e6, rate = fx?.rate || 0;
  try { run("insert into ai_usage(provider, model, purpose, in_tok, out_tok, usd, rate, brl) values(?,?,?,?,?,?,?,?)", provider, model, purpose, inTok | 0, outTok | 0, usd, rate, usd * rate); } catch (e) { console.error("ai_usage", e.message); }
}

/* ---------- Claude (principal, quando houver ANTHROPIC_API_KEY) ---------- */
async function claudeChat(messages, maxTokens, purpose) {
  const system = messages.filter(m => m.role === "system").map(m => m.content).join("\n\n"), msgs = [];
  for (const m of messages.filter(m => m.role !== "system")) { const role = m.role === "assistant" ? "assistant" : "user"; if (msgs.length && msgs.at(-1).role === role) msgs.at(-1).content += "\n\n" + m.content; else msgs.push({ role, content: String(m.content || "") }); }
  if (msgs[0]?.role !== "user") msgs.unshift({ role: "user", content: "(início da conversa)" });
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": CLAUDE_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: Math.max(maxTokens, 10), temperature: 0.2, system, messages: msgs }), signal: AbortSignal.timeout(45000) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { logUsage("claude", CLAUDE_MODEL, purpose, j.usage?.input_tokens || 0, j.usage?.output_tokens || 0); return (j.content || []).filter(c => c.type === "text").map(c => c.text).join("").trim(); }
    last = new Error(j?.error?.message || `Claude ${r.status}`); console.error("claude", r.status, last.message);
    if (r.status !== 429 && r.status !== 529 && r.status < 500) break;
    await new Promise(ok => setTimeout(ok, 4000));
  }
  throw last;
}

/* ---------- IA: Claude primeiro; se falhar (sem saldo, fora do ar), Groq ---------- */
async function groqChat(messages, maxTokens = 600, model = GROQ_MODEL) {
  const purpose = maxTokens >= 100 ? "resposta" : "triagem";
  if (CLAUDE_KEY) { try { return await claudeChat(messages, maxTokens, purpose); } catch (e) { console.error("claude falhou, usando Groq:", e.message); } }
  if (!GROQ_KEY) throw new Error("Falta GROQ_API_KEY no servidor.");
  let last;
  for (let attempt = 0; attempt < 3; attempt++) { // limite por minuto do Groq grátis: espera e tenta de novo; na última tentativa usa o modelo menor
    const m = attempt === 2 ? GROQ_FALLBACK : model, oss = /gpt-oss/.test(m);
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${GROQ_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: m, messages, temperature: 0.2, max_tokens: oss ? maxTokens + 1500 : maxTokens, ...(oss ? { reasoning_effort: "low", include_reasoning: false } : {}) }), signal: AbortSignal.timeout(45000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { logUsage("groq", m, purpose, j.usage?.prompt_tokens || 0, j.usage?.completion_tokens || 0); return String(j.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(); }
      last = new Error(j?.error?.message || `Groq ${r.status}`); console.error("groq", r.status, last.message);
      if (r.status !== 429 && r.status < 500) { if (attempt < 2) { attempt = 1; continue; } break; } // modelo fora do ar/erro: pula direto pro reserva
      await new Promise(ok => setTimeout(ok, Math.min(20, Number(r.headers.get("retry-after")) || 4 * (attempt + 1)) * 1000));
    } catch (e) { last = e; console.error("groq", e.message); await new Promise(ok => setTimeout(ok, 3000)); }
  }
  throw last || new Error("Groq indisponível");
}
async function groqTranscribe(base64, mime = "audio/ogg") {
  if (!GROQ_KEY) throw new Error("Falta GROQ_API_KEY no servidor.");
  const fd = new FormData(); fd.append("file", new Blob([Buffer.from(base64, "base64")], { type: mime }), mime.includes("mp4") ? "audio.m4a" : "audio.ogg");
  fd.append("model", "whisper-large-v3-turbo"); fd.append("language", "pt"); fd.append("response_format", "json");
  const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${GROQ_KEY}` }, body: fd, signal: AbortSignal.timeout(60000) });
  const j = await r.json(); if (!r.ok) throw new Error(j?.error?.message || `Groq áudio ${r.status}`);
  return (j.text || "").trim();
}

/* prazo de 4 horas úteis: seg–sex 08:30–17:30 (horário de Brasília) */
function dueBusiness(hours = 4, from = new Date()) {
  const BR = -3 * 3600e3; let t = new Date(from.getTime() + BR); let left = hours * 60;
  const open = (d) => { const x = new Date(d); x.setUTCHours(8, 30, 0, 0); return x; }, close = (d) => { const x = new Date(d); x.setUTCHours(17, 30, 0, 0); return x; };
  for (let guard = 0; left > 0 && guard < 60; guard++) {
    const wd = t.getUTCDay(); if (wd === 0 || wd === 6 || t >= close(t)) { t = open(new Date(t.getTime() + 864e5)); continue; }
    if (t < open(t)) t = open(t);
    const avail = (close(t) - t) / 60e3; if (left <= avail) { t = new Date(t.getTime() + left * 60e3); left = 0; } else { left -= avail; t = open(new Date(t.getTime() + 864e5)); }
  }
  return new Date(t.getTime() - BR).toISOString().replace("T", " ").slice(0, 19);
}

/* ---------- textos fixos ---------- */
const TERMO = `*Termo de Uso – Assistente Detecta*

1. A Assistente Detecta é uma ferramenta de apoio da DETECTA FOUR FRANCHISE LTDA para tirar dúvidas dos franqueados com base nos manuais, treinamentos e modelos oficiais da rede.
2. As respostas são orientação. A decisão técnica e comercial em cada atendimento é da unidade e do seu responsável técnico, seguindo o rótulo dos produtos e a legislação.
3. Preço, garantia fora do padrão, contrato e casos especiais são confirmados pela franqueadora. A Assistente encaminha esses assuntos.
4. Em emergência (acidente, intoxicação, exposição a produto), ligue para o Disque-Intoxicação (0800 722 6001) ou o SAMU (192). Não espere a resposta da Assistente.
5. O acesso é pessoal, liberado só para os números cadastrados pela franqueadora. Não repasse o número da Assistente nem o conteúdo das respostas para fora da rede.
6. As conversas ficam registradas para melhorar o atendimento e o material da rede. Não envie dados pessoais de clientes (CPF, endereço, telefone) sem necessidade.
7. O conteúdo dos manuais é confidencial e de propriedade da franqueadora, conforme o contrato de franquia.

Para começar, responda *ACEITO*.`;
const NAO_CADASTRADO = "Olá! Este número atende apenas franqueados cadastrados da rede Detecta. Se você é franqueado, peça à franqueadora para liberar o seu WhatsApp.";
const PRIV_GRUPO = "Não posso responder essa mensagem aqui. Por favor, faça a pergunta no grupo da franquia para que todos os responsáveis também consigam analisar.";
const PESQUISA = "Sua dúvida foi resolvida?\n*1* Sim\n*2* Em parte\n*3* Não";
const EMERG = "⚠️ Em caso de acidente, intoxicação ou exposição a produto, ligue AGORA para o *Disque-Intoxicação 0800 722 6001* ou o *SAMU 192*. Siga a Ficha de Dados de Segurança (FDS) do produto.\nJá avisei a franqueadora.";
const SYSTEM = (unit) => `Você é a Assistente Detecta, que tira dúvidas dos franqueados da rede Detecta (controle de pragas urbanas) pelo WhatsApp. Está falando com a unidade ${unit}.
Regras obrigatórias:
1. Responda SÓ com base nos TRECHOS fornecidos (manuais, POPs, vídeos, folhetos e respostas aprovadas da rede). Nunca use conhecimento de fora nem invente.
2. Os trechos vêm de VÁRIOS materiais: leia todos e junte o que responde a pergunta, sem repetir. Seja objetiva: sem introdução, sem repetir a pergunta e sem assuntos que não foram perguntados.
3. Termine com uma linha em branco e as fontes (até 2) em itálico: "_Fonte: <material>, <página/minuto>_".
4. Só se NENHUM trecho tiver relação com a pergunta, responda exatamente: [ENCAMINHAR] e mais nada. Se os trechos respondem em parte, responda o que eles dizem e diga o que falta confirmar com a franqueadora.
5. Pergunta vaga: faça UMA pergunta de esclarecimento curta.
6. Preço e garantia: informe só a referência do material e diga que pode mudar conforme a análise do local.
7. Produto químico: oriente seguir o rótulo e a FDS.
8. FORMATO (WhatsApp): comece com a resposta direta em 1 ou 2 frases. Depois detalhe o que for útil para executar (método, produto/princípio ativo, como aplicar, cuidados, frequência) em até 6 tópicos começando com "• ", cada um com o termo principal em *negrito* e 1 ou 2 linhas. Deixe UMA LINHA EM BRANCO entre a abertura, os tópicos e a fonte. Tamanho de meio termo: completo para o franqueado agir, sem enrolação (no máximo 14 linhas e 1.000 caracteres). Português simples. Sem saudação, sem "espero ter ajudado", sem títulos com #.
9. Caso de um cliente específico de outra unidade nunca vira resposta.`;
/* busca ampla: pega muitos trechos e escolhe os melhores de materiais diferentes (máx. 3 por material, até 10) */
function gather(q) {
  const all_ = searchKb(q, 40), per = new Map(), out = [];
  for (const h of all_) { const n = per.get(h.doc_id) || 0; if (n >= 3) continue; per.set(h.doc_id, n + 1); out.push(h); if (out.length >= 10) break; }
  return out;
}
const srcList = (hits) => { const seen = new Set(), out = []; for (const h of hits) { if (seen.has(h.doc_id)) continue; seen.add(h.doc_id); out.push({ doc_id: h.doc_id, title: h.title, ref: h.ref }); if (out.length >= 4) break; } return out; };

/* ---------- classificação de assunto ---------- */
const RULES = [
  { topic: "emergencia", re: /intoxica|passou mal|acidente|inal(ou|ei)|exposi[çc][aã]o|queimadura|desmai|vazamento de produto|samu/i, emergency: true },
  { topic: "emergencia", re: /fiscaliza|vigil[aâ]ncia sanit|cetesb|minist[eé]rio do trabalho|auto de infra/i },
  { topic: "juridico", re: /contrato|cl[aá]usula|processo judicial|advogad|reclama[çc][aã]o formal|procon|notifica[çc][aã]o extra/i },
  { topic: "financeiro", re: /royalt|boleto|fatur|repasse|taxa de franquia|financeiro/i },
  { topic: "comercial", re: /pre[çc]o|valor|desconto|or[çc]amento|proposta|garantia/i },
  { topic: "sistema", re: /sistema|senha|acesso|login|smartcip|detecta rede/i },
  { topic: "tecnico", re: /produto|dilui|aplica|praga|cupim|barata|rato|roedor|escorpi|mosquito|formiga|pulga|percevejo/i },
];
const topicOf = (t) => (RULES.find(r => r.re.test(t)) || { topic: "todos" }).topic;
const wantsHuman = (t) => /falar com (algu[eé]m|uma pessoa|atendente|humano)|quero (um|uma) (atendente|pessoa)|atendimento humano/i.test(t);

/* ---------- conversa ---------- */
function convFor(phone, who) {
  let c = get("select * from wa_conversations where phone=? and status='aberta' and last_at>datetime('now','-12 hours') order by id desc limit 1", phone);
  if (!c) { run("update wa_conversations set status='encerrada' where phone=? and status='aberta'", phone); c = get("select * from wa_conversations where id=?", run("insert into wa_conversations(phone,unit_id,contact_name) values(?,?,?)", phone, who?.unit_id || null, who?.name || null).lastInsertRowid); }
  return c;
}
const saveMsg = (conv, dir, text, kind = "text", sources = null) => { run("insert into wa_messages(conv_id,dir,kind,text,sources) values(?,?,?,?,?)", conv.id, dir, kind, text, sources ? JSON.stringify(sources) : null); run("update wa_conversations set last_at=datetime('now') where id=?", conv.id); };
async function reply(conv, phone, text, sources) { saveMsg(conv, "out", text, "text", sources); try { await sendText(phone, text); } catch (e) { console.error("wa send", e.message); } }

async function escalate(conv, who, phone, question, topic, reason) {
  const id = run("insert into wa_escalations(conv_id,unit_id,phone,contact_name,question,topic,reason,due_at) values(?,?,?,?,?,?,?,?)", conv.id, who.unit_id, phone, who.name || null, question.slice(0, 2000), topic, reason, dueBusiness(4)).lastInsertRowid;
  run("update wa_conversations set escalated=1 where id=?", conv.id);
  const people = contactsFor(topic);
  const msg = `*Dúvida encaminhada pela Assistente* (#${id})\nUnidade: ${who.unit_name}\nQuem: ${who.name || phone}\nAssunto: ${topic === "todos" ? "Geral" : (IA_TOPICS[topic] || topic)}\n\n"${question.slice(0, 900)}"\n\n${String(phone).includes("@g.us") ? "Responda no próprio grupo, *citando a mensagem* do franqueado (a assistente aprende), ou pelo Detecta Rede em Assistente IA > Fila." : "Responda pelo Detecta Rede em Assistente IA > Fila."} Prazo: 4 horas úteis.`;
  for (const p of people) { try { await sendText(p.whatsapp, msg); } catch (e) { console.error("wa notify", e.message); } }
  const emails = people.map(p => p.email).filter(Boolean);
  enqueue(emails.length ? emails : recipients.network(), `Dúvida encaminhada pela Assistente — ${who.unit_name}`, layout("Dúvida para responder", `<p><b>${who.unit_name}</b> (${who.name || phone}) perguntou:</p><blockquote>${question.replace(/[<>&]/g, "")}</blockquote><p>Assunto: ${IA_TOPICS[topic] || topic}. Prazo: 4 horas úteis.</p>`, { label: "Responder no sistema", path: "/" }), `Dúvida de ${who.unit_name}: ${question}`, `wa:${id}`);
  log(null, who.unit_id, "assistente", `Dúvida encaminhada pela Assistente (#${id}, ${IA_TOPICS[topic] || topic})`);
  return id;
}

export async function handleIncoming(phone, text, kind, pushName) {
  phone = digits(phone);
  const who = allowedNumbers().find(a => same(a.digits, phone));
  if (!who) { // não cadastrado: só a mensagem padrão, no máximo 1 vez por dia
    const n = get("select at from wa_blocked_notice where phone=?", phone);
    if (!n || n.at < new Date(Date.now() - 864e5).toISOString()) { run("insert into wa_blocked_notice(phone,at) values(?,?) on conflict(phone) do update set at=excluded.at", phone, new Date().toISOString()); try { await sendText(phone, NAO_CADASTRADO); } catch {} }
    return;
  }
  const conv = convFor(phone, who);
  saveMsg(conv, "in", text, kind);
  const t = noMentions(text);
  if ((setting("wa_private_mode") || "grupo") === "grupo") { // regra da franqueadora: dúvidas só no grupo da franquia (emergência continua sendo atendida)
    if (RULES.some(r => r.emergency && r.re.test(t))) { await escalate(conv, who, phone, t, "emergencia", "emergência (privado)"); return reply(conv, phone, EMERG); }
    const k = "g:" + phone, n = get("select at from wa_blocked_notice where phone=?", k);
    if (!n || n.at < new Date(Date.now() - 30 * 60e3).toISOString()) { run("insert into wa_blocked_notice(phone,at) values(?,?) on conflict(phone) do update set at=excluded.at", k, new Date().toISOString()); return reply(conv, phone, PRIV_GRUPO); }
    return;
  }
  if (!get("select 1 from wa_terms where phone=?", phone)) {
    if (/^aceito\b/i.test(t)) { run("insert or ignore into wa_terms(phone) values(?)", phone); log(null, who.unit_id, "assistente", `Termo de uso aceito por ${who.name || phone}`); return reply(conv, phone, `Obrigado, ${who.name || "franqueado"}! Pode mandar sua dúvida por texto ou áudio.`); }
    return reply(conv, phone, TERMO);
  }
  if (conv.awaiting === "rating") {
    const m = t.match(/^[123]\b/);
    if (m) { const v = +m[0]; run("update wa_conversations set rating=?, awaiting=? where id=?", v, v === 1 ? null : "rating_note", conv.id); return reply(conv, phone, v === 1 ? "Ótimo! Obrigado pela avaliação." : "O que faltou na resposta? Sua opinião ajuda a melhorar os manuais."); }
    run("update wa_conversations set awaiting=null where id=?", conv.id);
  } else if (conv.awaiting === "rating_note") {
    run("update wa_conversations set rating_note=?, awaiting=null, status='encerrada' where id=?", t.slice(0, 1000), conv.id);
    return reply(conv, phone, "Anotado. Obrigado!");
  }
  if (!t) return reply(conv, phone, "Não consegui entender a mensagem. Pode escrever ou mandar o áudio de novo?");

  const rule = RULES.find(r => r.re.test(t)); const topic = topicOf(t);
  if (rule?.emergency) { await escalate(conv, who, phone, t, "emergencia", "emergência"); return reply(conv, phone, EMERG); }
  if (!ACK.test(t)) await reply(conv, phone, holdMsg(who.name)); // regra da franqueadora: avisa que está analisando antes de responder
  if (wantsHuman(t)) { await escalate(conv, who, phone, t, topic, "pedido de atendimento humano"); return reply(conv, phone, "Certo, encaminhei para a franqueadora. Você recebe a resposta aqui em até 4 horas úteis."); }
  if (topic === "juridico" || (topic === "emergencia")) { await escalate(conv, who, phone, t, topic, "assunto que exige a franqueadora"); return reply(conv, phone, "Esse assunto é tratado direto pela franqueadora. Já encaminhei e você recebe a resposta aqui em até 4 horas úteis."); }

  const hits = gather(t);
  if (!hits.length) { run("update wa_conversations set not_found=not_found+1 where id=?", conv.id); await escalate(conv, who, phone, t, topic, "não encontrado no material"); return reply(conv, phone, "Não encontrei isso nos manuais da rede. Encaminhei para a franqueadora e você recebe a resposta aqui em até 4 horas úteis."); }
  const ctx = hits.map((h, i) => `[${i + 1}] ${h.title}${h.ref ? " (" + h.ref + ")" : ""}:\n${h.text}`).join("\n\n");
  const hist = all("select dir, text from wa_messages where conv_id=? order by id desc limit 7", conv.id).reverse().slice(0, -1).map(m => ({ role: m.dir === "in" ? "user" : "assistant", content: (m.text || "").slice(0, 800) }));
  let ans;
  try { ans = await groqChat([{ role: "system", content: SYSTEM(who.unit_name) }, ...hist, { role: "user", content: `TRECHOS DOS MATERIAIS:\n${ctx}\n\nPERGUNTA DO FRANQUEADO:\n${t}` }], 900); }
  catch (e) { console.error("groq", e.message); await escalate(conv, who, phone, t, topic, "falha na IA"); return reply(conv, phone, "Tive um problema para consultar os manuais agora. Encaminhei sua dúvida para a franqueadora."); }
  if (!ans || /\[ENCAMINHAR\]/i.test(ans)) { run("update wa_conversations set not_found=not_found+1 where id=?", conv.id); await escalate(conv, who, phone, t, topic, "material não responde"); return reply(conv, phone, "Os manuais não respondem isso com segurança. Encaminhei para a franqueadora e você recebe a resposta aqui em até 4 horas úteis."); }
  ans = tidy(ans); if (topic === "comercial" && /pre[çc]o|valor|desconto/i.test(t)) ans += "\n\n_Valores são referência e podem mudar conforme a análise do local._";
  return reply(conv, phone, ans, srcList(hits));
}
/* =====================================================================
   GRUPOS: a assistente responde primeiro as dúvidas dos franqueados no grupo da unidade.
   Mensagens da equipe da franqueadora são ignoradas (e fecham a dúvida aberta do grupo).
   ===================================================================== */
const GROUP_INTRO = `Olá, pessoal! Sou a *Assistente da Detecta Franqueadora*. A partir de agora eu respondo aqui no grupo as dúvidas sobre manuais, produtos, procedimentos, modelos e sistema, sempre com base no material oficial da rede. Pode perguntar por texto ou áudio. Quando eu não souber, chamo a equipe da franqueadora, que responde aqui mesmo.

🧪 Estamos em *período de teste*. Se alguma resposta não ficar boa, avise aqui para a gente ajustar.`;
const hqExtra = () => { const r = get("select value from settings where key='wa_hq_numbers'"); return String(r?.value || "").split(/[\n,;]+/).map(digits).filter(x => x.length >= 10); };
function isHQ(phone) {
  if (!phone) return false;
  if (all("select whatsapp from ia_contacts").some(c => same(c.whatsapp, phone))) return true;
  return hqExtra().some(n => same(n, phone));
}
/* espaçamento no WhatsApp: linha em branco antes dos tópicos e da fonte, sem buracos duplos */
const tidy = (a) => String(a || "").replace(/\r/g, "").replace(/^#+\s*/gm, "").replace(/^\s*[-*]\s+/gm, "• ")
  .replace(/([^\n])\n(• )/, "$1\n\n$2").replace(/([^\n])\n(_?Fontes?:)/i, "$1\n\n$2").replace(/\n{3,}/g, "\n\n").trim();
/* primeira resposta a toda pergunta de franqueado (regra da franqueadora) */
const holdMsg = (name) => { const f = String(name || "").trim().split(/\s+/)[0]; const ok = f && /^[a-zà-ú]{2,}$/i.test(f) && !/^(detecta|franquia|unidade|empresa|dedetizadora|controle|grupo)$/i.test(f);
  return `Olá${ok ? ", " + f[0].toUpperCase() + f.slice(1).toLowerCase() : ""}! Estou analisando sua pergunta e lhe retorno logo em seguida.`; };
const ACK = /^(ok+|okay|blz|beleza|show|top|valeu|vlw|obrigad[oa]s?|obg|bom dia|boa tarde|boa noite|oi+|ol[aá]|kkk+|rs+|haha+|sim|n[aã]o|certo|perfeito|combinado|👍|🙏|👏)[!. ]*$/i;
const ASKS = /\?|^(como|qual|quais|quando|onde|quanto|quantos|quantas|por ?que|o que|pode|posso|podemos|devo|deve|tem como|existe|algu[eé]m sabe|algu[eé]m tem|d[uú]vida|me ajuda|ajuda)\b/i;
async function isQuestion(t) {
  if (!t || t.length < 8 || ACK.test(t.trim())) return false;
  if (ASKS.test(t.trim())) return true;
  try {
    const a = await groqChat([{ role: "system", content: "Você classifica mensagens de um grupo de WhatsApp de uma franquia de controle de pragas. Responda só SIM ou NAO." },
      { role: "user", content: `Esta mensagem é uma dúvida ou pedido de orientação que espera uma resposta (sobre técnica, produto, procedimento, comercial, sistema ou regra da rede)?\n\n"${t.slice(0, 600)}"` }], 3);
    return /^s/i.test(a.trim());
  } catch { return false; } // na dúvida, fica quieta
}
const pending = new Map(); // junta mensagens seguidas da mesma pessoa (12 s) antes de responder
const noMentions = (t) => String(t || "").replace(/\s*@\d{6,}[,:]?/g, "").replace(/\s{2,}/g, " ").trim();
/* ---------- pedido de material ("me reenvia o vídeo de ...") → link do portal (o arquivo continua só para visualizar) ---------- */
const MAT_RE = /\b(re)?(envi|mand|encaminh|pass|compartilh|link|cad[eê]|onde (est|fic|acho))\w*[\s\S]{0,80}\b(v[ií]deos?|pdf|manua(l|is)|arquivos?|materia(l|is)|apostilas?|planilhas?|aulas?|treinamentos?|documentos?|modelos?)\b/i;
const MAT_SKIP = new Set("reenviar reenvia reenvie enviar envia envie mandar manda mande encaminhar encaminha encaminhe passar passa compartilhar link cade onde esta fica acho video videos pdf arquivo arquivos material materiais manual manuais apostila aula aulas treinamento documento modelo favor por poderia pode podem consegue conseguem consegui esse essa este esta isso aquele sobre explicativo explicando assistente detecta franqueadora ola oi bom boa dia tarde noite voce vcs pra para com uma uns umas dos das nos nas que tem ter novamente denovo".split(" "));
const normTxt = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w\s]/g, " ");
export function findMaterials(q) {
  const toks = [...new Set(normTxt(q).split(/\s+/).filter(w => w.length > 2 && !MAT_SKIP.has(w)).map(w => w.length > 4 ? w.replace(/(oes|aes|ns|s)$/, "") : w))];
  if (!toks.length) return [];
  let files = []; try { files = all("select i.id, i.name, f.mime from lib_items i left join files f on f.id=i.file_id where i.type='file'"); } catch { return []; }
  const wantVideo = /v[ií]deo/i.test(q), wantPdf = /pdf|manual|apostila/i.test(q);
  const need = Math.max(1, Math.ceil(toks.length * 0.6));
  return files.map(f => { const n = normTxt(f.name); const score = toks.filter(t => n.includes(t)).length + (wantVideo && /^video\//.test(f.mime || "") ? 0.5 : 0) + (wantPdf && /pdf/.test(f.mime || "") ? 0.5 : 0); return { ...f, score }; })
    .filter(f => f.score >= need).sort((a, b) => b.score - a.score || a.name.length - b.name.length).slice(0, 3);
}
function matReply(mats, H) {
  const site = (setting("site_url") || "https://portaldofranqueado.detecta.com.br").replace(/\/$/, "");
  const nm = (f) => f.name.replace(/\.[^.]+$/, "");
  return H(`${mats.length > 1 ? "aqui estão os materiais" : "aqui está o material"}:\n\n${mats.map(f => `📎 *${nm(f)}*\n${site}/#lib=${f.id}`).join("\n\n")}\n\nO link abre no Portal do Franqueado (entre com o seu login) e lá você assiste ou lê direto.`);
}

let learnSoon = null; const teamAt = new Map(); const TEAM_QUIET = 30 * 60e3; // 30 min de silêncio depois que a equipe fala no grupo
const teamSpoke = (gjid, since) => (teamAt.get(gjid) || 0) > since;
export function handleGroup(gjid, phone, text, kind, pushName, quoted) {
  text = noMentions(text);
  const g = get("select * from wa_groups where jid=?", gjid);
  if (!g) { run("insert or ignore into wa_groups(jid, seen_at) values(?, datetime('now'))", gjid); return; }
  run("update wa_groups set seen_at=datetime('now') where jid=?", gjid);
  if (!g.active || !g.unit_id) return;
  phone = digits(phone); const t = (text || "").trim();
  if (isHQ(phone)) { // a equipe da franqueadora entrou na conversa: a assistente para na hora
    teamAt.set(gjid, Date.now());
    for (const [k, p] of pending) if (k.startsWith(gjid + "|")) { clearTimeout(p.timer); pending.delete(k); // pergunta que a assistente ia responder: fica guardada
      if (p.texts.length) { const c = convFor(gjid, { unit_id: g.unit_id, name: `Grupo: ${g.name || ""}`.trim() }); saveMsg(c, "in", `[${p.pushName || k.split("|")[1]}] ${p.texts.join("\n")}`, p.kind); } }
    clearTimeout(learnSoon); learnSoon = setTimeout(() => runLearning().catch(e => console.error("wa learn run", e.message)), 10 * 60e3); // 10 min depois da última fala da equipe, guarda o que foi ensinado
    learnFromTeam(g, phone, t, pushName, quoted).catch(e => console.error("wa learn", e.message)); return; }
  if (Date.now() - (teamAt.get(gjid) || 0) < TEAM_QUIET) { // equipe conversando no grupo: assistente fica quieta, só guarda a mensagem
    if (t) { const c = convFor(gjid, { unit_id: g.unit_id, name: `Grupo: ${g.name || ""}`.trim() }); saveMsg(c, "in", `[${pushName || phone}] ${t}`, kind); } return; }
  const k = gjid + "|" + phone; const p = pending.get(k) || { texts: [], kind: "text" };
  if (t) p.texts.push(t); if (kind === "audio") p.kind = "audio"; p.quoted = quoted; p.pushName = pushName;
  clearTimeout(p.timer); p.timer = setTimeout(() => { pending.delete(k); groupQuestion(g, phone, p.texts.join("\n"), p.kind, p.pushName, p.quoted).catch(e => console.error("wa group", e)); }, 12000);
  pending.set(k, p);
}
/* ---------- aprender com as respostas da equipe no grupo ----------
   1) havia dúvida aberta do grupo  -> vira resposta + FAQ
   2) a equipe respondeu "em cima" (citando) a mensagem de um franqueado -> pergunta citada + resposta viram FAQ
   3) mensagens seguidas da mesma pessoa da equipe (até 10 min) completam a mesma resposta
   Jurídico e emergência nunca entram no FAQ automaticamente. Tudo pode ser removido do FAQ no painel. */
const NO_FAQ = ["juridico", "emergencia"];
function saveFaq(question, answer, userId = null) {
  const docId = run("insert into kb_docs(source,title,category,status,created_by) values('faq',?,?,'pronto',?)", question.slice(0, 150), "FAQ da Rede", userId).lastInsertRowid;
  writeFaq(docId, question, answer); return docId;
}
function writeFaq(docId, question, answer) {
  const txt = `Pergunta: ${question}\nResposta aprovada pela franqueadora: ${answer}`;
  run("delete from kb_fts where rowid in (select id from kb_chunks where doc_id=?)", docId); run("delete from kb_chunks where doc_id=?", docId);
  const ch = run("insert into kb_chunks(doc_id,ord,ref,text) values(?,0,null,?)", docId, txt).lastInsertRowid;
  run("insert into kb_fts(rowid,text,title) values(?,?,?)", ch, txt, question.slice(0, 150));
  run("update kb_docs set chars=?, chunks=1, updated_at=datetime('now') where id=?", txt.length, docId);
}
function dropFaq(docId) {
  if (!docId) return;
  run("delete from kb_fts where rowid in (select id from kb_chunks where doc_id=?)", docId); run("delete from kb_chunks where doc_id=?", docId); run("delete from kb_docs where id=? and source='faq'", docId);
}
/* a mensagem da equipe responde de fato a pergunta? ("vou analisar", "blz", "já te falo" não contam) */
const WAITING = /\b(vou|vamos|irei|deixa eu)\s+(analisar|verificar|ver|olhar|checar|confirmar|consultar|responder|corrigir|fazer|pesquisar|levantar)|j[aá]\s+(te\s+)?(falo|respondo|retorno|volto|mando|passo)|um\s+momento|aguard|esper(a|em|ando)\b|daqui a pouco|mais tarde/i;
async function isAnswer(q, a) {
  a = String(a || "").trim(); if (a.length < 8 || ACK.test(a)) return false;
  if (WAITING.test(a) && a.length < 120) return false;
  try {
    const r = await groqChat([{ role: "system", content: "Responda só SIM ou NAO." }, { role: "user", content: `PERGUNTA de um franqueado:\n"${String(q).slice(0, 600)}"\n\nMENSAGEM da franqueadora:\n"${a.slice(0, 800)}"\n\nA mensagem da franqueadora traz uma resposta/orientação de verdade para a pergunta (e não só "vou ver", "ok", brincadeira ou outro assunto)?` }], 3);
    return /^s/i.test(r.trim());
  } catch { return a.length > 40; }
}
const teamName = (phone, pushName) => all("select name, whatsapp from ia_contacts").find(c => same(c.whatsapp, phone))?.name || pushName || phone;
async function learnFromTeam(g, phone, t, pushName, quoted) {
  t = noMentions(t);
  const conv = t ? convFor(g.jid, { unit_id: g.unit_id, name: `Grupo: ${g.name || ""}`.trim() }) : null;
  if (conv && t) saveMsg(conv, "out", `[Equipe · ${pushName || phone}] ${t}`, "equipe");
  if (!t || t.length < 3 || ACK.test(t)) return;
  const who = teamName(phone, pushName);
  // 3) continuação da mesma resposta
  const recent = get("select * from wa_escalations where phone=? and via='grupo' and answered_name=? and answered_at>datetime('now','-10 minutes') order by answered_at desc limit 1", g.jid, who);
  const quotedFromFranchisee = quoted?.qText && quoted.qText.trim().length >= 8 && !isHQ(quoted.qPhone);
  if (recent && !quotedFromFranchisee && await isAnswer(recent.question, t)) {
    const ans = (recent.answer + "\n" + t).slice(0, 4000);
    run("update wa_escalations set answer=?, answered_at=datetime('now') where id=?", ans, recent.id);
    if (recent.faq_doc_id) writeFaq(recent.faq_doc_id, recent.question, ans);
    return;
  }
  // 1) dúvida aberta do grupo (das últimas 24 h) — ou a citada, se bater
  let e = get("select * from wa_escalations where phone=? and status='aberta' and created_at>datetime('now','-24 hours') order by id desc limit 1", g.jid);
  if (quotedFromFranchisee && e && !e.question.includes(quoted.qText.trim().slice(0, 40))) e = null; // citou outra mensagem
  if (e) {
    if (!(await isAnswer(e.question, t))) return; // "vou analisar", "ok"... : a dúvida continua aberta
    const faq = NO_FAQ.includes(e.topic) ? null : saveFaq(noMentions(e.question), t);
    run("update wa_escalations set status='respondida', answer=?, answered_name=?, via='grupo', answered_at=datetime('now'), faq_doc_id=? where id=?", t.slice(0, 4000), who, faq, e.id);
    log(null, g.unit_id, "assistente", `Dúvida #${e.id} respondida no grupo por ${who}${faq ? " e aprendida (FAQ)" : ""}`);
    return;
  }
  // 2) respondeu citando a pergunta de um franqueado (sem passar pela assistente)
  if (quotedFromFranchisee) {
    const q = noMentions(quoted.qText).slice(0, 2000); const topic = topicOf(q);
    if (!(await isAnswer(q, t))) return;
    const faq = NO_FAQ.includes(topic) ? null : saveFaq(q, t);
    const id = run("insert into wa_escalations(conv_id,unit_id,phone,contact_name,question,topic,reason,status,answer,answered_name,via,answered_at,faq_doc_id) values(?,?,?,?,?,?,?,'respondida',?,?,'grupo',datetime('now'),?)",
      conv?.id || null, g.unit_id, g.jid, `grupo ${g.name || ""}`.trim(), q, topic, "respondido direto no grupo pela equipe", t.slice(0, 4000), who, faq).lastInsertRowid;
    log(null, g.unit_id, "assistente", `Resposta da equipe no grupo aprendida (#${id})`);
  }
}
/* ---------- aprendizados: a assistente lê as conversas e propõe o que guardar ----------
   Uma vez por dia (ou no botão "Analisar agora") lê as mensagens novas de grupos e privado, separa o que é
   conhecimento útil para a rede (pergunta + resposta/orientação) e deixa na aba Aprendizados.
   Só vira conhecimento da assistente depois de aprovado (ou automático, se a franqueadora ligar a opção). */
const LEARN_PROMPT = `Você analisa conversas de WhatsApp da rede de franquias Detecta (controle de pragas urbanas) para montar a base de conhecimento da assistente dos franqueados.
Linhas que começam com [Equipe · Nome] são da FRANQUEADORA (fonte confiável). Linhas "ASSISTENTE:" são respostas automáticas da própria assistente (não são fonte nova; só conte se a equipe confirmou ou corrigiu). As demais linhas [Nome] são de franqueados.
Extraia SOMENTE conhecimento útil e reaproveitável por toda a rede: técnica de controle de pragas, produtos e uso, procedimentos, sistema SmartCip, vendas e orçamento (critérios, não valores de um cliente específico), documentos, regras e combinados da franqueadora.
Para cada item gere uma pergunta genérica (como outro franqueado perguntaria) e a resposta completa e objetiva, em português, sem nomes de clientes, telefones, endereços ou dados pessoais.
NÃO extraia: conversa social, cumprimentos, "vou verificar"/"já respondo", agendamentos pontuais, reclamações pessoais, assuntos jurídicos ou de emergência, nem respostas que estejam erradas ou inseguras tecnicamente. Se a resposta da conversa estiver incompleta, só inclua o que foi de fato dito.
Responda APENAS com JSON: {"itens":[{"pergunta":"...","resposta":"...","tema":"...","quem":"equipe|franqueado|assistente","confianca":"alta|media|baixa","trecho":"frase curta da conversa que comprova"}]}. Sem itens: {"itens":[]}.`;
async function learnAI(messages) {
  if (CLAUDE_KEY) { try { return await claudeChat(messages, 3000, "aprendizado"); } catch (e) { console.error("claude aprendizado:", e.message); } }
  return groqChat(messages, 3000);
}
const normQ = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
let learning = false;
export async function runLearning({ max = 60 } = {}) {
  if (learning) return { running: true }; learning = true;
  try {
    const last = Number(setting("wa_learn_last_msg") || 0);
    const convs = all(`select c.id, c.unit_id, c.contact_name, c.phone, max(m.id) top from wa_messages m join wa_conversations c on c.id=m.conv_id where m.id>? group by c.id order by top limit ?`, last, max);
    let added = 0, auto = 0, top = last;
    for (const c of convs) {
      const msgs = all("select id, dir, kind, text from wa_messages where conv_id=? and id<=? order by id desc limit 80", c.id, c.top).reverse();
      const fresh = msgs.filter(m => m.id > last && m.text); if (!fresh.length) { top = Math.max(top, c.top); continue; }
      const team = fresh.some(m => m.kind === "equipe"), humanIn = fresh.filter(m => m.dir === "in").length;
      if (!team && humanIn < 2 && !fresh.some(m => m.dir === "in" && String(m.text).length > 60)) { top = Math.max(top, c.top); continue; } // nada para aprender
      const txt = msgs.filter(m => m.text).map(m => (m.dir === "out" && m.kind !== "equipe" ? "ASSISTENTE: " : "") + String(m.text).slice(0, 1500)).join("\n").slice(-24000);
      let out; try { out = await learnAI([{ role: "system", content: LEARN_PROMPT }, { role: "user", content: `Conversa (${c.contact_name || "privado"}):\n${txt}` }]); }
      catch (e) { console.error("wa learn", e.message); break; } // sem IA agora: tenta de novo na próxima
      top = Math.max(top, c.top);
      let itens = []; try { itens = JSON.parse(String(out).replace(/^[^{]*/, "").replace(/[^}]*$/, "")).itens || []; } catch { itens = []; }
      const known = new Set([...all("select question from wa_learnings").map(x => normQ(x.question)), ...all("select title from kb_docs where source='faq'").map(x => normQ(x.title))]);
      for (const it of itens) {
        const q = String(it.pergunta || "").trim().slice(0, 1000), a = String(it.resposta || "").trim().slice(0, 4000);
        if (q.length < 8 || a.length < 15 || known.has(normQ(q)) || NO_FAQ.includes(topicOf(q))) continue;
        known.add(normQ(q));
        const id = run("insert into wa_learnings(conv_id,unit_id,question,answer,topic,who,origin,confidence,evidence) values(?,?,?,?,?,?,?,?,?)",
          c.id, c.unit_id, q, a, String(it.tema || "").slice(0, 80), String(it.quem || "").slice(0, 20), c.phone?.includes("@g.us") ? "grupo" : "privado", String(it.confianca || "").slice(0, 10), String(it.trecho || "").slice(0, 400)).lastInsertRowid;
        added++;
        if (setting("wa_learn_auto") !== "0" && it.quem === "equipe" && it.confianca !== "baixa") { approveLearning(id, null); auto++; }
      }
    }
    if (top > last) setSetting("wa_learn_last_msg", top);
    setSetting("wa_learn_last_run", new Date().toISOString());
    if (added) log(null, null, "assistente", `Análise das conversas: ${added} aprendizado(s) novo(s)${auto ? `, ${auto} aprovado(s) automaticamente` : ""}`);
    const left = get("select count(*) n from (select distinct conv_id from wa_messages where id>?)", top).n;
    return { conversations: convs.length, added, auto, left };
  } finally { learning = false; }
}
function approveLearning(id, userId) {
  const l = get("select * from wa_learnings where id=?", id); if (!l) return;
  let doc = l.faq_doc_id;
  if (doc && get("select 1 from kb_docs where id=?", doc)) writeFaq(doc, l.question, l.answer); else doc = saveFaq(l.question, l.answer, userId);
  run("update kb_docs set category='Aprendizado das conversas' where id=?", doc);
  run("update wa_learnings set status='aprovado', faq_doc_id=?, decided_by=?, decided_at=datetime('now') where id=?", doc, userId, id);
}
route("GET", "/wa/learnings", (ctx) => {
  onlyHQ(ctx); const st = ["pendente", "aprovado", "descartado"].includes(ctx.query.status) ? ctx.query.status : "pendente";
  const items = all(`select l.*, un.name unit_name, u.name decided_by_name from wa_learnings l left join units un on un.id=l.unit_id left join users u on u.id=l.decided_by where l.status=? order by l.id desc limit 500`, st);
  const counts = Object.fromEntries(all("select status, count(*) n from wa_learnings group by status").map(x => [x.status, x.n]));
  const last = Number(setting("wa_learn_last_msg") || 0);
  return { items, counts, auto: setting("wa_learn_auto") !== "0", last_run: setting("wa_learn_last_run") || null, running: learning,
    waiting: get("select count(*) n from wa_messages where id>?", last).n };
});
route("POST", "/wa/learnings/run", async (ctx) => { onlyHQ(ctx); return runLearning({ max: 40 }); });
route("PUT", "/wa/learnings/auto", (ctx) => { onlyHQ(ctx, true); setSetting("wa_learn_auto", ctx.body.on ? "1" : "0"); return { ok: true }; });
route("PUT", "/wa/learnings/:id", (ctx) => {
  onlyHQ(ctx); const l = get("select * from wa_learnings where id=?", ctx.params.id); if (!l) throw new HttpError(404, "Não encontrado.");
  const q = ctx.body.question !== undefined ? String(ctx.body.question).trim().slice(0, 1000) : l.question, a = ctx.body.answer !== undefined ? String(ctx.body.answer).trim().slice(0, 4000) : l.answer;
  if (q.length < 5 || a.length < 5) bad("Preencha a pergunta e a resposta.");
  run("update wa_learnings set question=?, answer=? where id=?", q, a, l.id);
  const st = ctx.body.status || l.status;
  if (st === "aprovado") approveLearning(l.id, ctx.user.id);
  else if (st === "descartado" || st === "pendente") { if (l.faq_doc_id) dropFaq(l.faq_doc_id); run("update wa_learnings set status=?, faq_doc_id=null, decided_by=?, decided_at=datetime('now') where id=?", st, ctx.user.id, l.id); }
  return get("select * from wa_learnings where id=?", l.id);
});

async function groupQuestion(g, phone, t, kind, pushName, quoted) {
  const unit = get("select id, name from units where id=?", g.unit_id); if (!unit) return;
  const name = (allowedNumbers().find(a => same(a.digits, phone))?.name) || pushName || phone;
  const who = { unit_id: unit.id, unit_name: unit.name, name: `${name} (grupo ${g.name || unit.name})` };
  const conv = convFor(g.jid, { unit_id: unit.id, name: `Grupo: ${g.name || unit.name}` });
  if (!String(conv.contact_name || "").startsWith("Grupo:")) run("update wa_conversations set contact_name=? where id=?", `Grupo: ${g.name || unit.name}`, conv.id);
  if (!t) return; // figurinha, foto sem legenda etc.
  saveMsg(conv, "in", `[${name}] ${t}`, kind);
  if (!(await isQuestion(t))) return;
  const first = (() => { const f = String(name || "").trim().split(/\s+/)[0] || ""; return /^(detecta|franquia|unidade|empresa|dedetizadora|controle)$/i.test(f) || !/^[a-zà-ú]{2,}$/i.test(f) ? "" : f; })(); // "Detecta Salto" não é nome de pessoa
  const H = (s) => first ? `${first}, ${s}` : s[0].toUpperCase() + s.slice(1);
  const started = Date.now() - 13000; // a pergunta chegou ~12 s antes (espera de mensagens seguidas)
  const say = async (text, sources) => { if (teamSpoke(g.jid, started)) return; // a equipe respondeu: a assistente não fala mais
    saveMsg(conv, "out", text, "text", sources); try { await sendText(g.jid, text, quoted); } catch (e) { console.error("wa group send", e.message); } };
  const rule = RULES.find(r => r.re.test(t)); const topic = topicOf(t);
  if (rule?.emergency) { await escalate(conv, who, g.jid, t, "emergencia", "emergência (grupo)"); return say(EMERG); }
  await say(holdMsg(first)); // regra da franqueadora: avisa que está analisando antes de responder
  if (MAT_RE.test(t)) { const mats = findMaterials(t); if (mats.length) return say(matReply(mats, H)); }
  if (wantsHuman(t) || topic === "juridico" || topic === "emergencia") { await escalate(conv, who, g.jid, t, topic, "assunto da franqueadora (grupo)"); return say(H(`esse assunto é com a equipe da franqueadora. Já chamei e a resposta vem aqui no grupo em até 4 horas úteis.`)); }
  if (teamSpoke(g.jid, started)) return;
  const hits = gather(t);
  if (!hits.length) { run("update wa_conversations set not_found=not_found+1 where id=?", conv.id); await escalate(conv, who, g.jid, t, topic, "não encontrado no material (grupo)"); return say(H(`não encontrei isso nos manuais da rede. Já chamei a equipe da franqueadora, que responde aqui no grupo em até 4 horas úteis.`)); }
  const ctx = hits.map((h, i) => `[${i + 1}] ${h.title}${h.ref ? " (" + h.ref + ")" : ""}:\n${h.text}`).join("\n\n");
  let ans;
  try { ans = await groqChat([{ role: "system", content: SYSTEM(unit.name) + `\n10. Você está num GRUPO de WhatsApp. ${first ? `Comece com "${first}, " e já a resposta direta (ela já recebeu o aviso de que você está analisando; não cumprimente de novo).` : "Não chame a pessoa por nome nem cumprimente (ela já recebeu o aviso de que você está analisando); vá direto à resposta."}` }, { role: "user", content: `TRECHOS DOS MATERIAIS:\n${ctx}\n\nPERGUNTA${first ? " DE " + first.toUpperCase() : ""}:\n${t}` }], 900); }
  catch (e) { console.error("groq", e.message); await escalate(conv, who, g.jid, t, topic, "falha na IA (grupo)"); return say(H(`tive um problema para consultar os manuais agora. Já chamei a equipe da franqueadora.`)); }
  if (teamSpoke(g.jid, started)) return; // a equipe respondeu enquanto a IA pensava
  if (!ans || /\[ENCAMINHAR\]/i.test(ans)) { run("update wa_conversations set not_found=not_found+1 where id=?", conv.id); await escalate(conv, who, g.jid, t, topic, "material não responde (grupo)"); return say(H(`os manuais não respondem isso com segurança. Já chamei a equipe da franqueadora, que responde aqui no grupo em até 4 horas úteis.`)); }
  ans = tidy(ans); if (topic === "comercial" && /pre[çc]o|valor|desconto/i.test(t)) ans += "\n\n_Valores são referência e podem mudar conforme a análise do local._";
  return say(ans, srcList(hits));
}
route("GET", "/wa/groups", async (ctx) => {
  onlyHQ(ctx); let fetched = false, error = null;
  if (EVO_KEY) try {
    const list = await evo(`/group/fetchAllGroups/${INSTANCE}?getParticipants=false`);
    for (const x of (Array.isArray(list) ? list : [])) if (x.id) run("insert into wa_groups(jid,name) values(?,?) on conflict(jid) do update set name=excluded.name", x.id, x.subject || null);
    fetched = true;
  } catch (e) { error = e.message; }
  return { fetched, error, groups: all("select g.*, un.name unit_name from wa_groups g left join units un on un.id=g.unit_id order by g.active desc, g.name"),
    units: all("select id, name from units where status<>'inativa' order by name"), hq_numbers: get("select value from settings where key='wa_hq_numbers'")?.value || "", private_mode: setting("wa_private_mode") || "grupo" };
});
route("PUT", "/wa/groups/:jid", async (ctx) => {
  onlyHQ(ctx, true); const jid = decodeURIComponent(ctx.params.jid); const g = get("select * from wa_groups where jid=?", jid); if (!g) throw new HttpError(404, "Grupo não encontrado.");
  const unit_id = ctx.body.unit_id === undefined ? g.unit_id : (Number(ctx.body.unit_id) || null);
  const active = ctx.body.active === undefined ? g.active : (ctx.body.active ? 1 : 0);
  if (active && !unit_id) bad("Escolha a unidade do grupo antes de ativar.");
  run("update wa_groups set unit_id=?, active=? where jid=?", unit_id, active, jid);
  let intro = false;
  if (active && !g.active) { await applySettings(); if (ctx.body.intro && !g.intro_at) { try { await sendText(jid, GROUP_INTRO); run("update wa_groups set intro_at=datetime('now') where jid=?", jid); intro = true; } catch (e) { console.error("wa intro", e.message); } } }
  log(ctx.user.id, unit_id, "assistente", `Grupo "${g.name || jid}" ${active ? "ativado" : "desativado"} na assistente`);
  return { ok: true, intro };
});
route("PUT", "/wa/private-mode", (ctx) => {
  onlyHQ(ctx, true); const v = ctx.body?.mode; if (!["grupo", "responder"].includes(v)) bad("Opção inválida."); setSetting("wa_private_mode", v); return { ok: true };
});
route("PUT", "/wa/hq-numbers", (ctx) => {
  onlyHQ(ctx, true); const v = String(ctx.body.numbers || "").slice(0, 4000);
  run("insert into settings(key,value) values('wa_hq_numbers',?) on conflict(key) do update set value=excluded.value", v); return { ok: true };
});

async function askRatings() { // 10 min sem mensagem depois da resposta da assistente -> pesquisa 1-2-3
  for (const c of all(`select c.* from wa_conversations c where c.status='aberta' and c.rating is null and c.awaiting is null and c.last_at<datetime('now','-10 minutes') and c.last_at>datetime('now','-3 hours')
    and (select dir from wa_messages m where m.conv_id=c.id order by id desc limit 1)='out' and (select count(*) from wa_messages m where m.conv_id=c.id and m.dir='in')>0
    and c.phone not like '%@g.us' and exists(select 1 from wa_terms t where t.phone=c.phone)`)) {
    run("update wa_conversations set awaiting='rating' where id=?", c.id); await reply(c, c.phone, PESQUISA);
  }
}

/* ---------- webhook da Evolution (rede interna do Docker) ---------- */
route("POST", "/wa/webhook", async (ctx) => {
  if (ctx.query.token !== HOOK_TOKEN) throw new HttpError(403, "Token inválido.");
  const b = ctx.body || {}; const ev = String(b.event || "").toLowerCase();
  if (!ev.includes("messages.upsert") && !ev.includes("messages_upsert")) return { ok: true };
  const d = Array.isArray(b.data) ? b.data[0] : (b.data?.messages?.[0] || b.data); if (!d?.key || d.key.fromMe) return { ok: true };
  // v2.3: contatos podem vir como @lid; o número real vem em remoteJidAlt / senderPn
  let jid = String(d.key.remoteJid || "");
  if (jid.endsWith("@lid")) jid = String(d.key.remoteJidAlt || d.key.senderPn || d.senderPn || "");
  const isGroup = jid.endsWith("@g.us");
  let part = "";
  if (isGroup) { part = String(d.key.participant || d.participant || ""); if (part.endsWith("@lid")) part = String(d.key.participantAlt || d.key.participantPn || d.participantPn || ""); }
  else if (!jid.endsWith("@s.whatsapp.net")) return { ok: true }; // ignora status e contatos sem número
  const m = d.message || {}; let text = m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || ""; let kind = "text";
  if (m.audioMessage) {
    kind = "audio";
    try { const media = d.message?.base64 ? { base64: d.message.base64 } : await evo(`/chat/getBase64FromMediaMessage/${INSTANCE}`, "POST", { message: { key: { id: d.key.id } }, convertToMp4: false });
      text = await groqTranscribe(media.base64, (m.audioMessage.mimetype || "audio/ogg").split(";")[0]); }
    catch (e) { console.error("wa audio", e.message); text = ""; }
  }
  if (isGroup) {
    const ci = m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.audioMessage?.contextInfo || {};
    const qm = ci.quotedMessage || {}; const qText = qm.conversation || qm.extendedTextMessage?.text || qm.imageMessage?.caption || "";
    let qPart = String(ci.participant || ""); if (qPart.endsWith("@lid")) qPart = String(ci.participantAlt || "");
    if (part) handleGroup(jid, part.split("@")[0], text, kind, d.pushName, { id: d.key.id, remoteJid: jid, participant: d.key.participant, text, qText, qPhone: qPart.split("@")[0] });
    return { ok: true };
  }
  handleIncoming(jid.split("@")[0], text, kind, d.pushName).catch(e => console.error("wa handle", e));
  return { ok: true };
}, { auth: false });

/* ---------- painel: conexão, conversas, fila, indicadores ---------- */
route("GET", "/wa/status", async (ctx) => {
  onlyHQ(ctx);
  const st = EVO_KEY ? await state() : "sem-config";
  return { configured: !!EVO_KEY, groq: !!GROQ_KEY, claude: !!CLAUDE_KEY, state: st, instance: INSTANCE };
});
route("POST", "/wa/connect", async (ctx) => {
  onlyHQ(ctx, true);
  const st = await state();
  const hook = { enabled: true, url: `${APP_URL}/api/wa/webhook?token=${HOOK_TOKEN}`, byEvents: false, base64: false, events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"] };
  if (st === "none") await evo("/instance/create", "POST", { instanceName: INSTANCE, integration: "WHATSAPP-BAILEYS", qrcode: true, groupsIgnore: false, alwaysOnline: false, readMessages: true, webhook: hook });
  else { await evo(`/webhook/set/${INSTANCE}`, "POST", { webhook: hook }).catch(e => console.error("wa webhook", e.message)); await applySettings(); }
  if (st === "open") return { state: "open" };
  const q = await evo(`/instance/connect/${INSTANCE}`);
  return { state: "qr", qr: q.base64 || null, code: q.pairingCode || null };
});
route("POST", "/wa/logout", async (ctx) => { onlyHQ(ctx, true); await evo(`/instance/logout/${INSTANCE}`, "DELETE").catch(() => {}); log(ctx.user.id, null, "assistente", "WhatsApp da assistente desconectado"); return { ok: true }; });
route("POST", "/wa/test", async (ctx) => { // teste da resposta sem WhatsApp: simula a pergunta e devolve o que a assistente responderia
  onlyHQ(ctx); const q = String(ctx.body.q || "").trim(); if (!q) bad("Digite a pergunta.");
  const hits = gather(q); if (!hits.length) return { answer: "(não encontrado nos materiais: seria encaminhado para a franqueadora)", sources: [] };
  const c = hits.map((h, i) => `[${i + 1}] ${h.title}${h.ref ? " (" + h.ref + ")" : ""}:\n${h.text}`).join("\n\n");
  const ans = await groqChat([{ role: "system", content: SYSTEM("de teste") }, { role: "user", content: `TRECHOS DOS MATERIAIS:\n${c}\n\nPERGUNTA DO FRANQUEADO:\n${q}` }], 900);
  return { answer: tidy(ans), sources: srcList(hits) };
});
/* ---------- custos da IA ---------- */
route("GET", "/ia/usage", async (ctx) => {
  onlyHQ(ctx); const f = await usdBrl(), rate = f.rate || 0, L = "datetime(at,'-3 hours')";
  const sum = (where, ...a) => get(`select coalesce(sum(usd),0) usd, coalesce(sum(brl),0) brl, count(case when purpose='resposta' then 1 end) answers, count(*) calls from ai_usage where ${where}`, ...a);
  const today = sum(`date(${L})=date('now','-3 hours')`), month = sum(`strftime('%Y-%m',${L})=strftime('%Y-%m','now','-3 hours')`), d30 = sum(`at>=datetime('now','-30 days')`);
  const credit = Number(setting("ai_credit_usd") || 99.36), since = setting("ai_credit_since") || "2026-12-09", alert = Number(setting("ai_alert_brl") || 50);
  const spent = sum(`date(${L})>=?`, since), balance = Math.max(0, credit - spent.usd), daily = d30.usd / 30;
  const days = all(`select date(${L}) day, sum(usd) usd, sum(brl) brl, count(case when purpose='resposta' then 1 end) answers from ai_usage where at>=datetime('now','-30 days') group by 1 order by 1`);
  const prov = all(`select provider, model, count(*) calls, sum(in_tok) in_tok, sum(out_tok) out_tok, sum(usd) usd from ai_usage where strftime('%Y-%m',${L})=strftime('%Y-%m','now','-3 hours') group by 1,2 order by calls desc`);
  return { fx: { rate, src: f.src, when: f.when }, active: CLAUDE_KEY ? "claude" : GROQ_KEY ? "groq" : "nenhuma", model: CLAUDE_KEY ? CLAUDE_MODEL : GROQ_MODEL,
    today, month, avg_usd: d30.answers ? d30.usd / d30.answers : 0, credit_usd: credit, since, spent_usd: spent.usd, balance_usd: balance, balance_brl: balance * rate,
    months_left: daily > 0 ? balance / (daily * 30) : null, alert_brl: alert, alert: month.brl > alert, days, providers: prov };
});
route("PUT", "/ia/usage", (ctx) => {
  onlyHQ(ctx, true); const b = ctx.body || {};
  if (b.credit_usd != null) { const v = Number(b.credit_usd); if (!(v >= 0)) bad("Valor de crédito inválido."); setSetting("ai_credit_usd", v); }
  if (b.since != null) { if (!/^\d{4}-\d{2}-\d{2}$/.test(b.since)) bad("Data inválida."); setSetting("ai_credit_since", b.since); }
  if (b.alert_brl != null) { const v = Number(b.alert_brl); if (!(v >= 0)) bad("Limite inválido."); setSetting("ai_alert_brl", v); }
  return { ok: true };
});
route("GET", "/wa/conversations", (ctx) => {
  onlyHQ(ctx);
  return all(`select c.*, un.name unit_name, (select count(*) from wa_messages m where m.conv_id=c.id) msgs, (select text from wa_messages m where m.conv_id=c.id and m.dir='in' and trim(substr(m.text, instr(m.text, ']') + 1))<>'' order by id limit 1) first_q
    from wa_conversations c left join units un on un.id=c.unit_id order by c.last_at desc limit 200`);
});
route("GET", "/wa/conversations/:id", (ctx) => { onlyHQ(ctx); return all("select * from wa_messages where conv_id=? order by id", ctx.params.id).map(m => ({ ...m, sources: m.sources ? JSON.parse(m.sources) : null })); });
route("GET", "/wa/queue", (ctx) => {
  onlyHQ(ctx);
  return all(`select e.*, un.name unit_name, coalesce(u.name, e.answered_name) answered_by_name from wa_escalations e left join units un on un.id=e.unit_id left join users u on u.id=e.answered_by
    order by (e.status='aberta') desc, e.created_at desc limit 300`);
});
route("POST", "/wa/queue/:id/answer", async (ctx) => {
  onlyHQ(ctx); const e = get("select * from wa_escalations where id=?", ctx.params.id); if (!e) throw new HttpError(404, "Não encontrado.");
  const ans = String(ctx.body.answer || "").trim(); if (ans.length < 3) bad("Escreva a resposta.");
  run("update wa_escalations set status='respondida', answer=?, answered_by=?, answered_at=datetime('now') where id=?", ans, ctx.user.id, e.id);
  const conv = get("select * from wa_conversations where id=?", e.conv_id);
  const text = `*Resposta da franqueadora* sobre a sua dúvida:\n"${e.question.slice(0, 300)}"\n\n${ans}\n\n— ${ctx.user.name}`;
  if (conv) saveMsg(conv, "out", text);
  let sent = true; try { await sendText(e.phone, text); } catch (er) { sent = false; console.error("wa answer", er.message); }
  if (ctx.body.faq) { const docId = saveFaq(e.question, ans, ctx.user.id); run("update wa_escalations set faq_doc_id=? where id=?", docId, e.id); } // vira FAQ da Rede: a IA passa a responder sozinha
  log(ctx.user.id, e.unit_id, "assistente", `Dúvida #${e.id} respondida${ctx.body.faq ? " e salva no FAQ da Rede" : ""}`);
  return { ok: true, sent };
});
route("POST", "/wa/queue/:id/faq", (ctx) => { // incluir / tirar do FAQ (o que a assistente aprendeu)
  onlyHQ(ctx, true); const e = get("select * from wa_escalations where id=?", ctx.params.id); if (!e) throw new HttpError(404, "Não encontrado.");
  if (ctx.body.on) { if (!e.answer) bad("Esta dúvida ainda não tem resposta."); if (!e.faq_doc_id) run("update wa_escalations set faq_doc_id=? where id=?", saveFaq(e.question, e.answer.replace(/^Respondido no grupo por [^:]+: /, ""), ctx.user.id), e.id); }
  else { dropFaq(e.faq_doc_id); run("update wa_escalations set faq_doc_id=null where id=?", e.id); }
  if (ctx.body.question || ctx.body.answer) { const q = String(ctx.body.question || e.question).slice(0, 2000), a = String(ctx.body.answer || e.answer).slice(0, 4000);
    run("update wa_escalations set question=?, answer=? where id=?", q, a, e.id); const x = get("select faq_doc_id from wa_escalations where id=?", e.id); if (x.faq_doc_id) writeFaq(x.faq_doc_id, q, a); }
  return { ok: true };
});
/* ---------- painel da assistente: o que perguntam, o que ela não sabe, onde faltam materiais ---------- */
const THEMES = [["Baratas", /barat/i], ["Formigas", /formig/i], ["Roedores (ratos)", /rato|roedor|camundong|ratazan/i], ["Cupins", /cupi/i], ["Moscas", /mosca/i], ["Mosquitos e pernilongos", /mosquit|pernilong|dengue|aedes|borrachud/i],
  ["Escorpiões", /escorpi/i], ["Aranhas", /aranha/i], ["Pombos e aves", /pombo|ave[s ]|pássar|passar/i], ["Percevejos", /percevej/i], ["Traças e pragas de grãos", /traça|traca|caruncho|gorgulho|lasioderma|tribolium/i],
  ["Carrapatos e pulgas", /carrapat|pulga/i], ["Morcegos", /morceg/i], ["Produtos e dosagem", /produto|inseticida|raticida|dosag|dilui|concentra|princ[ií]pio ativo|fispq|bula/i],
  ["Equipamentos e EPI", /equipament|pulverizador|nebuliz|termonebul|epi\b|m[aá]scara|luva|macac[aã]o/i], ["SmartCip (sistema)", /smartcip|sistema|certificad|relat[oó]rio|ordem de servi|\bos\b|agendament/i],
  ["Vendas e preço", /pre[cç]o|or[cç]amento|proposta|cobrar|valor|venda|cliente novo/i], ["Documentos e licenças", /licen[cç]a|alvar[aá]|vigil[aâ]ncia|crq|crbio|respons[aá]vel t[eé]cnico|art\b|anvisa/i],
  ["Caixa d'água", /caixa d|reservat/i], ["Marketing e Google", /google|an[uú]ncio|instagram|marketing|site\b/i]];
const themeOf = (t) => THEMES.filter(([, re]) => re.test(t || "")).map(([n]) => n);
route("GET", "/wa/insights", (ctx) => {
  onlyHQ(ctx); const days = Math.max(7, Math.min(180, +ctx.query.days || 30)), since = `datetime('now','-${days} days')`;
  const ins = all(`select m.text, m.created_at, c.unit_id, c.contact_name from wa_messages m join wa_conversations c on c.id=m.conv_id where m.dir='in' and m.created_at>${since} and length(coalesce(m.text,''))>8`);
  const outs = get(`select count(*) n, sum(case when sources is not null and sources<>'[]' then 1 else 0 end) withsrc from wa_messages where dir='out' and kind='text' and created_at>${since}`);
  const escs = all(`select e.id, e.question, e.reason, e.status, e.topic, e.created_at, e.answered_at, e.answer, e.unit_id, un.name unit_name, coalesce(u.name, e.answered_name) answered_by_name
    from wa_escalations e left join units un on un.id=e.unit_id left join users u on u.id=e.answered_by where e.created_at>${since} order by e.created_at desc`);
  const conv = get(`select count(*) n, sum(case when rating is not null then 1 else 0 end) rated, sum(case when rating=1 then 1 else 0 end) yes from wa_conversations where started_at>${since}`);
  const answered = escs.filter(e => e.answered_at);
  const avgH = answered.length ? answered.reduce((a, e) => a + (Date.parse(e.answered_at.replace(" ", "T") + "Z") - Date.parse(e.created_at.replace(" ", "T") + "Z")), 0) / answered.length / 36e5 : null;
  const iaAnswers = outs?.withsrc || 0, total = iaAnswers + escs.length;
  // temas: quantas perguntas e quantas a assistente não soube (encaminhou)
  const tm = {}; for (const m of ins) for (const t of themeOf(m.text)) (tm[t] ||= { theme: t, asked: 0, escalated: 0 }).asked++;
  for (const e of escs) for (const t of themeOf(e.question)) (tm[t] ||= { theme: t, asked: 0, escalated: 0 }).escalated++;
  const themes = Object.values(tm).map(t => ({ ...t, gap: t.asked ? Math.min(100, Math.round(t.escalated / Math.max(t.asked, t.escalated) * 100)) : 100 })).sort((a, b) => b.asked - a.asked);
  const units = {}; for (const m of ins) { const k = m.unit_id || 0; (units[k] ||= { unit_id: k, asked: 0, escalated: 0 }).asked++; } for (const e of escs) { const k = e.unit_id || 0; (units[k] ||= { unit_id: k, asked: 0, escalated: 0 }).escalated++; }
  const unames = Object.fromEntries(all("select id, name from units").map(u => [u.id, u.name]));
  const weeks = all(`select strftime('%Y-%W', m.created_at) wk, min(date(m.created_at)) d, count(*) n from wa_messages m where m.dir='in' and m.created_at>datetime('now','-56 days') group by wk order by wk`);
  return {
    days, questions: ins.length, ia_answers: iaAnswers, escalated: escs.length, auto_pct: total ? Math.round(iaAnswers / total * 100) : null,
    open: escs.filter(e => e.status === "aberta").length, avg_team_hours: avgH == null ? null : Math.round(avgH * 10) / 10,
    rating_pct: conv?.rated ? Math.round(conv.yes / conv.rated * 100) : null, rated: conv?.rated || 0,
    themes: themes.slice(0, 14), gaps: themes.filter(t => t.escalated > 0).sort((a, b) => b.escalated - a.escalated || b.gap - a.gap).slice(0, 8),
    unanswered: escs.slice(0, 25).map(e => ({ id: e.id, question: e.question, unit_name: e.unit_name, reason: e.reason, status: e.status, created_at: e.created_at, answered: !!e.answered_at, answered_by_name: e.answered_by_name, themes: themeOf(e.question) })),
    by_unit: Object.values(units).map(u => ({ ...u, unit_name: unames[u.unit_id] || "Sem unidade" })).sort((a, b) => b.asked - a.asked),
    weeks, top_sources: all(`select json_extract(s.value,'$.title') title, count(*) n from wa_messages m, json_each(m.sources) s where m.sources is not null and m.created_at>${since} group by title order by n desc limit 8`),
  };
});
route("GET", "/wa/stats", (ctx) => {
  onlyHQ(ctx); const since = "datetime('now','-30 days')";
  const g = (sql) => get(sql).n || 0;
  const total = g(`select count(*) n from wa_conversations where started_at>${since}`);
  const esc = g(`select count(*) n from wa_conversations where started_at>${since} and escalated=1`);
  const rated = g(`select count(*) n from wa_conversations where started_at>${since} and rating is not null`);
  const yes = g(`select count(*) n from wa_conversations where started_at>${since} and rating=1`);
  return {
    total, resolved_pct: total ? Math.round((total - esc) / total * 100) : null, rating_yes_pct: rated ? Math.round(yes / rated * 100) : null, rated,
    not_found: g(`select coalesce(sum(not_found),0) n from wa_conversations where started_at>${since}`),
    open_queue: g("select count(*) n from wa_escalations where status='aberta'"), late_queue: g("select count(*) n from wa_escalations where status='aberta' and due_at<datetime('now')"),
    by_unit: all(`select un.name unit_name, count(*) n from wa_conversations c left join units un on un.id=c.unit_id where c.started_at>${since} group by c.unit_id order by n desc`),
    top_sources: all(`select json_extract(s.value,'$.title') title, count(*) n from wa_messages m, json_each(m.sources) s where m.sources is not null and m.created_at>${since} group by title order by n desc limit 8`),
  };
});
