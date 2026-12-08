// Die eigentliche Prüfung. Läuft im Web Worker und in der Kommandozeile
// (scripts/check-cli.mjs nutzt dieselbe Logik über das gebaute Modul nicht,
// sondern bildet sie nach – die Funktion bleibt deshalb ohne DOM-Bezug).

import { IfcParser } from '@ifc-lite/parser';
import { parseIDS, validateIDS, createTranslationService } from '@ifc-lite/ids';
import { createDataAccessor } from '@ifc-lite/ids/bridge';

/** Wie eine Anforderung (Specification) im Modell abgeschnitten hat. */
export type Ergebnisart =
  | 'erfuellt' // alle zutreffenden Elemente erfüllen die Anforderung
  | 'nicht-erfuellt' // mindestens ein Element erfüllt sie nicht
  | 'fehlt' // verlangt (minOccurs ≥ 1), aber kein passendes Element im Modell
  | 'nicht-anwendbar' // optional und kein passendes Element im Modell
  | 'verboten'; // maxOccurs = 0, aber Elemente vorhanden

export interface Mangel {
  anforderung: string;
  grund: string;
}

export interface ElementErgebnis {
  expressId: number;
  globalId: string;
  typ: string;
  name: string;
  erfuellt: boolean;
  maengel: Mangel[];
}

export interface AnforderungErgebnis {
  name: string;
  beschreibung?: string;
  hinweise?: string;
  identifier?: string;
  ifcVersionen: string[];
  art: Ergebnisart;
  anzahl: number;
  erfuellt: number;
  nichtErfuellt: number;
  anforderungen: string[];
  elemente: ElementErgebnis[];
}

export interface Pruefbericht {
  ids: { titel: string; version?: string; datum?: string; beschreibung?: string; zweck?: string };
  modell: { name: string; schema: string; elemente: number };
  versionsHinweis?: string;
  zeitpunkt: string;
  dauerMs: number;
  anforderungen: AnforderungErgebnis[];
  zahlen: Record<Ergebnisart, number> & { elementeGeprueft: number; elementeErfuellt: number };
}

export type Fortschritt = (phase: string, prozent?: number) => void;

/** IFC-Schema des Modells mit den in der IDS verlangten Fassungen vergleichen. */
function schemaFamilie(v: string): string {
  const s = v.toUpperCase();
  if (s.startsWith('IFC4X3')) return 'IFC4X3';
  if (s.startsWith('IFC4')) return 'IFC4';
  if (s.startsWith('IFC2X3')) return 'IFC2X3';
  return s;
}

export async function pruefe(
  ifc: ArrayBuffer,
  idsXml: string,
  modellName: string,
  fortschritt: Fortschritt = () => {},
): Promise<Pruefbericht> {
  const start = performance.now();

  fortschritt('IDS lesen');
  const ids = parseIDS(idsXml);

  fortschritt('Modell lesen', 0);
  const store = await new IfcParser().parseColumnar(ifc, {
    onProgress: ({ percent }: { phase: string; percent: number }) => fortschritt('Modell lesen', percent),
  });
  const schema = String(store.schemaVersion ?? 'unbekannt');

  fortschritt('Prüfen');
  const uebersetzer = createTranslationService('de');
  const bericht = await validateIDS(
    ids,
    createDataAccessor(store),
    { modelId: modellName, schemaVersion: schema, entityCount: store.entityCount },
    { translator: uebersetzer },
  );

  // Tolerant gegenüber der IFC-Fassung: Der Validator prüft unabhängig von
  // @ifcVersion. Weicht das Modell ab, gibt es nur einen Hinweis.
  const verlangt = new Set(ids.specifications.flatMap((s) => s.ifcVersions.map(schemaFamilie)));
  const versionsHinweis =
    verlangt.size > 0 && !verlangt.has(schemaFamilie(schema))
      ? `Das Modell ist ${schema}, die IDS ist für ${[...verlangt].join(', ')} geschrieben. ` +
        'Geprüft wurde trotzdem. Klassen und Merkmale, die es in dieser Fassung anders oder nicht gibt, können als Mangel erscheinen.'
      : undefined;

  const anforderungen: AnforderungErgebnis[] = bericht.specificationResults.map((r) => {
    const spec = r.specification;
    const min = spec.minOccurs ?? 0;
    const max = spec.maxOccurs;
    let art: Ergebnisart;
    if (max === 0) art = r.applicableCount > 0 ? 'verboten' : 'erfuellt';
    else if (r.applicableCount === 0) art = min > 0 ? 'fehlt' : 'nicht-anwendbar';
    else art = r.failedCount > 0 ? 'nicht-erfuellt' : 'erfuellt';

    const elemente: ElementErgebnis[] = r.entityResults.map((e) => ({
      expressId: e.expressId,
      globalId: e.globalId ?? '',
      typ: e.entityType ?? '',
      name: e.entityName ?? '',
      erfuellt: e.passed,
      maengel: e.requirementResults
        .filter((q) => q.status === 'fail')
        .map((q) => ({
          anforderung: q.requirement.label ?? q.requirement.id,
          grund: uebersetzer.describeFailure(q),
        })),
    }));

    return {
      name: spec.name,
      beschreibung: spec.description,
      hinweise: spec.instructions,
      identifier: spec.identifier,
      ifcVersionen: spec.ifcVersions,
      art,
      anzahl: r.applicableCount,
      erfuellt: r.passedCount,
      nichtErfuellt: r.failedCount,
      anforderungen: spec.requirements.map((q) => uebersetzer.describeRequirement(q)),
      elemente,
    };
  });

  const zahlen = {
    erfuellt: 0,
    'nicht-erfuellt': 0,
    fehlt: 0,
    'nicht-anwendbar': 0,
    verboten: 0,
    elementeGeprueft: bericht.summary.totalEntitiesChecked,
    elementeErfuellt: bericht.summary.totalEntitiesPassed,
  };
  for (const a of anforderungen) zahlen[a.art]++;

  return {
    ids: {
      titel: ids.info.title,
      version: ids.info.version,
      datum: ids.info.date,
      beschreibung: ids.info.description,
      zweck: ids.info.purpose,
    },
    modell: { name: modellName, schema, elemente: store.entityCount },
    versionsHinweis,
    zeitpunkt: new Date().toISOString(),
    dauerMs: Math.round(performance.now() - start),
    anforderungen,
    zahlen,
  };
}
