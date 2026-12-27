# G0 — Baseline, entorno y decisiones de arquitectura

**Gate:** G0 (Baseline) · **Rama:** `feature/fitcoach-2.0` · **Base:** `main @ e20589886da9eef7ac77253214940c5c17cc80b0` (v1.1.0)
**Fecha:** 2026-12-27 · **Estado:** G0 COMPLETO (análisis). G1–G6 no iniciados. Ningún APK construido ni firmado todavía.

> Este documento es evidencia reproducible para auditoría independiente (ChatGPT). No contiene datos reales, PHI, claves ni valores de ejemplo tratados como hechos. La autoevaluación de Claude no equivale a aceptación.

---

## 1. Validación de línea base (verificado)

| Comprobación | Resultado |
|---|---|
| `origin/main` == commit referenciado `e2058988…` | **SÍ** (coincide bit a bit) |
| Árbol | `index.html` (316.585 B), `manifest.json`, `sw.js` (1.954 B), `icon-192.png`, `icon-512.png`, `robots.txt`, `.gitignore`. Sin backend, sin build system, sin tests, sin README. |
| Versión interna | `APP_VERSION = '1.1.0'`; SW `CACHE = 'fitcoach-1.1.0'`. |
| Persistencia | `localStorage` prefijo `fc_` (`fc_profile`, `fc_sessions`, `fc_weightLog`, `fc_daylog_*`, `fc_apikey_backup`, …). |
| IA | Llamadas directas a Anthropic Messages API **desde el navegador** con `x-api-key` y `anthropic-dangerous-direct-browser-access`; modelo `claude-haiku-4-5-20251001`. Clave en `profile.apiKey` + copia `fc_apikey_backup`. |

El repositorio coincide con la base documentada en 02 §2. No hay `AGENTS.md`. La revisión es estática; no se ejecutó la instancia productiva ni se inspeccionaron rutinas privadas del dispositivo (coherente con 02/03).

## 2. Disponibilidad de compilación Android (verificado en este entorno)

| Herramienta | Estado | Nota |
|---|---|---|
| Node | ✅ v22.24.0 | Capacitor CLI y bundling OK |
| npm | ✅ 10.9.9 | registry.npmjs.org alcanzable (200) |
| JDK (javac) | ✅ 21.0.13 | Compatible con AGP 8.x; validar matriz exacta en G1 |
| Gradle | ✅ 8.14.9 (del sistema) | Se usará el wrapper del proyecto Capacitor |
| keytool | ✅ presente | Para inspección/huella de certificado |
| Android SDK / `sdkmanager` | ❌ ausente | `ANDROID_HOME` vacío |
| `adb` / emulador / dispositivo | ❌ ausente | No hay dispositivo físico ni AVD |
| `apksigner` | ❌ ausente | Llega con `build-tools` del SDK |
| Recursos | ✅ 4 vCPU, 15 GiB RAM, ~60 GiB libres | Suficiente para compilar |

**Red (a través del proxy del entorno):**

| Host | Necesario para | Resultado |
|---|---|---|
| registry.npmjs.org | Capacitor/npm | ✅ 200 |
| services.gradle.org | distribución Gradle | ✅ 200 |
| plugins.gradle.org | plugins Gradle | ✅ 200 |
| repo.maven.apache.org | Maven Central | ⚠️ 429 (rate limit transitorio; alcanzable) |
| **dl.google.com** | **SDK Android + Android Gradle Plugin + Google Maven (androidx)** | ✅ **permitido** (aprobado por el propietario el 2026-12-27): root 302, `commandlinetools-linux …zip` 200, `…/maven2/com/android/tools/build/gradle/maven-metadata.xml` 200 |

### Estado de build: host desbloqueado — SDK/compilación pendientes de validar en G1
El bloqueo de red quedó resuelto: `dl.google.com` cubre SDK y Google Maven. **Aún no se ha provisto el SDK ni compilado nada**, por lo que el build sigue sin verificar: el SDK command-line tools se instalará, se aceptarán licencias y se fijará la matriz de versiones (Capacitor/AGP/Gradle/JDK/platform/build-tools) en G1, con evidencia. Dispositivo físico sigue ausente (`DEVICE_TEST_PENDING`); emulador por evaluar. No se declarará ningún APK «listo» hasta verificación con `apksigner`, instalación y checksum (06 §Compilación).

