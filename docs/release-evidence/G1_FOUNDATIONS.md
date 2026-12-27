# G1 — Increment 2: canonical foundations + initial safety remediation

**Gate:** G1 · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**Estado:** ✅ Núcleo de dominio/almacenamiento/migración con **25 pruebas unitarias en verde**; retirada verificada de directivas de IA inseguras. Sin APK nuevo requerido (código no empaquetado aún en la app).

## Módulos nuevos (no tocan el monolito; `src/`)

| Módulo | Qué hace | Pruebas |
|---|---|---|
| `src/domain/records.mjs` | Modelo canónico: estados/procedencia explícitos (`measured/reported/estimated/derived/unknown/not_reported/...`), canonicalización de unidades (masa→kg, longitud→cm), IDs, `SCHEMA_VERSION=2`. Dato ausente = explícito, nunca cero. | `tests/domain.test.mjs` |
| `src/storage/crypto.mjs` | Cifrado autenticado AES-256-GCM con clave derivada por PBKDF2-SHA256 (Web Crypto; igual en WebView y en Node). GCM detecta manipulación. | `tests/crypto.test.mjs` |
| `src/storage/kv.mjs` | Interfaz KV asíncrona + `MemoryKV` (tests) + `WebStorageKV` (app). | — |
| `src/storage/repository.mjs` | Repositorio canónico **transaccional** (blob cifrado único = commit atómico), versionado; fallo de mutador = rollback; blob corrupto/clave errónea = **modo recuperación de solo lectura, nunca reset** (doc 02 §10). | `tests/repository.test.mjs` |
| `src/storage/migration.mjs` | Migración v1→v2 **no destructiva, idempotente, sin secretos** (jamás API key / backup / PIN), sin fabricar sets/reps; kcal heredado solo como estimado-legacy. | `tests/migration.test.mjs` |

## Resultado de pruebas (reproducible: `npm test`)

```
# tests 25
# pass 25
# fail 0
```
Cubre: round-trip de cifrado, rechazo de clave errónea y de ciphertext manipulado, ausencia de
plaintext en el cifrado; canonicalización y rechazo de unidad desconocida, ausente→no_reportado;
commit atómico + recarga cifrada, idempotencia por id, rollback, modo recuperación (clave errónea
y blob corrupto no borran datos); migración: mapea todos los tipos sin pérdida, NUNCA migra
`apiKey`/`fc_apikey_backup`/PIN, no destructiva, idempotente, kcal legacy = estimado, sets/reps
ausentes, caches transitorias omitidas, y persistencia end-to-end en el repositorio cifrado.

Trazabilidad tocada: **A02** (migración) y **A19** (backup/restauración/no-reset) con base probada en unit tests; **A18** (sin credenciales en almacenamiento) reforzada por el test "no migra secretos" y "ciphertext sin plaintext". Verificación completa de A18/A19 a nivel app/APK: G6.

## Remediación de seguridad (ver `SAFETY_REMEDIATION.md`)

Retiradas y **verificadas por arranque headless** (Playwright/Chromium, sin errores de página ni
consola): directivas de IA "burn 3-5x", "biggest calorie-burning", "shorter rest = more fat burn",
objetivos de kcal, ejercicio compensatorio ("add extra metabolic exercise to offset"), y puntuación
nutricional punitiva ("no dinner +10", "ate out -15", bonos por déficit) → sustituidas por principios
de entrenamiento y revisión del día no punitivos. Placeholders de peso fijos (75/98 kg) → `—`.
Los contratos JSON que la UI parsea no cambian. El resto de comportamientos inseguros (kcal=elapsed*7,
proyección lineal, fallbacks ||75/||98, wizard de kcal, preset de 3 variantes) está **entrelazado con
el motor/registro/UI que G4 reconstruye** y se retira allí; queda registrado por riesgo y test.

## Límites honestos

- Estos módulos son el **núcleo**; aún no están cableados dentro de `index.html` (la app sigue usando `store/load`). El cableado (leer/escribir vía repositorio cifrado, ejecutar migración en el primer arranque) es parte de G2 junto al adaptador Android de almacenamiento seguro (Keystore).
- Las pruebas son unitarias con fixtures sintéticos (`tests/fixtures/legacy.mjs`), claramente etiquetados; sin datos reales.
- La remediación de seguridad está en la rama; `main` (PWA en producción) no cambia hasta aprobación de merge.
