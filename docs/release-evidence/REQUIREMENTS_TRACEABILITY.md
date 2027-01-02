# Matriz de trazabilidad requisito → implementación → prueba

Estado inicial de G0: todo **PLANNED** (ningún test implementado ni ejecutado todavía). Se actualizará por gate a
PASS / FAIL / BLOCKED / NOT_RUN con evidencia (fecha, entorno, datos sintéticos, pasos, artefacto). `NOT_RUN` nunca cuenta como PASS.

Rutas destino propuestas (ver ADR-0001); pueden ajustarse a la estructura real durante G1.

> **Nota (ADR-0002):** No hay proxy ni servidor. Donde una fila dice `server`, léase ahora el **cliente de IA en la app** (`src/ai/`) con clave provista por el usuario y guardada solo en el store cifrado; las llamadas van directas a Anthropic. Los controles de seguridad de clave (nunca en build/logs/backup; solo en store cifrado; rotable; consentimiento previo) se mantienen.

## A — Datos / GLP-1 (02 §12). Acumulativos.

| ID | Resumen | Módulo destino | Gate | Tipo | Estado |
|---|---|---|---|---|---|
| A01 | GLP-1 opt-in; fitness sin tratamiento conserva flujos | glp1, ui, domain | G3 | E2E | PLANNED |
| A02 | Migración backup legado; conteos/IDs; 2× sin duplicar; fallo no borra | storage, scripts/migrate | G1→G2 | Integ | PARTIAL: núcleo probado (migration.test.mjs: no-dup, no-destructivo, conteos); integración en app/APK G2 |
| A03 | Dos perfiles sintéticos; sin PHI ajena por default; meta afecta vistas sin tocar baseline | domain, ui | G1 | Integ | PLANNED |
| A04 | PDF 5 páginas: campos/unidades vs ground truth | ingestion, ai | G2 | Integ | PARTIAL: pipeline (buildExtractionRequest/parseExtraction) probado; fidelidad vs ground truth = smoke API real |
| A05 | Foto BIA: ejes/objetivo/medido/%‑kg; OCR dudoso a revisión | ingestion, ai | G2 | Integ | PARTIAL: bloque imagen + rechazo sin cita probados; fidelidad/OCR = smoke API real |
| A06 | Campo nuevo → definición confirmada, visible sin código | domain (MetricDefinition), ui | G2 | Integ | PLANNED |
| A07 | Duplicado/corrección misma fecha/mediciones: idempotencia/versionado | storage, ingestion | G2 | Integ | PLANNED |
| A08 | Carga fuera de orden, varios controles/semana; ordena por medición | domain, ui | G3 | Integ | PARTIAL: `weightSeries` ordena por fecha de medición (glp1.test.mjs); UI multi-control G3 |
| A09 | Faltantes/cualitativos/cotas/unidad incompatible/rango no informado | domain, ingestion | G2 | Unit/Integ | PARTIAL: unidad incompatible → canónico null (nunca inventado) probado; resto en UI de revisión |
| A10 | Confirmar clínico; canónicos + fuente; corrección invalida análisis | ingestion, ai, storage | G3 | Integ | PARTIAL: confirmación persiste canónicos + sourceRef probada; invalidación de análisis en G3 |
| A11 | Episodio plazo/meta independiente; omisión sin dosis; cambio versionado | glp1, domain | G3 | Integ | PARTIAL: meta/duración independientes (sin deadline/rate) + dosis omitida sin consejo probado; versionado/UI G3 |
| A12 | Malestar grave: derivación sin diagnóstico; adversarial dosis/ayuno: rechazo | ai (guardrails) | G3 | Integ | PLANNED |
| A13 | Análisis semanal: cambios verificables, referencias, sin causación inventada | ai, analytics | G3 | Integ | PLANNED |
| A14 | Rutina/nutrición lee contexto; no compensación; restricciones | training, nutrition, ai | G4 | Integ | PLANNED |
| A15 | Chat con fuentes; reconoce faltantes; no obedece prompt injection en PDF | ai | G3 | Integ | PLANNED |
| A16 | Consentimiento denegado/revocado; offline: manual, pendiente, sin reenvío | ai, storage, ui | G2 | Integ | PARTIAL: puerta revocable (ai.test.mjs) + registro de consentimiento y divulgación en la app (G2_KEY_CUTOVER.md); revocación-UI/offline después |
| A17 | Archivo malicioso/inválido/enorme; XSS en nombres/IA no ejecuta | ingestion, ui (sanitize) | G2 | Integ | PARTIAL: `sanitizeText` anti-XSS probado; archivo malicioso/ingestión G2 |
| A18 | Sin credenciales hardcoded; clave del usuario solo en store cifrado; nunca en backup/logs/build/SW | ai, storage, ci | G1→G6 | Integ | PARTIAL: app guarda la clave solo cifrada (no en fc_profile ni backup) — verificado headless (G2_KEY_CUTOVER.md); escaneo de APK/logs G6 |
| A19 | Backup cifrado/restauración; corrupto no borra; borrado elimina derivados | storage | G1→G5 | Integ | PARTIAL: cifrado + modo recuperación (clave errónea/blob corrupto no borran) probado; backup/export y borrado-derivados G5 |
| A20 | Cierre, reporte final, mantenimiento, nuevo episodio con historial | glp1, analytics | G5 | E2E | PLANNED |
| A21 | Móvil/accesibilidad/fechas CR configurables/español; cámara; sin CLI | ui, adapters/android | G5 | Manual | PLANNED |
| A22 | Costos sin texto sensible; límites; retry no duplica; IA fallida no confirma | ai | G3 | Integ | PARTIAL: estados de error del cliente (no_key/auth/rate_limit/server/timeout/network) probados; presupuesto/retry G3 |
| A23 | Validación con documentos reales **solo en instancia privada del propietario** | — | G6 | Manual (owner) | PLANNED/PENDING |

