/* Exporte: Zielwerte, Garmin-JSON, FIT, ZIP, Kalender. Reine Funktionen, kein DOM. */
(function (g) {
'use strict';
const T = typeof module !== 'undefined' ? require('./engine.js') : g.TP;
const SPORT = { rad: 'Rad', lauf: 'Lauf', kraft: 'Krafttraining' };
const ascii = s => s.replace(/×/g, 'x').replace(/[–—]/g, '-').replace(/…/g, '...');

/* ---------- Zielwerte ---------- */
const pzone = m => m < .55 ? 1 : m < .76 ? 2 : m < .88 ? 3 : m < 1.06 ? 4 : m < 1.21 ? 5 : 6;
function ziel(x, sp, S) {
  if (sp === 'rad') {
    if (x.lo == null) return null;
    const mid = (x.lo + x.hi) / 2;
    if (S.ftp) { let lo = Math.round(x.lo * S.ftp), hi = Math.round(x.hi * S.ftp); if (hi - lo < 8) { lo -= 4; hi += 4; } return { t: 'watt', lo, hi, pl: Math.round(x.lo * 100), ph: Math.round(x.hi * 100) }; }
    return { t: 'pzone', z: pzone(mid), pl: Math.round(x.lo * 100), ph: Math.round(x.hi * 100) };
  }
  if (x.k !== 'on') return null;
  if (x.lo == null || x.free && (x.s < 30 || /bergauf/.test(x.t))) return null; // 20-s-Steigerungen und Hügel nach Gefühl
  if (S.pace) { const v = 1000 / S.pace; return { t: 'speed', lo: v * x.lo, hi: v * x.hi }; }
  return { t: 'tempo', pl: Math.round(x.lo * 100), ph: Math.round(x.hi * 100) }; // Laufen nach Pace; die Schwellenpace steht nur in Intervals.icu
}
const pace = v => { const s = Math.round(1000 / v); return `${Math.floor(s / 60)}:${T.p2(s % 60)}`; };
function zielText(x, sp, S) {
  const z = ziel(x, sp, S); if (!z) return x.free && x.s >= 90 ? 'Anstrengung 9 von 10' : '';
  return z.t === 'watt' ? `${z.lo}–${z.hi} W` : z.t === 'pzone' ? `${z.pl}–${z.ph} % FTP` : z.t === 'speed' ? `${pace(z.hi)}–${pace(z.lo)} /km` : z.t === 'tempo' ? `${z.pl}–${z.ph} % Schwellentempo` : z.t === 'bpm' ? `Puls ${z.lo}–${z.hi}` : `Pulszone ${z.z}`;
}
const dauer = s => s >= 60 ? (s % 60 ? `${Math.floor(s / 60)}:${T.p2(Math.round(s % 60))} min` : `${s / 60} min`) : `${Math.round(s)} s`;
const exText = x => { const e = T.EX[x.key]; return `${x.reps ? x.reps + ' Wdh.' + (e.side ? ' je Seite' : '') : e.side ? Math.round(x.s / 2) + ' s je Seite' : x.s + ' s'}${x.kg ? `, ${String(x.kg).replace('.', ',')} kg` : ''}`; };
function zeilen(s, S) { // lesbare Schrittliste
  const f = T.full(s, S), one = x => x.k === 'ex' ? `${T.EX[x.key].n}: ${exText(x)}` : x.k === 'rest' ? `${dauer(x.s)} Pause` : [dauer(x.s), x.t, zielText(x, s.sp, S)].filter(Boolean).join(' · ');
  return f.st.map(x => x.x ? x.st[0].k === 'ex' ? `${x.x}× ${one(x.st[0])}, ${dauer(x.st[1].s)} Pause` : `${x.x}× (${x.st.map(one).join(' / ')})` : one(x));
}
const titel = (s, S) => { if (s.extra) return `✓ ${SPORT[s.sp]}, ${s.min} min (spontan)`; if (s.st === 'done') return '✓ ' + titel({ ...s, st: 0 }, S); if (s.test) return 'TEST: ' + titel({ ...s, test: 0 }, S); const t = T.full(s, S).title; return s.sp === 'lauf' && /lauf/i.test(t) ? t : `${SPORT[s.sp]}: ${t}`; };

/* ---------- Garmin Connect (JSON) ---------- */
const GS = { rad: { sportTypeId: 2, sportTypeKey: 'cycling', displayOrder: 2 }, lauf: { sportTypeId: 1, sportTypeKey: 'running', displayOrder: 1 }, kraft: { sportTypeId: 5, sportTypeKey: 'strength_training', displayOrder: 5 } };
const STEP = { wu: [1, 'warmup', 1], cd: [2, 'cooldown', 2], on: [3, 'interval', 3], ex: [3, 'interval', 3], off: [4, 'recovery', 4], rest: [5, 'rest', 5] };
const TIME = { conditionTypeId: 2, conditionTypeKey: 'time', displayOrder: 2, displayable: true };
const REPS = { conditionTypeId: 10, conditionTypeKey: 'reps', displayOrder: 10, displayable: true };
const TGT = { none: [1, 'no.target'], power: [2, 'power.zone'], hr: [4, 'heart.rate.zone'], pace: [6, 'pace.zone'] };
const tg = k => ({ workoutTargetTypeId: TGT[k][0], workoutTargetTypeKey: TGT[k][1], displayOrder: 1 });
function garmin(s, S) {
  const f = T.full(s, S); let n = 0, grp = 0;
  const one = (x, child) => {
    const [id, key, ord] = STEP[x.k], o = { type: 'ExecutableStepDTO', stepOrder: ++n, stepType: { stepTypeId: id, stepTypeKey: key, displayOrder: ord }, endCondition: x.reps ? REPS : TIME, endConditionValue: x.reps || Math.round(x.s), targetType: tg('none') };
    if (child) o.childStepId = child;
    if (x.k === 'ex') {
      const e = T.EX[x.key]; o.category = e.c; o.exerciseName = e.e; o.description = ascii(e.side ? (x.reps ? 'je Seite' : 'nach der Hälfte Seite wechseln') : e.n);
      if (x.kg) { o.weightValue = x.kg; o.weightUnit = { unitId: 8, unitKey: 'kilogram', factor: 1000 }; }
      return o;
    }
    if (x.t && x.k !== 'rest') o.description = ascii(x.t);
    const z = ziel(x, s.sp, S); if (!z) return o;
    if (z.t === 'watt') { o.targetType = tg('power'); o.targetValueOne = z.lo; o.targetValueTwo = z.hi; }
    if (z.t === 'pzone') { o.targetType = tg('power'); o.zoneNumber = z.z; }
    if (z.t === 'bpm') { o.targetType = tg('hr'); o.targetValueOne = z.lo; o.targetValueTwo = z.hi; }
    if (z.t === 'hzone') { o.targetType = tg('hr'); o.zoneNumber = z.z; }
    if (z.t === 'speed') { o.targetType = tg('pace'); o.targetValueOne = +z.lo.toFixed(4); o.targetValueTwo = +z.hi.toFixed(4); }
    return o;
  };
  const steps = f.st.map(x => {
    if (!x.x) return one(x);
    const so = ++n, c = ++grp;
    return { type: 'RepeatGroupDTO', stepOrder: so, stepType: { stepTypeId: 6, stepTypeKey: 'repeat', displayOrder: 6 }, childStepId: c, numberOfIterations: x.x, smartRepeat: false, endCondition: { conditionTypeId: 7, conditionTypeKey: 'iterations', displayOrder: 7, displayable: false }, endConditionValue: x.x, workoutSteps: x.st.map(y => one(y, c)) };
  });
  return { workoutName: ascii(f.title).slice(0, 60), description: ascii(beschreibung(s, S, true)).slice(0, 900), sportType: GS[s.sp], estimatedDurationInSecs: Math.round(s.sp === 'kraft' ? s.min * 60 : T.secs(f.st)), workoutSegments: [{ segmentOrder: 1, sportType: GS[s.sp], workoutSteps: steps }] };
}
function beschreibung(s, S, kurz) {
  if (s.sp === 'kraft') return '';
  const f = T.full(s, S), k = T.KIND[s.kind], a = [];
  if (s.sp === 'kraft' && f.rir != null) a.push(`Gewicht so wählen, dass am Satzende noch ${f.rir} saubere Wiederholungen gingen.`);
  a.push(f.why || k.why); if (!kurz) a.push('', ...zeilen(s, S).map(z => '• ' + z));
  return a.join('\n');
}
const hash = o => { let h = 5381; for (const c of typeof o === 'string' ? o : JSON.stringify(o)) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };

/* ---------- FIT-Workout-Datei (zum Kopieren auf Uhr oder Edge) ---------- */
const CRC = [0, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
const crc16 = b => { let c = 0; for (const x of b) { let t = CRC[c & 15]; c = (c >> 4) & 4095; c = c ^ t ^ CRC[x & 15]; t = CRC[c & 15]; c = (c >> 4) & 4095; c = c ^ t ^ CRC[(x >> 4) & 15]; } return c; };
const le = (v, n) => { const o = []; v = Math.round(v); for (let i = 0; i < n; i++) { o.push(v % 256); v = Math.floor(v / 256); } return o; };
const utf = (s, n) => { let b = [...new TextEncoder().encode(s)]; while (b.length > n - 1) { s = s.slice(0, -1); b = [...new TextEncoder().encode(s)]; } return [...b, ...Array(n - b.length).fill(0)]; };
const B = { e: [1, 0x00, 0xFF], u16: [2, 0x84, 0xFFFF], u32: [4, 0x86, 0xFFFFFFFF], z32: [4, 0x8C, 0] };
function fit(s, S, now) {
  const f = T.full(s, S), out = []; let defs = {};
  const msg = (local, num, fields) => { // fields: [nr, typ, wert] oder [nr, 'str', text, länge]
    const sig = num + ':' + fields.map(x => x[0] + x[1] + (x[3] || '')).join();
    if (defs[local] !== sig) { defs[local] = sig; out.push(0x40 | local, 0, 0, ...le(num, 2), fields.length, ...fields.flatMap(x => x[1] === 'str' ? [x[0], x[3], 7] : [x[0], B[x[1]][0], B[x[1]][1]])); }
    out.push(local, ...fields.flatMap(x => x[1] === 'str' ? utf(ascii(x[2] || ''), x[3]) : le(x[2] == null ? B[x[1]][2] : x[2], B[x[1]][0])));
  };
  const steps = []; // flache Liste mit Wiederholungsschritten
  for (const x of f.st) if (x.x) { const at = steps.length; steps.push(...x.st); steps.push({ rep: x.x, at }); } else steps.push(x);
  const t = Math.round((now || Date.now()) / 1000) - 631065600, serial = parseInt(hash(s.id + s.d), 36) % 4e9 + 1;
  msg(0, 0, [[0, 'e', 5], [1, 'u16', 255], [2, 'u16', 1], [3, 'z32', serial], [4, 'u32', t]]);
  msg(1, 26, [[8, 'str', f.title, 48], [5, 'z32', 32], [6, 'u16', steps.length], [4, 'e', { rad: 2, lauf: 1, kraft: 10 }[s.sp]], [11, 'e', { rad: 0, lauf: 0, kraft: 20 }[s.sp]]]);
  steps.forEach((x, i) => {
    let name = '', dt = 0, dv = null, tt = 2, tv = null, lo = null, hi = null, int = 0, ex = null, kg = null, note = '';
    if (x.rep) { dt = 6; dv = x.at; tv = x.rep; int = null; }
    else {
      int = { wu: 2, cd: 3, on: 0, ex: 0, off: 1, rest: 1 }[x.k]; if (x.reps) { dt = 29; dv = x.reps; } else dv = x.s * 1000;
      if (x.k === 'ex') { const e = T.EX[x.key]; ex = e.f; kg = x.kg; note = e.side ? 'je Seite' : ''; } else note = x.t || '';
      const z = x.k === 'ex' || x.k === 'rest' ? null : ziel(x, s.sp, S);
      if (z) {
        if (z.t === 'watt') [tt, tv, lo, hi] = [4, 0, z.lo + 1000, z.hi + 1000]; if (z.t === 'pzone') [tt, tv, lo, hi] = [4, 0, z.pl, z.ph];
        if (z.t === 'bpm') [tt, tv, lo, hi] = [1, 0, z.lo + 100, z.hi + 100]; if (z.t === 'hzone') [tt, tv] = [1, z.z];
        if (z.t === 'speed') [tt, tv, lo, hi] = [0, 0, z.lo * 1000, z.hi * 1000];
      }
    }
    const F = [[254, 'u16', i], [1, 'e', dt], [2, 'u32', dv], [3, 'e', tt], [4, 'u32', tv], [5, 'u32', lo], [6, 'u32', hi], [7, 'e', int], [8, 'str', note, 50]];
    if (s.sp === 'kraft') F.push([10, 'u16', ex && ex[0]], [11, 'u16', ex && ex[1]], [12, 'u16', kg ? kg * 100 : null], [13, 'u16', kg ? 1 : null]);
    msg(2, 27, F);
  });
  if (s.sp === 'kraft') [...new Set(steps.filter(x => x.k === 'ex').map(x => x.key))].forEach((k, i) => msg(3, 264, [[254, 'u16', i], [0, 'u16', T.EX[k].f[0]], [1, 'u16', T.EX[k].f[1]], [2, 'str', T.EX[k].n, 40]]));
  const head = [14, 0x10, ...le(2132, 2), ...le(out.length, 4), 0x2E, 0x46, 0x49, 0x54], all = [...head, ...le(crc16(head), 2), ...out];
  return Uint8Array.from([...all, ...le(crc16(all), 2)]);
}
const umlaut = s => s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
const datei = (s, S) => `${s.d}_${SPORT[s.sp]}_${umlaut(ascii(T.full(s, S).title)).replace(/[^\w]+/g, '-').replace(/-+$/, '')}.fit`;

/* ---------- ZIP ohne Kompression ---------- */
let CT; const crc32 = b => { CT = CT || Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }); let c = ~0; for (const x of b) c = CT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ ~0) >>> 0; };
function zip(files, date) { // [{name, data: Uint8Array}]
  const d = date || new Date(), dt = (d.getHours() << 11) | (d.getMinutes() << 5), dd = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const out = [], cen = []; let off = 0;
  for (const f of files) {
    const n = [...new TextEncoder().encode(f.name)], c = [...le(20, 2), ...le(0x800, 2), 0, 0, ...le(dt, 2), ...le(dd, 2), ...le(crc32(f.data), 4), ...le(f.data.length, 4), ...le(f.data.length, 4), ...le(n.length, 2), 0, 0];
    const loc = [0x50, 0x4B, 3, 4, ...c, ...n]; out.push(...loc, ...f.data);
    cen.push(0x50, 0x4B, 1, 2, ...le(20, 2), ...c, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le(off, 4), ...n); off += loc.length + f.data.length;
  }
  return Uint8Array.from([...out, ...cen, 0x50, 0x4B, 5, 6, 0, 0, 0, 0, ...le(files.length, 2), ...le(files.length, 2), ...le(cen.length, 4), ...le(off, 4), 0, 0]);
}

