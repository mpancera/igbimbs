// Web Worker: Modell lesen und das Fachmodell schreiben, ohne die Oberfläche
// zu blockieren. Hält die Originaldatei, damit der Export sie nicht neu lesen muss.
import { lies, schreibe, type Abschnitt, type ModellInfo } from './modell';
import type { StepDatei } from './step';

export type AnWorker = { art: 'lesen'; puffer: ArrayBuffer } | { art: 'schreiben'; abschnitte: Abschnitt[] };
export type VomWorker =
  | { art: 'gelesen'; info: ModellInfo }
  | { art: 'geschrieben'; datei: Blob }
  | { art: 'fehler'; meldung: string };

let stand: { puffer: ArrayBuffer; datei: StepDatei; info: ModellInfo } | undefined;

self.onmessage = (ev: MessageEvent<AnWorker>) => {
  const senden = (m: VomWorker) => (self as unknown as Worker).postMessage(m);
  try {
    if (ev.data.art === 'lesen') {
      const { datei, info } = lies(ev.data.puffer);
      stand = { puffer: ev.data.puffer, datei, info };
      senden({ art: 'gelesen', info });
    } else {
      if (!stand) throw new Error('Kein Modell geladen.');
      senden({ art: 'geschrieben', datei: schreibe(stand.puffer, stand.datei, stand.info, ev.data.abschnitte) });
    }
  } catch (e) {
    senden({ art: 'fehler', meldung: e instanceof Error ? e.message : String(e) });
  }
};
