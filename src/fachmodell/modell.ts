// Modell lesen (Räume, Geschosse, vorhandene Brandabschnitte) und das
// Fachmodell Brandschutz wieder in die IFC-Datei schreiben.
//
// Abbildung im IFC (Folie 8 der Präsentation, SwissDD-Template brandschutz):
//   IfcSpatialZone  Name = F01, LongName, PredefinedType = FIRESAFETY
//   IfcRelReferencedInSpatialStructure  Zone → Räume (Zone ist RelatingStructure)
//   IfcRelReferencedInSpatialStructure  Geschoss → Zonen (Zone erscheint unter dem Geschoss)
//   IfcRelDefinesByProperties  CHIBB_SpatialZoneCommon, CHIBB_FireCompartmentRequirements, …

import {
  indexiere,
  argumente,
  dekodiere,
  alsText,
  referenzen,
  neueGlobalId,
  optText,
  textSchreiben,
  type StepDatei,
  type Wert,
} from './step';
import { ARTEN, EIGENE_PSETS, FLUCHTWEG, MERKMALE, type Abschnittsart } from './merkmale';

export interface Geschoss {
  id: number;
  globalId: string;
  name: string;
  hoehe?: number;
}

export interface Raum {
  id: number;
  globalId: string;
  name: string;
  langname: string;
  geschossId?: number;
}

export interface Abschnitt {
  /** Lokaler Schlüssel für die Oberfläche. */
  schluessel: string;
  /** STEP-Nummer, wenn der Abschnitt schon in der Datei steht. */
  stepId?: number;
  globalId: string;
  name: string;
  langname: string;
  beschreibung: string;
  art: Abschnittsart;
  /** Schlüssel `Pset.Merkmal` → Wert. Leere Werte werden nicht geschrieben. */
  merkmale: Record<string, string>;
  /** STEP-Nummern der zugeordneten Räume. */
  raeume: number[];
  farbe: number;
}

export interface ModellInfo {
  schema: string;
  geschosse: Geschoss[];
  raeume: Raum[];
  abschnitte: Abschnitt[];
  /** Andere IfcSpatialZone (nicht FIRESAFETY), nur zur Info. */
  andereZonen: number;
  gebaeudeId?: number;
  besitzId?: number;
}

const TYPEN = new Set([
  'IFCSPACE',
  'IFCBUILDINGSTOREY',
  'IFCBUILDING',
  'IFCRELAGGREGATES',
  'IFCSPATIALZONE',
  'IFCRELREFERENCEDINSPATIALSTRUCTURE',
  'IFCRELDEFINESBYPROPERTIES',
  'IFCPROPERTYSET',
  'IFCOWNERHISTORY',
]);

export const merkmalSchluessel = (pset: string, name: string) => `${pset}.${name}`;

export function schemaUnterstuetzt(schema: string): boolean {
  return schema.startsWith('IFC4');
}