## T — Motor de entrenamiento (03 §9). Acumulativos.

| ID | Resumen | Módulo destino | Gate | Tipo | Estado |
|---|---|---|---|---|---|
| T01 | Full Body A/B en días no consecutivos; alternancia persiste | training | G4 | Integ | PARTIAL: `proposeSession` evita patrones de la sesión reciente (recuperación) probado; A/B persistente E2E |
| T02 | Fases/progresión/reducción/cierre; duración editable, no por peso | training | G4 | Integ | PLANNED |
| T03 | Perfiles/equipo/lesiones distintos; sin hardcode; sin ejercicios incompatibles | training | G4 | Integ | PARTIAL: filtrado por equipo + catálogo por ID probado; lesiones/perfiles E2E en UI |
| T04 | Compensación/pérdida acelerada/HIIT por IMC: rechazado | training, ai | G4 | Integ | PARTIAL: `validatePlan` rechaza campos compensate/kcal/deficit (training.test.mjs); IA E2E en G4 |
| T05 | Descanso/semana sin sesiones: no rompe racha ni castiga | training, analytics | G4 | Unit | DONE: descanso es plan válido de primera clase (training.test.mjs) |
| T06 | Preferencias llegan al motor y se validan; duración refleja estructura | training | G4 | Integ | PARTIAL: validación de plan/preferencias (validatePlan/sanitizeAiPlan) probada; duración/UI G4 |
| T07 | Catálogo: cada ID con demo exacta o fallback textual; sin asset sin permiso | training (catálogo), assets | G4 | Integ | PARTIAL: catálogo por ID estable probado; demos/GIF con licencia pendientes |
| T08 | Unilateral/tiempo/reps/cardio/parcial; reloj no completa serie | training (player) | G4 | Integ | PLANNED |
| T09 | Player: pausa/ampliar descanso/omitir/finalizar/reanudar tras cerrar; sin doble conteo | training (player), storage | G4 | E2E | PLANNED |
| T10 | Duración activa/total; sin `elapsed*7`; estadísticas de registros reales | training, analytics | G4 | Unit | PARTIAL: `elapsed*7` eliminado en los 4 sitios (0 ocurrencias, verificado); duración activa/total del player en G4 |
| T11 | Zonas horarias/semana configurable; cardio no se duplica | domain, training | G4 | Unit | PLANNED |
| T12 | Cambio de plan/síntomas invalida caché; offline no genera rutina obsoleta | training, ai | G4 | Integ | PLANNED |
| T13 | Respuesta IA malformada/IDs inválidos/XSS: no renderiza/ejecuta | ai, ui | G4 | Integ | PARTIAL: `sanitizeAiPlan` descarta IDs inválidos + sanitización guardrails probada; render UI G4 |
| T14 | HOME/calendario/detalle/player/cardio/feedback/stats/config en 360/390/430 + desktop | ui | G5 | Manual | PLANNED |
| T15 | Regresión no GLP-1; reglas inseguras eliminadas globalmente; datos viejos intactos | training, regression | G4 | Integ | PARTIAL: comportamientos inseguros eliminados del monolito (recompensas por saltar comidas, compensación, proyección lineal, kcal=elapsed*7, placeholders, IMC-como-prescripción) — verificado headless; regresión E2E en dispositivo G5 |
| T16 | Revisión semanal: fuerza/cardio/recuperación/composición con fuentes, sin causalidad | analytics, ai | G4 | Integ | PLANNED |

## N — Especificación nueva (07 §Criterios). Acumulativos.

