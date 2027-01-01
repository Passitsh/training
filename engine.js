/* Trainingslogik: reine Funktionen, kein DOM. Läuft im Browser und in Node (Tests). */
(function (g) {
'use strict';

/* ---------- Datum (immer lokal, nie UTC) ---------- */
const p2 = n => String(n).padStart(2, '0');
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const fd = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const add = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return fd(d); };
const dow = s => (pd(s).getDay() + 6) % 7;               // 0 = Montag
const monday = s => add(s, -dow(s));
const diff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const r5 = n => Math.round(n / 5) * 5;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
function kw(s) { // ISO-Kalenderwoche
  const d = pd(add(monday(s), 3)), y = d.getFullYear();
  return { w: 1 + Math.round((pd(monday(s)) - pd(monday(`${y}-01-04`))) / 6048e5), y };
}

/* ---------- Voreinstellungen ---------- */
const DEF = {
  v: 1, start: null, goal: 'allround', hours: 4.5,
  n: { rad: 2, lauf: 2, kraft: 2 },
  avail: [60, 60, 75, 60, 0, 150, 90],
  times: ['18:00', '18:00', '18:00', '18:00', '18:00', '10:00', '10:00'],
  kraftMin: 50, bike: 'auto', gym: 'studio',
  ftp: null, lthr: null, pace: null,
  remind: 60, test: true, phases: [], lift: {}, cal: '', auto: true,
  fenster: { frueh: ['07:00', '09:00'], abend: ['17:00', '21:30'] }, termine: null
};
const withDef = s => { const o = { ...DEF, ...(s || {}) }; o.n = { ...DEF.n, ...(s && s.n) }; o.avail = (s && s.avail || DEF.avail).slice(); o.times = (s && s.times || DEF.times).slice(); o.phases = (s && s.phases || []).slice(); o.lift = { ...(s && s.lift) }; return o; };

/* Plan startet am nächsten sinnvollen Montag; Resttage davor sind Einstieg */
const firstMonday = today => dow(today) <= 1 ? monday(today) : add(monday(today), 7);

/* ---------- Einheiten ---------- */
const BLOCK = [
  { n: 'Grundlage', t: 'Sweet Spot auf dem Rad, lockere Läufe mit Steigerungen und Hügeln' },
  { n: 'Schwelle', t: 'Intervalle an der Schwelle, auf dem Rad und im Laufen' },
  { n: 'VO2max', t: 'kurze, harte Intervalle, dafür etwas weniger Umfang am Stück' }
];
const KIND = {
  r_lang:   { sp: 'rad', n: 'Lange Grundlage', hard: 0, why: 'Ruhiger Umfang baut die aerobe Basis auf, von der alles andere lebt. Du solltest dich dabei unterhalten können.' },
  r_locker: { sp: 'rad', n: 'Locker rollen', hard: 0, why: 'Bewegung ohne nennenswerte Belastung. Zu leicht gibt es hier nicht.' },
  r_tempo:  { sp: 'rad', n: 'Tempo', hard: .6, why: 'Zügig, aber kontrolliert. Viel Reiz bei wenig Erholungsbedarf.' },
  r_ss:     { sp: 'rad', n: 'Sweet Spot', hard: 1, why: 'Knapp unter der Schwelle: fast der volle Schwellenreiz, aber schneller erholt.' },
  r_thr:    { sp: 'rad', n: 'Schwelle', hard: 1, why: 'Arbeitet direkt an der Leistung, die du lange halten kannst.' },
  r_vo2:    { sp: 'rad', n: 'VO2max', hard: 1, why: 'Kurze harte Blöcke heben die maximale Sauerstoffaufnahme. Die letzten Wiederholungen dürfen wehtun.' },
  r_test:   { sp: 'rad', n: 'FTP-Test', hard: 1, why: 'Danach die neue FTP eintragen, dann passen alle Wattwerte wieder.' },
  l_lang:   { sp: 'lauf', n: 'Langer Lauf', hard: 0, why: 'Gewöhnt Sehnen, Knochen und Kopf an Dauer. Ruhig bleiben.' },
  l_locker: { sp: 'lauf', n: 'Lockerer Lauf', hard: 0, why: 'Umfang ohne Ermüdung. Lieber zu langsam als zu schnell.' },
  l_steig:  { sp: 'lauf', n: 'Lauf mit Steigerungen', hard: .3, why: 'Locker laufen, dazu kurze flotte Abschnitte für Technik und Schrittfrequenz.' },
  l_huegel: { sp: 'lauf', n: 'Hügelsprints', hard: .6, why: 'Kraft fürs Laufen mit wenig Aufprall. Bergab locker zurücktraben.' },
  l_tempo:  { sp: 'lauf', n: 'Schwellenlauf', hard: 1, why: 'Tempo, das du etwa eine Stunde halten könntest, in verdaulichen Stücken.' },
  l_vo2:    { sp: 'lauf', n: 'VO2max-Lauf', hard: 1, why: 'Kurze harte Intervalle. Gleichmäßig laufen, nicht beim ersten verballern.' },
  k_a:      { sp: 'kraft', n: 'Oberkörper', hard: .5, why: 'Drücken, Ziehen und Rumpf. Die Beine bleiben frisch für Rad und Laufen.' },
  k_b:      { sp: 'kraft', n: 'Leg Day', hard: .5, why: 'Kniebeuge, Hüftstreckung, einbeinige Stabilität. Schweres Beintraining verbessert auch die Ökonomie auf Rad und Laufstrecke.' }
};
const KINDS_OF = { rad: ['r_lang', 'r_locker', 'r_tempo', 'r_ss', 'r_thr', 'r_vo2', 'r_test'], lauf: ['l_lang', 'l_locker', 'l_steig', 'l_huegel', 'l_tempo', 'l_vo2'], kraft: ['k_a', 'k_b'] };

// [Wiederholungen, Minuten an, Minuten ab], nach Niveau
const SETS = {
  r_tempo: { t: [[2, 10, 5], [2, 15, 5], [3, 12, 4], [2, 20, 5]], lo: .78, hi: .85 },
  r_ss:    { t: [[3, 8, 4], [3, 10, 4], [3, 12, 4], [4, 10, 4], [2, 20, 5], [3, 15, 5], [4, 15, 5]], lo: .88, hi: .93 },
  r_thr:   { t: [[4, 5, 3], [4, 6, 3], [4, 8, 4], [3, 10, 4], [3, 12, 5], [2, 18, 6]], lo: .95, hi: 1.0 },
  r_vo2:   { t: [[5, 2, 2], [6, 2, 2], [5, 3, 3], [6, 3, 3], [5, 4, 4], [6, 4, 4]], lo: 1.08, hi: 1.15 },
  l_tempo: { t: [[3, 6, 2], [3, 8, 2], [4, 7, 2], [4, 8, 2], [3, 10, 2], [3, 12, 3]], lo: .97, hi: 1.01, hr: [.95, 1.0], z: 4 },
  l_vo2:   { t: [[5, 2, 2], [6, 2, 2], [5, 3, 2.5], [6, 3, 2.5], [5, 4, 3]], lo: 1.05, hi: 1.10, rpe: 9 }
};
const LMAX = k => (SETS[k] ? SETS[k].t.length : k === 'l_steig' ? 3 : k === 'l_huegel' ? 4 : 3) - 1;

const mk = (k, min, lo, hi, t, x) => ({ k, s: Math.round(min * 60), lo, hi, t, ...x });
const fmtMin = m => Number.isInteger(m) ? `${m}` : m === 2.5 ? '2:30' : `${Math.floor(m)}:${p2(Math.round(m % 1 * 60))}`;

const wuRad = long => long
  ? [mk('wu', 5, .45, .55, 'Einrollen'), mk('wu', 4, .60, .70, 'Etwas mehr Druck'), mk('wu', 1, .90, 1.0, 'Kurz zügig'), mk('wu', 2, .45, .55, 'Locker')]
  : [mk('wu', 5, .45, .55, 'Einrollen'), mk('wu', 5, .60, .70, 'Etwas mehr Druck')];
const EASY_RUN = { lo: .72, hi: .84, hr: [.78, .89], z: 2 };

function fitSet(kind, mins, L, over) { // größtes Niveau ≤ L, das in die Zeit passt
  const t = SETS[kind].t;
  for (let i = clamp(L, 0, t.length - 1); i >= 0; i--) { const [n, a, b] = t[i]; if (n * (a + b) + over <= mins) return [i, t[i]]; }
  let [n, a, b] = t[0]; n = clamp(Math.floor((mins - over) / (a + b)), 2, n);
  if (n * (a + b) + over > mins) { b = Math.min(b, 3); a = Math.max(2, Math.floor((mins - over) / n) - b); } // sehr wenig Zeit: kürzere Stücke
  return [0, [n, a, b]];
}

/* Baut die Schritte einer Ausdauereinheit. min = Zielminuten, L = Niveau */
function build(kind, min, L, S) {
  L = clamp(L | 0, 0, LMAX(kind)); min = Math.max(20, min);
  let st = [], sub = '';
  if (kind === 'r_lang') {
    const cd = 5, wu = 10, main = min - wu - cd;
    st = [mk('wu', wu, .50, .60, 'Einrollen')];
    if (L >= 2 && main >= 70) { const r = main - 50; st.push(mk('on', r, .62, .72, 'Grundlage, gleichmäßig'), { x: 2, st: [mk('on', 10, .78, .84, 'Zügig, aber kontrolliert'), mk('on', 15, .62, .72, 'Grundlage')] }); sub = 'mit 2×10 zügig'; }
    else st.push(mk('on', main, .62, .72, 'Grundlage, gleichmäßig'));
    st.push(mk('cd', cd, .45, .55, 'Ausrollen'));
  } else if (kind === 'r_locker') {
    st = [mk('wu', 5, .45, .55, 'Einrollen'), mk('on', min - 10, .52, .62, 'Locker, hohe Trittfrequenz', { cad: [88, 98] }), mk('cd', 5, .45, .52, 'Ausrollen')];
  } else if (kind === 'r_test') {
    if (S && S.ftp) {
      st = [mk('wu', 6, .48, .55, 'Einrollen'), mk('wu', 2, .45, .50, 'Locker')];
      for (let i = 0; i < 18; i++) { const f = .48 + i * .06; st.push(mk('on', 1, f - .01, f + .01, i < 9 ? 'Stufe ' + (i + 1) : 'Stufe ' + (i + 1) + ', bis es nicht mehr geht')); }
      st.push(mk('cd', Math.max(5, min - 26), .40, .50, 'Ausrollen')); sub = 'Rampe';
    } else {
      st = [...wuRad(true), mk('wu', 3, .45, .55, 'Locker'), mk('on', 20, null, null, '20 min so hart wie gleichmäßig möglich', { z: 4 }), mk('cd', Math.max(5, min - 35), .40, .50, 'Ausrollen')]; sub = '20 min';
    }
  } else if (kind[0] === 'r') {
    const long = kind === 'r_thr' || kind === 'r_vo2', wu = wuRad(long), w = long ? 12 : 10, c = SETS[kind];
    const [, [n, a, b]] = fitSet(kind, min, L, w + 3);
    st = [...wu, { x: n, st: [mk('on', a, c.lo, c.hi, KIND[kind].n), mk('off', b, .45, .55, 'Locker')] }];
    let rest = min - w - n * (a + b);
    if (rest >= 15) { st.push(mk('on', rest - 5, .60, .70, 'Grundlage')); rest = 5; }
    if (rest > 0) st.push(mk('cd', rest, .45, .55, 'Ausrollen'));
    sub = `${n}×${fmtMin(a)}`;
  } else if (kind === 'l_lang' || kind === 'l_locker') {
    st = [mk('wu', 5, .65, .75, 'Ganz ruhig anlaufen'), mk('on', min - 10, EASY_RUN.lo, EASY_RUN.hi, 'Locker, Unterhaltungstempo', { hr: EASY_RUN.hr, z: 2 }), mk('cd', 5, .60, .72, 'Auslaufen')];
  } else if (kind === 'l_steig') {
    const n = [5, 6, 8][L], tail = 5, set = n * 1.5;
    st = [mk('wu', 5, .65, .75, 'Ganz ruhig anlaufen'), mk('on', min - 5 - set - tail, EASY_RUN.lo, EASY_RUN.hi, 'Locker', { hr: EASY_RUN.hr, z: 2 }),
      { x: n, st: [mk('on', 1 / 3, 1.15, 1.25, 'Flott und locker, kein Sprint', { free: 1 }), mk('off', 7 / 6, .60, .72, 'Traben')] }, mk('cd', tail, .60, .72, 'Auslaufen')];
    sub = `${n}×20 s`;
  } else if (kind === 'l_huegel') {
    let [n, a] = [[6, 30], [8, 30], [8, 45], [10, 45]][L]; const rec = 90;
    while (n > 4 && 15 + n * (a + rec) / 60 > min) n--;
    const rest = min - 15 - n * (a + rec) / 60;
    st = [mk('wu', 10, .65, .80, 'Einlaufen zum Hügel'), { x: n, st: [mk('on', a / 60, 1.15, 1.25, 'Kräftig bergauf (ca. 5–8 %)', { free: 1 }), mk('off', rec / 60, .55, .70, 'Locker zurücktraben')] }];
    if (rest >= 5) st.push(mk('on', rest, EASY_RUN.lo, EASY_RUN.hi, 'Locker', { hr: EASY_RUN.hr, z: 2 }));
    st.push(mk('cd', rest >= 5 ? 5 : 5 + rest, .60, .72, 'Auslaufen')); sub = `${n}×${a} s`;
  } else {
    const c = SETS[kind], [, [n, a, b]] = fitSet(kind, min, L, 15);
    let rest = min - 10 - n * (a + b);
    st = [mk('wu', 10, .65, .80, 'Einlaufen'), { x: n, st: [mk('on', a, c.lo, c.hi, kind === 'l_tempo' ? 'Schwelle: hart, aber kontrolliert' : 'Hart und gleichmäßig', c.hr ? { hr: c.hr, z: c.z } : { free: 1 }), mk('off', b, .55, .70, 'Traben')] }];
    if (rest >= 12) { st.push(mk('on', rest - 5, EASY_RUN.lo, EASY_RUN.hi, 'Locker', { hr: EASY_RUN.hr, z: 2 })); rest = 5; }
    st.push(mk('cd', rest, .60, .72, 'Auslaufen')); sub = `${n}×${fmtMin(a)}`;
  }
  return { st: st.filter(x => x.x || x.s > 0), sub };
}

/* ---------- Kraft ---------- */
// c/e = Garmin-Kategorie und Übung, f = Nummern fürs FIT-Format
const EX = {
  kniebeuge: { n: 'Kniebeuge', c: 'SQUAT', e: 'BARBELL_BACK_SQUAT', f: [28, 6], main: 1, kg: 1, step: 2.5 },
  bank:      { n: 'Bankdrücken', c: 'BENCH_PRESS', e: 'BARBELL_BENCH_PRESS', f: [0, 1], main: 1, kg: 1, step: 2.5 },
  kabel:     { n: 'Rudern am Kabel', c: 'ROW', e: 'SEATED_CABLE_ROW', f: [23, 18], main: 1, kg: 1, step: 2.5 },
  rdl:       { n: 'Rumänisches Kreuzheben', c: 'DEADLIFT', e: 'ROMANIAN_DEADLIFT', f: [8, 23], main: 1, kg: 1, step: 2.5 },
  schulter:  { n: 'Schulterdrücken (Kurzhanteln)', c: 'SHOULDER_PRESS', e: 'DUMBBELL_SHOULDER_PRESS', f: [24, 24], main: 1, kg: 1, step: 1 },
  latzug:    { n: 'Latzug', c: 'PULL_UP', e: 'LAT_PULLDOWN', f: [21, 13], main: 1, kg: 1, step: 2.5 },
  bss:       { n: 'Bulgarische Kniebeuge', c: 'LUNGE', e: 'DUMBBELL_BULGARIAN_SPLIT_SQUAT', f: [17, 18], side: 1, kg: 1, step: 1 },
  facepull:  { n: 'Face Pulls', c: 'ROW', e: 'FACE_PULL', f: [23, 5], kg: 1, step: 2.5 },
  waden:     { n: 'Wadenheben', c: 'CALF_RAISE', e: 'STANDING_CALF_RAISE', f: [1, 18], kg: 1, step: 2.5 },
  waden1:    { n: 'Wadenheben einbeinig', c: 'CALF_RAISE', e: 'SINGLE_LEG_STANDING_CALF_RAISE', f: [1, 15], side: 1 },
  seit:      { n: 'Seitstütz', c: 'PLANK', e: 'SIDE_PLANK', f: [19, 66], side: 1, sec: 30 },
  plank:     { n: 'Unterarmstütz', c: 'PLANK', e: 'PLANK', f: [19, 43], sec: 45 },
  deadbug:   { n: 'Dead Bug', c: 'HIP_STABILITY', e: 'DEAD_BUG', f: [11, 1], side: 1 },
  goblet:    { n: 'Goblet Squat', c: 'SQUAT', e: 'GOBLET_SQUAT', f: [28, 37], main: 1, kg: 1, step: 2 },
  floor:     { n: 'Bodendrücken (Kurzhanteln)', c: 'BENCH_PRESS', e: 'DUMBBELL_FLOOR_PRESS', f: [0, 7], main: 1, kg: 1, step: 1 },
  khrow:     { n: 'Rudern einarmig', c: 'ROW', e: 'DUMBBELL_ROW', f: [23, 2], main: 1, side: 1, kg: 1, step: 1 },
  push:      { n: 'Liegestütze', c: 'PUSH_UP', e: 'PUSH_UP', f: [22, 77], main: 1 },
  pike:      { n: 'Pike-Liegestütze', c: 'PUSH_UP', e: 'PIKE_PUSH_UP', f: [22, 84], main: 1 },
  squat:     { n: 'Kniebeuge langsam (3 s ab)', c: 'SQUAT', e: 'SQUAT', f: [28, 61], main: 1 },
  ausfall:   { n: 'Ausfallschritte', c: 'LUNGE', e: 'LUNGE', f: [17, 32], main: 1, side: 1 },
  hip1:      { n: 'Hüftheben einbeinig', c: 'HIP_RAISE', e: 'SINGLE_LEG_HIP_RAISE', f: [10, 30], main: 1, side: 1 },
  superman:  { n: 'Superman', c: 'HYPEREXTENSION', e: 'SUPERMAN_FROM_FLOOR', f: [13, 29] },
  stepup:    { n: 'Step-ups', c: 'SQUAT', e: 'STEP_UP', f: [28, 66], side: 1 }
};
const SPLIT = {
  studio: { k_a: ['bank', 'kabel', 'schulter', 'latzug', 'facepull', 'seit'], k_b: ['kniebeuge', 'rdl', 'bss', 'waden', 'deadbug', 'plank'] },
  hanteln: { k_a: ['floor', 'khrow', 'schulter', 'push', 'seit', 'superman'], k_b: ['goblet', 'rdl', 'bss', 'waden1', 'deadbug', 'plank'] },
  koerper: { k_a: ['push', 'pike', 'superman', 'seit', 'plank'], k_b: ['squat', 'ausfall', 'hip1', 'waden1', 'stepup', 'deadbug'] }
};
/* ph = Block 0..2, i = Woche im Block 0..2, 3 = Entlastung */
function buildKraft(kind, min, ph, i, S) {
  const de = i >= 3, j = de ? 0 : i, bw = S.gym === 'koerper';
  const mr = bw ? [[10, 12, 14], [12, 14, 16], [14, 16, 18]][ph][j] : [[10, 10, 8], [8, 8, 6], [6, 6, 5]][ph][j];
  const ms = de ? 2 : [3, 3, 4][j], mp = de ? 75 : bw ? 75 : [90, 120, 150][ph], ar = [12, 10, 10][ph], as = de ? 2 : 3;
  const st = [{ k: 'wu', s: 300, t: 'Aufwärmen: Mobilität, dann leichte Aufwärmsätze' }]; let t = 300; const out = [];
  for (const key of (SPLIT[S.gym] || SPLIT.studio)[kind]) {
    const e = EX[key], sets = e.main ? ms : as, reps = e.main ? mr : ar, rest = e.main ? mp : 60;
    const work = (e.sec ? e.sec : reps * 3.5) * (e.side ? 2 : 1), d = sets * (work + rest) + 45; // 45 s zum Umbauen
    if (out.length >= 3 && t + d > min * 60 + 90) continue;
    const x = { k: 'ex', key, kg: e.kg && S.lift[key] > 0 ? S.lift[key] : null };
    if (e.sec) x.s = e.sec * (e.side ? 2 : 1); else x.reps = reps;
    st.push({ x: sets, st: [x, { k: 'rest', s: rest, t: 'Pause' }] }); t += d; out.push(key);
  }
  const rir = de ? 4 : [3, 2, 2][j];
  return { st, sub: `${ms}×${mr}`, rir, est: r5(t / 60) };
}

/* ---------- Abgeleitete Werte ---------- */
const flat = st => st.flatMap(x => x.x ? Array.from({ length: x.x }, () => x.st).flat() : [x]);
const secs = st => flat(st).reduce((a, x) => a + (x.s || (x.reps ? x.reps * 3.5 * (EX[x.key].side ? 2 : 1) : 0)), 0);
function load(s, S) { // grob wie TSS: 100 = eine Stunde an der Schwelle
  const f = full(s, S);
  if (s.sp === 'kraft') return Math.round(s.min * .75);
  return Math.round(flat(f.st).reduce((a, x) => a + x.s * Math.pow(x.lo == null ? 1 : (x.lo + x.hi) / 2, 2), 0) / 36);
}
/* ---------- Abwechslung: benannte Abläufe, in der Einheit als v gespeichert ---------- */
const ein = (m = 10) => mk('wu', m, .50, .60, 'Einrollen'), aus = m => mk('cd', m, .45, .55, 'Ausrollen'), leicht = m => mk('off', m, .50, .58, 'Locker'), grund = m => mk('on', m, .62, .70, 'Grundlage');
const an = m => mk('wu', m, .65, .75, 'Ruhig anlaufen'), jog = (m, t) => mk('on', m, .72, .84, t || 'Locker', { hr: EASY_RUN.hr, z: 2 }), lauf = m => mk('cd', m, .60, .72, 'Auslaufen'), trab = m => mk('off', m, .55, .70, 'Traben'), flott = (m, t) => mk('on', m, 1.0, 1.1, t || 'Flott, nicht voll', { free: 1 });
const FM = 'FatMax-Bereich: hier verbrennst du pro Minute viel Fett und kannst noch in ganzen Sätzen reden. 70–75 % FTP ist ein Richtwert.';
const VAR = {
  fatmax: { n: 'FatMax 3×12', why: FM, st: () => [ein(), { x: 3, st: [mk('on', 12, .70, .75, 'FatMax'), leicht(3)] }], rest: aus },
  ruhig: { n: 'Lockere Grundlage', why: 'Ruhig Kilometer sammeln. Du sollst dich dabei gut unterhalten können.', st: m => [ein(), grund(m - 15)], rest: aus },
  fatmax_lang: { n: 'FatMax 3×15', why: FM, st: () => [ein(), { x: 3, st: [mk('on', 15, .70, .75, 'FatMax'), leicht(3)] }], rest: aus },
  kadenz: { n: 'Trittfrequenzspiel 5×3', why: 'Runder, schneller Tritt bei wenig Druck. Ruhig sitzen bleiben, nicht hüpfen.', st: m => [ein(), { x: 5, st: [mk('on', 3, .60, .70, 'Schnell und rund treten', { cad: [100, 110] }), mk('off', 5, .60, .68, 'Normaler Tritt')] }, grund(m - 55)], rest: aus },
  ss_pyramide: { n: 'Sweet-Spot-Pyramide 2-4-6-4-2', why: 'Knapp unter der Schwelle, rauf und wieder runter. Alle Stufen gleich stark fahren.', st: () => [ein(), ...[2, 4, 6, 4, 2].flatMap((x, i) => [mk('on', x, .88, .94, 'Sweet Spot'), ...(i < 4 ? [leicht(2)] : [])])], rest: aus },
  over_under: { n: 'Over-Unders 3×6', why: 'Wechsel knapp unter und über der Schwelle: Du lernst, Laktat beim Weiterfahren abzubauen.', st: () => [ein(), { x: 3, st: [...[1, 2, 3].flatMap(() => [mk('on', 1.5, .88, .92, 'Drunter'), mk('on', .5, 1.03, 1.07, 'Drüber')]), leicht(3)] }], rest: aus },
  antritte: { n: 'Grundlage mit 6 Antritten', why: 'Kurze Sprints wecken Kraft und Technik, ohne müde zu machen. Dazwischen wirklich ruhig.', st: m => [ein(), { x: 6, st: [mk('on', 1 / 6, 1.5, 2, 'Antritt'), mk('on', 8 + 5 / 6, .62, .70, 'Grundlage')] }, ...(m > 71 ? [grund(m - 69)] : [])], rest: aus },
  steig5: { n: 'Lauf mit 5 Steigerungen', why: 'Locker laufen, dann kurz flott für Technik und Schrittfrequenz.', st: m => [an(5), jog(m - 17.5), { x: 5, st: [flott(1 / 3, 'Flott und locker, kein Sprint'), trab(7 / 6)] }], rest: lauf },
  steig6: { n: 'Lauf mit 6 Steigerungen', why: 'Locker laufen, dann kurz flott für Technik und Schrittfrequenz.', st: m => [an(5), jog(m - 19), { x: 6, st: [flott(1 / 3, 'Flott und locker, kein Sprint'), trab(7 / 6)] }], rest: lauf },
  crescendo: { n: 'Crescendo-Lauf', why: 'Ruhig anfangen und steigern. Der letzte Abschnitt ist zügig, aber noch kontrolliert.', st: () => [jog(15), mk('on', 10, .86, .92, 'Mittel', { hr: [.89, .94], z: 3 }), mk('on', 5, .95, 1, 'Zügig', { hr: [.94, 1], z: 4 })], rest: lauf },
  lauf_pyramide: { n: 'Laufpyramide 30–75 s', why: 'Kurze flotte Stücke rauf und runter, dazwischen gleich lang traben.', st: m => [an(10), ...[30, 45, 60, 75, 60, 45, 30].flatMap(x => [flott(x / 60), trab(x / 60)]), jog(m - 26.5)], rest: lauf }
};
// Namen der Hevy-Routinen: Leg Day jede Woche, der Oberkörper-Tag wechselt im Vier-Wochen-Takt
const OBEN = ['Oberkörper', 'Schultern u. Brust', 'Oberkörper + Arme', 'Schultern u. Brust'];
const routine = s => s.kind === 'k_b' ? 'Leg Day' : OBEN[((Math.round(diff('2027-01-04', monday(s.d)) / 7) % 4) + 4) % 4];
function full(s, S) { // Einheit -> Schritte, Titel
  const k = KIND[s.kind];
  if (s.extra) return { st: [], title: s.name || k.n, sub: '' };
  if (s.v && VAR[s.v]) { const v = VAR[s.v], st = v.st(s.min), r = s.min * 60 - st.reduce((a, x) => a + (x.x || 1) * (x.x ? x.st.reduce((q, y) => q + y.s, 0) : x.s), 0); if (r >= 120) st.push(v.rest(r / 60)); return { st, sub: '', title: v.n, why: v.why }; }
  const b = k.sp === 'kraft' ? buildKraft(s.kind, s.min, s.ph || 0, s.i == null ? 0 : s.i, S) : build(s.kind, s.min, s.L || 0, S);
  const withSub = ['r_lang', 'r_test'].includes(s.kind) ? (b.sub ? `${k.n} (${b.sub})` : k.n) : `${k.n}${b.sub ? ' ' + b.sub : ''}`;
  return { ...b, title: s.sp === 'kraft' ? routine(s) : withSub };
}
const indoor = (date, S) => S.bike === 'drinnen' || (S.bike === 'auto' && [10, 11, 0, 1, 2].includes(pd(date).getMonth()));

/* ---------- Freie Zeitfenster aus dem Kalender ---------- */
// S.termine = {von, bis, d: {'2027-01-12': [['10:15','11:45'], ...]}}: nur belegte Zeiten, keine Titel
const hm = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; }, mh = n => `${p2(Math.floor(n / 60))}:${p2(n % 60)}`;
function fenster(S, d) { // null = Kalender unbekannt, sonst {t: Startzeit, min, voll}
  const K = S.termine; if (!K || d < K.von || d > K.bis) return null;
  const F = S.fenster || DEF.fenster, b = (K.d[d] || []).map(([a, z]) => [hm(a), hm(z)]).sort((x, y) => x[0] - y[0]);
  const q = b.filter(x => x[0] < hm(F.abend[1])), voll = q.length > 0 && Math.max(...q.map(x => x[1])) - q[0][0] >= 600 && q.reduce((s, x) => s + x[1] - x[0], 0) >= 480, // ab 10 Stunden unterwegs
    frei = (a, z) => !b.some(x => x[0] < z && x[1] > a);
  const end = hm(F.abend[1]), nach = q.length ? Math.max(...q.map(x => x[1])) + 45 : 0; // nach der Uni, mit 45 min Luft für den Heimweg
  if (q.length && end - nach >= 45) return { t: mh(nach), min: end - nach, voll };
  const a = hm(F.frueh[0]), z = Math.min(hm(F.frueh[1]), ...b.filter(x => x[0] > a).map(x => x[0] - 75)); // sonst morgens, 75 min Luft bis zum ersten Termin
  if (z - a >= 45 && frei(a, z)) return { t: F.frueh[0], min: z - a, voll };
  return { t: null, min: 0, voll };
}

