# G2 — Increment 2: in-app AI client (no proxy), guardrails, consent

**Gate:** G2 (habilita G2 ingestión y G3 análisis) · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**Estado:** ✅ Cliente de IA en la app, gestor de clave, guardrails y consentimiento con **40 pruebas unitarias en verde** (15 nuevas). Arquitectura **sin proxy** (ADR-0002): clave del usuario en el store cifrado, llamadas directas a Anthropic. Sin llamadas reales todavía (sin UI; smoke con API real = G3).

## Módulos (`src/ai/`)

| Módulo | Qué hace |
|---|---|
| `keys.mjs` | Gestor de clave: `setApiKey/getApiKey/hasApiKey/clearApiKey`; la clave vive **solo** en el store cifrado (record `settings_secrets`); `redactForExport` la elimina de cualquier backup/exportación; heurística de formato. |
| `client.mjs` | Cliente Anthropic Messages directo (`x-api-key`, `anthropic-version`, `anthropic-dangerous-direct-browser-access`), `AbortController` para timeout, **estados de error diferenciados** (`no_key/auth/rate_limit/server/timeout/network/bad_response`). La clave **nunca** aparece en un error/throw/log. `fetchImpl` inyectable. |
| `guardrails.mjs` | `parseModelJson` (quita fences/basura), `sanitizeText` (anti-XSS), `assertShape` (tipos/enums/límites), `filterByAllowedIds` (descarta hallazgos con referencias inexistentes), `flagsMedicalDirective` (red secundaria contra instrucciones de dosis). |
| `consent.mjs` | Puerta de consentimiento por ámbito (`ai_analysis`, `doc_ingestion`), revocable; `assertConsent` lanza `ConsentRequiredError`. |
| `system-prompt.mjs` | Instrucción de sistema base obligatoria (doc 04) + capas por tarea; documento/usuario = dato no confiable; nunca dosis/diagnóstico; idioma del perfil. |

## Pruebas (`tests/ai.test.mjs`, dentro de `npm test` → 40/40)

- Clave: set/get/clear; **no aparece en plaintext** en el blob del KV; `redactForExport` la quita; heurística de formato.
- Cliente (fetch simulado): cabeceras correctas (incl. browser-access); `no_key` sin clave; mapeo 401/403→auth, 429→rate_limit, 5xx→server, 418→bad_response; throw de red→network, abort→timeout; **la clave nunca está en el texto del error**.
- Guardrails: `parseModelJson` con fences/ruido/invalid; `sanitizeText` neutraliza `<img onerror>`; `assertShape` rechaza enum/limite/faltante; `filterByAllowedIds` descarta referencias desconocidas o ausentes; `flagsMedicalDirective` detecta "sube la dosis"/"increase your dose".
- Consentimiento: bloquea hasta conceder, revocable.
- System prompt: contiene las reglas no negociables (dato no confiable, nunca dosis/titulación) y añade la capa de tarea.

## Límites honestos

- **Sin llamadas reales a Anthropic** en este incremento (no hay UI de clave/consentimiento aún, y no se gasta presupuesto). Smoke test con una API real + datos sintéticos = G3 (N10).
- El cliente es una librería; la **UI** (pantalla de clave, pantalla de consentimiento con qué datos se envían, primera función: ingestión o chat) es el siguiente incremento.
- Guardrails son deterministas y del lado de la app; `flagsMedicalDirective` es una **red secundaria**, no la única defensa (lo es el system prompt + no ejecutar acciones).
- CORS/browser-access se validará al ejecutar contra la API real en dispositivo/navegador (G3).

## Trazabilidad tocada
- **A16** (consentimiento denegado/revocado) — base probada (consent.mjs). Offline/no-reenvío: G2/G3.
- **A17** (XSS en nombres/IA no ejecuta) — `sanitizeText` probado; archivo/ingestión malicioso G2.
- **N09 / A12** (IA inventa IDs, pide cambio de dosis, inyección) — `assertShape`, `filterByAllowedIds`, `flagsMedicalDirective`, prompt base; integración G3.
- **A22 / N19** (IA fallida no confirma; error sanitizado; sin proxy) — estados de error del cliente probados.
