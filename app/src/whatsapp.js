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
const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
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
  `);
  setInterval(() => { askRatings().catch(e => console.error("wa rating", e.message)); }, 60e3);
}

/* ---------- Evolution API ---------- */
async function evo(path, method = "GET", body) {
  if (!EVO_KEY) throw new Error("WhatsApp não configurado: falta EVOLUTION_KEY no servidor.");
  const r = await fetch(EVO + path, { method, headers: { apikey: EVO_KEY, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  if (!r.ok) { const e = new Error(j?.response?.message?.toString?.() || j?.message || `Evolution ${r.status}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
export async function sendText(number, text) {
  const n = digits(number); const num = n.length <= 11 ? "55" + n : n;
  return evo(`/message/sendText/${INSTANCE}`, "POST", { number: num, text, delay: 900 });
}
async function state() { try { const j = await evo(`/instance/connectionState/${INSTANCE}`); return j?.instance?.state || j?.state || "close"; } catch (e) { return e.status === 404 ? "none" : "error:" + e.message; } }

/* ---------- Groq ---------- */
async function groqChat(messages, maxTokens = 600) {
  if (!GROQ_KEY) throw new Error("Falta GROQ_API_KEY no servidor.");
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${GROQ_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: GROQ_MODEL, messages, temperature: 0.2, max_tokens: maxTokens }), signal: AbortSignal.timeout(45000) });
  const j = await r.json(); if (!r.ok) throw new Error(j?.error?.message || `Groq ${r.status}`);
  return j.choices?.[0]?.message?.content?.trim() || "";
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
const PESQUISA = "Sua dúvida foi resolvida?\n*1* Sim\n*2* Em parte\n*3* Não";
const EMERG = "⚠️ Em caso de acidente, intoxicação ou exposição a produto, ligue AGORA para o *Disque-Intoxicação 0800 722 6001* ou o *SAMU 192*. Siga a Ficha de Dados de Segurança (FDS) do produto.\nJá avisei a franqueadora.";
const SYSTEM = (unit) => `Você é a Assistente Detecta, que tira dúvidas dos franqueados da rede Detecta (controle de pragas urbanas) pelo WhatsApp. Está falando com a unidade ${unit}.
Regras obrigatórias:
1. Responda SÓ com base nos TRECHOS fornecidos. Nunca use conhecimento de fora nem invente.
2. Sempre termine com a fonte: "Fonte: <nome do material>, <página/slide se houver>".
3. Se os trechos não respondem a pergunta, responda exatamente: [ENCAMINHAR] e mais nada.
4. Pergunta vaga: faça UMA pergunta de esclarecimento curta.
5. Preço e garantia: informe só a referência do material e diga que pode mudar conforme a análise do local.
6. Produto químico: oriente seguir o rótulo e a FDS.
7. Português simples, frases curtas, no máximo 6 linhas. Sem saudações longas. Não use markdown de títulos; pode usar *negrito* do WhatsApp.
8. Caso de um cliente específico de outra unidade nunca vira resposta.`;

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
  const msg = `*Dúvida encaminhada pela Assistente* (#${id})\nUnidade: ${who.unit_name}\nQuem: ${who.name || phone}\nAssunto: ${IA_TOPICS[topic] || topic}\n\n"${question.slice(0, 900)}"\n\nResponda pelo Detecta Rede em Assistente IA > Fila (prazo: 4 horas úteis).`;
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
  const t = (text || "").trim();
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
  if (wantsHuman(t)) { await escalate(conv, who, phone, t, topic, "pedido de atendimento humano"); return reply(conv, phone, "Certo, encaminhei para a franqueadora. Você recebe a resposta aqui em até 4 horas úteis."); }
  if (topic === "juridico" || (topic === "emergencia")) { await escalate(conv, who, phone, t, topic, "assunto que exige a franqueadora"); return reply(conv, phone, "Esse assunto é tratado direto pela franqueadora. Já encaminhei e você recebe a resposta aqui em até 4 horas úteis."); }

  const hits = searchKb(t, 6);
  if (!hits.length) { run("update wa_conversations set not_found=not_found+1 where id=?", conv.id); await escalate(conv, who, phone, t, topic, "não encontrado no material"); return reply(conv, phone, "Não encontrei isso nos manuais da rede. Encaminhei para a franqueadora e você recebe a resposta aqui em até 4 horas úteis."); }
  const ctx = hits.map((h, i) => `[${i + 1}] ${h.title}${h.ref ? " (" + h.ref + ")" : ""}:\n${h.text}`).join("\n\n");
  const hist = all("select dir, text from wa_messages where conv_id=? order by id desc limit 7", conv.id).reverse().slice(0, -1).map(m => ({ role: m.dir === "in" ? "user" : "assistant", content: (m.text || "").slice(0, 800) }));
  let ans;
  try { ans = await groqChat([{ role: "system", content: SYSTEM(who.unit_name) }, ...hist, { role: "user", content: `TRECHOS DOS MATERIAIS:\n${ctx}\n\nPERGUNTA DO FRANQUEADO:\n${t}` }]); }
  catch (e) { console.error("groq", e.message); await escalate(conv, who, phone, t, topic, "falha na IA"); return reply(conv, phone, "Tive um problema para consultar os manuais agora. Encaminhei sua dúvida para a franqueadora."); }
  if (!ans || /\[ENCAMINHAR\]/i.test(ans)) { run("update wa_conversations set not_found=not_found+1 where id=?", conv.id); await escalate(conv, who, phone, t, topic, "material não responde"); return reply(conv, phone, "Os manuais não respondem isso com segurança. Encaminhei para a franqueadora e você recebe a resposta aqui em até 4 horas úteis."); }
  if (topic === "comercial" && /pre[çc]o|valor|desconto/i.test(t)) ans += "\n\n_Valores são referência e podem mudar conforme a análise do local._";
  return reply(conv, phone, ans, hits.slice(0, 3).map(h => ({ doc_id: h.doc_id, title: h.title, ref: h.ref })));
}
async function askRatings() { // 10 min sem mensagem depois da resposta da assistente -> pesquisa 1-2-3
  for (const c of all(`select c.* from wa_conversations c where c.status='aberta' and c.rating is null and c.awaiting is null and c.last_at<datetime('now','-10 minutes') and c.last_at>datetime('now','-3 hours')
    and (select dir from wa_messages m where m.conv_id=c.id order by id desc limit 1)='out' and (select count(*) from wa_messages m where m.conv_id=c.id and m.dir='in')>0
    and exists(select 1 from wa_terms t where t.phone=c.phone)`)) {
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
  if (!jid.endsWith("@s.whatsapp.net")) return { ok: true }; // ignora grupos, status e contatos sem número
  const m = d.message || {}; let text = m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || ""; let kind = "text";
  if (m.audioMessage) {
    kind = "audio";
    try { const media = d.message?.base64 ? { base64: d.message.base64 } : await evo(`/chat/getBase64FromMediaMessage/${INSTANCE}`, "POST", { message: { key: { id: d.key.id } }, convertToMp4: false });
      text = await groqTranscribe(media.base64, (m.audioMessage.mimetype || "audio/ogg").split(";")[0]); }
    catch (e) { console.error("wa audio", e.message); text = ""; }
  }
  handleIncoming(jid.split("@")[0], text, kind, d.pushName).catch(e => console.error("wa handle", e));
  return { ok: true };
}, { auth: false });

