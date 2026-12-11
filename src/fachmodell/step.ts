// Kleiner STEP-Leser und -Schreiber (ISO 10303-21) für das Brandschutz-Fachmodell.
//
// Bewusst schlank: Das Werkzeug muss nur wenige Entitäten verstehen (Räume,
// Geschosse, Zonen, Beziehungen, Merkmale) und hängt seine eigenen Objekte an
// die unveränderte Originaldatei an. Damit bleibt alles, was es nicht kennt,
// Byte für Byte erhalten.
//
// Der Text wird als windows-1252 dekodiert. So entspricht jedes Byte genau
// einem Zeichen, und Positionen im Text sind zugleich Positionen in der Datei.

export type Wert =
  | null // $
  | '*' // abgeleitet
  | string
  | number
  | boolean
  | { ref: number }
  | { enum: string }
  | { typ: string; wert: Wert }
  | Wert[];

export interface Eintrag {
  id: number;
  typ: string;
  /** Position von `#` in der Datei. */
  start: number;
  /** Position direkt nach dem abschliessenden `;`. */
  ende: number;
  /** Position der öffnenden Klammer der Argumente. */
  argStart: number;
}

export interface StepDatei {
  text: string;
  schema: string;
  eintraege: Map<number, Eintrag>;
  /** Alle IDs eines Typs (Typnamen in Grossbuchstaben). */
  nachTyp: Map<string, number[]>;
  maxId: number;
  /** Position von `ENDSEC;` am Ende des DATA-Abschnitts. */
  datenEnde: number;
}

export function dekodiere(puffer: ArrayBuffer): string {
  return new TextDecoder('windows-1252').decode(puffer);
}

/** Die Datei einmal durchlaufen und für die gewünschten Typen die Positionen merken. */
export function indexiere(text: string, typen: ReadonlySet<string>): StepDatei {
  const schemaTreffer = /FILE_SCHEMA\s*\(\s*\(\s*'([^']*)'/i.exec(text.slice(0, 20_000));
  const schema = (schemaTreffer?.[1] ?? 'UNBEKANNT').toUpperCase();

  const datenBeginn = text.search(/\bDATA\s*;/);
  if (datenBeginn < 0) throw new Error('Die Datei hat keinen DATA-Abschnitt. Ist es eine IFC-Datei (STEP)?');

  const eintraege = new Map<number, Eintrag>();
  const nachTyp = new Map<string, number[]>();
  let maxId = 0;
  let datenEnde = -1;

  const n = text.length;
  let i = datenBeginn + 5;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 35 /* # */) {
      // #123 = TYP ( ... ) ;
      const start = i;
      let j = i + 1;
      let id = 0;
      while (j < n) {
        const d = text.charCodeAt(j);
        if (d < 48 || d > 57) break;
        id = id * 10 + (d - 48);
        j++;
      }
      while (j < n && text.charCodeAt(j) <= 32) j++;
      if (text.charCodeAt(j) !== 61 /* = */) {
        i = j;
        continue;
      }
      j++;
      while (j < n && text.charCodeAt(j) <= 32) j++;
      const typStart = j;
      while (j < n) {
        const d = text.charCodeAt(j);
        if (!((d >= 65 && d <= 90) || (d >= 97 && d <= 122) || (d >= 48 && d <= 57) || d === 95)) break;
        j++;
      }
      const typ = text.slice(typStart, j).toUpperCase();
      const argStart = text.indexOf('(', j);
      // Bis zum Semikolon ausserhalb von Zeichenketten laufen.
      let k = argStart;
      let inText = false;
      while (k < n) {
        const d = text.charCodeAt(k);
        if (inText) {
          if (d === 39 /* ' */) {
            if (text.charCodeAt(k + 1) === 39) k++;
            else inText = false;
          }
        } else if (d === 39) inText = true;
        else if (d === 59 /* ; */) break;
        k++;
      }
      const ende = k + 1;
      if (id > maxId) maxId = id;
      if (typen.has(typ)) {
        eintraege.set(id, { id, typ, start, ende, argStart });
        let liste = nachTyp.get(typ);
        if (!liste) nachTyp.set(typ, (liste = []));
        liste.push(id);
      }
      i = ende;
      continue;
    }
    if (c === 69 /* E */ && text.startsWith('ENDSEC', i)) {
      datenEnde = i;
      break;
    }
    if (c === 47 /* / */ && text.charCodeAt(i + 1) === 42 /* * */) {
      const zu = text.indexOf('*/', i + 2);
      i = zu < 0 ? n : zu + 2;
      continue;
    }
    i++;
  }
  if (datenEnde < 0) throw new Error('Das Ende des DATA-Abschnitts (ENDSEC) fehlt. Die Datei ist unvollständig.');
  return { text, schema, eintraege, nachTyp, maxId, datenEnde };
}

/** Argumentliste eines Eintrags lesen. */
export function argumente(datei: StepDatei, id: number): Wert[] {
  const e = datei.eintraege.get(id);
  if (!e) return [];
  const p = new Leser(datei.text, e.argStart);
  const w = p.wert();
  return Array.isArray(w) ? w : [];
}

class Leser {
  constructor(
    private s: string,
    private i: number,
  ) {}

