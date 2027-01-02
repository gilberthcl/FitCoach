# G1 — Increment 1: Android build pipeline (installable debug APK)

**Gate:** G1 (foundations) · **Rama:** `feature/fitcoach-2.0` · **Fecha:** 2026-12-27
**Estado:** ✅ Build Android reproducible verificado (debug). Firma de release `SIGNING_PENDING`. Prueba en dispositivo `DEVICE_TEST_PENDING` (propietario).

Esta es la pieza de mayor riesgo del programa (¿se puede construir y firmar un APK en este entorno?) y se ha **desbloqueado y probado**. No sustituye el resto de G1 (dominio/almacenamiento/migración + retirada de comportamientos inseguros), que continúa como Incremento 2.

## Qué se hizo (reproducible)

1. Provisión del SDK Android (`scripts/provision-android-sdk.sh`): command-line tools, platform-tools, `platforms;android-35`, `build-tools;35.0.0`. `apksigner`, `aapt2`, `adb` presentes.
2. Proyecto Capacitor 7.6.11: `package.json`, `capacitor.config.json` (appId `io.github.gilberthcl.fitcoach`, webDir `dist`, androidScheme https), `scripts/build-web.mjs`.
3. `dist/` ensamblado desde la web actual; **SW deshabilitado solo en nativo** vía `Capacitor.isNativePlatform()`; `sw.js` no se incluye en el bundle nativo.
4. `npx cap add android` → proyecto Gradle. `versionName 2.0.0`, `versionCode 20000`.
5. `./gradlew assembleDebug`. Maven Central devolvió HTTP 429 transitorio; reintentos con backoff convergieron (build verde en el 6.º intento en frío; reconstrucción posterior en 1 intento con caché).

## Verificación del APK (evidencia)

Artefacto: `android/app/build/outputs/apk/debug/app-debug.apk` · 4.1 MB · `versionName 2.0.0` / `versionCode 20000`
SHA-256 (rebuild 2026-12-27, con módulos G2–G4): `9afd139e9af97194de6ec168ebcf4beed35f3ae238ba10a15d212881e53550f5`
SHA-256 (rebuild 2026-12-27, con cutover de seguridad pass 1+2): `827616044084166e6f9a25bcf8b52db0cf20f24f1374b998621c4342bb4a58a6`
SHA-256 (rebuild 2026-12-27, con cutover de clave segura + consentimiento): `a8707f476fba53aa4e3bbfeda210748e3390fcd7aedb733fa2c8135951255921`
SHA-256 (rebuild 2026-12-27, Tier-3 limpio + panel GLP-1/ingesta + scrub de salida IA): `da5a25f7bfadc21fa96f65fadd8c669ec52441f28db287ebc60dcaa22cd19ea1` — apksigner verify OK (v1/v2); `versionName 2.0.0` / `versionCode 20000`; plugin SecureKey presente. **Debug-signed, NO apto para producción.**
SHA-256 (rebuild 2026-12-28, **rediseño visual G5 — contrato GPT/ChatGPT**): `c2e8e7e794b5457ab0b1ea9b99afe3b2b758acd51de7042371270c60892d22b9` — apksigner verify exit 0 (v1/v2); `versionName 2.0.0` / `versionCode 20000`; `assets/public/index.html` contiene los marcadores del rediseño (`pi-nav`, `screen-train`, `Entreno`, token lima `#D8EEA7`, `choice-grid-7`). **Debug-signed, NO apto para producción.**
SHA-256 (rebuild 2026-12-28, **remediación auditoría ChatGPT — 14 hallazgos**): `3ed0b2ac83a47102ea88f2c53e317c157eca2d04224432af8f247c0a4c174189` — apksigner verify exit 0; firma `CN=Android Debug`; `versionName 2.0.0` / `versionCode 20000`; `package io.github.gilberthcl.fitcoach`; `AndroidManifest` con `allowBackup=false` + `fullBackupContent`/`dataExtractionRules`. Ver `REMEDIATION.md`. **Debug-signed, NO apto para producción** (firma de release pendiente de custodia del keystore por el propietario). Nota: los APK debug no son reproducibles bit-a-bit (timestamps + clave debug efímera); verificar comparando `assets/public/` con el árbol del repo.
SHA-256 (build previo 2.0.0): `effd81a658884a8246173477701d2f0152f5265aed8bd9d999507c92ef83bbbc`

**Rebuild 2026-12-27:** `apksigner verify` exit 0, **v1=true, v2=true**; los **10 módulos canónicos** (ai/ingestion/glp1/analytics/training/nutrition) están en `assets/public/src/` del APK; el **plugin `SecureKey`** (Android Keystore) está en el dex (`classes4.dex`) y registrado en `MainActivity.onCreate`. Confirma que todo el trabajo G2–G4 ensambla y firma en un APK.

```
apksigner verify --print-certs -v:
  Verified using v1 scheme (JAR signing): true
  Verified using v2 scheme (APK Signature Scheme v2): true
  Number of signers: 1
  Signer #1 certificate DN: C=US, O=Android, CN=Android Debug   <-- clave DEBUG, no producción
  Signer #1 key algorithm: RSA / 2048

aapt2 dump badging:
  package: name='io.github.gilberthcl.fitcoach' versionCode='20000' versionName='2.0.0'
           compileSdkVersion='35'
  minSdkVersion:'23'  targetSdkVersion:'35'
  application-label:'FitCoach'

bundled assets:
  assets/public/index.html   (presente)
  assets/public/manifest.json(presente)
  assets/public/sw.js        (AUSENTE — correcto en nativo)
```

## Matriz de versiones fijada

Node 22 · JDK 21 · Capacitor 7.6.11 · AGP 8.7.2 · compileSdk/target 35 · minSdk 23 · build-tools 35.0.0. Detalle en `BUILD.md`.

## Límites y pendientes honestos

- **Debug-signed**, no distribuible. La firma de release espera la custodia de clave del propietario (ADR-0001 §10). No se generará clave de producción sin coordinación.
- **No ejecutado en dispositivo/emulador en este entorno** (sin AVD ni Android físico). El APK debug se entrega al propietario para sideload y verificación de arranque real (N12). Upgrade/persistencia (N15) requieren dos builds y dispositivo del propietario.
- **Rediseño visual G5 aplicado** (rebuild 2026-12-28): el APK ya incorpora el contrato visual (tema grafito-verde plano, lima = acción, nav de 5 destinos Hoy/Entreno/Salud/Datos/Perfil, tipografía editorial). Capturas de cada pantalla en `docs/release-evidence/` para aceptación independiente por ChatGPT contra la referencia HTML. La retirada de comportamientos inseguros ya estaba en incrementos previos de G4.
- 429 de Maven Central es dependiente del entorno; un mirror/caché interno lo evitaría en CI.

## Trazabilidad tocada

- **N12** (APK firmado y verificable; abre sin navegador): build + firma + verificación **PASS**; instalación en dispositivo real **PENDING (propietario)**.
- **N15** (upgrade Android, firma/ID estables, versionCode↑): base establecida (appId estable, versionCode 20000); verificación **PENDING (propietario, 2 builds)**.
- Resto de G1 (N01, N13, N14, A18, A19, comportamientos inseguros R-SAFE-*): Incremento 2.
