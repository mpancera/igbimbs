// Rundlauf-Test für das Brandschutz-Fachmodell (Node):
//   npm run test:fachmodell -- <modell.ifc> [ausgabe.ifc]
// Liest das Modell, legt zwei Abschnitte an, schreibt, liest erneut, ändert und schreibt nochmals.
import { readFileSync, writeFileSync } from 'node:fs';
import { lies, schreibe, merkmalSchluessel, type Abschnitt } from '../src/fachmodell/modell';
import { neueGlobalId } from '../src/fachmodell/step';

const [quelle, ziel = '/tmp/fachmodell-test.ifc'] = process.argv.slice(2);
const buf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const fehler = (m: string) => {
  console.error('FEHLER:', m);
  process.exitCode = 1;
};

const original = buf(readFileSync(quelle));
const t0 = performance.now();
const { datei, info } = lies(original);
console.log(`gelesen in ${Math.round(performance.now() - t0)} ms: ${info.schema}, ${info.geschosse.length} Geschosse, ${info.raeume.length} Räume, ${info.abschnitte.length} Abschnitte`);
for (const r of info.raeume.slice(0, 5)) console.log('  Raum', r.id, r.name, r.langname, '→ Geschoss', r.geschossId);

const halb = Math.ceil(info.raeume.length / 2);
const neu: Abschnitt[] = [
  {
    schluessel: 'a', globalId: neueGlobalId(), name: 'F01', langname: 'Wohnen Süd', beschreibung: '', art: 'brandabschnitt',
    merkmale: { [merkmalSchluessel('CHIBB_SpatialZoneCommon', 'FireRatingReq')]: 'EI30', [merkmalSchluessel('CHIBB_SpatialZoneCommon', 'FireRatingLoadBearing')]: 'R60' },
    raeume: info.raeume.slice(0, halb).map((r) => r.id), farbe: 0,
  },
  {
    schluessel: 'b', globalId: neueGlobalId(), name: 'FT1', langname: "Treppenhaus 'Nord'", beschreibung: '', art: 'fluchtweg-vertikal',
    merkmale: { [merkmalSchluessel('CHIBB_FireCompartmentRequirements', 'FireRatingWalls')]: 'EI60' },
    raeume: info.raeume.slice(halb).map((r) => r.id), farbe: 1,
  },
];
const b1 = Buffer.from(await schreibe(original, datei, info, neu).arrayBuffer());
writeFileSync(ziel, b1);

const zwei = lies(buf(b1));
console.log('nach Export:', zwei.info.abschnitte.map((z) => `${z.name} [${z.art}] ${z.raeume.length} Räume ${JSON.stringify(z.merkmale)}`));
if (zwei.info.abschnitte.length !== 2) fehler('zwei Abschnitte erwartet');
if (zwei.info.abschnitte.find((z) => z.name === 'FT1')?.langname !== "Treppenhaus 'Nord'") fehler('Langname mit Apostroph');
if (zwei.info.abschnitte.find((z) => z.name === 'F01')?.langname !== 'Wohnen Süd') fehler('Umlaut im Langnamen');
if (zwei.info.abschnitte.find((z) => z.name === 'FT1')?.art !== 'fluchtweg-vertikal') fehler('Art aus EscapeRouteType');

// Zweiter Durchgang: F01 ändern, FT1 löschen, F02 neu.
const [f01] = zwei.info.abschnitte.filter((z) => z.name === 'F01');
f01.merkmale[merkmalSchluessel('CHIBB_SpatialZoneCommon', 'FireRatingReq')] = 'EI60';
f01.raeume = f01.raeume.slice(0, 1);
const f02: Abschnitt = { ...neu[0], schluessel: 'c', globalId: neueGlobalId(), name: 'F02', langname: '', raeume: [info.raeume.at(-1)!.id] };
const b2 = Buffer.from(await schreibe(buf(b1), zwei.datei, zwei.info, [f01, f02]).arrayBuffer());
writeFileSync(ziel.replace(/\.ifc$/, '-2.ifc'), b2);
const drei = lies(buf(b2));
console.log('nach 2. Export:', drei.info.abschnitte.map((z) => `${z.name} ${z.raeume.length} Räume ${JSON.stringify(z.merkmale)}`));
if (drei.info.abschnitte.map((z) => z.name).sort().join() !== 'F01,F02') fehler('F01 und F02 erwartet');
if (drei.info.abschnitte.find((z) => z.name === 'F01')?.merkmale['CHIBB_SpatialZoneCommon.FireRatingReq'] !== 'EI60') fehler('geänderter Wert');
if (drei.info.abschnitte.find((z) => z.name === 'F01')?.raeume.length !== 1) fehler('ein Raum in F01');
// Keine verwaisten Verweise auf entfernte Zeilen.
const text = b2.toString('latin1');
const definiert = new Set([...text.matchAll(/^#(\d+)\s*=/gm)].map((m) => m[1]));
const fehlend = new Set([...text.matchAll(/#(\d+)(?!\d|\s*=)/g)].map((m) => m[1]).filter((x) => !definiert.has(x)));
if (fehlend.size) fehler(`Verweise ohne Ziel: ${[...fehlend].slice(0, 10).join(', ')}`);
// Original ausserhalb der Ersetzungen unverändert: Anfang identisch.
if (Buffer.compare(b2.subarray(0, 1000), Buffer.from(original).subarray(0, 1000)) !== 0) fehler('Kopf verändert');
console.log(process.exitCode ? 'mit Fehlern' : 'OK', `${b1.length - original.byteLength} / ${b2.length - original.byteLength} Bytes mehr`);
