// Rechnet den Plan neu und schreibt training.ics. Die Kalender-Links stehen im Secret KALENDER (einer je Zeile).
process.env.TZ = 'Europe/Berlin';
const T = require('./engine.js'), X = require('./export.js'), belegt = require('./lesen.js'), fs = require('fs');
function rechne(stand, texte, heute) {
  const S = T.withDef(stand.einstellung), W = JSON.parse(JSON.stringify(stand.wochen || {})), bis = T.add(heute, 97), d = belegt(texte, heute, bis);
  for (const k in S.fest || {}) if (k >= heute) d[k] = [...(d[k] || []), ...S.fest[k]].sort();
  S.termine = { von: [S.since, heute].sort().pop(), bis, d };
  // festgelegte Einheiten: über einen neuen Termin hinweg freigeben; was du selbst bewusst auf einen Termin gelegt hast, bleibt
  const geduldet = w => w.s.filter(s => s.duldet).map(s => s.id), trifft = s => Object.keys(T.ausweichen({ [T.monday(s.d)]: { m: T.monday(s.d), s: [s] } }, null, S, heute)).length;
  for (const m in W) for (const s of W[m].s) if (s.neu) { if (trifft(s)) s.duldet = 1; delete s.neu; }
  for (const m in W) { const alt = geduldet(W[m]).map(id => W[m].s.find(s => s.id === id)); W[m].s = W[m].s.filter(s => !s.duldet); const n = T.ausweichen({ [m]: W[m] }, null, S, heute)[m]; if (n) W[m] = n; W[m].s.push(...alt); W[m].s.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0); }
  const P = T.plan(S, W, heute, 4), m0 = T.monday(heute), ende = [T.add(m0, 20), S.kalenderBis || '9'].sort()[0], wochen = {};
  for (const m in W) wochen[m] = W[m]; // Vergangenes bleibt für immer, auch weiter vorn schon Festgelegtes behalten
  for (const m in P) wochen[m] = P[m];
  const l = Object.keys(wochen).sort().flatMap(m => wochen[m].s).filter(s => !s.weg && (s.d <= ende || s.st === 'done') && (s.d >= S.since || s.test)) // alles Vergangene bleibt stehen, mit oder ohne Haken; Spontanes kommt dazu;
  const ics = X.ics(l, S).replace('BEGIN:VEVENT', 'X-PUBLISHED-TTL:PT1H\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\nBEGIN:VEVENT').replace(/DTSTAMP:[^\r\n]*/g, 'DTSTAMP:20270101T000000Z');
  return { stand: { einstellung: stand.einstellung, wochen }, ics, liste: l };
}
async function los() {
  const links = (process.env.KALENDER || '').split(/\s+/).filter(Boolean).map(u => u.replace(/^webcal:/i, 'https:')); if (!links.length) throw Error('Das Secret KALENDER fehlt: bitte den Link deiner Kalender-Freigabe eintragen.');
  const texte = []; for (const [i, u] of links.entries()) { let t = ''; for (let v = 0; v < 3 && !/BEGIN:VCALENDAR/.test(t); v++) try { const r = await fetch(u); t = r.ok ? await r.text() : ''; } catch (e) { t = ''; } if (!/BEGIN:VCALENDAR/.test(t)) throw Error(`Kalender ${i + 1} ist nicht erreichbar. Der Plan bleibt, wie er war.`); texte.push(t); }
  const r = rechne(JSON.parse(fs.readFileSync('plan.json', 'utf8')), texte, T.fd(new Date())); fs.writeFileSync('plan.json', JSON.stringify(r.stand, null, 1) + '\n'); fs.writeFileSync('training.ics', r.ics); console.log(r.liste.length + ' Trainings im Abo');
}
module.exports = { rechne }; if (require.main === module) los().catch(e => { console.error(e.message); process.exit(1); });
