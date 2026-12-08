import type { Pruefbericht } from './pruefung';

const ART_TEXT: Record<string, string> = {
  erfuellt: 'erfüllt',
  'nicht-erfuellt': 'nicht erfüllt',
  fehlt: 'nicht im Modell',
  'nicht-anwendbar': 'nicht anwendbar',
  verboten: 'unzulässig',
};

/** Mängelliste: eine Zeile je Mangel, dazu eine Zeile je fehlender Anforderung. Semikolon und BOM für Excel (de-CH). */
export function alsCsv(b: Pruefbericht): string {
  const zeilen: string[][] = [['Anforderung', 'Ergebnis', 'Klasse', 'Name', 'GlobalId', 'Mangel']];
  for (const a of b.anforderungen) {
    if (a.art === 'fehlt' || a.art === 'verboten') {
      zeilen.push([a.name, ART_TEXT[a.art], '', '', '', a.art === 'fehlt' ? 'Kein passendes Element im Modell' : 'Element darf nicht vorkommen']);
    }
    for (const e of a.elemente) {
      if (e.erfuellt) continue;
      for (const m of e.maengel.length ? e.maengel : [{ anforderung: '', grund: 'nicht erfüllt' }]) {
        zeilen.push([a.name, ART_TEXT[a.art], e.typ, e.name, e.globalId, m.grund]);
      }
    }
  }
  const zelle = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return '﻿' + zeilen.map((z) => z.map(zelle).join(';')).join('\r\n');
}

export function alsJson(b: Pruefbericht): string {
  return JSON.stringify(b, null, 2);
}

export function herunterladen(name: string, inhalt: string, typ: string) {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
