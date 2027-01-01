// Nur Summen je Sportart aus dem letzten Jahr, weil das Protokoll öffentlich ist
process.env.TZ = 'Europe/Berlin'; const T = require('./engine.js');
(async () => {
  const key = (process.env.INTERVALS || '').trim(), heute = T.fd(new Date()); if (!key) return;
  const r = await fetch(`https://intervals.icu/api/v1/athlete/0/activities?oldest=${T.add(heute, -365)}&newest=${heute}T23:59:59`, { headers: { Authorization: 'Basic ' + Buffer.from('API_KEY:' + key).toString('base64') } }); if (!r.ok) throw Error('Antwort ' + r.status);
  const l = (await r.json()).filter(a => a.type), g = t => /Ride/.test(t) ? 'Rad' : /Run/.test(t) ? 'Lauf' : t === 'WeightTraining' ? 'Kraft' : 'Anderes';
  for (const [n, w] of [['4 Wochen', 28], ['12 Wochen', 84], ['26 Wochen', 182], ['52 Wochen', 365]]) { const q = l.filter(a => a.start_date_local.slice(0, 10) > T.add(heute, -w)); console.log('RB ' + n + ': ' + ['Rad', 'Lauf', 'Kraft', 'Anderes'].map(s => { const x = q.filter(a => g(a.type) === s).map(a => Math.round((a.moving_time || 0) / 60)).sort((a, b) => a - b); return `${s} ${x.length}x, ${x.reduce((a, b) => a + b, 0)} min, typisch ${x[x.length >> 1] || 0}, längste ${x[x.length - 1] || 0}`; }).join(' | ')); }
})().catch(e => { console.error(e.message); process.exit(1); });
