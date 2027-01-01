// Holt fertige Aktivitäten von Intervals.icu und hakt die passende Einheit ab. Das Repository ist öffentlich,
// deshalb landen hier nur Tag, Sportart und Minuten, keine Pulswerte, Strecken oder Namen.
process.env.TZ = 'Europe/Berlin'; const T = require('./engine.js'), fs = require('fs');
const ART = { Ride: 'cycling', VirtualRide: 'cycling', GravelRide: 'cycling', Run: 'running', VirtualRun: 'running', TrailRun: 'running', WeightTraining: 'strength' };
function abhaken(st, l, heute) {
  const S = T.withDef(st.einstellung), acts = l.filter(a => ART[a.type] && a.start_date_local && (a.start_date_local.slice(0, 10) >= S.since || Object.values(st.wochen).some(w => w.s.some(s => s.frei && s.d === a.start_date_local.slice(0, 10)))) && a.start_date_local.slice(0, 10) <= heute)
    .map(a => ({ id: String(a.id), type: ART[a.type], d: a.start_date_local.slice(0, 10), t: '', min: Math.round((a.moving_time || a.elapsed_time || 0) / 60) }));
  const neu = T.match(st.wochen, acts); let n = 0;
  for (const m in neu) { for (const s of neu[m].s) if (s.act) { s.act = { id: s.act.id, min: s.act.min }; if (s.extra) { delete s.name; delete s.t; } } if (JSON.stringify(neu[m]) !== JSON.stringify(st.wochen[m])) { st.wochen[m] = neu[m]; n++; } }
  return n;
}
async function los() {
  const key = (process.env.INTERVALS || '').trim(); if (!key) return; const heute = T.fd(new Date());
  const r = await fetch(`https://intervals.icu/api/v1/athlete/0/activities?oldest=${T.add(heute, -60)}&newest=${heute}T23:59:59`, { headers: { Authorization: 'Basic ' + Buffer.from('API_KEY:' + key).toString('base64') } });
  if (!r.ok) throw Error('Intervals.icu antwortet mit ' + r.status + ' (Aktivitäten)'); const l = await r.json(), st = JSON.parse(fs.readFileSync('plan.json', 'utf8')), n = abhaken(st, l, heute);
  if (n) fs.writeFileSync('plan.json', JSON.stringify(st, null, 1) + '\n'); console.log(`Aktivitäten der letzten 60 Tage lesbar: ${l.filter(a => a.type).length}, Wochen mit neuen Haken: ${n}`);
}
module.exports = abhaken; if (require.main === module) los().catch(e => { console.error(e.message); process.exit(1); });