/** Datei lesen. Gibt die indexierte Datei (für den späteren Export) und die Modellinfo zurück. */
export function lies(puffer: ArrayBuffer): { datei: StepDatei; info: ModellInfo } {
  const text = dekodiere(puffer);
  const datei = indexiere(text, TYPEN);
  const ids = (typ: string) => datei.nachTyp.get(typ) ?? [];
  const txt = (w: Wert | undefined) => alsText(w) ?? '';

  const geschosse: Geschoss[] = ids('IFCBUILDINGSTOREY').map((id) => {
    const a = argumente(datei, id);
    return { id, globalId: txt(a[0]), name: txt(a[2]) || txt(a[7]) || `Geschoss #${id}`, hoehe: typeof a[9] === 'number' ? a[9] : undefined };
  });
  geschosse.sort((x, y) => (x.hoehe ?? 0) - (y.hoehe ?? 0));

  // Wer gehört zu wem (IfcRelAggregates: Teil → Ganzes).
  const eltern = new Map<number, number>();
  for (const id of ids('IFCRELAGGREGATES')) {
    const a = argumente(datei, id);
    const ganzes = referenzen(a[4] ?? null)[0];
    if (ganzes === undefined) continue;
    for (const teil of referenzen(a[5] ?? null)) eltern.set(teil, ganzes);
  }
  const geschossIds = new Set(geschosse.map((g) => g.id));
  const geschossVon = (id: number) => {
    let x: number | undefined = id;
    for (let tiefe = 0; x !== undefined && tiefe < 10; tiefe++) {
      x = eltern.get(x);
      if (x !== undefined && geschossIds.has(x)) return x;
    }
    return undefined;
  };

  const raeume: Raum[] = ids('IFCSPACE').map((id) => {
    const a = argumente(datei, id);
    return { id, globalId: txt(a[0]), name: txt(a[2]), langname: txt(a[7]), geschossId: geschossVon(id) };
  });
  raeume.sort((x, y) => x.name.localeCompare(y.name, 'de-CH', { numeric: true }));

  // Vorhandene Brandabschnitte (FIRESAFETY) mit Räumen und Merkmalen.
  const abschnitte: Abschnitt[] = [];
  let andereZonen = 0;
  for (const id of ids('IFCSPATIALZONE')) {
    const a = argumente(datei, id);
    const typ = alsText(a[8]);
    if (typ !== 'FIRESAFETY') {
      andereZonen++;
      continue;
    }
    abschnitte.push({
      schluessel: crypto.randomUUID(),
      stepId: id,
      globalId: txt(a[0]) || neueGlobalId(),
      name: txt(a[2]),
      langname: txt(a[7]),
      beschreibung: txt(a[3]),
      art: 'brandabschnitt',
      merkmale: {},
      raeume: [],
      farbe: abschnitte.length,
    });
  }
  const zoneNachId = new Map(abschnitte.map((z) => [z.stepId!, z]));
  if (zoneNachId.size) {
    const raumIds = new Set(raeume.map((r) => r.id));
    for (const id of ids('IFCRELREFERENCEDINSPATIALSTRUCTURE')) {
      const a = argumente(datei, id);
      const zone = zoneNachId.get(referenzen(a[5] ?? null)[0] ?? -1);
      if (zone) zone.raeume.push(...referenzen(a[4] ?? null).filter((r) => raumIds.has(r)));
    }
    const psetZu = new Map<number, Abschnitt[]>();
    for (const id of ids('IFCRELDEFINESBYPROPERTIES')) {
      const a = argumente(datei, id);
      const zonen = referenzen(a[4] ?? null).map((r) => zoneNachId.get(r)).filter((z): z is Abschnitt => !!z);
      if (!zonen.length) continue;
      for (const p of referenzen(a[5] ?? null)) psetZu.set(p, [...(psetZu.get(p) ?? []), ...zonen]);
    }
    // Einzelwerte der betroffenen Merkmalgruppen gezielt nachlesen.
    const psetArgs = new Map<number, Wert[]>();
    const wertIds = new Set<number>();
    for (const p of psetZu.keys()) {
      const a = argumente(datei, p);
      if (!EIGENE_PSETS.has(txt(a[2]))) continue;
      psetArgs.set(p, a);
      for (const w of referenzen(a[4] ?? null)) wertIds.add(w);
    }
    const werte = indexiere(text, new Set(['IFCPROPERTYSINGLEVALUE']));
    for (const [p, a] of psetArgs) {
      const psetName = txt(a[2]);
      for (const w of referenzen(a[4] ?? null)) {
        const wa = argumente(werte, w);
        const name = txt(wa[0]);
        const wert = alsText(wa[2]);
        if (!name || wert === undefined) continue;
        for (const zone of psetZu.get(p) ?? []) {
          if (psetName === FLUCHTWEG.pset && name === FLUCHTWEG.name) {
            if (wert === 'HORIZONTAL') zone.art = 'fluchtweg-horizontal';
            else if (wert === 'VERTICAL') zone.art = 'fluchtweg-vertikal';
          } else zone.merkmale[merkmalSchluessel(psetName, name)] = wert;
        }
      }
    }
  }

  return {
    datei,
    info: {
      schema: datei.schema,
      geschosse,
      raeume,
      abschnitte,
      andereZonen,
      gebaeudeId: ids('IFCBUILDING')[0],
      besitzId: ids('IFCOWNERHISTORY')[0],
    },
  };
}

interface Ersatz {
  start: number;
  ende: number;
  neu: string;
}

/**
 * Das Fachmodell in die Datei schreiben. Die Originaldatei bleibt unverändert,
 * ausser den Zeilen der vom Werkzeug verwalteten Brandabschnitte, die ersetzt werden.
 */
