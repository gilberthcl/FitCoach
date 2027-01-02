# G5 — Rediseño visual (contrato GPT/ChatGPT) · evidencia

**Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-28
**Estado:** ✅ Contrato visual aplicado a todas las pantallas e integrado en el `index.html` existente. APK debug reconstruido y firmado. **Aceptación visual: pendiente, la realiza ChatGPT** comparando estas capturas con la referencia HTML entregada.

## Mandato (del handoff)

Reproducir la identidad, composición, colores, tipografía, componentes, dimensiones y jerarquía del prototipo HTML como **contrato de implementación** (no inspiración), integrando el CSS dentro del `index.html` existente, **sin** reemplazar la app por el prototipo ni modificar su lógica funcional, almacenamiento, motor de rutinas, procesamiento de documentos, módulo GLP-1 o integración con Anthropic. Eliminar estilos previos incompatibles. No introducir patrones visuales propios, degradados, tarjetas extra, colores alternativos ni componentes decorativos. Aplicar a todas las pantallas.

## Qué se hizo

- **Tokens:** los nombres de token heredados se remapearon a la paleta del contrato (grafito-verde plano) y se añadieron los tokens semánticos, radios, espaciado y tipografía del contrato. Lima `#D8EEA7` = acción/selección/posición actual, **nunca** recompensa por pérdida de peso. Sin rojo para estados de salud.
- **CSS de componentes del contrato** integrado en la hoja de estilos única del `index.html` (sin framework, sin CDN): `btn/panel/list/stat-strip/hero/week-grid/episode/weight-panel/chart/tabs/field/nav/choice`, etc. Se conservó el mecanismo propio `.screen`/`showScreen`.
- **Sprite SVG** del contrato y **una sola barra de navegación inferior** de 5 destinos (Hoy/Entreno/Salud/Datos/Perfil) con `aria-current`, oculta en pantallas inmersivas.
- **Purga del tema anterior:** se eliminaron degradados violeta, glows radiales, blur tipo glass y texto blanco sobre lima (contraste nulo). El PIN perdió su fondo con degradado púrpura. Sin degradados, glow ni glass en ninguna pantalla.
- **Pantallas portadas:** Home, **Entreno** (destino real nuevo), Salud (GLP-1), Documentos, Datos (Stats, 5 pestañas), Perfil, + flujos Onboarding, PIN, Check-in (Wizard), Feedback, Player.

## Preservación de lógica (sin cambios funcionales)

- Se conservaron IDs, listeners y funciones reales (`openWizard`, `handleStartWorkout`, `glp1CreateEpisode/AddDose`, `docsExtract/confirm`, `exportData/importData`, `saveApiKey/testApiKey`, `toggleProfWday`, `switchStatsTab`, renderers). Solo se reescribió el **markup** que cada render emite.
- **Almacenamiento, motor de rutinas, ingesta de documentos, módulo GLP-1 e integración con Anthropic: intactos.**
- Verificación automatizada tras el rediseño: **75/75 pruebas unitarias**, `health_smoke` + `secure_key_check` + `scrub` **PASS** (cifrado de clave, sin datos fabricados, sin proyección de fechas, sin consejo de recuperación por dosis omitida).

## Alineación de seguridad reforzada en el rediseño

- El IMC en Perfil se muestra **neutro e informativo** (gris), sin color de alarma, y se eliminaron las filas de proyección «IMC objetivo» y «kg hasta tu meta».
- Salud: la meta y la duración del episodio son **independientes**; el medidor de semanas es contexto, no una cuenta regresiva; el peso se muestra **medido, sin proyección**; una dosis omitida **no** genera consejo de recuperación. Ningún estado de salud usa rojo.
- Días de descanso en Entreno muestran recuperación, no presión por entrenar.

## Capturas (app real renderizada, 390×844 @2x)

`docs/release-evidence/g5-screens/` — una por pantalla:

| # | Pantalla | Archivo |
|---|----------|---------|
| 1 | Home (Hoy) | `1-home.png` |
| 2 | Datos (Stats) | `2-stats.png` |
| 3 | Perfil | `3-profile.png` |
| 4 | Salud (GLP-1) | `4-health.png` |
| 5 | Documentos | `5-docs.png` |
| 6 | Onboarding | `6-onboarding.png` |
| 7 | PIN | `7-pin.png` |
| 8 | Check-in (Wizard) | `8-wizard.png` |
| 9 | Feedback | `9-feedback.png` |
| 10 | Entreno (train) | `10-train.png` |
| 11 | Player | `11-player.png` |

> Nota de método: las capturas se toman del `dist/` empaquetado servido en local con Chromium headless a tamaño de teléfono. El mismo `dist/` es el que `cap copy` introduce en el APK (ver `G1_BUILD.md`, SHA `c2e8e7e7…`). La verificación de arranque **en un Android físico** sigue siendo del propietario (N12), igual que la prueba de clave real contra `api.anthropic.com` (N10) y la de upgrade/persistencia (N15).

## Límites honestos / nits conocidos

- **Stats (Datos):** la barra de 5 pestañas y las tarjetas-resumen se adoptaron al tema; los paneles internos (calendario, gráficos de hábitos, insignias) conservan su render y heredan el tema, no se re-componentizaron pieza a pieza.
- **Player:** la fila de controles secundarios puede solaparse en ciertos pasos (p. ej. prep) a 390 px de ancho — comportamiento **previo al rediseño**, no un cambio de color del contrato; funcional.
- Aceptación visual final: **la decide ChatGPT** contra la referencia HTML. Este documento no la da por hecha.
