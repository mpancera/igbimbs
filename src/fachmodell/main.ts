// Oberfläche des Werkzeugs «Fachmodell Brandschutz» (ohne Framework).
import '@fontsource-variable/open-sans';
import { ModellViewer } from '../viewer';
import { ARTEN, MERKMALE, PALETTE, type Abschnittsart } from './merkmale';
import { merkmalSchluessel, schemaUnterstuetzt, type Abschnitt, type ModellInfo, type Raum } from './modell';
import { neueGlobalId } from './step';
import type { AnWorker, VomWorker } from './fachmodell.worker';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kinder: (Node | string)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  e.append(...kinder);
  return e;
};

interface Zustand {
  datei?: File;
  info?: ModellInfo;
  abschnitte: Abschnitt[];
  aktiv?: string;
  geaendert: boolean;
  raumNachId: Map<number, Raum>;
  raumNachGuid: Map<string, Raum>;
}
const z: Zustand = { abschnitte: [], geaendert: false, raumNachId: new Map(), raumNachGuid: new Map() };

/* ---------- Worker ---------- */

const worker = new Worker(new URL('./fachmodell.worker.ts', import.meta.url), { type: 'module' });
let warten: ((m: VomWorker) => void) | undefined;
worker.onmessage = (ev: MessageEvent<VomWorker>) => {
  const w = warten;
  warten = undefined;
  w?.(ev.data);
};
function frage(m: AnWorker, transfer: Transferable[] = []): Promise<VomWorker> {
  return new Promise((ok) => {
    warten = ok;
    worker.postMessage(m, transfer);
  });
}

/* ---------- Laden ---------- */

const ablage = $('ablage-ifc');
const eingabe = $<HTMLInputElement>('datei-ifc');
eingabe.addEventListener('change', () => eingabe.files?.[0] && void lade(eingabe.files[0]));
for (const t of ['dragenter', 'dragover'] as const) ablage.addEventListener(t, (e) => (e.preventDefault(), ablage.classList.add('ueber')));
for (const t of ['dragleave', 'drop'] as const) ablage.addEventListener(t, () => ablage.classList.remove('ueber'));
ablage.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f) void lade(f);
});

async function lade(datei: File) {
  const fehler = $('start-fehler');
  fehler.hidden = true;
  ablage.classList.add('laedt');
  try {
    const antwort = await frage({ art: 'lesen', puffer: await datei.arrayBuffer() });
    if (antwort.art === 'fehler') throw new Error(antwort.meldung);
    if (antwort.art !== 'gelesen') return;
    const info = antwort.info;
    if (!schemaUnterstuetzt(info.schema)) {
      throw new Error(`Das Modell ist ${info.schema}. Brandabschnitte (IfcSpatialZone) gibt es erst ab IFC 4. Bitte als IFC 4 oder IFC 4.3 exportieren.`);
    }
    if (!info.raeume.length) {
      throw new Error('Das Modell enthält keine Räume (IfcSpace). Brandabschnitte werden aus Räumen gebildet. Bitte Räume mit exportieren.');
    }
    z.datei = datei;
    z.info = info;
    z.raumNachId = new Map(info.raeume.map((r) => [r.id, r]));
    z.raumNachGuid = new Map(info.raeume.map((r) => [r.globalId, r]));
    z.abschnitte = info.abschnitte;
    z.aktiv = z.abschnitte[0]?.schluessel;
    z.geaendert = false;
    entwurfAnbieten();
    $('start').hidden = true;
    $('arbeit').hidden = false;
    $('leiste').hidden = false;
    $('modell-name').textContent = datei.name;
    zeichneAlles();
    void viewerLaden(datei);
  } catch (e) {
    fehler.textContent = e instanceof Error ? e.message : String(e);
    fehler.hidden = false;
  } finally {
    ablage.classList.remove('laedt');
    eingabe.value = '';
  }
}

$('knopf-anderes').addEventListener('click', () => {
  if (z.geaendert && !confirm('Nicht gespeicherte Änderungen gehen verloren. Trotzdem ein anderes Modell laden?')) return;
  $('arbeit').hidden = true;
  $('leiste').hidden = true;
  $('start').hidden = false;
});

window.addEventListener('beforeunload', (e) => {
  if (z.geaendert) e.preventDefault();
});

/* ---------- Entwurf im Browser (localStorage) ---------- */

