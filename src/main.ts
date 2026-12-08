import '@fontsource-variable/open-sans';
import { ladeTemplates, ladeIds, idsVerweis, type DataTemplate } from './swissdd';
import type { Pruefbericht, AnforderungErgebnis, Ergebnisart } from './pruefung';
import type { AnWorker, VomWorker } from './pruefung.worker';
import { alsCsv, alsJson, herunterladen } from './export';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const zustand: {
  templates: DataTemplate[];
  quelle: 'swissdd' | 'datei';
  ids?: { xml: string; herkunft: string; dateiname: string };
  ifc?: File;
  bericht?: Pruefbericht;
  filter: Ergebnisart | 'alle';
} = { templates: [], quelle: 'swissdd', filter: 'alle' };

// URL-Parameter erlauben Direktlinks, z. B. von bim-bs.ch:
//   ?template=brandschutz&datadrop=uc1
const parameter = new URLSearchParams(location.search);

/* ---------- Schritt 1: IDS ---------- */

const wahlTemplate = $<HTMLSelectElement>('wahl-template');
const wahlDatadrop = $<HTMLSelectElement>('wahl-datadrop');

async function initSwissDD() {
  try {
    zustand.templates = await ladeTemplates();
  } catch (e) {
    wahlTemplate.innerHTML = '<option>SwissDD nicht erreichbar</option>';
    zeigeIdsInfo(
      `<p class="warnung">Das Swiss Data Dictionary ist gerade nicht erreichbar (${esc(String(e))}). ` +
        'Sie können eine IDS-Datei auch selbst laden.</p>',
    );
    return;
  }
  wahlTemplate.innerHTML = zustand.templates
    .map((t) => `<option value="${esc(t.id)}">${esc(t.bezeichnung)}</option>`)
    .join('');
  const start = parameter.get('template') ?? 'brandschutz';
  if (zustand.templates.some((t) => t.id === start)) wahlTemplate.value = start;
  wahlTemplate.disabled = false;
  fuelleDatadrops(parameter.get('datadrop') ?? undefined);
}

function fuelleDatadrops(vorwahl?: string) {
  const t = zustand.templates.find((x) => x.id === wahlTemplate.value);
  if (!t) return;
  const gruppen = new Map<string, typeof t.datadrops>();
  for (const d of t.datadrops) {
    const g = d.gruppe ?? '';
    gruppen.set(g, [...(gruppen.get(g) ?? []), d]);
  }
  wahlDatadrop.innerHTML = [...gruppen]
    .map(([g, ds]) => {
      const opts = ds
        .map((d) => `<option value="${esc(d.id)}">${esc(d.kuerzel)} – ${esc(d.bezeichnung)}</option>`)
        .join('');
      return g ? `<optgroup label="${esc(g)}">${opts}</optgroup>` : opts;
    })
    .join('');
  if (vorwahl && t.datadrops.some((d) => d.id === vorwahl)) wahlDatadrop.value = vorwahl;
  wahlDatadrop.disabled = false;
  void ladeGewaehlteIds();
}

async function ladeGewaehlteIds() {
  const t = zustand.templates.find((x) => x.id === wahlTemplate.value);
  if (!t) return;
  const v = idsVerweis(t, wahlDatadrop.value);
  if (!v) return;
  zustand.ids = undefined;
  zeigeIdsInfo('<p class="leise">IDS wird geladen …</p>');
  aktualisiereKnopf();
  try {
    const xml = await ladeIds(v.url);
    zustand.ids = { xml, herkunft: v.url, dateiname: v.dateiname };
    zeigeIdsZusammenfassung();
    history.replaceState(null, '', `?template=${encodeURIComponent(t.id)}&datadrop=${encodeURIComponent(wahlDatadrop.value)}`);
  } catch (e) {
    zeigeIdsInfo(`<p class="warnung">${esc(String(e))}</p>`);
  }
  aktualisiereKnopf();
}

wahlTemplate.addEventListener('change', () => fuelleDatadrops());
wahlDatadrop.addEventListener('change', () => void ladeGewaehlteIds());