  private leer() {
    while (this.i < this.s.length && this.s.charCodeAt(this.i) <= 32) this.i++;
  }

  wert(): Wert {
    this.leer();
    const c = this.s[this.i];
    if (c === '(') {
      this.i++;
      const liste: Wert[] = [];
      this.leer();
      if (this.s[this.i] === ')') {
        this.i++;
        return liste;
      }
      for (;;) {
        liste.push(this.wert());
        this.leer();
        const d = this.s[this.i++];
        if (d === ')') return liste;
        if (d !== ',') throw new Error(`STEP: unerwartetes Zeichen «${d}»`);
      }
    }
    if (c === '$') {
      this.i++;
      return null;
    }
    if (c === '*') {
      this.i++;
      return '*';
    }
    if (c === '#') {
      this.i++;
      const m = /^\d+/.exec(this.s.slice(this.i, this.i + 20))!;
      this.i += m[0].length;
      return { ref: Number(m[0]) };
    }
    if (c === "'") {
      this.i++;
      let roh = '';
      for (;;) {
        const zu = this.s.indexOf("'", this.i);
        if (zu < 0) throw new Error('STEP: Zeichenkette ohne Ende');
        roh += this.s.slice(this.i, zu);
        this.i = zu + 1;
        if (this.s[this.i] === "'") {
          roh += "'";
          this.i++;
        } else break;
      }
      return textLesen(roh);
    }
    if (c === '.') {
      const zu = this.s.indexOf('.', this.i + 1);
      const name = this.s.slice(this.i + 1, zu);
      this.i = zu + 1;
      if (name === 'T') return true;
      if (name === 'F') return false;
      return { enum: name };
    }
    if (c === '"') {
      const zu = this.s.indexOf('"', this.i + 1);
      const roh = this.s.slice(this.i + 1, zu);
      this.i = zu + 1;
      return roh;
    }
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i, this.i + 80));
    if (m) {
      this.i += m[0].length;
      this.leer();
      if (this.s[this.i] !== '(') throw new Error(`STEP: Typ ${m[0]} ohne Wert`);
      this.i++;
      const w = this.wert();
      this.leer();
      this.i++; // )
      return { typ: m[0].toUpperCase(), wert: w };
    }
    const z = /^[-+0-9.Ee]+/.exec(this.s.slice(this.i, this.i + 40));
    if (!z) throw new Error(`STEP: unerwartetes Zeichen «${c}»`);
    this.i += z[0].length;
    return Number(z[0]);
  }
}

/** STEP-Kodierung einer Zeichenkette auflösen (\X2\…\X0\, \X\hh, \S\). */
export function textLesen(roh: string): string {
  if (!roh.includes('\\')) return roh;
  return roh
    .replace(/\\X2\\((?:[0-9A-F]{4})+)\\X0\\/gi, (_, h: string) =>
      String.fromCharCode(...(h.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16))),
    )
    .replace(/\\X4\\((?:[0-9A-F]{8})+)\\X0\\/gi, (_, h: string) =>
      String.fromCodePoint(...(h.match(/.{8}/g) ?? []).map((x) => parseInt(x, 16))),
    )
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (_, z: string) => String.fromCharCode(z.charCodeAt(0) + 128))
    .replace(/\\\\/g, '\\');
}

/** Zeichenkette für STEP schreiben: ASCII bleibt, alles andere als \X2\. */
export function textSchreiben(s: string): string {
  let aus = "'";
  let x2 = '';
  const flush = () => {
    if (x2) aus += `\\X2\\${x2}\\X0\\`;
    x2 = '';
  };
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 32 && c < 127) {
      flush();
      if (c === 39) aus += "''";
      else if (c === 92) aus += '\\\\';
      else aus += s[i];
    } else if (c >= 127) {
      x2 += c.toString(16).toUpperCase().padStart(4, '0');
    }
  }
  flush();
  return aus + "'";
}

export function optText(s: string | undefined | null): string {
  return s && s.trim() ? textSchreiben(s.trim()) : '$';
}

export function referenzen(w: Wert): number[] {
  if (Array.isArray(w)) return w.flatMap(referenzen);
  if (w && typeof w === 'object' && 'ref' in w) return [w.ref];
  return [];
}

export function alsText(w: Wert | undefined): string | undefined {
  if (typeof w === 'string') return w;
  if (w && typeof w === 'object' && 'typ' in w) return alsText(w.wert);
  if (typeof w === 'number' || typeof w === 'boolean') return String(w);
  if (w && typeof w === 'object' && 'enum' in w) return w.enum;
  return undefined;
}

// ---------- IFC-GlobalId ----------

const ZEICHEN = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/** Neue IFC-GlobalId (128 Bit Zufall, 22 Zeichen). */
export function neueGlobalId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  // Erstes Zeichen: oberste 2 Bit, danach je 6 Bit.
  let bits = BigInt(0);
  for (const x of b) bits = (bits << BigInt(8)) | BigInt(x);
  let aus = '';
  for (let i = 0; i < 22; i++) {
    const shift = BigInt((21 - i) * 6);
    aus += ZEICHEN[Number((bits >> shift) & BigInt(63))];
  }
  return aus;
}