const entwurfSchluessel = () => (z.datei ? `igbimbs-fachmodell:${z.datei.name}:${z.datei.size}` : '');

interface Entwurf {
  zeit: string;
  abschnitte: (Omit<Abschnitt, 'raeume' | 'stepId'> & { raeume: string[]; stepId?: number })[];
}

function entwurfSichern() {
  if (!z.datei) return;
  const e: Entwurf = {
    zeit: new Date().toISOString(),
    abschnitte: z.abschnitte.map((a) => ({ ...a, raeume: a.raeume.map((r) => z.raumNachId.get(r)?.globalId ?? '').filter(Boolean) })),
  };
  try {
    localStorage.setItem(entwurfSchluessel(), JSON.stringify(e));
  } catch {
    /* Speicher voll oder gesperrt: dann eben ohne Entwurf */
  }
}

function entwurfAnbieten() {
  const roh = localStorage.getItem(entwurfSchluessel());
  if (!roh) return;
  let e: Entwurf;
  try {
    e = JSON.parse(roh) as Entwurf;
  } catch {
    return;
  }
  const zeit = new Date(e.zeit).toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' });
  if (!confirm(`Für dieses Modell gibt es einen ungespeicherten Entwurf vom ${zeit} mit ${e.abschnitte.length} Abschnitten. Weiterarbeiten?`)) {
    localStorage.removeItem(entwurfSchluessel());
    return;
  }
  const bekannt = new Set(z.info!.abschnitte.map((a) => a.stepId));
  z.abschnitte = e.abschnitte.map((a) => ({
    ...a,
    stepId: a.stepId !== undefined && bekannt.has(a.stepId) ? a.stepId : undefined,
    raeume: a.raeume.map((g) => z.raumNachGuid.get(g)?.id).filter((x): x is number => x !== undefined),
  }));
  z.aktiv = z.abschnitte[0]?.schluessel;
  z.geaendert = true;
}

function geaendert() {
  z.geaendert = true;
  entwurfSichern();
  zeichneLeiste();
}

/* ---------- Abschnitte ---------- */

const aktiv = () => z.abschnitte.find((a) => a.schluessel === z.aktiv);
const farbeVon = (a: Abschnitt) => PALETTE[a.farbe % PALETTE.length];
const css = ([r, g, b]: [number, number, number]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;

function naechsterName(art: Abschnittsart) {
  const p = ARTEN[art].praefix;
  const re = new RegExp(`^${p}(\\d+)$`);
  const max = Math.max(0, ...z.abschnitte.map((a) => Number(re.exec(a.name)?.[1] ?? 0)));
  return `${p}${String(max + 1).padStart(art === 'brandabschnitt' ? 2 : 1, '0')}`;
}

function freieFarbe() {
  const belegt = new Set(z.abschnitte.map((a) => a.farbe % PALETTE.length));
  for (let i = 0; i < PALETTE.length; i++) if (!belegt.has(i)) return i;
  return z.abschnitte.length;
}

$('knopf-neu').addEventListener('click', () => {
  const a: Abschnitt = {
    schluessel: crypto.randomUUID(),
    globalId: neueGlobalId(),
    name: naechsterName('brandabschnitt'),
    langname: '',
    beschreibung: '',
    art: 'brandabschnitt',
    merkmale: {},
    raeume: [],
    farbe: freieFarbe(),
  };
  z.abschnitte.push(a);
  z.aktiv = a.schluessel;
  geaendert();
  zeichneAlles();
  $<HTMLInputElement>('feld-name').select();
});

$('knopf-loeschen').addEventListener('click', () => {
  const a = aktiv();
  if (!a) return;
  if (a.raeume.length && !confirm(`${a.name || 'Abschnitt'} mit ${a.raeume.length} Räumen löschen?`)) return;
  z.abschnitte = z.abschnitte.filter((x) => x !== a);
  z.aktiv = z.abschnitte[0]?.schluessel;
  geaendert();
  zeichneAlles();
});

function zeichneAbschnitte() {
  const liste = $('liste-abschnitte');
  liste.replaceChildren(
    ...z.abschnitte.map((a) => {
      const li = el(
        'li',
        { class: a.schluessel === z.aktiv ? 'aktiv' : '', tabindex: '0', role: 'button' },
        el('i', { class: 'fm-farbe', style: `background:${css(farbeVon(a))}` }),
        el('span', { class: 'fm-a-name' }, a.name || '(ohne Name)'),
        el('span', { class: 'fm-a-lang leise' }, a.langname || ARTEN[a.art].label),
        el('span', { class: 'fm-a-zahl leise' }, `${a.raeume.length} R.`),
        el('span', { class: 'fm-a-ei' }, a.merkmale[merkmalSchluessel('CHIBB_SpatialZoneCommon', 'FireRatingReq')] ?? ''),
      );
      const waehlen = () => {
        z.aktiv = a.schluessel;
        zeichneAlles();
        void viewerZeigeAbschnitt(a);
      };
      li.addEventListener('click', waehlen);
      li.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), waehlen()));
      return li;
    }),
  );
  $('leer-abschnitte').hidden = z.abschnitte.length > 0;
}

