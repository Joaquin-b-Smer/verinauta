# VeriNauta by JoApps

Microaplicación web 100% local (sin backend ni login en Instagram) parte del ecosistema **[JoApps](https://joapps.com.ar)** junto a **PDFNauta**, **StemNauta** y **ConverNauta**.

- **Producción:** `https://verinauta.joapps.com.ar`
- **Local:** hacé doble clic en `index.html` (no requiere servidor ni instalación).

## Funcionalidades principales

- **Quién no te sigue (`.ZIP`, JSON, HTML o pegado manual):** lee el `.ZIP` oficial de Instagram en streaming sin cargar fotos/videos en memoria; soporta archivos divididos (`followers_1..N`) y ambos formatos de Meta.
- **Conexiones ocultas + Alerta de Mejores Amigos + Filtro por antigüedad:** detecta cuentas en tus Mejores Amigos que ya no te siguen, dejados de seguir recientes, bloqueados, restringidos e historias ocultas, más filtro por antigüedad (+6 meses, +1 año, +2 años).
- **Comparador de 2 `.ZIP`:** compará una exportación anterior y una reciente para detectar quién te dejó de seguir, nuevos seguidores y posibles cambios de `@usuario` o cuentas desactivadas.
- **Sorteo IG transparente + Placa 9:16 para Historias:** selección criptográfica con `crypto.getRandomValues`, validación automática de seguidor y certificado vertical `1080×1920` PNG descargable.
- **Guía rápida con videos explicativos locales:** pestañas **Celular** (`videos/guia-celular.mp4`) y **PC / Web** (`videos/guia-pc.mp4`).
- **SEO & Ecosistema JoApps:** `robots.txt`, `sitemap.xml`, `manifest.webmanifest`, `og-cover.png`, JSON-LD (`WebApplication` + `FAQPage`), `hreflang` ES/EN (`/en`), Google Analytics (`G-NTQG78DG1S`) y modo oscuro/claro.

## Deploy en GitHub + Cloudflare Pages

Proyecto 100% estático (sin paso de build):

- **Framework preset:** `None`
- **Build command:** *(vacío)*
- **Build output directory:** `.` (o `/`)
- **Custom domain:** `verinauta.joapps.com.ar`
- Incluye `_headers` (seguridad + caché) y `_redirects` (`/en` → `index.html` con HTTP `200`).
