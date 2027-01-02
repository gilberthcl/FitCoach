# FitCoach 2.2 — Preguntas de Claude (para decisión)

Estas son **mis dudas reales** antes de construir las funciones grandes de 2.2. No es una
auditoría ni un repaso de 2.1. Cada punto trae opciones y **mi recomendación**; solo necesito
que elijas (o corrijas) y lo implemento tal cual, sin ambigüedad ni trabajo de más.

**Correcciones que ya incorporé de tu mensaje:**
- **Cardio = opcional** (ya no obligatorio). Eliminé esa regla de 2.1 de mis supuestos.
- **Alcance aprobado: 50–80 ejercicios.** Hoy tengo **64** canónicos (dentro del rango).
- **Bibliotecas visuales: ya seleccionadas** (necesito que confirmes cuáles — ver §4).
- Se **preservan todas las garantías de seguridad** previas (motor determinista como única
  autoridad, gate de contenido, cifrado en reposo, PIN, sin medios remotos en runtime).

Ya entregado y probado en 2.2: temas oscuro/claro/sistema, diario independiente, taxonomía de
catálogo (64, identidad exacta de variante), resolvedor de medios exacto (sin GIFs remotos),
versión 2.2.0 con APK que instala sobre la anterior.

---

## 1. Ciclo de vida de la rutina: configurar → opciones → previsualizar → editar → aceptar → iniciar

**Hoy:** wizard de preparación → el planner genera **hasta 3 opciones** → picker → seleccionas
→ inicia en el reproductor. Faltan una etapa de **previsualización/detalle** y una de **edición**
antes de iniciar.

- **Q1.1 — ¿Cuánto construyo?**
  - (A, recomendada) **Previsualización ligera + edición acotada**: tocar una opción abre el
    detalle (lista completa de ejercicios, series/reps/descanso, guía), con acciones
    *Cambiar ejercicio · Quitar accesorio · Ajustar · Aceptar e iniciar*.
  - (B) Etapa de edición completa y reordenable (más riesgo de regresión en un archivo de 8.600
    líneas, poco valor extra).
  - (C) Dejar el flujo actual (solo previsualización de lectura, sin editar).
  - **Necesito:** A, B o C.

- **Q1.2 — Alcance de "editar" (respetando que el motor decide la seguridad).** Propongo permitir
  **solo**: (i) cambiar un ejercicio por otro del **catálogo** elegible para su equipo/nivel;
  (ii) quitar un bloque accesorio **opcional**; (iii) ajustar series/reps/descanso **dentro de
  los límites del motor**. Cada edición **re-valida con el validador determinista**; si falla, se
  rechaza con motivo. **Sin edición de texto libre.** → ¿Correcto, o ajusto los límites?

- **Q1.3 — ¿Las ediciones se guardan como "mi versión" reutilizable, o aplican solo a hoy?**
  (recomiendo: solo hoy por ahora; plantillas después).

## 2. Cardio opcional (política nueva, confirmar)

Antes era obligatorio; ahora no. Necesito la regla exacta para el planner.
- **Q2.1** — El cardio debe ser:
  - (A, recomendada) **Ofrecido pero descartable**: se propone un bloque de cardio suave, el
    usuario lo puede quitar en la previsualización.
  - (B) **Opt-in** por preferencia del perfil (no aparece salvo que lo active).
  - (C) **Sugerido según objetivo/energía** del check-in diario.
- **Q2.2** — ¿Mantengo un **piso mínimo de movimiento** (p. ej. permitir siempre caminar/marchar
  en el sitio como exentos) aunque no haya cardio formal? (recomiendo: sí).

## 3. Entrenamiento adaptativo (bucle de retroalimentación)

Tras la sesión el usuario da retro ligera (muy fácil / bien / muy difícil; banderas de dolor).
Quiero que influya en la generación **pero sin que la IA decida la seguridad**.
- **Q3.1** — Confirmo que la adaptación vive como **reglas deterministas en el planner** (no en el
  prompt de IA). ¿De acuerdo?