/* Krafttraining liegt an Uni-Tagen direkt am Termin, weil es dann ins Uni-Gym geht: gleich danach, sonst davor */
function uniZeit(S, d, min) {
  const K = S.termine; if (!K || d < K.von || d > K.bis) return null;
  const b = (K.d[d] || []).filter(x => x[1] !== '24:00' && x[0] < '21:30').map(([a, z]) => [hm(a), hm(z)]).sort((x, y) => x[0] - y[0]); if (!b.length) return null;
  const n = Math.max(...b.map(x => x[1])) + 15; if (n + min <= 1305) return mh(n);
  const v = Math.floor((b[0][0] - 35 - min) / 15) * 15; return v >= 450 ? mh(v) : null; // 35 min zum Duschen und Hingehen
}

/* Neue Termine: festgelegte Einheiten, die jetzt mit einem Termin kollidieren, wieder freigeben (Versionen davor lagen dort ohne Kollision) */
const trifft = (T, s) => { const a = hm(s.t || '00:00'), z = a + s.min; return ((T && T.d || {})[s.d] || []).some(([x, y]) => hm(x) < z && hm(y) > a); };
function ausweichen(weeks, alt, S, today) { // S hat schon die neuen Termine; gibt geänderte Wochen zurück
  const out = {};
  for (const m in weeks) {
    if (m < monday(today)) continue; const w = JSON.parse(JSON.stringify(weeks[m])); let neu = false;
    w.s = w.s.filter(s => {
      if (s.d < today || s.st || s.weg || s.extra || !s.lock || !trifft(S.termine, s) || trifft(alt, s)) return true;
      neu = true; if (s.role) return false; // wird in der Woche neu verteilt
      const f = fenster(S, s.d); if (f && f.t) { s.t = f.t; s.ownT = 1; } return true;
    });
    if (neu) { w.key = ''; out[m] = w; }
  }
  return out;
}

