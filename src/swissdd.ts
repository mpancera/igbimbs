// Bezug der IDS aus dem Swiss Data Dictionary (data-dictionary.ch).
// Die Schnittstelle /v1/ ist offen und ohne Schlüssel, CORS ist freigegeben.

export const SWISSDD_BASIS = 'https://data-dictionary.ch';

export interface DataDrop {
  id: string;
  kuerzel: string;
  bezeichnung: string;
  gruppe: string | null;
  ifc: boolean;
}

export interface IdsVerweis {
  datadrop: string;
  url: string;
  dateiname: string;
}

export interface DataTemplate {
  id: string;
  kuerzel: string;
  bezeichnung: string;
  definition?: string;
  versionsdatum?: string;
  herkunft?: string;
  link?: string;
  datadrops: DataDrop[];
  ids: IdsVerweis[];
}

interface TemplateListe {
  stand?: string;
  templates: DataTemplate[];
}

export async function ladeTemplates(signal?: AbortSignal): Promise<DataTemplate[]> {
  const antwort = await fetch(`${SWISSDD_BASIS}/v1/data-templates.json`, { signal });
  if (!antwort.ok) throw new Error(`SwissDD antwortet mit ${antwort.status}`);
  const liste = (await antwort.json()) as TemplateListe;
  // Nur DataDrops anbieten, zu denen es tatsächlich eine IDS-Datei gibt.
  return liste.templates
    .map((t) => {
      const mitIds = new Set(t.ids.map((i) => i.datadrop));
      return { ...t, datadrops: t.datadrops.filter((d) => d.ifc && mitIds.has(d.id)) };
    })
    .filter((t) => t.datadrops.length > 0);
}

export async function ladeIds(url: string, signal?: AbortSignal): Promise<string> {
  const antwort = await fetch(url, { signal });
  if (!antwort.ok) throw new Error(`IDS konnte nicht geladen werden (${antwort.status})`);
  return antwort.text();
}

export function idsVerweis(t: DataTemplate, datadropId: string): IdsVerweis | undefined {
  return t.ids.find((i) => i.datadrop === datadropId);
}
