# G2 — Increment 1: encrypted store wired into the app + Android Keystore adapter

**Gate:** G2 · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**Estado:** ✅ Repositorio cifrado + migración de primer arranque **cableados y verificados en navegador**. Adaptador Android Keystore **compilado en el APK** (runtime en dispositivo pendiente). Sin características de IA (requieren decisión de proxy/presupuesto del propietario).

## Qué se cableó

- `src/app/storage-service.mjs`: abre el repositorio canónico cifrado, gestiona la clave de dispositivo y ejecuta la migración una sola vez (marcador `meta.migratedFromLegacy`), con proveedor de clave intercambiable (web vs Keystore).
- `src/app/bootstrap.mjs`: módulo cargado por `index.html` (`<script type="module">` antes de `</body>`). Lee el `localStorage` heredado, escribe un store separado en **IndexedDB**, expone `window.fc2` y emite `fc2-ready`. Aislado en `try/catch`: un fallo no bloquea la app actual.
- `src/storage/kv.mjs`: `IndexedDbKV` (store canónico web; no `localStorage` para datos clínicos).
- `src/storage/crypto.mjs`: base64 universal (btoa/atob) para navegador y Node; cifrado con clave cruda (`keyCipher`) además de passphrase.
- `android/.../SecureKeyPlugin.java` + `MainActivity.java`: plugin Capacitor que entrega la clave de datos protegida por **Android Keystore** (clave maestra no exportable que envuelve una clave de datos aleatoria; patrón envelope estándar, sin criptografía propia).

## Verificación — navegador (Playwright/Chromium, servido por HTTP)

Sembrado `localStorage` con datos v1 sintéticos (incluye API key, backup y PIN), se cargó `index.html`:

| Comprobación | Resultado |
|---|---|
| Migración puebla el store canónico | profile 1, weight 3, session 2, daylog 1 ✅ |
| Blob en IndexedDB **cifrado** (sin `sk-ant`, `SECRET`, `1234`, nombre) | ✅ (5.5 KB, ilegible) |
| `localStorage` heredado **intacto** (no destructivo) | ✅ `fc_profile` presente |
| App sigue arrancando | ✅ `bootApp`定义, sin errores de módulo |
| Recarga **idempotente** (sin duplicar, sin re-migrar) | ✅ conteos estables; sobrevive incluso al reload del service worker |

## Verificación — Android (compilación)

`npm run apk:debug` → APK construido y firmado (debug). SHA-256 `9a45b7aab7a16418c836080511651d58774dab337d3a26249217eab788f5d5e5`.
- `SecureKeyPlugin` compilado y presente en `classes*.dex` ✅
- `bootstrap.mjs` + los 6 módulos `src/` empaquetados en `assets/public/src/` ✅
- `sw.js` ausente del bundle nativo ✅
- Unit tests: `# pass 25 / # fail 0` (sin regresión tras refactor de cipher) ✅

## Límites honestos

- **Runtime del Keystore no probado** (sin dispositivo/emulador aquí): el plugin compila y está registrado; su comportamiento en ejecución es `DEVICE_TEST_PENDING`. Hasta validarlo en dispositivo, no se afirma que el cifrado nativo esté verificado.
- **Clave web = techo de PWA**: la clave de datos se guarda en IndexedDB; protege contra inspección casual, no contra un atacante con acceso total al dispositivo. La protección respaldada por OS es la ruta Keystore (nativa).
- **Stepping-stone**: la app actual sigue usando `store/load` como fuente de verdad; el store canónico está poblado y consultable (`window.fc2.repo`), pero aún no reemplaza las lecturas/escrituras de la UI. Ese corte es trabajo posterior de G2/G4.
- Sin IA: ingestión/análisis quedan a la espera de la decisión de proxy + presupuesto Anthropic del propietario.

## Trazabilidad tocada
- **N14** (migración PWA→nativo, snapshot cifrado, conteos, sin secretos): PARTIAL — verificado en navegador; preview UI + Keystore en dispositivo pendientes.
- **N13** (offline: lectura/registro sin red): base — store canónico opera sin red (IndexedDB). PARTIAL.
- **A18/A19**: reforzados — clave fuera de plaintext, Keystore envelope compilado, modo recuperación probado.