/* ---------- Periodisierung ---------- */
const phaseOn = (S, d) => S.phases.find(p => p.from <= d && d <= p.to) || ((fenster(S, d) || {}).voll ? { mode: 'weniger', voll: 1, label: 'voller Tag' } : undefined);
function weekMeta(S, m) { // Wochentyp durch Abspielen vom Start an
  const start = S.start || m; const nx = diff(start, m) / 7;
  if (nx < 0) return { type: 'einstieg', ph: 0, i: 0, cyc: 0, vol: .7 };
  let b = 0, i = 0, re = false, r;
  for (let w = 0; w <= nx; w++) {
    const mo = add(start, w * 7), days = [...Array(7).keys()].map(k => phaseOn(S, add(mo, k)));
    const off = days.filter(p => p && p.mode !== 'weniger').length, red = days.filter(p => p && p.mode === 'weniger').length;
    const base = { ph: b % 3, cyc: Math.floor(b / 3), i };
    if (off >= 4) { r = { ...base, type: 'pause', vol: .6 }; re = true; }
    else if (re) { r = { ...base, type: 'wieder', vol: .7 }; re = false; }
    else if (i === 3 || (i >= 1 && red >= 4)) { r = { ...base, type: 'entlastung', vol: .62, i: 3, clean: !off && !red }; b++; i = 0; }
    else { r = { ...base, type: 'aufbau', vol: [.93, 1, 1.07][i] }; i++; }
  }
  return r;
}
const TYPE = { einstieg: 'Einstieg', aufbau: 'Aufbau', entlastung: 'Entlastung', pause: 'Pause', wieder: 'Wiedereinstieg' };

