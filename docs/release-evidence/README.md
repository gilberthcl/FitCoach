# FitCoach 2.0 — Evidencia de release (para auditoría independiente)

Esta carpeta contiene evidencia reproducible por gate (G0–G6), conforme a `07_DELIVERY_AUDIT.md`.
No incluye datos reales, PHI, claves, documentos del propietario ni fixtures con datos sensibles.

| Archivo | Contenido |
|---|---|
| `G0_BASELINE.md` | Validación de línea base, disponibilidad de build Android, inventario funcional, riesgos, decisión de arquitectura, migración, roadmap y decisiones del propietario. |
| `REQUIREMENTS_TRACEABILITY.md` | Matriz requisito/test (A01–A23, T01–T16, N01–N24) → módulo destino → tipo de prueba → estado. |
| `adr/` | Architecture Decision Records. |
| *(siguientes gates)* | `ENVIRONMENT.md`, `MIGRATION_PLAN.md`, resultados de tests por fecha/entorno, capturas de app real (sin PHI), salida `apksigner`, hashes de build, riesgos remanentes. |

**Estado actual:** G0 completo (análisis). **G1 Incremento 1**: pipeline de build Android reproducible, APK debug firmado y verificado (`G1_BUILD.md`). **G1 Incremento 2**: núcleo dominio/almacenamiento/migración cifrada con 25 pruebas unitarias en verde (`G1_FOUNDATIONS.md`) + retirada verificada de directivas de IA inseguras (`SAFETY_REMEDIATION.md`). **G2 Incremento 1**: repositorio cifrado + migración de primer arranque cableados y verificados en navegador; adaptador Android Keystore compilado en el APK (`G2_STORAGE.md`). **G2 Incremento 2**: decisión de acceso a IA resuelta (ADR-0002, sin proxy: clave del usuario en store cifrado, llamadas directas); cliente de IA en la app + gestor de clave + guardrails + consentimiento (`G2_AI_CLIENT.md`). **G2 Incremento 3**: pipeline de ingestión PDF/imagen → extracción → confirmación (`G2_INGESTION.md`). **G3 Incremento 1**: modelo de episodio GLP-1 (meta/duración independientes, sin decisiones de dosis) + analítica sin proyección (`G3_GLP1.md`). **G4 Incrementos 1–2**: motor de entrenamiento por catálogo (sin kcal por tiempo, sin compensación, descanso válido) + nutrición no punitiva (`G4_TRAINING.md`); auditoría de código inseguro heredado con líneas exactas (`SAFETY_REMEDIATION.md`). **73 pruebas en verde** (unitarias + integración end-to-end); módulos cableados en `window.fc2.lib` y arranque verificado headless. Pendiente: **corte de la UI** al store/motor canónicos (elimina el código inseguro heredado, verificado), UI de clave/consentimiento + ingestión + GLP-1, smoke con API real, rediseño G5, runtime del Keystore en dispositivo. `SIGNING_PENDING` (release), `DEVICE_TEST_PENDING` (propietario).

**Rango de commits:** desde `e20589886…` (baseline v1.1.0). Rama de trabajo `feature/fitcoach-2.0`; la rama/base original se conserva hasta aprobación de merge.

**Regla de estado de pruebas:** cada caso produce PASS / FAIL / BLOCKED / NOT_RUN con entorno, datos sintéticos, pasos, resultado y artefacto. Ningún NOT_RUN cuenta como PASS. Un gate no verificable se marca pendiente, no aprobado.
