// Für Claude: node aendern.js '{"was":"verschieben","d":"2027-01-11","sp":"rad","auf":"2027-01-13","t":"18:00"}'  (auch: dauer, tauschen, loeschen, neu, einstellung); danach committen
process.env.TZ = 'Europe/Berlin'; const T = require('./engine.js'), fs = require('fs');
function aendern(st, b) {
  const W = st.wochen, hol = d => { const w = W[T.monday(d)]; if (!w) throw Error('So weit reicht der Plan noch nicht'); return w; }, fest = (s, t) => { s.lock = s.neu = 1; delete s.duldet; if (t) { s.t = t; s.ownT = 1; } };
  if (b.was === 'einstellung') { Object.assign(st.einstellung, b.patch); return st; } const z = hol(b.d);
  if (b.was === 'neu') { const k = T.KIND[b.kind]; if (!k) throw Error('Unbekannte Einheit'); const e = { id: `${z.m}-c${z.s.length}${b.d.slice(8)}`, sp: k.sp, kind: b.kind, L: k.sp === 'kraft' || z.i > 2 ? 0 : z.i, d: b.d, t: b.t || '07:00', min: b.min || 60 }; if (k.sp === 'kraft') { e.ph = z.ph; e.i = z.i; } if (b.test) e.test = 1; fest(e, b.t); z.s.push(e); return st; }
  const l = z.s.filter(x => !x.weg && !x.st && x.d === b.d && (!b.sp || x.sp === b.sp)), s = l[0]; if (l.length !== 1) throw Error(l.length ? 'Mehrere Einheiten an dem Tag, bitte Sportart angeben' : 'An dem Tag liegt keine offene Einheit');
  if (b.was === 'loeschen') s.weg = 1; else if (b.was === 'dauer') { s.min = b.min; fest(s); } else if (b.was === 'tauschen') { if (!T.KIND[b.kind] || T.KIND[b.kind].sp !== s.sp) throw Error('Andere Sportart: löschen und neu anlegen'); s.kind = b.kind; fest(s); }
  else if (b.was === 'verschieben') { const auf = b.auf || s.d, n = hol(auf); if (n === z) { s.d = auf; fest(s, b.t); } else { const e = { ...s, d: auf, id: `${n.m}-c${n.s.length}${auf.slice(8)}` }; delete e.role; fest(e, b.t || s.t); s.weg = 1; n.s.push(e); } } else throw Error('Unbekannt');
  return st;
}
module.exports = aendern; if (require.main === module) { const st = aendern(JSON.parse(fs.readFileSync('plan.json')), JSON.parse(process.argv[2])); fs.writeFileSync('plan.json', JSON.stringify(st, null, 1) + '\n'); }