/* ---------- Formular ---------- */

const feldArt = $<HTMLSelectElement>('feld-art');
feldArt.replaceChildren(...Object.entries(ARTEN).map(([k, v]) => el('option', { value: k }, v.label)));

const merkmalFelder = new Map<string, HTMLInputElement>();
{
  const behaelter = $('felder-merkmale');
  for (const m of MERKMALE) {
    const schluessel = merkmalSchluessel(m.pset, m.name);
    const listenId = `vorschlag-${m.name}`;
    const input = el('input', { 'data-merkmal': schluessel, list: listenId, placeholder: m.vorschlaege[0] ?? '' }) as HTMLInputElement;
    merkmalFelder.set(schluessel, input);
    behaelter.append(
      el(
        'label',
        { class: 'fm-merkmal', title: `${m.pset}.${m.name}` },
        el('span', {}, m.label, m.hilfe ? el('small', { class: 'leise' }, ` · ${m.hilfe}`) : ''),
        input,
        el('small', { class: 'mono leise' }, `${m.pset}.${m.name}`),
      ),
      el('datalist', { id: listenId }, ...m.vorschlaege.map((v) => el('option', { value: v }))),
    );
  }
}

function zeichneFormular() {
  const a = aktiv();
  const form = $('form-abschnitt');
  form.hidden = !a;
  if (!a) return;
  $('form-titel').textContent = a.name || 'Abschnitt';
  feldArt.value = a.art;
  $<HTMLInputElement>('feld-name').value = a.name;
  $<HTMLInputElement>('feld-langname').value = a.langname;
  $<HTMLInputElement>('feld-beschreibung').value = a.beschreibung;
  for (const [k, input] of merkmalFelder) input.value = a.merkmale[k] ?? '';
}

$('form-abschnitt').addEventListener('submit', (e) => e.preventDefault());
$('form-abschnitt').addEventListener('input', (e) => {
  const a = aktiv();
  if (!a) return;
  const t = e.target as HTMLInputElement | HTMLSelectElement;
  if (t.id === 'feld-name') a.name = t.value.trim();
  else if (t.id === 'feld-langname') a.langname = t.value;
  else if (t.id === 'feld-beschreibung') a.beschreibung = t.value;
  else if (t.dataset.merkmal) {
    if (t.value.trim()) a.merkmale[t.dataset.merkmal] = t.value.trim();
    else delete a.merkmale[t.dataset.merkmal];
  }
  $('form-titel').textContent = a.name || 'Abschnitt';
  geaendert();
  zeichneAbschnitte();
});
feldArt.addEventListener('change', () => {
  const a = aktiv();
  if (!a) return;
  const alt = a.art;
  a.art = feldArt.value as Abschnittsart;
  // Vorgeschlagenen Namen mitführen, solange er nicht von Hand geändert wurde.
  if (new RegExp(`^${ARTEN[alt].praefix}\\d+$`).test(a.name)) {
    a.name = '';
    a.name = naechsterName(a.art);
  }
  geaendert();
  zeichneAlles();
});

/* ---------- Räume ---------- */

const zuordnungVon = () => {
  const m = new Map<number, Abschnitt>();
  for (const a of z.abschnitte) for (const r of a.raeume) m.set(r, a);
  return m;
};