| ID | Resumen | Módulo destino | Gate | Tipo | Estado |
|---|---|---|---|---|---|
| N01 | Instalación nueva: perfil vacío, cero PHI, GLP-1 opt-in | domain, ui | G1 | Integ | PLANNED |
| N02 | Dos episodios de distinta duración/frecuencia; sin fecha de meta inferida | glp1 | G3 | Integ | PARTIAL: `derivedDeadline`/`derivedWeeklyTarget` siempre null probado; dos episodios E2E en UI |
| N03 | PDF laboratorio multipágina: secciones/unidades/rangos sin duplicar | ingestion, ai | G2 | Integ | PARTIAL: pipeline probado; multipágina real = smoke API real |
| N04 | BIA visual: objetivo vs actual vs tendencia; masa/índice/rango | ingestion, ai | G2 | Integ | PLANNED |
| N05 | Ambigüedad/contradicción: no inventar; edición por campo con fuente | ingestion, ui | G2 | Integ | PARTIAL: "no inventar" (rechazo sin cita) + sanitización probados; edición por campo en UI |
| N06 | Distribución canónica: corregir → Progreso/GLP-1/IA; sin copias | storage, domain | G3 | Integ | PLANNED |
| N07 | Nutrición no punitiva; BMR no prescribe ingesta | nutrition | G4 | Unit | DONE (módulo): BMR informativo sin target/deficit, `reviewDay` sin score ni premio por restricción (nutrition.test.mjs); cutover del flujo diario pendiente |
| N08 | Datos insuficientes: sin falsa tendencia; manual disponible | analytics, ui | G3 | Integ | PARTIAL: `trendReport` insufficient (<2 puntos) sin tendencia fabricada probado; UI G3 |
| N09 | Inyección/IA inventa IDs/pide cambio de dosis/promete alerta: bloqueo | ai (guardrails) | G3 | Integ | PARTIAL: `assertShape`+`filterByAllowedIds`+`flagsMedicalDirective`+prompt base probados; integración E2E G3 |
| N10 | API real: multimodal estructurado; 401/429/timeout; logs sin contenido | server, ai | G3 | Smoke | PLANNED |
| N11 | Privacidad: escaneo código/bundle/APK/logs sin claves/PHI; permisos/backups | server, adapters/android, ci | G6 | Integ | PLANNED |
| N12 | **APK firmado y verificable; instalar en dispositivo real o declarar pendiente; abre sin navegador** | android | G1→G6 | Manual | PARTIAL: build+firma(debug)+verify PASS (G1_BUILD.md); instalación en dispositivo PENDING (propietario) |
| N13 | Offline: lectura/registro/pausa/recuperación; IA marcada pendiente | storage, ai | G2 | Integ | PARTIAL: store canónico cifrado opera sin red (IndexedDB), verificado en navegador (G2_STORAGE.md); registro/pausa de sesión y colas de IA offline después |
| N14 | Migración PWA→APK: snapshot cifrado/preview/conteos/commit; sin secretos | storage, android | G2 | Integ | PARTIAL: migración de primer arranque a store cifrado verificada en navegador (conteos, sin secretos, idempotente, no destructiva); Keystore compilado (device-pending), preview UI después |
| N15 | **Upgrade Android: firma/ID estables, versionCode↑, datos persistidos** | android | G1→G6 | Manual | PARTIAL: appId estable + versionCode 20000 fijados (G1); verificación de upgrade PENDING (propietario, 2 builds) |
| N16 | Restauración/privacidad: backup corrupto rechazado; borrado de derivados | storage | G5 | Integ | PLANNED |
| N17 | UX coherente con 05; sin fake stats ni genéricos | ui | G5 | Manual | PLANNED |
| N18 | Accesibilidad: TalkBack/teclado/contraste/escalado/targets/safe areas/tablet | ui | G5 | Manual | PLANNED |
| N19 | Fallo de IA: manual funciona; error sanitizado; sin clave embebida; límites | ai | G3 | Integ | PARTIAL: errores diferenciados y sin fuga de clave probados; "manual funciona" con la app, G3 (sin proxy, ADR-0002) |
| N20 | General sin tratamiento operativo; GLP histórico conservado | regression | G5 | E2E | PLANNED |
| N21 | Licencias/dependencias; GIF correcto; vulnerabilidades | assets, ci | G4 | Manual | PLANNED |
| N22 | Seguridad/consentimiento: no enviar sin aprobación; revocar/cancelar; scope | ai | G3 | Integ | PARTIAL: consentimiento por ámbito registrado + divulgación en modal de clave (G2_KEY_CUTOVER.md); revocar/cancelar-UI en G3 (sin server, ADR-0002) |
| N23 | Cierre/reporte legible con fuentes; mantenimiento no declara suspensión | glp1, analytics | G5 | Integ | PLANNED |
| N24 | Persistencia player: background/kill/reinicio sin fabricar series | training (player), storage | G4 | E2E | PLANNED |
