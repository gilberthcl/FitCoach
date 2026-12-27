# G2 — Increment 4: secure API-key cutover + consent (app wiring)

**Gate:** G2 · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**Estado:** ✅ La app guarda la clave del usuario **solo cifrada** en el store canónico; **nunca en texto plano**. Verificado headless. Corrige además una carrera de escritura en el repositorio. **75 pruebas en verde.**

## Qué cambió (`index.html` + `src/storage/repository.mjs`)

- **`store()`** nunca escribe `apiKey` dentro de `fc_profile`: al persistir el perfil elimina la clave (garantía central, sin depender de cada llamador). La clave vive **en memoria** para la sesión y **cifrada** en el store `fc2` (`fc2.lib.aiKeys.setApiKey`).
- **`persistApiKeySecure(key)`**: guarda cifrado, mantiene en memoria y **purga** cualquier `fc_apikey_backup` heredado en texto plano.
- **Hidratación** desde el store cifrado en `fc2-ready` y al arrancar; el input del perfil se rellena desde ahí.
- **Eliminada** la restauración de clave desde `fc_apikey_backup` (texto plano) y su preservación en el borrado de datos; el onboarding ya no lee/escribe esa copia.
- **Consentimiento**: al guardar la clave se registra `ai_analysis` vía `fc2.lib.consent`; el modal muestra una **divulgación clara** (clave cifrada en el dispositivo; al usar IA los datos se envían directamente a Anthropic; el registro manual funciona sin clave ni conexión). Se corrigió la afirmación falsa "gratuita" (la API de Anthropic tiene costo).
- **Repositorio — serialización de commits**: `commit()` ahora encola las escrituras. Antes, dos commits concurrentes (clave + consentimiento) clonaban el mismo snapshot y el último ganaba, **perdiendo** una escritura. Arreglado y con regresión probada.

## Verificación (headless, Playwright/Chromium sobre HTTP)

`secure_key_check.cjs`: tras guardar la clave por el puente seguro y recargar la página →
- `fc_profile` **no contiene** la clave; **no** existe `fc_apikey_backup`;
- la clave vuelve en memoria **desde el store cifrado** (`fc2.lib.aiKeys.getApiKey` = la clave);
- el consentimiento **persiste**; sin errores de página.

`ui_smoke.cjs`: home/stats/profile sin NaN/undefined ni errores JS.
Unidad: 75/75, incluyendo `commit` concurrente sin pérdida de datos y cola que no se atasca ante un commit que lanza.

## Límites honestos
- **Sin llamada real a Anthropic todavía** (requiere que el propietario introduzca su clave real); el smoke de la API real sigue pendiente (N10).
- Los sitios de llamada de IA aún leen `profile.apiKey` (en memoria, hidratada del store cifrado); la ruta de red en sí no cambió.
- El cifrado real en reposo del store ya estaba probado a nivel de módulo (`crypto.test.mjs`/`ai.test.mjs`); aquí se prueba que la **app** escribe en el store cifrado y no en `fc_profile`.

## Trazabilidad tocada
- **A18** (sin credenciales en texto plano; clave solo en store cifrado) — **app** verificada (no en `fc_profile`/backup); escaneo de APK/logs sigue en G6.
- **A16 / N22** (consentimiento antes de enviar; revocable, por ámbito) — registro de consentimiento + divulgación en la app; revocación/offline en incrementos de UI siguientes.
