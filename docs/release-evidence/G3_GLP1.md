# G3 — Increment 1: GLP-1 episode model + honest longitudinal analytics

**Gate:** G3 · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**Estado:** ✅ Modelo de episodio y analítica sin proyección con **8 pruebas** (56/56 total). Invariantes de seguridad codificadas y probadas, no solo documentadas.

## Episodio GLP-1 (`src/glp1/episode.mjs`)

Invariantes **probadas** (no solo en el prompt):
- **Meta y duración son independientes.** `describeEpisode` expone ambas por separado y `derivedDeadline` / `derivedWeeklyTarget` son **siempre `null`**: la app nunca convierte una meta en fecha límite ni en ritmo semanal. El registro no contiene `targetDate`.
- **Dosis/esquema = transcripción** de una instrucción confirmada por el profesional; nunca autoría, sugerencia ni titulación de la app/IA.
- **Dosis omitida = hecho y nada más** (`taken:false`); no se añade `recommendation/catchUp/nextDose/titration/advice`, y `missedDoseGuidance()` retorna `null` por diseño.
- **Nada hardcodeado:** medicamento, meta y duración son opcionales y provienen de input confirmado; solo `startDate` es obligatorio.
- `adherenceSummary` es descriptivo (total/tomadas/omitidas), nunca un juicio.

## Analítica honesta (`src/analytics/trend.mjs`)

Reemplaza a nivel de modelo los comportamientos inseguros heredados (proyección lineal de peso y placeholders `||75`/`||98`):
- **`trendReport`** reporta solo cambios entre mediciones reales consecutivas; `derivedDeadline` y `requiredWeeklyRate` son **`null` incluso con meta**. **No extrapola** una línea a un peso objetivo ni a una fecha.
- **Datos insuficientes (<2 puntos) → `insufficient:true`** y sin tendencia fabricada (falta ≠ cero ni línea plana).
- **`compareEquivalent`** solo compara mediciones equivalentes (misma métrica, misma unidad, ambas `measured`).
- `weightSeries` ordena por fecha de medición e ignora no-peso / sin fecha.

## Pruebas (`tests/glp1.test.mjs`)
Meta+duración independientes y sin `targetDate`; `startDate` obligatorio, resto opcional; dosis omitida sin consejo; adherencia descriptiva; tendencia con cambios observados y sin deadline/rate; insuficiente→sin tendencia; `weightSeries` ordena/filtra; `compareEquivalent` rechaza unidad/estado/métrica distintos.

## Límites honestos
- Modelo y lógica listos; la **UI de GLP-1** (opt-in A01, alta de episodio, registro de dosis, control semanal visual) es el siguiente incremento.
- El **control semanal con IA** (analyzeWeeklyControl) usará el cliente de IA + estas comparaciones equivalentes; su smoke con API real es parte de G3.

## Trazabilidad tocada
- **A11** (episodio plazo/meta independiente; omisión sin dosis) — probado a nivel de modelo.
- **N02** (dos episodios de distinta duración; sin fecha de meta inferida) — `derivedDeadline` null probado.
- **A08** (ordena por medición) — `weightSeries` ordena por fecha probado.
- **N08** (datos insuficientes: sin falsa tendencia) — `insufficient` probado.
