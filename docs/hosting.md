# Hosting: Cloudflare Pages unter ids.bim-bs.ch

## 1. Cloudflare Pages

1. Cloudflare → Workers & Pages → *Create* → *Pages* → *Connect to Git* → `mpancera/igbimbs`.
2. Build-Einstellungen:
   - Framework preset: *None* (oder Vite)
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Production branch: `main`
3. Nach dem ersten Build ist die Seite unter `https://<projekt>.pages.dev` erreichbar.

## 2. Eigene Adresse bei cyon

Die Domain bim-bs.ch liegt bei cyon (Nameserver `ns1–3.dns-zonen.ch`), also bleibt
die DNS dort.

1. Cloudflare Pages → Projekt → *Custom domains* → `ids.bim-bs.ch` hinzufügen.
   Cloudflare zeigt den Zielnamen an (`<projekt>.pages.dev`).
2. my.cyon.ch → bim-bs.ch → **DNS-Editor** → neuer Eintrag:
   - Typ `CNAME`, Name `ids`, Ziel `<projekt>.pages.dev`, TTL Standard
3. Zurück in Cloudflare auf *Verify* klicken. Das Zertifikat kommt automatisch,
   meist innerhalb weniger Minuten.

Die Website selbst (ClubDesk) ist davon nicht betroffen, weil nur die Subdomain `ids` dazukommt.

## 3. Einbindung in ClubDesk

**Empfohlen: Link oder Knopf** auf der Seite „Ergebnisse“ (oder einer eigenen Seite „IDS-Checker“):

```
https://ids.bim-bs.ch/?template=brandschutz&datadrop=uc1
```

Mit Direktlinks je Informationslieferung, zum Beispiel `datadrop=uc2`, `uc3`, `uc4` oder `egov`.

**Alternativ iframe**, wenn ClubDesk einen HTML-Block zulässt:

```html
<iframe src="https://ids.bim-bs.ch/" style="width:100%;height:1400px;border:0" title="IDS-Checker"></iframe>
```

`public/_headers` erlaubt die Einbettung nur durch bim-bs.ch. Im iframe ist Drag-and-drop
weniger bequem, und der Druckbericht druckt die ganze ClubDesk-Seite mit. Deshalb ist der
Link die robustere Lösung.