export function schreibe(puffer: ArrayBuffer, datei: StepDatei, info: ModellInfo, abschnitte: Abschnitt[]): Blob {
  if (!schemaUnterstuetzt(datei.schema)) {
    throw new Error(`${datei.schema} kennt keine IfcSpatialZone. Brandabschnitte lassen sich erst ab IFC 4 speichern.`);
  }
  const ersatz: Ersatz[] = [];
  const weg = (id: number) => {
    const e = datei.eintraege.get(id);
    if (e) ersatz.push({ start: e.start, ende: e.ende, neu: '' });
  };

  // 1. Alles entfernen, was zu bisherigen Brandabschnitten gehört.
  const alteZonen = new Set(info.abschnitte.map((z) => z.stepId!).filter((x) => x !== undefined));
  const bleiben = new Map(abschnitte.filter((z) => z.stepId !== undefined).map((z) => [z.stepId!, z]));
  if (alteZonen.size) {
    const ids = (typ: string) => datei.nachTyp.get(typ) ?? [];
    for (const id of ids('IFCRELREFERENCEDINSPATIALSTRUCTURE')) {
      const a = argumente(datei, id);
      const bezug = referenzen(a[5] ?? null)[0];
      const teile = referenzen(a[4] ?? null);
      if (bezug !== undefined && alteZonen.has(bezug)) weg(id);
      else if (teile.some((t) => alteZonen.has(t))) {
        const rest = teile.filter((t) => !alteZonen.has(t));
        if (!rest.length) weg(id);
        else {
          const e = datei.eintraege.get(id)!;
          ersatz.push({
            start: e.start,
            ende: e.ende,
            neu: `#${id}=IFCRELREFERENCEDINSPATIALSTRUCTURE(${roh(datei, a[0])},${roh(datei, a[1])},${roh(datei, a[2])},${roh(datei, a[3])},(${rest.map((r) => `#${r}`).join(',')}),#${bezug});`,
          });
        }
      }
    }
    const psetWeg = new Set<number>();
    for (const id of ids('IFCRELDEFINESBYPROPERTIES')) {
      const a = argumente(datei, id);
      const objekte = referenzen(a[4] ?? null);
      if (!objekte.length || !objekte.every((o) => alteZonen.has(o))) continue;
      const psets = referenzen(a[5] ?? null);
      const eigene = psets.filter((p) => EIGENE_PSETS.has(alsText(argumente(datei, p)[2]) ?? ''));
      if (eigene.length !== psets.length) continue;
      weg(id);
      for (const p of eigene) psetWeg.add(p);
    }
    const wertWeg = new Set<number>();
    for (const p of psetWeg) {
      weg(p);
      for (const w of referenzen(argumente(datei, p)[4] ?? null)) wertWeg.add(w);
    }
    if (wertWeg.size) {
      const werte = indexiere(datei.text, new Set(['IFCPROPERTYSINGLEVALUE']));
      for (const w of wertWeg) {
        const e = werte.eintraege.get(w);
        if (e) ersatz.push({ start: e.start, ende: e.ende, neu: '' });
      }
    }
    for (const id of alteZonen) {
      const z = bleiben.get(id);
      const e = datei.eintraege.get(id)!;
      ersatz.push({ start: e.start, ende: e.ende, neu: z ? zoneZeile(id, z, info) : '' });
    }
  }

  // 2. Neue Zeilen anhängen.
  let naechste = datei.maxId + 1;
  const neu = () => naechste++;
  const zeilen: string[] = [];
  const besitz = info.besitzId ? `#${info.besitzId}` : '$';
  const zonenProGeschoss = new Map<number, number[]>();
  const geschossVon = new Map(info.raeume.map((r) => [r.id, r.geschossId]));

  for (const z of abschnitte) {
    let zoneId = z.stepId;
    if (zoneId === undefined) {
      zoneId = neu();
      zeilen.push(zoneZeile(zoneId, z, info));
    }
    const raeume = [...new Set(z.raeume)];
    if (raeume.length) {
      zeilen.push(`#${neu()}=IFCRELREFERENCEDINSPATIALSTRUCTURE('${neueGlobalId()}',${besitz},$,$,(${raeume.map((r) => `#${r}`).join(',')}),#${zoneId});`);
    }
    const geschosse = new Set(raeume.map((r) => geschossVon.get(r)).filter((g): g is number => g !== undefined));
    if (!geschosse.size && info.gebaeudeId !== undefined) geschosse.add(info.gebaeudeId);
    for (const g of geschosse) zonenProGeschoss.set(g, [...(zonenProGeschoss.get(g) ?? []), zoneId]);

    // Merkmale nach Gruppe.
    const gruppen = new Map<string, string[]>();
    const setze = (pset: string, name: string, wert: string) => {
      const id = neu();
      zeilen.push(`#${id}=IFCPROPERTYSINGLEVALUE(${textSchreiben(name)},$,IFCLABEL(${textSchreiben(wert)}),$);`);
      gruppen.set(pset, [...(gruppen.get(pset) ?? []), `#${id}`]);
    };
    for (const m of MERKMALE) {
      const w = z.merkmale[merkmalSchluessel(m.pset, m.name)]?.trim();
      if (w) setze(m.pset, m.name, w);
    }
    const fluchtweg = ARTEN[z.art].fluchtweg;
    if (fluchtweg) setze(FLUCHTWEG.pset, FLUCHTWEG.name, fluchtweg);
    for (const [pset, werte] of gruppen) {
      const psetId = neu();
      zeilen.push(`#${psetId}=IFCPROPERTYSET('${neueGlobalId()}',${besitz},${textSchreiben(pset)},$,(${werte.join(',')}));`);
      zeilen.push(`#${neu()}=IFCRELDEFINESBYPROPERTIES('${neueGlobalId()}',${besitz},$,$,(#${zoneId}),#${psetId});`);
    }
  }
  for (const [g, zonen] of zonenProGeschoss) {
    zeilen.push(`#${neu()}=IFCRELREFERENCEDINSPATIALSTRUCTURE('${neueGlobalId()}',${besitz},$,$,(${zonen.map((z) => `#${z}`).join(',')}),#${g});`);
  }
  ersatz.push({ start: datei.datenEnde, ende: datei.datenEnde, neu: zeilen.length ? `${zeilen.join('\n')}\n` : '' });

  // 3. Zusammensetzen: Originalbytes zwischen den Ersetzungen, neue Zeilen als ASCII.
  ersatz.sort((x, y) => x.start - y.start);
  const quelle = new Uint8Array(puffer);
  const teile: BlobPart[] = [];
  const ascii = new TextEncoder();
  let pos = 0;
  for (const e of ersatz) {
    if (e.start < pos) continue; // doppelt erfasst
    teile.push(quelle.subarray(pos, e.start));
    if (e.neu) teile.push(ascii.encode(e.neu));
    pos = e.ende;
    // Leerzeile der entfernten Zeile mitnehmen.
    if (!e.neu && e.ende > e.start) {
      while (pos < quelle.length && (quelle[pos] === 13 || quelle[pos] === 10)) pos++;
    }
  }
  teile.push(quelle.subarray(pos));
  return new Blob(teile, { type: 'application/x-step' });
}

function zoneZeile(id: number, z: Abschnitt, info: ModellInfo): string {
  const besitz = info.besitzId ? `#${info.besitzId}` : '$';
  // IfcSpatialZone: GlobalId, OwnerHistory, Name, Description, ObjectType,
  // ObjectPlacement, Representation, LongName, PredefinedType
  return `#${id}=IFCSPATIALZONE('${z.globalId}',${besitz},${optText(z.name)},${optText(z.beschreibung)},$,$,$,${optText(z.langname)},.FIRESAFETY.);`;
}

/** Einen gelesenen Wert wieder als STEP-Text (für unveränderte Attribute). */
function roh(_d: StepDatei, w: Wert | undefined): string {
  if (w === null || w === undefined) return '$';
  if (w === '*') return '*';
  if (typeof w === 'string') return textSchreiben(w);
  if (typeof w === 'number') return Number.isInteger(w) ? `${w}.` : String(w);
  if (typeof w === 'boolean') return w ? '.T.' : '.F.';
  if (Array.isArray(w)) return `(${w.map((x) => roh(_d, x)).join(',')})`;
  if ('ref' in w) return `#${w.ref}`;
  if ('enum' in w) return `.${w.enum}.`;
  return `${w.typ}(${roh(_d, w.wert)})`;
}
