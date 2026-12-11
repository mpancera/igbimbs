# IG BIM & Brandschutz – IDS-Checker

Prüft ein IFC-Modell im Browser gegen die Informationsanforderungen der
[IG BIM & Brandschutz](https://www.bim-bs.ch/). Die IDS-Dateien kommen live aus dem
[Swiss Data Dictionary](https://data-dictionary.ch/entwickler) (`/v1/ids/{template}/{datadrop}.ids`).
Wer will, lädt eine eigene IDS-Datei.

**Das Modell verlässt den Rechner nicht.** Lesen und Prüfen laufen in einem Web Worker
mit [IFClite](https://github.com/LTplus-AG/ifc-lite) (`@ifc-lite/parser`, `@ifc-lite/ids`).
Die Seite ist rein statisch und hat keinen Server und keine Datenbank.

Das Repo ist der Grundstein für eine spätere Browser-App für Brandschutzplanende und
die QS-Brandschutz.

## Entwicklung

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # Typprüfung + Build nach dist/
npm run preview    # gebaute Seite ansehen
```

## Direktlinks

`?template=brandschutz&datadrop=uc1` wählt Template und DataDrop vor, zum Beispiel für
Knöpfe auf bim-bs.ch („UC1 prüfen“, „eGov prüfen“ …).

## Wie Ergebnisse eingeteilt werden

| Ergebnis | Bedeutung |
|---|---|
| Nicht erfüllt | Passende Elemente sind vorhanden, mindestens eines erfüllt eine Anforderung nicht |
| Nicht im Modell | Die IDS verlangt das Element (`minOccurs ≥ 1`), das Modell enthält keines |
| Unzulässig | Die IDS verbietet das Element (`maxOccurs = 0`), das Modell enthält es trotzdem |
| Erfüllt | Alle passenden Elemente erfüllen alle Anforderungen |
| Nicht anwendbar | Das Element ist optional und kommt im Modell nicht vor |

**IFC-Fassung tolerant:** Die SwissDD-IDS sind für IFC 4.3 geschrieben. Modelle in IFC 4
oder IFC 2x3 werden trotzdem geprüft und erhalten einen Hinweis statt einer Ablehnung.

## Aufbau

- `index.html`, `src/main.ts` – Oberfläche (ohne Framework)
- `src/swissdd.ts` – Templates und IDS aus dem SwissDD laden
- `src/pruefung.ts` – Prüfung und Aufbereitung des Berichts (deutsch)
- `src/pruefung.worker.ts` – Web Worker, setzt den DOMParser von xmldom
- `src/viewer.ts` – IFClite-Viewer (embed.ifclite.com) im iframe: Modell laden, nach Ergebnis einfärben (rot Mangel, grün erfüllt, Räume halb durchsichtig), Element zeigen, isolieren
- `src/export.ts` – Mängelliste als CSV (Excel, Semikolon) und Bericht als JSON
- `public/_headers` – CSP für Cloudflare Pages. bim-bs.ch darf die Seite einbetten.
- `public/logo.svg` – **Platzhalter**. Durch das Original-Logo der IG ersetzen.

Gestaltung nach bim-bs.ch: Open Sans (lokal über `@fontsource`), Akzent `#DF7100`.

Hosting und Einbindung: [docs/hosting.md](docs/hosting.md).

## Lizenz

MPL-2.0, gleich wie IFClite.
