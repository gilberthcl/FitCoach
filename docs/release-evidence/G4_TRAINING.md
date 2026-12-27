# G4 — Increment 1: training engine (catalog-by-ID, safe by construction)

**Gate:** G4 · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**Estado:** ✅ Motor de entrenamiento con **10 pruebas** (65/65 total). La seguridad es **estructural**: lo inseguro no existe en el modelo, no solo se desaconseja en el prompt.

## Motor (`src/training/engine.mjs`)

- **Sin calorías por tiempo:** no existe ninguna función que convierta tiempo/esfuerzo en kcal (se elimina `kcal = elapsed*7` heredado); una prueba verifica que ningún símbolo del motor contiene `calor/kcal/burn`.
- **Catálogo por ID estable** (`CATALOG`, data-driven): sin movimientos ni equipo inventados. `getExercise(id)`.
- **`validatePlan`** rechaza: IDs desconocidos, `sets/reps` fuera de rango, y **campos prohibidos** (`kcal/kcalBurn/caloriesBurned/calories/compensate/compensation/deficit/burnTarget`) tanto en el plan como en cada bloque.
- **Descanso = plan válido de primera clase** (`type:'rest'`, sin bloques); nunca un fallo ni algo que "rompa la racha".
- **`proposeSession`** (determinista, no IA): respeta el equipo disponible, **evita los patrones entrenados en la sesión más reciente** (recuperación), **progresión moderada y acotada** (+1 rep desde el historial, tope 12 y luego nota de carga), y nunca incluye calorías ni compensación.
- **`sanitizeAiPlan`**: descarta bloques con IDs inventados, **elimina campos prohibidos**, y acota `sets/reps`; el resultado siempre pasa `validatePlan`.

## Pruebas (`tests/training.test.mjs`)
Búsqueda por ID; ausencia total de función de calorías; `validatePlan` rechaza ID inválido/rango/compensación/kcal; descanso válido; `proposeSession` respeta equipo, sin kcal, reps acotadas, y es siempre válido; descanso de primera clase; evita patrones recientes; progresión +1 rep tope 12 con nota de carga; `sanitizeAiPlan` descarta inventados y limpia campos prohibidos.

## Límites honestos
- Motor y validación listos; el **player** (T08/T09: cronómetro que no completa series, pausa/reanudar sin doble conteo) y la **UI** (calendario/detalle/feedback) son incrementos siguientes.
- El **catálogo tiene 11 ejercicios semilla**; ampliarlo es data, no código. Los **demos/GIF por ID con permisos de licencia** (T07) quedan pendientes.
- La generación con IA (`proposeTrainingPlan`) usará el cliente de IA + `sanitizeAiPlan`; su smoke con API real es parte de G4.

## Trazabilidad tocada
- **T04** (compensación/HIIT por IMC rechazado) — `validatePlan` rechaza campos de compensación/kcal.
- **T05** (descanso no castiga) — descanso de primera clase.
- **T10** (sin `elapsed*7`) — no existe función de calorías (probado).
- **T13** (IA malformada/IDs inválidos/XSS no se ejecuta) — `sanitizeAiPlan` + sanitización de guardrails.
- **T15** (reglas inseguras eliminadas globalmente) — exclusión estructural + ediciones previas al prompt del monolito.
- **T01/T03/T06/T07** — recuperación por patrón, filtrado por equipo, validación de preferencias, catálogo por ID (base probada; E2E/UI/assets pendientes).