No se declarará ningún APK «listo» hasta verificación con `apksigner`, instalación y checksum (06 §Compilación).

## 3. Inventario funcional actual (v1.1.0) — a preservar / transformar

**Conservar (regresión obligatoria, 02 §Conservación):** onboarding por pasos (`OB_STEPS`/`obFinish`), navegación móvil y tema oscuro, player con temporizador y descanso, feedback de sesión, historial de sesiones, calendario, hábitos/daylogs, planificación semanal, PIN opcional, export/import JSON, PWA + service worker + offline de actividades sin IA, fundación de notificaciones (1.1.0).

**Transformar (delta obligatorio por 02 §2 y 03 §2):** monolito `index.html` → módulos; `store/load` silencioso → repositorio transaccional versionado; generación de rutina y scoring → planificador único con contexto confirmado; player por cronómetro → ejecución confirmada por set; métricas kcal/racha → métricas reales; clave API en navegador → proxy servidor.

## 4. Registro de riesgos y comportamientos heredados inseguros (a eliminar)

| ID | Comportamiento heredado (ref. 02/03) | Acción |
|---|---|---|
| R-SEC-1 | API key en `localStorage` + `fc_apikey_backup`; cabecera de acceso directo navegador | Retirar del frontend/backup/compilado; proxy servidor; rotar si se exportó (02 §10, 04) |
| R-SEC-2 | PIN como «seguridad» (`checkPin`) | No es protección criptográfica; almacenamiento cifrado real; PIN solo bloqueo UX (02 §2) |
| R-SEC-3 | SW y export podrían tocar datos sensibles | SW solo app-shell público; export sin secretos/PIN; nada clínico en cache (02 §10) |
| R-SAFE-1 | IMC → saltos/HIIT/intensidad máxima; «feeling great» → intensidad máxima | Eliminar; progresión por tolerancia/técnica/recuperación (03 §2) |
| R-SAFE-2 | Ejercicio compensatorio por comer fuera / exceso de carbohidratos | Eliminar por completo, también fuera de GLP-1 (03 §2) |
| R-SAFE-3 | Puntos por no cenar / déficit como indicador; premio por saltarse comida | Sustituir por adecuación y bienestar; campos vacíos ≠ cero (02 §2, 03 §2) |
| R-SAFE-4 | `kcal = elapsed*7`, target 200–280 kcal/30min, «quema 3–5x» | Eliminar constantes de gasto inventado (03 §2,§6) |
| R-SAFE-5 | Extrapolación lineal de peso / fecha garantizada; «75 kg» fijo; etiqueta «peso normal» incorrecta | Retirar; metas y plazo independientes; sin proyección lineal (02 §2, 03) |
| R-DATA-1 | Fallbacks fijos de peso/talla/meta y nombre personal en prompts | Datos desconocidos explícitos; todo dinámico; manifest genérico (02 §2) |
| R-DATA-2 | `obClearData`/limpieza anual pueden borrar historial | No destruir historial por onboarding/migración/cuota; separar borrado solicitado (02 §2) |
| R-DATA-3 | Assets: múltiples ejercicios → mismo GIF; coincidencia difusa | Catálogo por ID con demo/licencia verificadas; fallback textual, no imagen aproximada (03 §4) |

## 5. Decisión de arquitectura (resumen; ADR completo en `adr/`)

