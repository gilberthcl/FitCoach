# ADR-0001 — Arquitectura FitCoach 2.0 (Performance Intelligence)

**Estado:** Aceptado para G1 (propuesto; sujeto a validación técnica y decisiones del propietario).
**Fecha:** 2026-12-27 · **Base:** v1.1.0 (`e2058988…`). **Autoridad:** 06 (Android/infra), 02 (datos/IA), 04 (IA), 05 (UX).

## Contexto
FitCoach v1.1.0 es un monolito PWA (`index.html` ~316 KB) con `localStorage` y llamadas IA directas desde el navegador con la clave expuesta. Se requiere un APK Android como canal principal, un módulo GLP-1 longitudinal, ingestión multimodal de documentos y un agente IA seguro, preservando datos y funciones útiles.

## Decisiones
1. **Empaquetado: Capacitor.** Reutiliza la UI JS, empaqueta assets locales, con adaptadores nativos (almacenamiento seguro, file picker, notificaciones). No un WebView que solo abra una URL remota. React Native/Flutter/Kotlin solo si Capacitor no cubre una capacidad concreta, documentando impacto antes de adoptar. **Matriz de versiones (Capacitor/AGP/Gradle/JDK/SDK/min-target)** se fija y documenta en G1; no se asume por esta spec.
2. **PWA secundaria**, mismo dominio y diseño, sin fuente de verdad duplicada; no exige Chrome. Cambiar el origen de la PWA exige exportación previa.
3. **Dominio desacoplado del monolito**, por etapas: `src/{domain,storage,adapters/{android,web},ingestion,ai,analytics,training,nutrition,glp1,ui}`, `server/`, `android/`, `tests/`, `scripts/`, `docs/`. Sin rewrite por gusto; se migran funciones de `index.html` gradualmente.
4. **Repositorio canónico único** (interfaz de repositorio), transaccional, IDs estables, migraciones versionadas idempotentes, timestamps con zona de medición vs registro, nulos explícitos (`unknown/not_reported/not_applicable/pending/measured/estimated/derived`). Las vistas consultan registros canónicos; no copian.
5. **Almacenamiento cifrado.** Android: cifrado autenticado en directorio privado, clave aleatoria protegida por Android Keystore (biblioteca estable; no criptografía propia; SQLite en claro no cumple). Web: IndexedDB con Web Crypto y derivación de clave apropiada; `localStorage` no almacena datos clínicos ni secretos. Si no hay almacenamiento seguro, no habilitar expediente real.
6. **IA.** _(SUPERSEDIDO por ADR-0002: el propietario eligió APK sin servidor; clave provista por el usuario y guardada solo en el store cifrado del dispositivo; llamadas directas a Anthropic, sin proxy.)_ Se conservan de este punto: allowlist de tareas (requestExtraction, analyzeEpisode, analyzeWeeklyControl, proposeTrainingPlan, proposeSessionAdjustment, analyzeNutrition, answerContextualQuestion, generateReport); esquemas de E/S versionados; límites de tokens/archivos/tiempo; logging sanitizado (sin PHI/claves); proveedor único Anthropic; model ID configurable y revalidado (visión/PDF/structured outputs). La app sigue útil manualmente sin IA.
7. **Guardrails deterministas** además del system prompt común (02 §8 / 04): validación de esquema y referencias, bloqueo de instrucciones de dosis/titulación, documentos como datos no confiables (anti prompt-injection), sanitización de render, consentimiento por tipo de transmisión, caché cifrada invalidable.
8. **Seguridad de app:** sin HTTP claro; allowlist de navegación WebView; bridge restringido; sin web-debug en release; SW solo app-shell público (nunca API/documentos/datos de salud). Backup del sistema excluye ficheros médicos/credenciales; exportación explícita cifrada con secreto de recuperación.
9. **Identidad/versión:** `versionName` 2.0.0 (primer mayor), `versionCode` creciente; package ID estable documentado (conservar uno ya registrado si existe). Icono/adaptive icon/splash sobrios; interfaz localizada (español por defecto, zona horaria del perfil).
10. **Firma:** release firmado con **clave del propietario** fuera de repo/CI, copia de recuperación; se documenta huella del certificado, no la clave. Gates internos pueden usar clave de desarrollo claramente etiquetada NO producción.

## Consecuencias
- Se puede reutilizar gran parte de la UI/lógica existente, reduciendo riesgo frente a un rewrite.
- Requiere SDK Android (host `dl.google.com`), un servidor de proxy del propietario con presupuesto Anthropic, y custodia de clave de firma: tres decisiones/di­sponibilidades externas (ver G0 §8).
- La migración debe ser reversible y probada antes de cargar datos reales; la seguridad del almacenamiento es prerrequisito (P0) de cualquier expediente real.

## Alternativas consideradas
- **TWA/WebView remoto:** rechazado (no funciona offline como app nativa, depende de PWA instalada; 06 §1).
- **Rewrite nativo (Kotlin/RN/Flutter):** rechazado por defecto (coste/plazo/migración; solo si Capacitor no cubre una capacidad concreta).
- **Clave IA en cliente (statu quo):** rechazado (exposición de credencial; R-SEC-1).
- **Sync cloud / DB multiusuario:** fuera de alcance sin autorización (01 §Fuera de alcance).
