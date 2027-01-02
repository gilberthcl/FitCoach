# FitCoach 2.2 — Reporte de cierre (honesto)

**Rama:** `feature/fitcoach-2.1-gym-updates`
**Versión:** 2.2.2 (versionCode 20202) · paquete `io.github.gilberthcl.fitcoach`
**APK (debug):** `FitCoach-2.2.2-debug.apk` — 4.36 MB
**APK SHA-256:** `7c25b1038691d773b191bcadc04eb2dc3a9079f6ac7878869c9e1e63edbe251b`
**Firmante (continuidad de actualización):** SHA-256 `e3e2309111cdef25df1fbc0a7394674bb5ec844abc8858089ef148eb93f6f8d6` (keystore de depuración fijado; instala sobre la 2.2.x anterior)

## Regresión (verde)
- **Unitarios:** 223/223 (`node --test tests/**/*.test.mjs`)
- **E2E (Playwright, dist real):** 241/241
- **Tema:** 11/11
- **Boot check:** PASS (sin errores, librería completa)

## Qué se hizo en esta sesión (según tus decisiones vinculantes)

### W1 — Ciclo de vida de la rutina (§1) · COMPLETO
`Configurar → generar (≤3 opciones) → Detalle → Editar → Aceptar → Iniciar`
- **Configurar rutina:** modalidad (casa/gym/mixta), duración, incluir/sin cardio, energía (reutiliza el registro diario), y confirmación de la última rutina solo si existe (sin inventar series/cargas).
- **Detalle:** bloques con media exacta, propósito local fijo (sin texto del modelo, sin promesas de peso/calorías), músculos, relación con el historial solo si hay sesiones reales.
- **Aceptar** guarda la rutina programada **sin registrar ejecución**; **Iniciar** es una acción separada que revalida por el gate.
- **Editor acotado:** ajustar series/reps/descanso (± dentro de límites del motor), sustituir por ejercicio elegible del mismo patrón, quitar accesorio (bloqueado si es el único de fuerza), deshacer. **Cada cambio se revalida con el motor; si deja la rutina inválida, se rechaza atómicamente.** Sin texto libre, sin cargas inventadas.

### W2 — Cardio opcional (§2) · COMPLETO
El motor honra incluir/excluir cardio; sin cardio no usa marcha/caminata como cardio encubierto; si no hay sesión segura, devuelve descanso/bloqueo. La IA también lo respeta. En la huella de caché.

### W3 — Bucle adaptativo determinista (§3) · COMPLETO (motor + plumbing)
`src/training/adaptation.mjs`, a partir de ejecución **confirmada** únicamente:
- una **molestia** confirmada (una sola) bloquea/sustituye el ejercicio de inmediato, hasta que confirmes que se resolvió;
- dos "muy difícil" seguidas → reducir (aplicado);
- dos "muy fácil" seguidas, sin dolor, con buena recuperación → **proponen** +1 repetición (tú aceptas; nunca se aplica solo);
- energía/recuperación baja → no sube.
El planner ya no auto-incrementa en silencio; mantiene por defecto y reduce ante la señal. La ausencia nunca es señal.

### W3b — Captura de molestia por ejercicio · COMPLETO (activa la ruta de bloqueo sobre datos reales)
La pantalla de feedback al terminar la sesión ahora ofrece, de forma **opcional y omitible**, "¿Sentiste molestia en algún ejercicio?" con los ejercicios de fuerza de la sesión (excluye cardio). Marcar uno registra `pain` en sus series confirmadas (`recordSet`), nunca un 0 inventado. Ese ejercicio queda **en pausa** (sustituido) en las próximas sesiones. En la pantalla de configuración aparece **"En pausa por molestia"** con un botón "Marcar resuelto" por ejercicio; la resolución tiene **fecha**, así que una molestia nueva posterior vuelve a pausarlo (resolver no inmuniza para siempre). No es un diagnóstico.

### W4a — Datos de músculos (§4) · COMPLETO (solo DATOS)
Importados de **OpenReps** (fijado en commit `b08373dd`, **CC BY 4.0**), mapeados a 52 de nuestras 64 variantes (cada una registra su ejemplar de origen; 12 sin dato honesto). Se muestran en el detalle; crédito visible en la biblioteca; procedencia vendorizada en `assets/licenses/openreps/`.

### W5 — Salud/GLP-1 (§5) · COMPLETO
Los entregables 1, 3 y 4 ya existían de 2.1 (episodio sin cuenta regresiva + duración editable, registro de administraciones como hechos neutrales, documentos con confirmación, diario independiente). Se añadió el entregable 2 que faltaba: **"Controles y laboratorio"** — muestra valores confirmados no-peso (HbA1c, glucosa, lípidos, composición) por fecha de medición real, con valor + unidad + fuente, sin proyecciones ni metas de fecha; los valores sin fecha se reconocen pero no se ubican en la línea de tiempo.

### W6 — Temas + barra de estado (§6) · COMPLETO
`@capacitor/status-bar@7.0.6` instalado y registrado en el proyecto Android; `applyTheme()` sincroniza barra de estado/navegación (estilo + color) en cada cambio de tema y al volver del segundo plano (resume). Auditoría visual de las pantallas nuevas 2.2 en tema claro y oscuro: contraste correcto.

### W7 — Empaque · COMPLETO
APK 2.2.1 reconstruido con el plugin nativo, firmado con el keystore fijado, SHA-256 arriba. Suite completa verde.

## Limitaciones reales y pendientes (honestas)

1. **Media de ejercicios (binarios) — NO importada.** Las animaciones de OpenReps son **procedimentales** (se renderizan por JS desde datos de pose; no hay archivos WebP/MP4 en el repo). Importarlas exige un pipeline de render headless que produzca WebP por variante + manifiesto con SHA-256, y **la revisión técnica (de seguridad) queda bloqueada a ti / un profesional** — no la autocertifico. **Hay 0 medios revisados**; el gate de contenido sigue cerrado, así que las sesiones offline hoy muestran placeholders y el pool de fuerza solo aparece con `FC_DEV_TOOLS`. El objetivo de ≥50 variantes revisadas **no está cumplido** (requiere tu revisión).

2. **Aceptación en dispositivo — no verificada por mí.** El APK compila, firma y mantiene continuidad de firmante; no he instalado/probado en tu teléfono. La verificación en dispositivo es tuya.

3. **Revisión GPT/segunda opinión — no realizada.** Procedí según tus decisiones sin abrir otro ciclo de auditoría, como pediste.

## Cómo verificar
```
npm test                      # 223/223
node tests/e2e/fitcoach.e2e.cjs   # 241/241
node tests/e2e/theme_check.cjs    # 11/11
```