/* ---------- Kalender (.ics), Ortszeit ohne Zone ---------- */
const esc = s => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
function fold(l) { const o = []; let cur = '', n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { o.push(cur); cur = ' '; n = 1; } cur += c; n += b; } return [...o, cur].join('\r\n'); }
const zeit = (d, t) => d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
function ende(d, t, min) { const x = T.pd(d), [h, m] = t.split(':').map(Number); x.setHours(h, m + min, 0, 0); return { d: T.fd(x), t: `${T.p2(x.getHours())}:${T.p2(x.getMinutes())}` }; }
function termin(s, S) { // vor 9 Uhr erinnert der Kalender am Vorabend um 21 Uhr statt mitten in der Nacht
  if (s.sp === 'kraft' && /Arme/.test(T.routine(s))) s = { ...s, min: s.min + 15 };
  const t = s.t || '18:00', e = ende(s.d, t, s.min), [h, m] = t.split(':').map(Number);
  return { id: s.id, titel: titel(s, S), d: s.d, t, ed: e.d, et: e.t, text: beschreibung(s, S), alarm: S.remind ? (h < 9 ? 180 + h * 60 + m : S.remind) : 0 };
}
function ics(list, S, now) {
  const n = now || new Date(), st = `${n.getUTCFullYear()}${T.p2(n.getUTCMonth() + 1)}${T.p2(n.getUTCDate())}T${T.p2(n.getUTCHours())}${T.p2(n.getUTCMinutes())}${T.p2(n.getUTCSeconds())}Z`, seq = Math.floor(n.getTime() / 6e4) - 28e6;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trainingsplan//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Training'];
  for (const s of list) {
    if (s.extra) { const d = x => x.replace(/-/g, ''); L.push('BEGIN:VEVENT', `UID:${hash(s.id)}@trainingsplan`, `DTSTAMP:${st}`, `SEQUENCE:${Math.max(0, seq)}`, `DTSTART;VALUE=DATE:${d(s.d)}`, `DTEND;VALUE=DATE:${d(T.add(s.d, 1))}`, 'TRANSP:TRANSPARENT', `SUMMARY:${esc(titel(s, S))}`, 'END:VEVENT'); continue; } // ganztägig, Uhrzeit wird nicht veröffentlicht
    const e = termin(s, S);
    L.push('BEGIN:VEVENT', `UID:${e.id}@trainingsplan`, `DTSTAMP:${st}`, `SEQUENCE:${Math.max(0, seq)}`, `DTSTART:${zeit(e.d, e.t)}`, `DTEND:${zeit(e.ed, e.et)}`, `SUMMARY:${esc(e.titel)}`, `DESCRIPTION:${esc(e.text)}`, `URL:trainingsplan:${encodeURIComponent(e.id)}`);
    if (e.alarm) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:-PT${e.alarm}M`, `DESCRIPTION:${esc(e.titel)}`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  return [...L, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

const api = { SPORT, ziel, zielText, zeilen, exText, dauer, titel, garmin, beschreibung, hash, fit, datei, zip, ics, termin, pace };
g.TX = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