/* ---------- painel: conexão, conversas, fila, indicadores ---------- */
route("GET", "/wa/status", async (ctx) => {
  onlyHQ(ctx);
  const st = EVO_KEY ? await state() : "sem-config";
  return { configured: !!EVO_KEY, groq: !!GROQ_KEY, state: st, instance: INSTANCE };
});
route("POST", "/wa/connect", async (ctx) => {
  onlyHQ(ctx, true);
  const st = await state();
  const hook = { enabled: true, url: `${APP_URL}/api/wa/webhook?token=${HOOK_TOKEN}`, byEvents: false, base64: false, events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"] };
  if (st === "none") await evo("/instance/create", "POST", { instanceName: INSTANCE, integration: "WHATSAPP-BAILEYS", qrcode: true, groupsIgnore: true, alwaysOnline: false, readMessages: true, webhook: hook });
  else await evo(`/webhook/set/${INSTANCE}`, "POST", { webhook: hook }).catch(e => console.error("wa webhook", e.message));
  if (st === "open") return { state: "open" };
  const q = await evo(`/instance/connect/${INSTANCE}`);
  return { state: "qr", qr: q.base64 || null, code: q.pairingCode || null };
});
route("POST", "/wa/logout", async (ctx) => { onlyHQ(ctx, true); await evo(`/instance/logout/${INSTANCE}`, "DELETE").catch(() => {}); log(ctx.user.id, null, "assistente", "WhatsApp da assistente desconectado"); return { ok: true }; });
route("POST", "/wa/test", async (ctx) => { // teste da resposta sem WhatsApp: simula a pergunta e devolve o que a assistente responderia
  onlyHQ(ctx); const q = String(ctx.body.q || "").trim(); if (!q) bad("Digite a pergunta.");
  const hits = searchKb(q, 6); if (!hits.length) return { answer: "(não encontrado nos materiais: seria encaminhado para a franqueadora)", sources: [] };
  const c = hits.map((h, i) => `[${i + 1}] ${h.title}${h.ref ? " (" + h.ref + ")" : ""}:\n${h.text}`).join("\n\n");
  const ans = await groqChat([{ role: "system", content: SYSTEM("de teste") }, { role: "user", content: `TRECHOS DOS MATERIAIS:\n${c}\n\nPERGUNTA DO FRANQUEADO:\n${q}` }]);
  return { answer: ans, sources: hits.slice(0, 3).map(h => ({ title: h.title, ref: h.ref })) };
});
route("GET", "/wa/conversations", (ctx) => {
  onlyHQ(ctx);
  return all(`select c.*, un.name unit_name, (select count(*) from wa_messages m where m.conv_id=c.id) msgs, (select text from wa_messages m where m.conv_id=c.id and m.dir='in' order by id limit 1) first_q
    from wa_conversations c left join units un on un.id=c.unit_id order by c.last_at desc limit 200`);
});
route("GET", "/wa/conversations/:id", (ctx) => { onlyHQ(ctx); return all("select * from wa_messages where conv_id=? order by id", ctx.params.id).map(m => ({ ...m, sources: m.sources ? JSON.parse(m.sources) : null })); });
route("GET", "/wa/queue", (ctx) => {
  onlyHQ(ctx);
  return all(`select e.*, un.name unit_name, u.name answered_by_name from wa_escalations e left join units un on un.id=e.unit_id left join users u on u.id=e.answered_by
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
  if (ctx.body.faq) { // vira material aprovado da Central (FAQ da Rede) e passa a responder sozinho
    const { lastInsertRowid: docId } = run("insert into kb_docs(source,title,category,status,created_by) values('faq',?,?,'pronto',?)", e.question.slice(0, 150), "FAQ da Rede", ctx.user.id);
    const txt = `Pergunta: ${e.question}\nResposta aprovada pela franqueadora: ${ans}`;
    const ch = run("insert into kb_chunks(doc_id,ord,ref,text) values(?,0,null,?)", docId, txt).lastInsertRowid;
    run("insert into kb_fts(rowid,text,title) values(?,?,?)", ch, txt, e.question.slice(0, 150));
    run("update kb_docs set chars=?, chunks=1 where id=?", txt.length, docId); run("update wa_escalations set faq_doc_id=? where id=?", docId, e.id);
  }
  log(ctx.user.id, e.unit_id, "assistente", `Dúvida #${e.id} respondida${ctx.body.faq ? " e salva no FAQ da Rede" : ""}`);
  return { ok: true, sent };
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