/* ---------- Anpassung an deine Rückmeldungen ---------- */
function review(week, S) {
  const s = week.s.filter(x => !x.extra && !x.weg && (x.sp !== 'kraft' || x.st)), known = s.filter(x => x.st);
  if (!known.length) return null;
  const L = x => load(x, S) || 1, plan = s.reduce((a, x) => a + L(x), 0);
  const ist = s.filter(x => x.st === 'done').reduce((a, x) => a + L(x) * clamp(x.act && x.act.min ? x.act.min / x.min : 1, .3, 1.2), 0)
    + week.s.filter(x => x.extra).reduce((a, x) => a + x.min * .6, 0);
  const fl = known.filter(x => x.st === 'done' && x.feel != null), feel = fl.length ? fl.reduce((a, x) => a + x.feel, 0) / fl.length : 0;
  return { c: ist / plan, feel, n: known.length };
}
function adapt(S, weeks, m, today) { // nur Wochen, die vor m liegen und ganz vorbei sind
  let f = 1, adj = 0, note = null;
  for (const w of Object.values(weeks).filter(w => w.m < m && add(w.m, 6) < today).sort((a, b) => a.m < b.m ? -1 : 1)) {
    const r = review(w, S), meta = weekMeta(S, w.m); if (!r || meta.type === 'pause') { note = null; continue; }
    const pc = Math.round(Math.min(r.c, 1.5) * 100);
    if (r.feel >= .5) { f *= .93; adj -= 1; note = `Letzte Woche war dir zu hart. Diese Woche ist etwas kürzer und die Intervalle sind eine Stufe leichter.`; }
    else if (r.c < .5) { f *= .92; adj -= 1; note = `Letzte Woche kamen ${pc} % des Plans zustande. Der Umfang sinkt leicht, die Intervalle gehen eine Stufe zurück.`; }
    else if (r.c < .8) { adj -= 1; note = `Letzte Woche kamen ${pc} % des Plans zustande. Umfang bleibt, Intervalle werden wiederholt statt gesteigert.`; }
    else if (r.feel <= -.5) { f *= 1.05; adj += 1; note = `Letzte Woche fiel dir leicht. Diese Woche gibt es etwas mehr Umfang und eine Stufe mehr.`; }
    else note = `Letzte Woche lief nach Plan (${pc} %). Weiter wie vorgesehen.`;
    f = clamp(f, .6, 1.35); adj = clamp(adj, -3, 3);
  }
  return { f, adj, note };
}

