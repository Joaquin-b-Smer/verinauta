# Videos explicativos de la Guía Rápida

Colocá acá tus grabaciones de pantalla para que aparezcan automáticamente en el modal **Guía Rápida** (`¿Cómo bajar mis datos?`) de VeriNauta.

## Nombres de archivo esperados

| Pestaña en la guía | Archivo principal (MP4) | Alternativa opcional (WebM) |
| --- | --- | --- |
| **Celular** (iOS / Android) | `guia-celular.mp4` | `guia-celular.webm` |
| **PC / Web** | `guia-pc.mp4` | `guia-pc.webm` |

> Si alguno de los archivos todavía no está en esta carpeta, VeriNauta muestra automáticamente un aviso prolijo en su lugar sin romper la guía escrita.

## Recomendaciones de formato

- **Formato:** `.mp4` codificado en **H.264 (`avc1`)** + audio AAC (o sin audio si es un video silencioso), compatible con todos los navegadores y con ejecución local (`file://`).
- **Orientación:** el reproductor se adapta tanto a videos **verticales (9:16)** para Celular como **horizontales (16:9)** para PC.
- **Peso sugerido:** idealmente menor a **5–10 MB** por video (30–60 segundos en 720p a 30 fps) para que cargue al instante en producción.
- **Compresión rápida con FFmpeg (opcional):**

```bash
ffmpeg -i grabacion-original.mp4 -vcodec libx264 -crf 26 -preset medium -movflags +faststart -an videos/guia-celular.mp4
```

*(Quitá `-an` si tu video tiene narración con audio.)*