- **Q3.2 — Política concreta** (propuesta conservadora para usuario GLP-1; corrige números):
  - 2 sesiones seguidas "muy difícil" → **bajar un nivel** de intensidad/volumen.
  - 2 seguidas "muy fácil" → **subir un nivel** (con tope).
  - Bandera de dolor en un patrón → **sustituir/evitar ese patrón** las próximas N sesiones y
    avisar (informativo, nunca diagnóstico).
  - Baja adherencia / poca energía reportada → **no** aumentar carga; mantener o reducir.
  - **Necesito:** ¿validas estos umbrales o los cambias?

## 4. Bibliotecas visuales seleccionadas (gate de contenido)

Hoy **0 ejercicios muestran medios reales** porque el gate exige *aprobado + con licencia +
local + revisión técnica*. Mapeé los 64 a candidatos (OpenReps y un dataset tipo Laurent Wu),
pero tú dices que las bibliotecas **ya están elegidas**.
- **Q4.1 — ¿Cuáles son las bibliotecas seleccionadas exactamente?** (nombre + URL/fuente).
- **Q4.2 — Licencia:** ¿permiten **redistribuir los archivos dentro de un APK privado**? ¿Con qué
  atribución/condición? (lo necesito por archivo para poder vendorizarlos localmente).
- **Q4.3 — Formato y estilo:** ¿WebP/GIF/estático? ¿Una sola fuente para que los ~64 se vean
  **consistentes**, o mezcla?
- **Q4.4 — Revisión técnica:** el gate exige que alguien valide la técnica antes de marcar
  "aprobado". ¿La haces tú, yo genero una checklist para que la apruebes, o queda pendiente?
- **Q4.5 — Los 5 sin candidato animado** (bisagra de cadera, marcha en el sitio, cinta curva,
  bici reclinada, bici de aspas): ¿estático, exento de medio, o arte original?

## 5. Arte original (solo si aplica)

- **Q5.1** — ¿Quieres un set **original propio** (además de / en lugar de las bibliotecas)? Si sí,
  te entrego: especificación de estilo (trazo, paleta que lee en fondo claro `#E8EAE4` y oscuro,
  figura neutra), **plantilla de prompt por ejercicio**, y **checklist de técnica** para revisar
  cada borrador antes de aprobarlo (el arte de IA es borrador hasta revisión humana).

## 6. Diseño y ambos temas

Oscuro/claro/sistema ya funcionan (sin parpadeo, persisten, selector en Perfil).
- **Q6.1** — ¿Algún ajuste de contraste o color de marca en **tema claro** que quieras? (adjunté
  capturas de ambos temas).
- **Q6.2** — La barra de estado/navegación nativa de Android hoy **no** sigue el toggle interno
  (sigue el tema del sistema Android), porque eso requiere agregar la dependencia
  `@capacitor/status-bar`. ¿**Autorizas agregar esa dependencia** para sincronizarla, o lo dejo
  como está?

## 7. Seguimiento GLP-1 (longitudinal)

- **Q7.1** — ¿Cuáles son las **3–4 adiciones de mayor valor y menor riesgo**, estrictamente
  **informativas** (sin metas, sin "deberías", sin consejo médico)? Mi propuesta: (a) peso y
  medidas en el tiempo con espaciado por fecha real; (b) registro de adherencia/energía del
  check-in; (c) línea de tiempo de observaciones confirmadas; (d) marcadores de episodios de
  duración configurable. ¿Cuáles confirmas / quitas / agregas?

## 8. Alcance del catálogo (50–80)

- **Q8.1** — Tengo **64**. ¿Los **mantengo** o **expando hacia 80**? Si expando, ¿qué patrones o
  equipos faltan con prioridad (p. ej. más de banda, de TRX, unilaterales)?

## 9. Garantías de seguridad

- **Q9.1** — Confirmo que **todas** las garantías previas se preservan intactas. ¿Hay alguna
  **garantía nueva** que quieras para 2.2 (p. ej. sobre el editor de rutina o el bucle adaptativo)?

---

### Cómo responder
Para cada Q basta con la **letra/valor elegido** y cualquier corrección. Con eso implemento
directo, con pruebas verdes y evidencia honesta, sin abrir trabajo que no pediste.
