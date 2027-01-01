// Liest Kalender-Freigaben (ICS) und gibt nur belegte Zeiten zurück: keine Titel, keine Orte
const p = n => String(n).padStart(2, '0'), tag = d => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, uhr = d => `${p(d.getHours())}:${p(d.getMinutes())}`, W = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
function versatz(ms, tz) { const t = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms).map(x => [x.type, +x.value])); return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - ms; }
function zeit(v, tz) {
  const m = v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?/); if (!m) return null; const n = m.slice(1, 7).map(x => +x || 0); n[1]--;
  if (m[7]) return new Date(Date.UTC(...n)); if (!tz || !m[4]) return new Date(...n);
  try { const u = Date.UTC(...n); let x = u - versatz(u, tz); x = u - versatz(x, tz); return new Date(x); } catch (e) { return new Date(...n); }
}
function termine(text) {
  const out = []; let e = null, tief = 0;
  for (const z of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (z === 'BEGIN:VEVENT') { e = { ex: [] }; tief = 0; continue; } if (!e) continue; if (z === 'END:VEVENT') { if (e.a) out.push(e); e = null; continue; }
    if (z.startsWith('BEGIN:')) { tief++; continue; } if (z.startsWith('END:')) { tief--; continue; } if (tief) continue;
    const m = z.match(/^([A-Z-]+)((?:;[^:;="]+=(?:"[^"]*"|[^:;]*))*):(.*)$/); if (!m) continue; const [, k, par, v] = m, tz = (par.match(/TZID="?([^";]+)/) || [])[1];
    if (k === 'DTSTART') { e.a = zeit(v, tz); e.ganz = /VALUE=DATE(;|$)/.test(par) || v.length === 8; } else if (k === 'DTEND') e.z = zeit(v, tz);
    else if (k === 'DURATION') { const d = v.match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/); if (d) e.dauer = ((+d[1] || 0) * 10080 + (+d[2] || 0) * 1440 + (+d[3] || 0) * 60 + (+d[4] || 0)) * 6e4; }
    else if (k === 'RRULE') e.r = v; else if (k === 'EXDATE') v.split(',').forEach(x => e.ex.push(+zeit(x, tz))); else if (k === 'RECURRENCE-ID') e.rid = +zeit(v, tz);
    else if (k === 'UID') e.uid = v; else if (k === 'URL') e.url = v; else if (k === 'TRANSP') e.frei = v === 'TRANSPARENT'; else if (k === 'STATUS') e.ab = v === 'CANCELLED';
  }
  return out;
}
function serie(a, regel, bis) {
  const r = Object.fromEntries(regel.split(';').map(x => x.split('='))), n = +r.INTERVAL || 1, max = +r.COUNT || 1e9, o = [], um = (y, m, d) => new Date(y, m, d, a.getHours(), a.getMinutes()), Y = a.getFullYear(), M = a.getMonth(), D = a.getDate();
  let ende = bis; if (r.UNTIL) { const u = zeit(r.UNTIL); if (r.UNTIL.length === 8) u.setHours(23, 59); if (u < ende) ende = u; }
  const by = (r.BYDAY || '').split(',').filter(Boolean).map(x => [+x.slice(0, -2) || 0, W.indexOf(x.slice(-2))]), mo = D - (a.getDay() + 6) % 7;
  for (let i = 0, z = 0; i < 6000 && z < max; i++) {
    let l;
    if (r.FREQ === 'DAILY') l = [um(Y, M, D + i * n)].filter(x => !by.length || by.some(b => b[1] === x.getDay()));
    else if (r.FREQ === 'WEEKLY') l = (by.length ? by.map(b => b[1]) : [a.getDay()]).map(t => um(Y, M, mo + i * 7 * n + (t + 6) % 7)).sort((x, y) => x - y);
    else if (r.FREQ === 'MONTHLY') {
      const m = M + i * n, erst = new Date(Y, m, 1), tage = new Date(Y, m + 1, 0).getDate();
      if (by.length) { const pos = +r.BYSETPOS || 0; l = by.flatMap(([k, t]) => { const q = []; for (let d = 1 + (t - erst.getDay() + 7) % 7; d <= tage; d += 7) q.push(d); return (k || pos) ? q.slice((k || pos) > 0 ? (k || pos) - 1 : (k || pos))[0] || [] : q; }).sort((x, y) => x - y).map(d => um(Y, m, d)); }
      else l = (r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(x => +x < 0 ? tage + 1 + +x : +x) : [D]).filter(d => d <= tage).map(d => um(Y, m, d));
    } else l = [um(Y + i * n, M, D)];
    if (l.length && l[0] > bis) break; for (const x of l) { if (x < a) continue; if (x > ende || z >= max) return o; z++; o.push(x); }
  }
  return o;
}
module.exports = function belegt(texte, vonT, bisT) {
  const T = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }, von = T(vonT), bis = T(bisT); bis.setDate(bis.getDate() + 1); const out = {};
  const rein = (a, z) => { for (let d = new Date(a); d < z;) { const ende = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), e = z < ende ? z : ende; if (d >= von && d < bis) (out[tag(d)] = out[tag(d)] || []).push([uhr(d), +e === +ende ? '24:00' : uhr(e)]); d = ende; } };
  for (const t of texte) {
    const l = termine(t), ersetzt = {}; for (const e of l) if (e.rid) (ersetzt[e.uid] = ersetzt[e.uid] || []).push(e.rid);
    for (const e of l) {
      if (e.ganz || e.frei || e.ab || (e.url || '').startsWith('trainingsplan:')) continue; const dauer = e.z ? e.z - e.a : e.dauer || 0; if (dauer <= 0) continue;
      const aus = new Set([...e.ex, ...(ersetzt[e.uid] || [])]); if (!e.r || e.rid) { rein(e.a, new Date(+e.a + dauer)); continue; }
      for (const x of serie(e.a, e.r, bis)) if (+x + dauer > +von && !aus.has(+x)) rein(x, new Date(+x + dauer));
    }
  }
  for (const k in out) out[k].sort(); return out;
};