document.querySelectorAll<HTMLButtonElement>('.reiter').forEach((b) =>
  b.addEventListener('click', () => {
    zustand.quelle = b.dataset.quelle as 'swissdd' | 'datei';
    document.querySelectorAll<HTMLButtonElement>('.reiter').forEach((x) => {
      x.classList.toggle('aktiv', x === b);
      x.setAttribute('aria-selected', String(x === b));
    });
    $('quelle-swissdd').hidden = zustand.quelle !== 'swissdd';
    $('quelle-datei').hidden = zustand.quelle !== 'datei';
    zustand.ids = undefined;
    $('ids-info').hidden = true;
    if (zustand.quelle === 'swissdd') void ladeGewaehlteIds();
    aktualisiereKnopf();
  }),
);

async function nimmIdsDatei(f: File) {
  const xml = await f.text();
  if (!/<ids[\s>]/.test(xml) && !/:ids[\s>]/.test(xml)) {
    zeigeIdsInfo(`<p class="warnung">«${esc(f.name)}» sieht nicht wie eine IDS-Datei aus.</p>`);
    return;
  }
  zustand.ids = { xml, herkunft: f.name, dateiname: f.name };
  zeigeIdsZusammenfassung();
  aktualisiereKnopf();
}
ablage($('ablage-ids'), $<HTMLInputElement>('datei-ids'), nimmIdsDatei);

function zeigeIdsZusammenfassung() {
  if (!zustand.ids) return;
  const doc = new DOMParser().parseFromString(zustand.ids.xml, 'application/xml');
  const text = (sel: string) => doc.getElementsByTagNameNS('*', sel)[0]?.textContent?.trim() ?? '';
  const anzahl = doc.getElementsByTagNameNS('*', 'specification').length;
  const versionen = new Set(
    [...doc.getElementsByTagNameNS('*', 'specification')].flatMap((s) => (s.getAttribute('ifcVersion') ?? '').split(/\s+/)),
  );
  versionen.delete('');
  zeigeIdsInfo(`
    <div class="ids-titel">${esc(text('title') || zustand.ids.dateiname)}</div>
    <div class="ids-meta">${anzahl} Anforderungen · ${esc([...versionen].join(', ') || 'IFC-Fassung offen')}${
      text('version') ? ` · Version ${esc(text('version'))}` : ''
    }${text('date') ? ` · ${esc(text('date'))}` : ''}</div>
    ${text('description') ? `<p class="ids-text">${esc(text('description'))}</p>` : ''}
    ${
      zustand.ids.herkunft.startsWith('http')
        ? `<a class="leise" href="${esc(zustand.ids.herkunft)}" download="${esc(zustand.ids.dateiname)}">IDS herunterladen (${esc(zustand.ids.dateiname)})</a>`
        : ''
    }`);
}

function zeigeIdsInfo(html: string) {
  const el = $('ids-info');
  el.innerHTML = html;
  el.hidden = false;
}

/* ---------- Schritt 2: IFC ---------- */

ablage($('ablage-ifc'), $<HTMLInputElement>('datei-ifc'), async (f) => {
  zustand.ifc = f;
  const el = $('ifc-info');
  el.innerHTML = `<span class="datei-name">${esc(f.name)}</span> <span class="leise">${groesse(f.size)}</span>`;
  el.hidden = false;
  aktualisiereKnopf();
});

/* ---------- Prüfen ---------- */

const knopf = $<HTMLButtonElement>('knopf-pruefen');
function aktualisiereKnopf() {
  knopf.disabled = !(zustand.ids && zustand.ifc);
}

let worker: Worker | undefined;
knopf.addEventListener('click', async () => {
  if (!zustand.ids || !zustand.ifc) return;
  worker?.terminate();
  worker = new Worker(new URL('./pruefung.worker.ts', import.meta.url), { type: 'module' });
  knopf.disabled = true;
  $('ergebnis').hidden = true;
  zeigeFortschritt('Datei lesen', 0);
  const ifc = await zustand.ifc.arrayBuffer();
  worker.onmessage = (ev: MessageEvent<VomWorker>) => {
    const m = ev.data;
    if (m.art === 'fortschritt') zeigeFortschritt(m.phase, m.prozent);
    else {
      $('fortschritt').hidden = true;
      aktualisiereKnopf();
      worker?.terminate();
      worker = undefined;
      if (m.art === 'fertig') {
        zustand.bericht = m.bericht;
        zustand.filter = 'alle';
        zeigeBericht();
      } else zeigeFehler(m.meldung);
    }
  };
  worker.onerror = (e) => {
    $('fortschritt').hidden = true;
    aktualisiereKnopf();
    zeigeFehler(e.message || 'Unbekannter Fehler im Prüfprozess');
  };
  const nachricht: AnWorker = { ifc, ids: zustand.ids.xml, modellName: zustand.ifc.name };
  worker.postMessage(nachricht, [ifc]);
});