/* ---------- Welche Einheiten hat die Woche? ---------- */
const ROLE = { // w = Anteil am Ausdauerumfang, lo/hi = Minutengrenzen
  rad_lang: { sp: 'rad', w: 1.6, lo: 60, hi: 240, long: 1 }, rad_q: { sp: 'rad', w: 1.0, lo: 45, hi: 90 }, rad_q2: { sp: 'rad', w: .9, lo: 45, hi: 90 }, rad_e: { sp: 'rad', w: .7, lo: 30, hi: 75 },
  lauf_lang: { sp: 'lauf', w: .95, lo: 40, hi: 110, long: 1 }, lauf_q: { sp: 'lauf', w: .8, lo: 35, hi: 65 }, lauf_e: { sp: 'lauf', w: .65, lo: 25, hi: 55 }, lauf_e2: { sp: 'lauf', w: .6, lo: 25, hi: 55 },
  kraft1: { sp: 'kraft', lo: 30, hi: 90 }, kraft2: { sp: 'kraft', lo: 30, hi: 90 }, kraft3: { sp: 'kraft', lo: 30, hi: 90 }
};
const PRIO = { // wer zuerst entfällt, steht hinten
  allround: ['rad_lang', 'kraft1', 'lauf_q', 'rad_q', 'kraft2', 'lauf_lang', 'rad_e', 'lauf_e', 'kraft3', 'rad_q2', 'lauf_e2'],
  rad: ['rad_lang', 'rad_q', 'kraft1', 'lauf_lang', 'rad_q2', 'kraft2', 'rad_e', 'lauf_q', 'lauf_e', 'kraft3', 'lauf_e2'],
  lauf: ['lauf_lang', 'lauf_q', 'kraft1', 'rad_lang', 'lauf_e', 'kraft2', 'rad_q', 'lauf_e2', 'rad_e', 'kraft3', 'rad_q2']
};
function template(S, meta) {
  const R = { 0: [], 1: ['rad_lang'], 2: ['rad_lang', 'rad_q'], 3: ['rad_lang', 'rad_q', 'rad_e'], 4: ['rad_lang', 'rad_q', 'rad_q2', 'rad_e'] }[clamp(S.n.rad, 0, 4)];
  const L = { 0: [], 1: ['lauf_q'], 2: ['lauf_lang', 'lauf_q'], 3: ['lauf_lang', 'lauf_q', 'lauf_e'], 4: ['lauf_lang', 'lauf_q', 'lauf_e', 'lauf_e2'] }[clamp(S.n.lauf, 0, 4)];
  const K = ['kraft1', 'kraft2', 'kraft3'].slice(0, clamp(S.n.kraft, 0, 3));
  return PRIO[S.goal].filter(r => [...R, ...L, ...K].includes(r));
}
function kindFor(role, S, meta, adj) {
  const { type, ph, i, cyc } = meta, hard = type === 'aufbau', L = (i || 0) + cyc + adj, single = S.n[ROLE[role].sp] === 1;
  switch (role) {
    case 'rad_lang': return single && hard && i === 1 ? ['r_ss', L] : ['r_lang', hard ? i : 0];
    case 'rad_q': return hard ? [['r_ss', 'r_thr', 'r_vo2'][ph], L] : type === 'entlastung' && meta.clean && S.test ? ['r_test', 0] : ['r_locker', 0];
    case 'rad_q2': return hard ? ['r_tempo', L] : ['r_locker', 0];
    case 'rad_e': return ['r_locker', 0];
    case 'lauf_lang': return ['l_lang', 0];
    case 'lauf_q': return hard ? [[i ? 'l_huegel' : 'l_steig', 'l_tempo', 'l_vo2'][ph], ph === 0 ? i : L] : ['l_steig', 0];
    case 'lauf_e': case 'lauf_e2': return ['l_locker', 0];
    case 'kraft2': return ['k_b', 0];
    default: return ['k_a', 0];
  }
}
const isHard = s => KIND[s.kind].hard >= .6 && s.sp !== 'kraft';

