// Avisos automáticos de vencimento (licença sanitária e documentos com validade das avaliações).
// Envia e-mail para a unidade + WhatsApp (grupo da unidade, ou contatos da unidade) com 30, 15 e 7 dias de antecedência
// e no dia do vencimento. A franqueadora recebe um resumo por e-mail. Cada aviso é enviado uma única vez.
import { db, all, get, run } from "./db.js";
import { validades } from "./aval.js";
import { enqueue, layout, recipients } from "./mail.js";
import { sendText } from "./whatsapp.js";

const STAGES = [30, 15, 7, 0];
const todayBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const daysTo = (d) => Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(todayBR() + "T00:00:00Z")) / 864e5);
const br = (d) => d.split("-").reverse().join("/");

export function initAlerts() {
  db.exec(`CREATE TABLE IF NOT EXISTS venc_alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER, ref TEXT, valid_until TEXT, stage INTEGER, sent_at TEXT NOT NULL DEFAULT (datetime('now')), channels TEXT, UNIQUE(unit_id, ref, valid_until, stage))`);
  const tick = () => { const h = new Date(Date.now() - 3 * 3600e3).getUTCHours(); if (h >= 8 && h < 20) runAlerts().catch(e => console.error("avisos", e.message)); };
  setTimeout(tick, 60e3); setInterval(tick, 60 * 60e3); // confere de hora em hora (8h às 20h); cada aviso sai uma vez só
}

function contactsOf(unitId) {
  const u = get("select contacts, email, phone from units where id=?", unitId) || {};
  let cs = []; try { cs = JSON.parse(u.contacts || "[]"); } catch {}
  const emails = [...new Set([...recipients.unit(unitId), ...cs.map(c => c.email), u.email].filter(e => /@/.test(e || "")).map(e => e.trim().toLowerCase()))];
  const phones = [...new Set([...cs.map(c => c.whatsapp), u.phone].map(p => String(p || "").replace(/\D/g, "")).filter(p => p.length >= 10))];
  return { emails, phones };
}

export async function runAlerts() {
  const list = validades(null, 30);
  const done = [];
  for (const x of list) {
    const d = daysTo(x.valid_until);
    const stage = d < 0 ? null : STAGES.find(s => d <= s && d > (STAGES[STAGES.indexOf(s) + 1] ?? -1)); // 30..16→30, 15..8→15, 7..1→7, 0→0
    if (stage == null) continue;
    const ref = x.item_id ? `item:${x.item_id}:${(x.subject || "").toLowerCase()}` : "licenca";
    if (get("select 1 from venc_alerts where unit_id=? and ref=? and valid_until=? and stage=?", x.unit_id, ref, x.valid_until, stage)) continue;
    const what = x.text + (x.subject ? ` — ${x.subject}` : "");
    const quando = d === 0 ? "vence HOJE" : `vence em ${d} dia${d === 1 ? "" : "s"} (${br(x.valid_until)})`;
    const msg = `⚠️ *Aviso de vencimento — ${x.unit_name}*\n\n${what}: ${quando}.\n\nProvidencie a renovação e envie o documento novo para a franqueadora. Qualquer dúvida, fale com a equipe aqui.`;
    const { emails, phones } = contactsOf(x.unit_id);
    const ch = [];
    if (emails.length) {
      enqueue(emails, `Vencimento: ${what} ${d === 0 ? "vence hoje" : "em " + d + " dias"} — ${x.unit_name}`,
        layout(`Aviso de vencimento`, `<p>Unidade <b>${x.unit_name}</b>:</p><p><b>${what}</b> ${quando}.</p><p>Providencie a renovação e envie o documento atualizado para a franqueadora.</p>`),
        `${what} ${quando}. Providencie a renovação.`, `venc:${x.unit_id}:${ref}:${stage}`);
      ch.push("email");
    }
    const grp = get("select jid from wa_groups where unit_id=? and active=1 limit 1", x.unit_id);
    try {
      if (grp) { await sendText(grp.jid, msg); ch.push("whatsapp-grupo"); }
      else for (const p of phones) { await sendText(p, msg); ch.push("whatsapp"); }
    } catch (e) { console.error("aviso whatsapp", e.message); }
    run("insert or ignore into venc_alerts(unit_id, ref, valid_until, stage, channels) values(?,?,?,?,?)", x.unit_id, ref, x.valid_until, stage, ch.join(","));
    done.push({ ...x, d, what });
  }
  if (done.length) {
    const rows = done.map(x => `<tr><td>${x.unit_name}</td><td>${x.what}</td><td>${br(x.valid_until)}</td><td>${x.d === 0 ? "hoje" : x.d + " dias"}</td></tr>`).join("");
    enqueue(recipients.network(), `Avisos de vencimento enviados hoje (${done.length})`,
      layout("Avisos de vencimento enviados", `<p>O sistema avisou as unidades abaixo por e-mail e WhatsApp:</p><table style="border-collapse:collapse;width:100%" border="1" cellpadding="6"><tr><th>Unidade</th><th>Documento</th><th>Validade</th><th>Faltam</th></tr>${rows}</table>`),
      done.map(x => `${x.unit_name}: ${x.what} — ${br(x.valid_until)}`).join("\n"), `venc-resumo:${todayBR()}`);
  }
  return done.length;
}
