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

## Fachmodell Brandschutz (`/brandschutz.html`)

Zweites Werkzeug: Brandabschnitte und Fluchtwege im Architekturmodell anlegen, Räume
zuordnen, Anforderungen erfassen und als IFC speichern. Grundlage ist die Präsentation
«Anforderungsmodell Brandschutz» (IG BIM&BS, Roundtable 30.10.2024) und das
SwissDD-Template `brandschutz`.

1. IFC 4 / IFC 4.3 mit Räumen laden (bleibt im Browser).
2. Abschnitt anlegen: Art (Brandabschnitt F…, Fluchtweg horizontal FK…, vertikal FT…), Name, Langname.
3. Räume zuordnen: Klick im Modell oder Haken in der Liste. Ein Raum gehört zu genau einem Abschnitt.
4. Anforderungen (EI/R) erfassen, als IFC speichern, im IDS-Checker prüfen.

Abbildung im IFC:

| Was | IFC |
|---|---|
| Abschnitt | `IfcSpatialZone`, `Name` = F01, `LongName`, `PredefinedType` = `FIRESAFETY` |
| Räume im Abschnitt | `IfcRelReferencedInSpatialStructure` (Zone → Räume) |
| Abschnitt im Geschoss | `IfcRelReferencedInSpatialStructure` (Geschoss → Zonen), ohne Räume am Gebäude |
| Anforderungen | `CHIBB_SpatialZoneCommon` (FireRatingReq, FireRatingLoadBearing), `CHIBB_FireCompartmentRequirements` (FireRatingWalls, FireRatingSlabs, FireRatingOpenings, FireRatingConstruction, EscapeRouteType aus der Art), `Pset_SpaceOccupancyRequirements.OccupancyType` |

Die Merkmale stehen an einer Stelle: `src/fachmodell/merkmale.ts`.

**Verlustfrei:** Die Originaldatei wird nicht neu geschrieben. Neue Objekte kommen vor das
`ENDSEC;` des DATA-Abschnitts. Liegen schon Brandabschnitte (FIRESAFETY) im Modell, werden
sie gelesen und beim Speichern samt ihren Beziehungen und Merkmalgruppen ersetzt. Andere
Zonen bleiben unberührt. IFC 2x3 kennt keine `IfcSpatialZone` und wird abgelehnt.

Ungespeicherte Arbeit hält der Browser als Entwurf (localStorage, pro Dateiname und Grösse).

Rundlauf-Test: `npm run test:fachmodell -- modell.ifc` (lesen, schreiben, erneut lesen, ändern, schreiben, Verweise prüfen).

Noch nicht enthalten (nächste Schritte): Anforderungen auf Wände und Türen an
Abschnittsgrenzen ableiten (Folie 11), Symbole wie Handfeuerlöscher und Fluchtwegpfeile
(Folie 13), eigene Geometrie der Zone, Fachmodell als separate Datei.

## Aufbau

- `index.html`, `src/main.ts` – Oberfläche (ohne Framework)
- `src/swissdd.ts` – Templates und IDS aus dem SwissDD laden
- `src/pruefung.ts` – Prüfung und Aufbereitung des Berichts (deutsch)
- `src/pruefung.worker.ts` – Web Worker, setzt den DOMParser von xmldom
- `src/viewer.ts` – IFClite-Viewer (embed.ifclite.com) im iframe: Modell laden, nach Ergebnis einfärben (rot Mangel, grün erfüllt, Räume halb durchsichtig), Element zeigen, isolieren
- `brandschutz.html`, `src/fachmodell/` – Werkzeug Fachmodell Brandschutz (`step.ts` STEP lesen/schreiben, `modell.ts` Abbildung ins IFC, `merkmale.ts` Merkmale und Farben, `main.ts` Oberfläche)
- `src/export.ts` – Mängelliste als CSV (Excel, Semikolon) und Bericht als JSON
- `public/_headers` – CSP für Cloudflare Pages. bim-bs.ch darf die Seite einbetten.
- `public/logo.svg` – **Platzhalter**. Durch das Original-Logo der IG ersetzen.

Gestaltung nach bim-bs.ch: Open Sans (lokal über `@fontsource`), Akzent `#DF7100`.

Hosting und Einbindung: [docs/hosting.md](docs/hosting.md).

## Lizenz

MPL-2.0, gleich wie IFClite.