function zeigeFortschritt(phase: string, prozent?: number) {
  $('fortschritt').hidden = false;
  $('fortschritt-text').textContent = prozent != null ? `${phase} … ${Math.round(prozent)} %` : `${phase} …`;
  const b = $('balken');
  b.classList.toggle('unbestimmt', prozent == null);
  b.style.width = prozent != null ? `${Math.max(3, prozent)}%` : '';
}

function zeigeFehler(meldung: string) {
  const el = $('ergebnis');
  el.hidden = false;
  el.innerHTML = `<div class="hinweis fehler"><strong>Die Prüfung ist fehlgeschlagen.</strong> ${esc(meldung)}</div>`;
}

/* ---------- Bericht ---------- */

const ARTEN: { art: Ergebnisart; titel: string; erklaerung: string }[] = [
  { art: 'nicht-erfuellt', titel: 'Nicht erfüllt', erklaerung: 'Elemente vorhanden, aber Angaben fehlen oder sind falsch' },
  { art: 'fehlt', titel: 'Nicht im Modell', erklaerung: 'Verlangt, aber kein passendes Element gefunden' },
  { art: 'verboten', titel: 'Unzulässig', erklaerung: 'Elemente vorhanden, die nicht vorkommen dürfen' },
  { art: 'erfuellt', titel: 'Erfüllt', erklaerung: 'Alle zutreffenden Elemente erfüllen die Anforderung' },
  { art: 'nicht-anwendbar', titel: 'Nicht anwendbar', erklaerung: 'Optional und im Modell nicht vorhanden' },
];

function zeigeBericht() {
  const b = zustand.bericht!;
  const el = $('ergebnis');
  el.hidden = false;
  const z = b.zahlen;
  const quote = z.elementeGeprueft ? Math.round((z.elementeErfuellt / z.elementeGeprueft) * 100) : 0;
  const kacheln = ARTEN.filter((a) => a.art !== 'verboten' || z.verboten > 0)
    .map(
      (a) => `
      <button type="button" class="kachel art-${a.art} ${zustand.filter === a.art ? 'aktiv' : ''}" data-filter="${a.art}" title="${esc(a.erklaerung)}">
        <span class="kachel-zahl">${z[a.art]}</span><span class="kachel-titel">${a.titel}</span>
      </button>`,
    )
    .join('');

  const liste = b.anforderungen
    .filter((a) => zustand.filter === 'alle' || a.art === zustand.filter)
    .sort((x, y) => rang(x.art) - rang(y.art) || x.name.localeCompare(y.name, 'de'))
    .map(karte)
    .join('');

  el.innerHTML = `
    <div class="bericht-kopf">
      <div>
        <h2>Prüfbericht</h2>
        <div class="leise">${esc(b.modell.name)} (${esc(b.modell.schema)}) gegen «${esc(b.ids.titel)}» · ${new Date(b.zeitpunkt).toLocaleString('de-CH')}</div>
      </div>
      <div class="bericht-aktionen">
        <button type="button" class="knopf-zweit" data-export="csv">Mängelliste (CSV)</button>
        <button type="button" class="knopf-zweit" data-export="json">Bericht (JSON)</button>
        <button type="button" class="knopf-zweit" data-export="drucken">Drucken / PDF</button>
      </div>
    </div>
    ${b.versionsHinweis ? `<div class="hinweis">${esc(b.versionsHinweis)}</div>` : ''}
    <div class="gesamt">
      <div class="gesamt-quote"><span>${quote} %</span><small>der geprüften Elemente erfüllt (${z.elementeErfuellt} von ${z.elementeGeprueft})</small></div>
      <div class="kacheln">${kacheln}
        <button type="button" class="kachel art-alle ${zustand.filter === 'alle' ? 'aktiv' : ''}" data-filter="alle"><span class="kachel-zahl">${b.anforderungen.length}</span><span class="kachel-titel">Alle</span></button>
      </div>
    </div>
    <div class="karten">${liste || '<p class="leise">Keine Anforderungen in dieser Auswahl.</p>'}</div>`;

  el.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((k) =>
    k.addEventListener('click', () => {
      zustand.filter = k.dataset.filter as Ergebnisart | 'alle';
      zeigeBericht();
    }),
  );
  el.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((k) =>
    k.addEventListener('click', () => {
      const basis = `ids-pruefung_${b.modell.name.replace(/\.ifc$/i, '')}`;
      if (k.dataset.export === 'csv') herunterladen(`${basis}.csv`, alsCsv(b), 'text/csv;charset=utf-8');
      else if (k.dataset.export === 'json') herunterladen(`${basis}.json`, alsJson(b), 'application/json');
      else {
        el.querySelectorAll('details').forEach((d) => (d.open = true));
        window.print();
      }
    }),
  );
}

