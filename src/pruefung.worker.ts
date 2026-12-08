// Web Worker: Modell lesen und prüfen, ohne die Oberfläche zu blockieren.
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import { pruefe } from './pruefung';

// Ein Worker hat keinen DOMParser. Der IDS-Leser von IFClite sucht ihn auf
// globalThis, deshalb bekommt er hier den von xmldom.
if (typeof (globalThis as { DOMParser?: unknown }).DOMParser !== 'function') {
  (globalThis as { DOMParser?: unknown }).DOMParser = XmlDomParser;
}

export type AnWorker = { ifc: ArrayBuffer; ids: string; modellName: string };
export type VomWorker =
  | { art: 'fortschritt'; phase: string; prozent?: number }
  | { art: 'fertig'; bericht: Awaited<ReturnType<typeof pruefe>> }
  | { art: 'fehler'; meldung: string };

self.onmessage = async (ev: MessageEvent<AnWorker>) => {
  const senden = (m: VomWorker) => (self as unknown as Worker).postMessage(m);
  try {
    const bericht = await pruefe(ev.data.ifc, ev.data.ids, ev.data.modellName, (phase, prozent) =>
      senden({ art: 'fortschritt', phase, prozent }),
    );
    senden({ art: 'fertig', bericht });
  } catch (e) {
    senden({ art: 'fehler', meldung: e instanceof Error ? e.message : String(e) });
  }
};