/** Raum dem aktiven Abschnitt zuordnen oder, wenn er schon dort ist, herausnehmen. */
function umschalten(raumId: number) {
  const a = aktiv();
  if (!a) {
    status('Zuerst links einen Abschnitt wählen oder mit «+ Neu» anlegen.');
    return;
  }
  if (a.raeume.includes(raumId)) a.raeume = a.raeume.filter((r) => r !== raumId);
  else {
    // Ein Raum gehört zu genau einem Abschnitt.
    for (const b of z.abschnitte) if (b !== a) b.raeume = b.raeume.filter((r) => r !== raumId);
    a.raeume.push(raumId);
  }
  geaendert();
  zeichneAbschnitte();
  zeichneRaeume();
  void viewerFaerben();
}

const suche = $<HTMLInputElement>('raum-suche');
suche.addEventListener('input', () => zeichneRaeume());

function zeichneRaeume() {
  const info = z.info;
  if (!info) return;
  const zu = zuordnungVon();
  const a = aktiv();
  const q = suche.value.trim().toLowerCase();
  const passt = (r: Raum) => !q || `${r.name} ${r.langname}`.toLowerCase().includes(q);
  const gruppen = [...info.geschosse.map((g) => ({ id: g.id as number | undefined, name: g.name })), { id: undefined, name: 'Ohne Geschoss' }];
  const behaelter = $('liste-raeume');
  behaelter.replaceChildren();
  for (const g of gruppen) {
    const raeume = info.raeume.filter((r) => r.geschossId === g.id && passt(r));
    if (!raeume.length) continue;
    const kopf = el('div', { class: 'fm-geschoss' }, el('span', {}, g.name), el('span', { class: 'leise' }, String(raeume.length)));
    if (a) {
      const alle = el('button', { type: 'button', class: 'knopf-link', title: `Alle Räume dieses Geschosses ${a.name} zuordnen` }, 'alle →');
      alle.addEventListener('click', () => {
        for (const r of raeume) if (!a.raeume.includes(r.id)) umschalten(r.id);
      });
      kopf.append(alle);
    }
    behaelter.append(kopf);
    for (const r of raeume) {
      const b = zu.get(r.id);
      const zeile = el(
        'label',
        { class: `fm-raum${b && b === a ? ' drin' : ''}`, 'data-raum': String(r.id) },
        el('input', { type: 'checkbox', ...(b && b === a ? { checked: '' } : {}), ...(a ? {} : { disabled: '' }) }),
        el('span', { class: 'fm-r-name' }, r.name || `#${r.id}`),
        el('span', { class: 'fm-r-lang leise' }, r.langname),
        b ? el('span', { class: 'fm-r-abschnitt', style: `--farbe:${css(farbeVon(b))}` }, b.name) : '',
      );
      zeile.querySelector('input')!.addEventListener('change', () => umschalten(r.id));
      zeile.addEventListener('dblclick', (e) => (e.preventDefault(), void viewer?.zeige(r.globalId).catch(viewerFehler)));
      behaelter.append(zeile);
    }
  }
  const frei = info.raeume.filter((r) => !zu.has(r.id)).length;
  $('raum-zahl').textContent = `${info.raeume.length - frei} von ${info.raeume.length} zugeordnet`;
  $('anleitung').textContent = a
    ? `Klicken Sie Räume im Modell an oder haken Sie sie hier an, um sie ${a.name || 'dem Abschnitt'} zuzuordnen. Doppelklick zeigt den Raum.`
    : 'Wählen Sie links einen Abschnitt. Dann ordnen Sie Räume per Klick im Modell oder hier in der Liste zu.';
}

/* ---------- Leiste ---------- */

function zeichneLeiste() {
  const info = z.info;
  if (!info) return;
  const zugeordnet = new Set(z.abschnitte.flatMap((a) => a.raeume)).size;
  const ohneName = z.abschnitte.filter((a) => !a.name).length;
  const teile = [
    `${info.schema}`,
    `${z.abschnitte.length} Abschnitte`,
    `${zugeordnet} von ${info.raeume.length} Räumen zugeordnet`,
    z.geaendert ? 'nicht gespeichert' : 'keine Änderungen',
  ];
  if (ohneName) teile.push(`${ohneName} ohne Name`);
  if (info.andereZonen) teile.push(`${info.andereZonen} weitere Zonen im Modell bleiben unverändert`);
  $('leiste-text').textContent = teile.join(' · ');
}

