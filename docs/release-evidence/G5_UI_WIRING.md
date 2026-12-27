# G5 — Feature UI wired to the canonical store

**Gate:** G5 · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**APK de prueba:** `FitCoach-2.0.0-debug.apk` · SHA-256 `da5a25f7bfadc21fa96f65fadd8c669ec52441f28db287ebc60dcaa22cd19ea1` (debug-signed, NO producción).

## Qué se construyó y verificó (headless, sin IA real)

### Panel Salud / GLP-1 (`screen-health`, tarjeta en Inicio)
- Opt-in desactivado por defecto; desactivarlo **conserva** los datos (sin borrado).
- Crear episodio: fecha de inicio, medicamento, meta en texto libre, duración opcional en semanas. **Meta y duración son independientes**; la UI declara que no se deriva fecha límite ni ritmo semanal.
- Registro de dosis (fecha + tomada) con conteo de adherencia (solo hechos; una dosis omitida **no** genera consejo de recuperación).
- Tendencia de peso **observada** vía `src/analytics.trendReport`: cambio neto entre mediciones reales, sin proyección de fecha de meta ni ritmo prometido; "insuficiente" con menos de dos puntos.
- Todos los datos viven en el **almacén cifrado** (`fc2.repo`), no en localStorage plano.

### Documentos / ingesta (`screen-docs`, tarjeta en Inicio)
- Subir PDF/imagen → `src/ingestion.buildExtractionRequest` → llamada a Anthropic con la clave **del dispositivo** vía `src/ai/client` → `parseExtraction` (sanitiza, exige **cita textual** por observación) → confirmación **por ítem** del usuario → `confirmObservations` persiste como `REPORTED`.
- Divulgación visible: los datos del documento se envían a Anthropic; **nada se guarda sin confirmación**.

### Endurecimiento del camino de IA en vivo
- `_scrubAiContent` aplicado en los 3 puntos donde se parsea la respuesta del modelo (`generateWorkouts`, flujo diario combinado, helper `scoreDay`): elimina campos compensatorios/déficit (`compensate`/`compensation`/`deficit`/`burnTarget`/`caloriesBurned`/`kcalBurn`/`kcal_net`) y pasa cada string por `guardrails.sanitizeText`. Preserva `estimatedKcal` (estimación etiquetada) y rangos de reps.

## Verificación
- `health_smoke.cjs` (Playwright): opt-in → episodio → dosis → tendencia observada; un `<script>` en el nombre del medicamento se **sanitiza** fuera del DOM; episodio y dosis **persisten tras recargar**; la confirmación de ingesta guarda una observación `REPORTED` con su cita. **PASS**.
- `scrub_check.cjs`: payload con `<script>`, `compensate`, `deficit`, `caloriesBurned` → claves prohibidas eliminadas, script quitado, `estimatedKcal`/reps intactos. **PASS**.
- `ui_smoke.cjs` + `secure_key_check.cjs`: **PASS** (sin NaN/errores JS; clave solo cifrada). Unit tests **75/75**.

## Pendiente de dueño (no verificable de forma autónoma)
- **Dirección visual G5 ("Performance Intelligence"):** decisión del dueño. Los paneles usan los tokens/estilo actuales de la app para ser funcionales; el restyle completo espera tu criterio visual.
- **N10 — smoke de API real:** requiere tu clave Anthropic en el dispositivo (extracción de documentos y generación).
- **N12/N15 — prueba en dispositivo / upgrade 1.1.0→2.0.0:** `DEVICE_TEST_PENDING`.
- **Firma de release:** `SIGNING_PENDING` — el APK es debug; la clave de producción requiere custodia del dueño.