- **Canal principal:** APK Android con **Capacitor** reutilizando la UI JS. PWA secundaria, mismo dominio y diseño, sin fuente de verdad duplicada (06 §1).
- **Estructura objetivo:** `src/{domain,storage,adapters/{android,web},ingestion,ai,analytics,training,nutrition,glp1,ui}`, `server/` (proxy), `android/`, `tests/`, `scripts/`, `docs/`. Migración gradual del monolito, sin rewrite por gusto (02 §5, 06 §2).
- **Almacenamiento:** repositorio canónico único, transaccional, versionado. Android: cifrado autenticado en directorio privado, clave en Android Keystore (no SQLite en claro). Web: IndexedDB cifrado (Web Crypto), no `localStorage` para datos clínicos (06 §2, 02 §10).
- **IA:** cliente central → **proxy HTTPS privado autenticado** con la clave solo en servidor, allowlist de tareas, límites, logging sanitizado. App útil manualmente sin proxy (04, 06).
- **Guardrails deterministas** además del system prompt: validación de esquema, bloqueo de instrucciones de dosis, sanitización de HTML/salida, documentos tratados como datos no confiables (02 §8, 04).

## 6. Plan de migración (esquema; detalle en `MIGRATION_PLAN` de G1)

Inventario de claves `fc_*` → exportador seguro desde el origen original → snapshot cifrado verificable (schemaVersion, checksum, conteos, fechas) → importador de staging (valida integridad/esquema/unidad/IDs/duplicados; **no importa API key ni defaults como hechos**) → commit transaccional reconciliando tipos heredados → rollback que deja el origen intacto. Pruebas: segunda importación, interrupción, corrupción, restauración (02 §10, 06 §Migración, test A02/N14).

## 7. Hoja de ruta por gates (07 §Roadmap)

G0 baseline ✓ → G1 fundaciones (dominio/repo, migración, proxy auth, retirar hardcodes/scoring inseguro, shell Android) → G2 primera entrega útil (documentos + extracción + confirmación + episodio inicial + check-in; APK candidato) → G3 inteligencia longitudinal → G4 entrenamiento (motor único/catálogo/player) → G5 ciclo completo + diseño final + PWA secundaria → G6 release (APK firmado, migración autorizada, evidencias, auditoría). Trazabilidad A01–A23 / T01–T16 / N01–N24 en `REQUIREMENTS_TRACEABILITY.md`.

## 8. Decisiones del propietario requeridas (bloqueos reales / irreversibles / costo / credenciales)

1. **Red — permitir `dl.google.com`** — ✅ **RESUELTO** (aprobado 2026-12-27). SDK/Google Maven accesibles. Queda provisionar el SDK y validar la compilación en G1.
2. **Custodia de la clave de firma de release** (`SIGNING_PENDING`). El APK de release debe firmarse con la clave del propietario, conservada fuera del repo/CI, con copia de recuperación; se documenta la huella del certificado, nunca la clave. No se generará una clave de producción sin coordinar custodia (06 §Firma). Para gates internos basta un debug/clave de desarrollo claramente etiquetada como NO producción.
3. **Acceso a IA** — ✅ **RESUELTO** (ADR-0002, 2026-12-27): sin proxy ni servidor. APK autónomo; el usuario introduce su propia clave Anthropic, guardada solo en el store cifrado del dispositivo; llamadas directas a Anthropic. No queda bloqueo de infraestructura/presupuesto; el costo es el uso normal de API con la clave del propietario. La app funciona manualmente sin IA.
4. **Prueba en dispositivo** (`DEVICE_TEST_PENDING`). N12/N15 requieren un Android físico del propietario (y tablet si desea). En este entorno no hay dispositivo; se usará emulador donde sea posible y se declarará lo pendiente.
5. **Dirección visual (05)** — los tokens Performance Intelligence son propuesta; se confirmará con capturas de app real antes del rediseño total; las fundaciones pueden avanzar.

## 9. Límites y honestidad de estado

- Ningún módulo de G1–G6 está implementado en G0. No se declara nada «terminado» con solo UI/mocks/prompts.
- No se ha construido ni firmado APK. Host de build desbloqueado; SDK/compilación **sin validar todavía**. Firma: `SIGNING_PENDING`. Dispositivo: `DEVICE_TEST_PENDING`.
- No se afirma cumplimiento HIPAA/RGPD ni aprobación como dispositivo médico. Uso personal de bienestar.
- Los datos reales del propietario se cargan solo desde el flujo privado de la app, nunca por modificación del repositorio ni enviados a la auditoría.