$('knopf-speichern').addEventListener('click', async () => {
  const ohneName = z.abschnitte.filter((a) => !a.name);
  if (ohneName.length) {
    alert('Jeder Abschnitt braucht einen Namen (z. B. F01).');
    z.aktiv = ohneName[0].schluessel;
    zeichneAlles();
    return;
  }
  const knopf = $<HTMLButtonElement>('knopf-speichern');
  knopf.disabled = true;
  knopf.textContent = 'Wird gespeichert …';
  try {
    const antwort = await frage({ art: 'schreiben', abschnitte: JSON.parse(JSON.stringify(z.abschnitte)) as Abschnitt[] });
    if (antwort.art === 'fehler') throw new Error(antwort.meldung);
    if (antwort.art !== 'geschrieben') return;
    const name = (z.datei?.name ?? 'modell.ifc').replace(/(_Brandschutz)?\.ifc$/i, '') + '_Brandschutz.ifc';
    const url = URL.createObjectURL(antwort.datei);
    const link = el('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    z.geaendert = false;
    localStorage.removeItem(entwurfSchluessel());
    zeichneLeiste();
    status(`Gespeichert als ${name}. Prüfen können Sie die Datei im IDS-Checker (z. B. Brandschutz uc1).`);
  } catch (e) {
    alert(`Speichern nicht möglich: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    knopf.disabled = false;
    knopf.textContent = 'Als IFC speichern';
  }
});

/* ---------- Viewer ---------- */

let viewer: ModellViewer | undefined;
let viewerBereit = false;

function status(text: string) {
  $('viewer-status').textContent = text;
}
function viewerFehler(e: unknown) {
  status(`Viewer: ${e instanceof Error ? e.message : String(e)}`);
}

async function viewerLaden(datei: File) {
  viewerBereit = false;
  if (!viewer) {
    viewer = new ModellViewer($('viewer'));
    viewer.onAuswahl = (guid) => {
      if (!guid) return;
      const r = z.raumNachGuid.get(guid);
      if (!r) {
        status('Das ist kein Raum. Zugeordnet werden Räume (IfcSpace); «nur Räume» blendet den Rest aus.');
        return;
      }
      umschalten(r.id);
      // Auswahl gleich wieder lösen, damit ein zweiter Klick auf denselben Raum wieder zählt.
      void viewer?.auswahlAufheben().catch(() => {});
    };
  }
  status('Modell wird im Viewer geladen …');
  try {
    const probe = z.info!.raeume[0];
    await viewer.lade(await datei.arrayBuffer(), probe && { expressId: probe.id, globalId: probe.globalId });
    viewerBereit = true;
    await viewerAnsicht();
    await viewerFaerben();
    status('Räume anklicken, um sie dem gewählten Abschnitt zuzuordnen.');
  } catch (e) {
    viewerFehler(e);
  }
}

async function viewerFaerben() {
  if (!viewer || !viewerBereit || !z.info) return;
  const zu = zuordnungVon();
  const a = aktiv();
  await viewer
    .faerbe(
      z.info.raeume.map((r) => {
        const b = zu.get(r.id);
        if (!b) return { expressId: r.id, farbe: [0.8, 0.8, 0.8, 0.25] as [number, number, number, number] };
        const [cr, cg, cb] = farbeVon(b);
        return { expressId: r.id, farbe: [cr, cg, cb, b === a ? 0.85 : 0.5] as [number, number, number, number] };
      }),
    )
    .catch(viewerFehler);
}

const nurRaeume = $<HTMLInputElement>('nur-raeume');
nurRaeume.addEventListener('change', () => void viewerAnsicht());
$('knopf-alle').addEventListener('click', () => void viewerAnsicht());

async function viewerAnsicht() {
  if (!viewer || !viewerBereit || !z.info) return;
  await viewer.isoliere(nurRaeume.checked ? z.info.raeume.map((r) => r.id) : null).catch(viewerFehler);
}

async function viewerZeigeAbschnitt(a: Abschnitt) {
  await viewerFaerben();
  if (!viewer || !viewerBereit || !a.raeume.length) return;
  await viewer.rahme(a.raeume).catch(viewerFehler);
}

/* ---------- Alles ---------- */

function zeichneAlles() {
  zeichneAbschnitte();
  zeichneFormular();
  zeichneRaeume();
  zeichneLeiste();
  void viewerFaerben();
}