/* ---------- Auf Tage verteilen (Branch & Bound) ---------- */
function place(roles, cap, fixed, first, ctx) {
  // ctx: {pref: {role: Tag}, pre: Einheiten am Vor-Sonntag, post: am Folge-Montag, wrap: Woche schließt an sich selbst an}
  ctx = ctx || {}; const pref = ctx.pref || {};
  const at = e => e < 0 ? (ctx.wrap ? day[e + 7] : e === -1 && ctx.pre || []) : e > 6 ? (ctx.wrap ? day[e - 7] : e === 7 && ctx.post || []) : day[e];
  // roles: [{role,sp,lo,want,hard,long}], cap: freie Minuten je Tag, fixed: schon liegende Einheiten je Tag
  const day = [...Array(7)].map((_, d) => fixed.filter(f => f.d === d)); const free = cap.slice();
  let best = null, bc = 1e5, nodes = 0; // darüber gilt: geht nicht (z. B. zweimal dieselbe Sportart am Tag)
  const order = roles.slice().sort((a, b) => (b.long || 0) - (a.long || 0) || b.hard - a.hard || b.want - a.want);
  const pair = (a, b, g) => { // g = Tagesabstand a→b (b später), 0 = gleicher Tag
    if (g === 0) {
      if (a.sp === b.sp) return 1e6;
      const k = a.sp === 'kraft' ? a : b.sp === 'kraft' ? b : null, o = k === a ? b : a;
      return k ? (o.long ? 14 : o.hard >= .6 ? 9 : 10) : a.hard + b.hard >= 1.2 ? 40 : 18;
    }
    if (g === 1) {
      let c = 0;
      if (a.hard >= .6 && b.hard >= .6 && a.sp !== 'kraft' && b.sp !== 'kraft') c += 16;
      if (a.sp === 'kraft' && b.sp === 'kraft') c += a.kind === b.kind ? 22 : 4; // Oberkörper und Beine dürfen aufeinander folgen
      if (a.kind === 'k_b' && b.sp !== 'kraft') c += b.hard >= .6 ? 12 : b.long ? 6 : 1; // müde Beine
      if (a.sp === b.sp && a.sp === 'lauf') c += 5;
      if (a.sp === b.sp && a.sp === 'rad') c += 2;
      if (a.long && b.hard >= .6) c += 3;
      if (a.hard >= .6 && b.long) c += 2;
      return c;
    }
    return g === 2 && a.kind === b.kind && a.sp === 'kraft' ? 6 : 0;
  };
  const go = (n, cost, pos) => {
    if (cost >= bc || nodes++ > 250000) return;
    if (n === order.length) {
      const rest = day.filter((x, d) => d >= first && !x.length).length, c = cost + (rest ? 0 : 9);
      if (c < bc) { bc = c; best = pos.slice(); } return;
    }
    const r = order[n];
    for (let d = first; d < 7; d++) {
      if (free[d] < r.lo) continue;
      let c = cost + Math.max(0, r.want - free[d]) * .2 + (r.long ? (d >= 5 ? 0 : 1.5) : 0) + d * .01 + (pref[r.role] != null && pref[r.role] !== d ? 4 : 0) + (r.sp === 'kraft' && ctx.uni && ctx.uni.some(x => x) && !ctx.uni[d] ? 5 : 0) + (ctx.voll && ctx.voll[d] ? r.hard >= .6 && r.sp !== 'kraft' ? 14 : r.long ? 10 : 1 : 0);
      for (let e = d - 2; e <= d + 2; e++) for (const o of at(e)) c += e <= d ? pair(o, r, d - e) : pair(r, o, e - d);
      if (c >= bc) continue;
      const use = Math.min(free[d], r.want); day[d].push(r); free[d] -= use; pos[n] = d;
      go(n + 1, c, pos); day[d].pop(); free[d] += use;
    }
  };
  go(0, 0, []);
  return best && order.map((r, n) => ({ r, d: best[n] }));
}

