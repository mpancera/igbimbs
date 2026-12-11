// Der IFClite-Viewer im iframe (embed.ifclite.com), gesteuert über sein
// postMessage-Protokoll (@ifc-lite/embed-protocol). Das Modell geht als
// ArrayBuffer direkt aus dem Browser in den Rahmen; hochgeladen wird nichts.

export const EMBED_URL = 'https://embed.ifclite.com/v1';
export const EMBED_ORIGIN = 'https://embed.ifclite.com';

type Farbe = [number, number, number, number];

export const FARBEN: Record<'fehler' | 'ok' | 'neutral', Farbe> = {
  fehler: [0.78, 0.16, 0.16, 1],
  ok: [0.18, 0.49, 0.2, 1],
  neutral: [0.82, 0.82, 0.82, 0.25],
};

interface Nachricht {
  source: 'ifc-lite-embed';
  version: '1.0';
  type: string;
  requestId?: string;
  responseId?: string;
  data?: unknown;
  error?: { code: string; message: string };
}

export class ModellViewer {
  readonly rahmen: HTMLIFrameElement;
  private bereit: Promise<void>;
  private offen = new Map<string, { ok: (d: unknown) => void; nein: (e: Error) => void }>();
  private zaehler = 0;
  /** Verschiebung der Viewer-IDs gegenüber den STEP-Nummern (#123) des Modells. */
  private versatz = 0;
  onAuswahl?: (globalId: string | undefined) => void;

  constructor(behaelter: HTMLElement) {
    const eltern = encodeURIComponent(location.origin);
    this.rahmen = Object.assign(document.createElement('iframe'), {
      src: `${EMBED_URL}?theme=light&bg=ffffff&parentOrigin=${eltern}&allowOrigin=${eltern}`,
      title: 'IFClite-Viewer',
      allow: 'fullscreen',
    });
    this.rahmen.className = 'viewer-rahmen';
    behaelter.append(this.rahmen);

    this.bereit = new Promise((ok) => {
      const handler = (e: MessageEvent) => {
        if (e.origin !== EMBED_ORIGIN || e.source !== this.rahmen.contentWindow) return;
        const m = e.data as Nachricht;
        if (m?.source !== 'ifc-lite-embed') return;
        if (m.type === 'READY') {
          this.senden('INIT', { config: { theme: 'light' } });
          ok();
        } else if (m.type === 'RESPONSE' && m.responseId) {
          const w = this.offen.get(m.responseId);
          if (!w) return;
          this.offen.delete(m.responseId);
          if (m.error) w.nein(new Error(m.error.message));
          else w.ok(m.data);
        } else if (m.type === 'ENTITY_SELECTED') {
          this.onAuswahl?.((m.data as { globalId?: string })?.globalId);
        } else if (m.type === 'ENTITY_DESELECTED') {
          this.onAuswahl?.(undefined);
        }
      };
      window.addEventListener('message', handler);
    });
  }

  private senden(type: string, data?: unknown, requestId?: string, transfer?: Transferable[]) {
    const m: Nachricht = { source: 'ifc-lite-embed', version: '1.0', type, data, requestId };
    this.rahmen.contentWindow?.postMessage(m, EMBED_ORIGIN, transfer ?? []);
  }

  private async anfrage<T = unknown>(type: string, data?: unknown, transfer?: Transferable[], ms = 120_000): Promise<T> {
    await this.bereit;
    const id = `igbimbs-${++this.zaehler}`;
    return new Promise<T>((ok, nein) => {
      const t = setTimeout(() => {
        this.offen.delete(id);
        nein(new Error(`Der Viewer antwortet nicht (${type})`));
      }, ms);
      this.offen.set(id, {
        ok: (d) => (clearTimeout(t), ok(d as T)),
        nein: (e) => (clearTimeout(t), nein(e)),
      });
      this.senden(type, data, id, transfer);
    });
  }

  /** Modell laden. `probe` = ein Element (STEP-Nummer + GlobalId), um die ID-Verschiebung zu bestimmen. */
  async lade(puffer: ArrayBuffer, probe?: { expressId: number; globalId: string }) {
    await this.anfrage('LOAD_MODEL_BUFFER', puffer, [puffer], 300_000);
    await this.anfrage('SET_TYPE_VISIBILITY', { spaces: true, spatialZones: true });
    this.versatz = 0;
    if (probe?.globalId) {
      const r = await this.anfrage<{ resolved: number[] }>('SELECT_BY_GUID', { guids: [probe.globalId] });
      if (r?.resolved?.length) this.versatz = r.resolved[0] - probe.expressId;
      await this.anfrage('CLEAR_SELECTION');
    }
  }

  private id(expressId: number) {
    return expressId + this.versatz;
  }

  async faerbe(eintraege: { expressId: number; farbe: Farbe }[]) {
    await this.anfrage('RESET_COLORS');
    const karte: Record<string, Farbe> = {};
    for (const e of eintraege) karte[String(this.id(e.expressId))] = e.farbe;
    if (eintraege.length) await this.anfrage('SET_COLORS', { colorMap: karte });
  }

  async isoliere(expressIds: number[] | null) {
    if (!expressIds) {
      await this.anfrage('SHOW_ALL');
      await this.anfrage('FIT_TO_VIEW', {});
      return;
    }
    const ids = expressIds.map((x) => this.id(x));
    await this.anfrage('ISOLATE', { ids });
    await this.anfrage('FIT_TO_VIEW', { ids });
  }

  /** Kamera auf diese Elemente ausrichten, ohne etwas auszublenden. */
  async rahme(expressIds: number[]) {
    await this.anfrage('FIT_TO_VIEW', { ids: expressIds.map((x) => this.id(x)) });
  }

  async auswahlAufheben() {
    await this.anfrage('CLEAR_SELECTION');
  }

  async zeige(globalId: string) {
    const r = await this.anfrage<{ resolved: number[] }>('SELECT_BY_GUID', { guids: [globalId] });
    if (r?.resolved?.length) await this.anfrage('FIT_TO_VIEW', { ids: r.resolved });
  }
}
