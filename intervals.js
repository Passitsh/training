// Schickt Rad- und Laufeinheiten an Intervals.icu; von dort gehen sie über die offizielle Verbindung zu Garmin.
// Fasst nur Einträge an, die dieses Programm angelegt hat (external_id beginnt mit "tp-"), und nur ab heute.
process.env.TZ = 'Europe/Berlin';
const T = require('./engine.js'), X = require('./export.js'), fs = require('fs');
const dauer = s => { const m = Math.floor(s / 60), r = Math.round(s % 60); return (m ? m + 'm' : '') + (r ? r + 's' : ''); }, pz = a => `${Math.round(a[0] * 100)}-${Math.round(a[1] * 100)}%`;
const wort = t => (t || '').replace(/\([^)]*\)/g, '').replace(/[^A-Za-zÄÖÜäöüß ,.-]/g, '').replace(/^\s*min\s+/, '').replace(/\s+/g, ' ').trim(); // ohne Ziffern, sonst liest Intervals sie als Dauer oder Ziel
function text(s, S) {
  if (s.sp === 'kraft') return `- Krafttraining ${dauer(s.min * 60)} press lap`; // ein offener Schritt: läuft bis Stopp, Puls wird aufgezeichnet
  const schritt = x => `- ${wort(x.t)} ${dauer(x.s)}${s.sp === 'rad' ? (x.lo == null ? '' : ' ' + pz([x.lo, x.hi]) + (x.cad ? ` ${x.cad[0]}-${x.cad[1]}rpm` : '')) : X.ziel(x, 'lauf', {}) ? ` ${pz([x.lo, x.hi])} Pace` : ''}`, o = [];
  for (const x of T.full(s, S).st) { if (x.x) o.push('', `${x.x}x`, ...x.st.map(schritt), ''); else o.push(schritt(x)); }
  return o.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function wunsch(stand, heute) {
  const S = T.withDef(stand.einstellung), ende = [T.add(T.monday(heute), 20), S.garminBis || '9'].sort()[0];
  return Object.values(stand.wochen).flatMap(w => w.s).map(s => ({ ...s })).filter(s => s.sp !== 'kraft' && !s.weg && !s.extra && (!s.st || (s.st === 'done' && !s.was && s.d === heute)) && s.d >= heute && (s.d >= S.since || s.test || s.frei) && s.d <= ende).map(s => {
    delete s.st; // nach dem Training bleibt der Eintrag von heute unverändert stehen
    const e = { category: 'WORKOUT', type: { rad: 'Ride', lauf: 'Run', kraft: 'WeightTraining' }[s.sp], start_date_local: `${s.d}T${s.t}:00`, name: X.titel(s, S), description: text(s, S), moving_time: s.sp === 'kraft' ? s.min * 60 : Math.round(T.secs(T.full(s, S).st)) };
    return { ...e, external_id: `tp-${s.id}-${X.hash(e)}${s.nochmal ? '-' + s.nochmal : ''}` };
  });
}
async function abgleich(l, heute, ruf) {
  const da = (await ruf('GET', `/events?oldest=${heute}&newest=${T.add(heute, 60)}`) || []).filter(e => String(e.external_id || '').startsWith('tp-')), hat = new Set(), weg = [];
  for (const e of da) { if (l.some(x => x.external_id === e.external_id) && !hat.has(e.external_id)) hat.add(e.external_id); else weg.push(e); }
  const neu = l.filter(x => !hat.has(x.external_id)), r = neu.length ? await ruf('POST', '/events/bulk', neu) : [];
  for (const e of weg) await ruf('DELETE', `/events/${e.id}`);
  const schief = (Array.isArray(r) ? r : []).filter(e => { const x = neu.find(y => y.external_id === e.external_id), d = e.workout_doc && e.workout_doc.duration; return x && d != null && Math.abs(d - x.moving_time) > 30; }).map(e => e.name);
  const lf = (Array.isArray(r) ? r : []).filter(e => e.type === 'Run'), pace = lf.filter(e => /"pace"/.test(JSON.stringify(e.workout_doc || {}))).length; if (lf.length) console.log(`Läufe mit Pace-Ziel gelesen: ${pace} von ${lf.length}`);
  return { neu: neu.length, weg: weg.length, gleich: hat.size, schief };
}
async function los() {
  const key = (process.env.INTERVALS || '').trim(); if (!key) return console.log('INTERVALS ist nicht eingetragen: nichts an Garmin geschickt.');
  const ruf = async (m, p, b) => { const r = await fetch('https://intervals.icu/api/v1/athlete/0' + p, { method: m, headers: { Authorization: 'Basic ' + Buffer.from('API_KEY:' + key).toString('base64'), ...(b ? { 'Content-Type': 'application/json' } : {}) }, body: b && JSON.stringify(b) }); if (!r.ok) throw Error(r.status === 401 || r.status === 403 ? 'Intervals.icu lehnt den Schlüssel ab. Bitte INTERVALS neu eintragen.' : `Intervals.icu antwortet mit ${r.status} (${m} ${p.split('?')[0].replace(/\d+/g, 'x')})`); const t = await r.text(); return t ? JSON.parse(t) : null; };
  const heute = T.fd(new Date()), r = await abgleich(wunsch(JSON.parse(fs.readFileSync('plan.json', 'utf8')), heute), heute, ruf);
  console.log(`Intervals.icu: ${r.neu} neu, ${r.weg} entfernt, ${r.gleich} unverändert`); if (r.schief.length) console.log('Dauer falsch gelesen: ' + r.schief.join(', '));
  try { const a = await ruf('GET', ''), s = a.sportSettings || [], f = t => s.find(x => (x.types || []).includes(t)) || {}; console.log(`Werte hinterlegt: FTP ${f('Ride').ftp ? 'ja' : 'NEIN'}, Schwellenpace Laufen ${f('Run').threshold_pace ? 'ja' : 'NEIN'}`); } catch (e) {}
}
module.exports = { wunsch, abgleich }; if (require.main === module) los().catch(e => { console.error(e.message); process.exit(1); });