/* ---------- Eine Woche planen; Festes bleibt liegen ---------- */
const muCache = new Map();
function muster(S) { // typische Woche, damit die Tage von Woche zu Woche gleich bleiben
  const k = JSON.stringify([S.goal, S.hours, S.n, S.avail, S.kraftMin, S.gym]); if (muCache.has(k)) return muCache.get(k);
  const meta = { type: 'aufbau', ph: 0, i: 1, cyc: 0, vol: 1 }; let roles = template(S, meta), pos = null;
  const sp = roles.map(r => spec(r, S, meta, 0, 1, '2026-01-05'));
  while (sp.length && !(pos = place(sp, S.avail, [], 0, { wrap: 1 }))) sp.pop();
  const pref = {}, on = d => (pos || []).filter(x => x.d === d).map(x => x.r); for (const x of pos || []) pref[x.r.role] = x.d;
  const r = { pref, pre: on(6), post: on(0) }; muCache.set(k, r); return r;
}
function spec(r, S, meta, adj, f, m) {
  const all = template(S, meta).filter(r => ROLE[r].w), W = all.reduce((a, r) => a + ROLE[r].w, 0) || 1, V = S.hours * 60 * meta.vol * f;
  const R = ROLE[r], [kind, L] = kindFor(r, S, meta, adj); let hi = R.hi; if (r === 'rad_lang' && indoor(m, S)) hi = 120;
  const want = R.sp === 'kraft' ? (meta.type === 'aufbau' ? S.kraftMin : Math.max(30, S.kraftMin - 10)) : kind === 'r_test' ? (S.ftp ? 35 : 45) : clamp(r5(V * R.w / W), meta.type === 'aufbau' ? R.lo : Math.min(R.lo, 30), hi);
  return { role: r, sp: R.sp, kind, L: clamp(L, 0, LMAX(kind)), want, lo: kind === 'r_test' ? want : Math.min(want, kind[0] === 'k' ? 30 : KIND[kind].hard >= 1 ? 40 : 25), hard: KIND[kind].hard, long: R.long };
}
const kurz = s => { let h = 5381, g = 52711; for (let i = 0; i < s.length; i++) { h = (h * 33 ^ s.charCodeAt(i)) >>> 0; g = (g * 31 + s.charCodeAt(i)) >>> 0; } return h.toString(36) + g.toString(36); };
const weekKey = (S, m, meta, ad) => kurz(JSON.stringify([S.start, S.goal, S.hours, S.n, S.avail, S.times, S.kraftMin, S.bike, S.gym, S.test, S.phases.filter(p => p.from <= add(m, 6) && p.to >= m).map(p => [p.from, p.to, p.mode]), S.termine ? [...Array(7).keys()].map(k => fenster(S, add(m, k))) : 0, meta.type, meta.ph, meta.i, meta.cyc, +ad.f.toFixed(3), ad.adj]));
function planWeek(S, weeks, m, today) {
  S = (S.stufen || []).filter(x => x.ab <= m).reduce((o, { ab, ...r }) => ({ ...o, ...r }), S); // Umfang steigt in Stufen
  const meta = weekMeta(S, m), ad = adapt(S, weeks, m, today), old = weeks[m], key = weekKey(S, m, meta, ad);
  if (old && old.key === key) return old;
  const asOf = [old ? today : m, S.since || m].sort().pop(), first = clamp(diff(m, asOf), 0, 7);
  const keep = old ? old.s.filter(x => x.d < today || x.st || x.lock || x.weg || x.extra) : [], mu = muster(S);
  const notes = ad.note && m === monday(today) ? [ad.note] : [], out = keep.slice();
  const head = { m, key, type: meta.type, ph: meta.ph, i: meta.i, s: out, notes };
  if (first > 6) return head;
  const fe = [...Array(7).keys()].map(k => fenster(S, add(m, k))), voll = fe.map(f => !!(f && f.voll));
  const cap = S.avail.map((a, k) => { const p = phaseOn(S, add(m, k)); if (fe[k]) a = Math.min(a, fe[k].min); return !p ? a : p.mode === 'weniger' ? Math.min(60, p.voll ? a : r5(a * .7)) : 0; });
  for (const x of keep) if (!x.weg && x.st !== 'miss') { const k = diff(m, x.d); cap[k] = Math.max(0, cap[k] - x.min); }
  let roles = template(S, meta).filter(r => !keep.some(x => x.role === r));
  const daysLeft = cap.filter((c, d) => d >= first && c >= 25).length;
  if (meta.type === 'einstieg') roles = roles.filter(r => !/_q/.test(r));
  if (first > 0) roles = roles.slice(0, Math.max(0, daysLeft - (daysLeft > 3 ? 1 : 0))); // angebrochene Woche: nicht alles reinquetschen
  const nv = voll.filter((v, d) => v && d >= first).length;
  if (nv) roles = roles.slice(0, cap.filter((c, d) => d >= first && c >= 25 && !voll[d]).length + Math.floor(nv / 2)); // volle Tage: höchstens an jedem zweiten
  const redDays = [...Array(7).keys()].filter(k => phaseOn(S, add(m, k)) && !voll[k]).length;
  if (cap.some((c, k) => S.avail[k] && (phaseOn(S, add(m, k)) || {}).mode && phaseOn(S, add(m, k)).mode !== 'weniger')) roles = roles.slice(0, daysLeft); // vor und nach Pausen nichts stapeln
  if (redDays) roles = roles.slice(0, Math.max(1, Math.round(template(S, meta).length * (1 - redDays * .05)) - keep.filter(x => !x.extra).length));
  const fx = keep.filter(x => !x.weg && x.st !== 'miss').map(x => ({ d: diff(m, x.d), sp: x.sp, kind: x.kind, hard: KIND[x.kind].hard, long: /lang/.test(x.role || ''), min: x.min }));
  let pos = null, drop = [];
  while (roles.length && !(pos = place(roles.map(r => spec(r, S, meta, ad.adj, ad.f, m)), cap, fx, first, { pref: mu.pref, pre: meta.type === 'einstieg' ? [] : mu.pre, post: mu.post, voll, uni: [...Array(7).keys()].map(k => !!uniZeit(S, add(m, k), 45)) }))) drop.push(roles.pop());
  if (drop.length && first === 0 && !redDays) notes.push(`Passt nicht in deine freien Zeiten: ${drop.map(r => ({ rad: 'eine Radeinheit', lauf: 'ein Lauf', kraft: 'einmal Kraft' })[ROLE[r].sp]).join(', ')}.`);
  const left = cap.slice();
  for (const x of pos || []) { x.min = Math.min(x.r.want, left[x.d]); left[x.d] -= x.min; } // gleiche Reihenfolge wie beim Verteilen
  for (const { r, d, min } of (pos || []).sort((a, b) => a.d - b.d || (a.r.sp === 'kraft') - (b.r.sp === 'kraft'))) {
    const date = add(m, d), ph = phaseOn(S, date); let kind = r.kind, L = r.L;
    if (ph && KIND[kind].hard >= 1) { kind = r.sp === 'rad' ? 'r_locker' : 'l_locker'; L = 0; }
    const s = { id: `${m}-${r.role}`, role: r.role, sp: r.sp, kind, L, d: date, t: fe[d] && fe[d].t || S.times[d], min: r5(min) };
    if (r.sp === 'kraft') { s.ph = meta.ph; s.i = meta.type === 'aufbau' ? meta.i : 3; s.min = clamp(buildKraft(kind, s.min, s.ph, s.i, S).est, 20, Math.max(20, s.min)); }
    out.push(s);
  }
  stack(out, S);
  return head;
}
/* Zwei Einheiten am selben Tag hintereinander legen */
function stack(list, S) {
  const by = {}; for (const s of list) if (!s.weg && !s.extra) (by[s.d] = by[s.d] || []).push(s);
  for (const d in by) { let t = null; for (const s of by[d]) { if (s.st || s.ownT) { continue; } const u = s.sp === 'kraft' && uniZeit(S, d, s.min); if (u) { s.t = u; continue; } const fw = fenster(S, d), b = fw && fw.t || S.times[dow(d)] || '18:00'; s.t = t == null ? b : t; const [h, mi] = s.t.split(':').map(Number), e = h * 60 + mi + s.min + 15; t = `${p2(Math.min(23, Math.floor(e / 60)))}:${p2(r5(e % 60) % 60)}`; } }
  list.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : (a.t || '') < (b.t || '') ? -1 : 1);
}