function rang(a: Ergebnisart) {
  return ARTEN.findIndex((x) => x.art === a);
}

const MAX_ZEILEN = 200;

function karte(a: AnforderungErgebnis): string {
  const titel = ARTEN.find((x) => x.art === a.art)!.titel;
  const zahl =
    a.art === 'fehlt' || a.art === 'nicht-anwendbar'
      ? '0 Elemente'
      : `${a.erfuellt} von ${a.anzahl} erfüllt`;
  const fehlerhafte = a.elemente.filter((e) => !e.erfuellt);
  const zeilen = fehlerhafte
    .slice(0, MAX_ZEILEN)
    .map(
      (e) => `<tr>
        <td>${esc(e.name || '–')}</td>
        <td>${esc(e.typ)}</td>
        <td class="mono">${esc(e.globalId)}</td>
        <td>${e.maengel.map((m) => esc(m.grund)).join('<br>')}</td>
      </tr>`,
    )
    .join('');
  const tabelle = fehlerhafte.length
    ? `<table class="maengel"><thead><tr><th>Name</th><th>Klasse</th><th>GlobalId</th><th>Mangel</th></tr></thead><tbody>${zeilen}</tbody></table>
       ${fehlerhafte.length > MAX_ZEILEN ? `<p class="leise">… und ${fehlerhafte.length - MAX_ZEILEN} weitere. Die vollständige Liste enthält der CSV-Export.</p>` : ''}`
    : '';
  const fehltText =
    a.art === 'fehlt'
      ? '<p>Diese Informationslieferung verlangt mindestens ein solches Element, das Modell enthält aber keines.</p>'
      : '';
  return `
    <details class="karte art-${a.art}" ${a.art === 'nicht-erfuellt' && fehlerhafte.length <= 20 ? 'open' : ''}>
      <summary>
        <span class="punkt" aria-hidden="true"></span>
        <span class="karte-name">${esc(a.name)}${a.identifier ? ` <span class="leise mono">${esc(a.identifier)}</span>` : ''}</span>
        <span class="karte-zahl">${zahl}</span>
        <span class="marke-art">${titel}</span>
      </summary>
      <div class="karte-inhalt">
        ${a.beschreibung ? `<p>${esc(a.beschreibung)}</p>` : ''}
        ${fehltText}
        ${a.anforderungen.length ? `<div class="verlangt"><strong>Verlangt:</strong><ul>${a.anforderungen.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
        ${a.hinweise ? `<p class="leise">${esc(a.hinweise)}</p>` : ''}
        ${tabelle}
      </div>
    </details>`;
}

/* ---------- Hilfen ---------- */

function ablage(zone: HTMLElement, input: HTMLInputElement, nimm: (f: File) => void | Promise<void>) {
  input.addEventListener('change', () => input.files?.[0] && void nimm(input.files[0]));
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('ueber');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('ueber'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('ueber');
    const f = e.dataTransfer?.files?.[0];
    if (f) void nimm(f);
  });
}

function groesse(b: number) {
  return b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} kB`;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

void initSwissDD();