function plan(S, stored, today, horizon) { // aktuelle Woche + Vorlauf
  const weeks = { ...stored }, m0 = monday(today), out = {};
  for (let i = 0; i < (horizon || 4); i++) { const m = add(m0, i * 7); out[m] = weeks[m] = planWeek(S, weeks, m, today); }
  return out;
}

/* ---------- Ausgefallen: lohnt sich Nachholen? ---------- */
function replace(S, week, s, today) {
  const key = KIND[s.kind].hard >= .6 || /lang/.test(s.role || '') || s.sp === 'kraft'; if (!key) return null;
  const first = Math.max(diff(week.m, today), diff(week.m, s.d) + 1); if (first > 6) return null;
  const others = week.s.filter(x => x !== s && x.id !== s.id && !x.weg && x.st !== 'miss'), cap = S.avail.map((a, k) => { const d = add(week.m, k), f = fenster(S, d); return phaseOn(S, d) ? 0 : f ? Math.min(a, f.min) : a; });
  for (const x of others) { const k = diff(week.m, x.d); cap[k] = Math.max(0, cap[k] - x.min); }
  let best = null;
  for (let d = first; d < 7; d++) {
    const room = cap[d]; if (room < Math.min(s.min, 40)) continue;
    const at = k => others.filter(x => diff(week.m, x.d) === k); let c = at(d).length * 6 + Math.max(0, s.min - room) * .2;
    if (at(d).some(x => x.sp === s.sp)) continue;
    if (s.sp === 'kraft' ? [...at(d - 1), ...at(d + 1)].some(x => x.kind === s.kind) : isHard(s) && [...at(d - 1), ...at(d), ...at(d + 1)].some(isHard)) continue;
    if (!best || c < best.c) best = { c, d: add(week.m, d), min: Math.min(s.min, r5(room)) };
  }
  if (best || !isHard(s)) return best; // sonst: in eine spätere ruhige Einheit derselben Sportart einbauen
  const dd = x => diff(week.m, x.d), into = others.find(x => !x.st && !x.extra && x.sp === s.sp && dd(x) >= first && !isHard(x) && x.min >= (s.sp === 'rad' ? 60 : 50) && !others.some(y => isHard(y) && Math.abs(dd(y) - dd(x)) <= 1));
  return into ? { into: into.id, d: into.d } : null;
}

/* ---------- Garmin-Aktivitäten zuordnen ---------- */
const sportOf = t => /cycl|biking|bike|virtual_ride|bmx/.test(t) ? 'rad' : /run/.test(t) ? 'lauf' : /strength/.test(t) ? 'kraft' : null;
function match(weeks, acts) { // verändert Kopien, gibt geänderte Wochen zurück
  const ch = {}, get = m => ch[m] || (weeks[m] && (ch[m] = JSON.parse(JSON.stringify(weeks[m]))));
  for (const a of acts.slice().sort((x, y) => x.d < y.d ? -1 : 1)) {
    const sp = sportOf(a.type), m = monday(a.d); if (!sp || !weeks[m] || a.min < 8) continue;
    const src = ch[m] || weeks[m]; if (src.s.some(x => x.act && x.act.id === a.id)) continue;
    const open = src.s.filter(x => x.sp === sp && !x.weg && !x.extra && !x.act && (x.st !== 'miss' || x.d === a.d));
    const hit = open.find(x => x.d === a.d) || open.filter(x => x.st !== 'done' && a.min >= x.min * .6).sort((x, y) => Math.abs(diff(x.d, a.d)) - Math.abs(diff(y.d, a.d)) || Math.abs(x.min - a.min) - Math.abs(y.min - a.min))[0];
    const w = get(m), act = { id: a.id, min: a.min, km: a.km || null, hr: a.hr || null, w: a.w || null };
    if (hit) { const x = w.s.find(y => y.id === hit.id); x.st = 'done'; x.act = act; if (x.d !== a.d) { x.was = x.d; x.d = a.d; } }
    else w.s.push({ id: `g${a.id}`, extra: 1, sp, kind: { rad: 'r_lang', lauf: 'l_locker', kraft: 'k_a' }[sp], name: a.name || null, d: a.d, t: a.t || '', min: a.min, st: 'done', act });
  }
  for (const m in ch) { if (JSON.stringify(ch[m]) === JSON.stringify(weeks[m])) delete ch[m]; else ch[m].s.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0); }
  return ch;
}

const api = { pd, fd, add, dow, monday, diff, kw, r5, clamp, p2, DEF, withDef, firstMonday, BLOCK, KIND, KINDS_OF, TYPE, EX, SPLIT, VAR, routine, LMAX, build, buildKraft, full, flat, secs, load, indoor, phaseOn, weekMeta, review, adapt, planWeek, muster, fenster, uniZeit, ausweichen, plan, stack, replace, match, sportOf, isHard, fmtMin };
g.TP = Object.assign(g.TP || {}, api);
if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
