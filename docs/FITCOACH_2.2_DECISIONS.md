# FitCoach 2.2 — Decisiones de implementación para Claude

Fecha: 2 de enero de 2027. Complemento vinculante de las especificaciones 2.2 previamente entregadas. Responde a FITCOACH_2.2_PREGUNTAS_CLAUDE.md. En caso de contradicción sobre estos puntos, prevalece este documento; el resto del handoff se conserva. No es una auditoría de la implementación actual ni una aprobación de release.

## 1. Ciclo de vida de la rutina

**Q1.1: A, con una corrección obligatoria.** No combinar «Aceptar e iniciar». El flujo es:
Hoy / Entreno → Configurar rutina → Generar hasta 3 opciones válidas → Abrir detalle de una opción → Editar (opcional) → Guardar/Aceptar rutina → Iniciar (acción distinta y explícita).

El wizard de configuración precede a toda generación manual, independientemente del punto de entrada. Debe precargar las preferencias del perfil sin confundirlas con la elección del día. Preguntar:
- Lugar/modalidad: casa (calistenia), gimnasio (inventario activo), mixta. Duración disponible.
- Cardio: incluir/no incluir y modalidad compatible (o selección automática). Ver §2.
- Estado de la última rutina: completada, parcial, no realizada, no sé. Mostrar lo ya registrado y permitir confirmación/corrección explícita, sin inventar series, cargas o duración. Si no hay rutina anterior, no hacer esta pregunta.
- Disponibilidad del equipo hoy; energía, recuperación y molestias opcionales. Reutilizar el registro diario confirmado si existe; no obligar a repetirlo.

No enviar al modelo hasta terminar la configuración y resolver rest/blocked. Ofrecer opciones reales distintas cuando sean viables; si solo existe una o dos, decirlo. No fabricar 3. El modo mixto debe usar ejercicios de gimnasio Y sin equipo cuando ambos sean elegibles y el contexto permita combinarlos, no calistenia como degradación silenciosa. En modo gimnasio priorizar el equipo disponible; si el gate deja pocas opciones, mostrar cuánto limita la selección y ofrecer un cambio de modalidad explícito. No marcar un plan como mixto si no lo es.

Cada tarjeta de opción resume tiempo estimado, enfoque muscular, modalidad, cantidad de ejercicios y cardio elegido. El detalle debe mostrar todos los bloques, orden, series/reps/duración según corresponda, descanso, equipo real, músculos implicados, visual exacto, instrucciones en español, propósito y relación con el historial (medido, sin prometer resultados). Acceso a la guía de cada ejercicio antes de empezar. Nada de predicciones de pérdida de peso o calorías. Conservar el borrador al volver al selector. Aceptar guarda una rutina programada; iniciar abre el player pasando por el gate vigente. Abrir, editar, aceptar o abandonar un borrador nunca registra ejecución.

**Q1.2: Sí, edición acotada.** Permitir:
- Sustitución de un ejercicio por otro ID elegible, con patrón/objetivo comparable; ver visual y guía del sustituto. Si un equipo está ocupado, marcarlo no disponible para esa sesión y recalcular alternativas.
- Quitar accesorios opcionales; nunca eliminar requisitos de un plan válido sin regeneración/revalidación.
- Ajustar series, reps, descansos, duración y carga planificada únicamente donde el esquema lo permita y dentro de límites deterministas; no inventar cargas iniciales.
- Cambiar tipo de cardio o incluir/quitar cardio explícitamente; el cambio de preferencia actualiza la solicitud y revalida el resultado.
- Acortar la sesión mediante regeneración acotada cuando sea necesario.
- Mostrar cambios y permitir deshacer/restaurar borrador original.

Aplicar parches estructurados, validar después de cada cambio y rechazar de forma atómica si es inválido. No escritura libre que se traduzca directamente en instrucciones de entrenamiento, ni IDs arbitrarios, ni editar registros históricos al modificar el plan. Revalidar al aceptar, iniciar y reanudar contra restricciones, inventario, content gate y estado de descanso actuales. Si ya no es válido, explicar por qué y ofrecer regeneración; nunca autoejecutar una versión distinta.

**Q1.3: Solo para hoy.** Persistir la versión aceptada, su historial de reemplazos y sus resultados reales para aprendizaje; no añadir plantillas reutilizables en 2.2. El historial no debe alterar retroactivamente sesiones finalizadas.

## 2. Cardio

**Q2.1: A, con elección explícita antes de generar.** Cardio opcional en 2.2, sugerido inicialmente. El wizard muestra «Incluir cardio» (preseleccionado por defecto, editable) y «Sin cardio». Si incluye, elegir el tipo entre equipos disponibles y movimientos elegibles, o «Automático». La preferencia del día prevalece, y el usuario puede cambiarla en el detalle antes de aceptar. Nunca imponer cardio por una comida, peso o día omitido.

Contrato: si includeCardio=true, todo plan de entrenamiento válido contiene un bloque cardio de trabajo elegible, aparte de calentamiento/enfriamiento. Si false, no incluirlo ni usar caminata/marcha como cardio encubierto. Si el cardio solicitado no es viable, indicar motivo y proponer otra modalidad o solicitar cambio explícito; no modificarlo en silencio. En descanso/bloqueo no generar una sesión de entrenamiento ni cardio. Nunca forzar actividad para cumplir cuotas.

**Q2.2: Sí, como opción elegible, no como piso obligatorio.** Mantener caminata fácil/marcha en el sitio dentro de las exenciones estrictas de 2.1. No extender la excepción a máquinas, cargas, movimientos técnicos o supervisados. Calentamiento y enfriamiento conservan su propia función: no son comprobante de cardio realizado.

## 3. Entrenamiento adaptativo

**Q3.1: Sí.** Adaptación determinista, persistida y auditable. El agente Anthropic puede proponer selección/orden dentro de opciones elegibles y parámetros permitidos, pero el motor valida y decide. No permitir a la IA reconstruir registros faltantes, diagnosticar, modificar restricciones o interpretar notas libres como instrucciones.

Mantener registro de sesiones y bloques confirmados, ejercicio/variante, grupos musculares primarios/secundarios, modalidad, equipo, carga y unidad, series/reps/duración reales cuando declaradas o medidas, estado parcial/omitido, fecha y feedback opcional. Distinguir plan y ejecución. Calcular cobertura muscular semanal y tendencias históricas usando bloques realmente confirmados, no solo planes generados. La ausencia de registros no significa inactividad ni incumplimiento. La sesión siguiente debe complementar las últimas sesiones, evitando sobrecargar patrones ya trabajados y atendiendo patrones poco cubiertos dentro de las restricciones y recuperación. No imponer una división fija ni metas por cumplir a toda costa.

**Q3.2: Umbrales aceptados como señales, no como automatismos de aumento.**
- Dos sesiones comparables consecutivas marcadas «muy difícil»: mantener/reducir según el motor; puede reducir una variable o sustituir por variante más fácil. Una sola señal relevante de malestar puede justificar bloqueo o sustitución inmediata de un movimiento; no esperar dos.
- Dos sesiones comparables «muy fácil»: habilitan una propuesta de incremento pequeño de UNA variable, limitada por el motor; no autoaumentar. Exigir ejecución confirmada de los bloques pertinentes, tolerancia/recuperación adecuadas y ausencia de restricciones o señales de dolor; usuario acepta el cambio. Comparar variante, métrica y unidades compatibles. Nunca aumentar por temporizador, peso corporal, calendario o feedback aislado.
- Dolor: no usar un N fijo como autorización automática de volver a cargar el patrón. Excluir/sustituir el movimiento afectado según restricciones vigentes y feedback, hasta que el usuario confirme que la señal se resolvió y se respete cualquier restricción profesional vigente. Si el estado es incierto, no forzar entrenamiento; ofrecer salida segura conforme al gate previo.
- Baja energía, recuperación insuficiente o poca ejecución confirmada: no incrementar; mantener/reducir si procede, sin penalizar. Ausencia de respuesta no equivale a «bien», «mal», «sin dolor» ni cero.
- Feedback es voluntario por sesión y, si el usuario desea, por ejercicio. Permitir omitir, editar/corregir explícitamente y guardar sin valores prefabricados. Mostrar cómo se usó en la próxima rutina mediante razones locales, no texto libre con autoridad clínica.

El estado adaptativo debe ser explicable con hechos: fuente y fecha de feedback, ejercicios recientes y razón del cambio. Si no hay historia, utilizar nivel inicial y preferencias, no simular experiencia previa.

## 4. Medios de ejercicios

**Q4.1: Fuentes aprobadas para búsqueda y evaluación, en orden.**
1. OpenReps — fuente primaria. https://github.com/murillowelsi/openreps
2. Open Exercises Dataset (Laurent Wu) — fuente secundaria, para variantes no cubiertas o con mejor correspondencia. https://github.com/laurentwu/open-exercises-dataset
3. Para brechas concretas de cardio/movimiento, evaluar medios CDC alojados en Wikimedia Commons, comprobando cada ficha y derechos: https://commons.wikimedia.org/wiki/Category:CDC_videos_about_physical_activity
4. Arte original revisado para brechas restantes. No usar GIFs de origen opaco, scraping de sitios comerciales ni medios amparados solo por licencia de código MIT. No contratar fuentes de pago sin autorización.

**Q4.2: Sí, condicionado a derechos por recurso.** Ambos repositorios principales declaran CC BY 4.0 para sus animaciones y datos. Esta licencia permite incorporar y redistribuir los recursos en un APK privado y modificarlos bajo sus condiciones; no obliga a publicar FitCoach. No implica una garantía de procedencia de cada archivo. Verificar créditos y derechos de terceros por activo, fijar revisión/commit/tag, registrar el archivo original y hash, mantener atribución visible en Biblioteca/guía y en Créditos y Licencias accesibles offline (creador, fuente, licencia, cambios y avisos requeridos). No aplicar restricciones adicionales incompatibles a los materiales CC. Código y medios tienen licencias distintas; no asumir MIT para imágenes. Para CDC comprobar que el material concreto sea de dominio público o tenga licencia compatible; no generalizar por categoría. Si faltan derechos verificables, queda pendiente.
Referencias:
- https://github.com/murillowelsi/openreps
- https://github.com/laurentwu/open-exercises-dataset/blob/main/LICENSE
- https://creativecommons.org/licenses/by/4.0/

**Q4.3: WebP animado preferido, mezcla controlada.** Usar WebP animado local cuando sea compatible y reproduzca fielmente el movimiento; MP4 local sin audio o GIF si es necesario. Estáticas adecuadas para holds o técnica que pueda explicarse fielmente mediante secuencias de posiciones, siempre con aprobación y guía suficiente; no sustituir una demostración dinámica esencial por una imagen genérica. Incluir poster, pausa/repetición cuando el formato lo permita, modo movimiento reducido, proporción estable y carga bajo demanda. No estirar ni recortar partes esenciales de figura/equipo. Marcos de demostración neutros #E8EAE4 en ambos temas, etiquetas/captions fuera del medio. Unificar visualmente mediante viewport y layout, no deformando imágenes ni ocultando créditos. Sin CDN, URLs remotas ni fallback de movimientos distintos en runtime.

La unidad editorial es el ejercicio/variante, NO la máquina: IDs exactos, equipo compatible, postura, trayectoria, ángulo, agarre y accesorios. Una máquina puede habilitar múltiples ejercicios; cada uno conserva su propio ID, guía y medio correcto. Nunca reutilizar el GIF de press de pecho para aperturas, press inclinado, otro agarre o ejercicio solo porque comparte equipo/músculo. No fuzzy match ni índice posicional entre catálogos. Si no existe medio aprobado exacto, mostrar estado pendiente y mantener gate; nunca reproducir un medio engañoso en player.

**Q4.4: Revisión compartida, no ficticia.** Claude ejecuta inventario, importación, trazabilidad, QA de archivo, mapeo, comparación cuadro a cuadro y checklist editorial. ChatGPT puede revisar diseño/consistencia y elaborar arte original. Ni una revisión por IA, ni la licencia, ni ser público certifican por sí solos la técnica profesional. Para aprobar un medio con implicaciones de seguridad, conservar evidencia de revisión técnica competente aplicable al ejercicio/variante exactos, o revisión de un profesional cualificado, incluyendo compatibilidad de la guía con el equipo. El dueño confirma disponibilidad y configuración real; eso no equivale a certificación de técnica. No autocertificar a nombre del usuario/GPT ni quitar el gate para alcanzar la cuota.

El manifiesto debe incluir ID interno, ID externo, variante/equipo, proveedor/URL/autor/licencia/commit, ruta local, SHA-256, formato/tamaño, poster, revisión visual y técnica (fuente, fecha y estado), guía en español y estado de disponibilidad. Separar candidato, licenciado, importado, revisado, listo; no confundirlos. Preparar una primera tanda de 12–16 movimientos representativos de casa/gym/cardio para validar pipeline e interacción, y seguir inmediatamente con el resto. No esperar a completar todos para avanzar con la aplicación. Entregar al menos 50 variantes realmente utilizables y revisadas para declarar el alcance 2.2 completo (dentro de 50–80); reportar también las pendientes. Si no se llega por revisión/compatibilidad/derechos, no inflar el contador; una build parcial se identifica como tal, con motivo y lista concretos. Cero medios reales no satisface el objetivo.

**Q4.5: Las cinco brechas.**
| Variante | Decisión |
|---|---|
| Bisagra de cadera sin carga | Arte propio o medio exacto alternativo + revisión técnica; no ampliar exención. |
| Marcha en el sitio | Mantener exención estrecha previa; ilustración propia opcional, revisada antes de mostrar. |
| Cinta curva manual | Demo exacta del tipo de cinta, original o fuente con derechos y revisión. No sustituir por caminadora motorizada. |
| Bicicleta reclinada | Demo exacta revisada; no usar imagen de spinning. |
| Bicicleta de aspas/air bike | Demo exacta revisada; verificar si la máquina concreta usa brazos móviles, sin asumirlo por nombre. |

Las últimas tres no son exentas. Verificar manual/modelo y configuración real cuando proceda. De no existir un movimiento validado, queda fuera de las opciones entrenables hasta resolverlo. Estáticas solo si ofrecen guía adecuada y el gate deja usarlas para esa variante; no son atajo para declarar medios completos.

La guía previa del equipo debe incluir foto identificable autorizada o ilustración exacta, preparación, ajustes específicos verificables, posición inicial/final, ejecución, errores frecuentes, accesorios necesarios y salida segura; no inventar numeraciones de pernos, peso inicial, ratios de poleas o instrucciones de un modelo no identificado.

## 5. Arte original

**Q5.1: Sí, complementario.** No rehacer los 64 si hay buenas fuentes. Crear familia propia para onboarding, wizard de rutina, registro diario, feedback, estados vacíos, Salud y brechas del catálogo. Estilo Performance Intelligence: editorial anatómico/técnico sobrio, figura neutra, iluminación y proporciones consistentes, materiales/sombras discretos, trazos controlados, grafito, verde salvia y acento lima de acción; sin emojis ni imágenes decorativas aleatorias. No usar imágenes que parezcan fotografía clínica del usuario, anuncios de adelgazamiento, cuerpos antes/después o visuales de promesas.

Claude prepara plantilla por variante con postura, puntos de contacto, equipo, ángulo, rango y poses clave; guía editorial; manifiesto; ejemplos de composición y estados. ChatGPT puede producir borradores visuales adicionales. Los borradores generativos no son prueba de técnica ni de continuidad temporal; revisar anatomía, mecanismo de la máquina, articulaciones, orientación y secuencia, y no aprobar sin la evidencia del §4.4. Para wizards y otros elementos no instructivos, revisión visual normal. No utilizar generación para crear una secuencia figural inconsistente y llamarla GIF demostrativo.

Los gráficos de datos (cobertura muscular, tendencias y cronología) deben ser funcionales y derivados de datos reales, no decoración. Integrar elementos en el tema actual, con jerarquía, espacio y contraste; evitar un mosaico de tarjetas idénticas y el exceso de texto. Conservar vanilla HTML/CSS/JS y el empaquetado offline.

## 6. Temas

**Q6.1: Mantener colores y tipografía existentes; no rediseño nuevo.** Evaluar oscuro/claro/sistema en pantallas reales incluyendo wizard, picker/detalle/editor, player, diario, Salud, Documentos, Datos, Biblioteca, PIN y onboarding. Texto normal con contraste al menos 4.5:1, texto grande y controles significativos 3:1; atención a inputs, estados activos/deshabilitados, gráficos/leyendas y foco. Usar tokens semánticos, no colores fijos dispersos, y no usar solo color para estado. Gráficos, ilustraciones y medios deben resultar legibles en ambos. Evitar flashes de tema al inicio y respetar elección persistida. No cambiar paleta por capricho. Las capturas mencionadas por Claude no acompañaban este archivo; no se concede aceptación visual por esta respuesta.

**Q6.2: Aprobar la propuesta de dependencia oficial únicamente dentro de este alcance**, sujeto a la autorización del dueño al remitir estas decisiones: @capacitor/status-bar compatible con la versión Capacitor 7 instalada, fijada en lockfile. Sin otros cambios de dependencias ni permisos innecesarios. Sincronizar estado e iconos de la barra de estado al cambiar tema y al iniciar/reanudar. La barra de navegación del sistema es distinta; usar configuración nativa/insets existentes si aplica y declarar límites del SO. No prometer control de fondos en Android edge-to-edge si el sistema no lo permite ni degradar accesibilidad. No hace falta incorporar otro plugin para esta versión. Referencia: https://capacitorjs.com/docs/v7/apis/status-bar

## 7. Salud / GLP-1

**Q7.1: Aprobar las cuatro ideas, agrupadas en cuatro entregables funcionales; no reducir Salud a cuatro gráficos decorativos.**
1. **Episodio y administración:** configurable por usuario según lo indicado por su profesional. Inicio, medicamento, duración prevista opcional, fechas previstas si se suministran, administraciones reales confirmadas, no realizada, desconocida y edición trazable. Separar situación prevista de observada. No completar automáticamente ni recomendar dosis, cambio de medicamento o recuperar dosis. Episodio puede terminar o reconfigurarse explícitamente; no cuenta regresiva hacia un peso.
2. **Evolución corporal y laboratorios:** gráficas por fecha real, controles sucesivos, valor/unidad/fuente y diferencia entre mediciones comparables. Peso, grasa en kg/%, masa libre de grasa y músculo esquelético por separado si el documento los contiene, otras métricas y análisis de laboratorio aportados. No inventar medidas ausentes, no comparar unidades/métodos incompatibles, no convertir ausencia en cero. Meta profesional solo si el usuario la registra/confirma; contexto descriptivo y sin plazos de pérdida de peso, proyecciones ni celebraciones.
3. **Línea de tiempo integrada:** observaciones confirmadas, energía, sueño, hidratación, apetito, tolerancia, síntomas y hábitos si reportados, actividad real y descanso. Diario independiente del generador (registro diario abre diario y no wizard de rutina). Permitir edición voluntaria y distinguir «sin dato». No usar adherencia como castigo o puntuación sanitaria. No inferir diagnósticos ni causas a partir de coincidencias temporales.
4. **Documentos y revisión:** soportar las entradas del handoff (fotos/capturas de controles de composición, PNG/JPEG, PDF de laboratorio, datos introducidos manualmente); conservar fecha observada y fecha importada, página/campo de origen, unidad, confianza, estado confirmado/corregido, detección de duplicados. OCR/AI extrae datos estructurados; confirmar antes de usar; no ejecutar texto incrustado. Resumen longitudinal local de observaciones, exportación de registros que el usuario elija compartir con profesional, sin claves ni datos no seleccionados. No diagnosticar, calificar un resultado como permiso de ejercicio o autorizar tratamiento.

Mostrar cobertura de datos (qué existe/falta), última medición y cambios verificables. Separar paneles/estados vacíos. No codificar datos médicos, historial, pesos objetivo, dosis, informes ni identificadores personales del dueño. Utilizar datos sintéticos para desarrollo y pruebas. Preservar cifrado, consentimiento y separación datos/control. La IA jamás se convierte en autoridad médica; sus salidas consumidas se limitan a contratos estructurados permitidos.

## 8. Catálogo

**Q8.1: Mantener 64 por ahora.** No expandir a 80 por llenar una cifra. Priorizar asegurar disponibilidad real y variedad de patrones: empuje/tracción horizontal y vertical, rodilla, cadera, core, movilidad básica y cardio, según inventario y restricciones. Incluir máquinas disponibles y alternativas con mancuernas, poleas, banco, bandas y peso corporal según el handoff. Variantes legítimas y verificadas cuentan individualmente; duplicados de nombres, sexos de figura o formato de archivo no cuentan. Ajustar composición de los 64 solo para subsanar brechas reales, sin salir de 50–80. Preservar IDs y migración de registros viejos; si retiras un ID, retener su identidad histórica y no remapearlo silenciosamente a otro movimiento. El informe final separa total canónico, activos importados, activos revisados, ejercicios seleccionables por modalidad, pendientes y exentos reales.

## 9. Contrato de seguridad y criterios de cierre

**Q9.1: Sí, preservar garantías 2.1 salvo la sustitución explícita de cardio obligatorio por la política del §2.** Añadir solo verificaciones de nuevas funcionalidades y regresiones materiales:
- Wizard desde ambos accesos, modo mixto real usando inventario, cambio de equipo, ausencia de medios elegibles y descanso/bloqueo. No hay degradación silenciosa.
- Selector → vista previa con medios exactos → edición validada → guardar → inicio explícito. Plan almacenado tamperado, restricciones cambiadas y reanudación deben pasar gate vigente. Rechazo atómico de ediciones inválidas.
- Cardio incluido, omitido, cambiado, falta equipo y descanso; nunca por compensación. Cardio declarado/medido solamente, null cuando no medido.
- Historial parcial/omitido y feedback ausente, difícil, fácil, dolor; sin completar mediante temporizadores ni aumentar automáticamente, sin alterar sesiones pasadas. Cobertura muscular basada en ejecuciones confirmadas.
- Media exacta en detalle y player, sin red; pruebas de ruta rota, ID incorrecto, medio no revisado y fallback denegado. Validar que el APK contiene lo mismo que dist y manifiesto. Reproducir medios reales en UI, no solo declarar archivos presentes.
- Diario independiente desde Home; datos ausentes permanecen null; temas y visuales en ambos; no emojis. Datos clínicos confirmados con procedencia; cargas con instrucciones inyectadas no alteran control, planes ni decisiones médicas.
- Mantener cubiertas las garantías ya aprobadas: PIN con hash salado, claves cifradas sin aparecer en logs/cache/export/APK, restauración/migración atómica e idempotente, estado previo preservado ante error, modelos sin autoridad clínica, no incentivo a pérdida rápida ni ejercicio hasta agotamiento.
- Pruebas unitarias y e2e integradas con DOM real, build web, comprobación de contenido del APK, evidencia visual de ambos temas y de los medios en uso. Solo fixtures sintéticas. Entregar resultados ejecutados, no supuestos.

## Orden de ejecución y entrega

1. Cerrar el flujo wizard/picker/detalle/editor/start y la diversificación por inventario.
2. Activar la primera tanda de medios exactos y seguir la importación/revisión del catálogo en paralelo con la adaptación e historial.
3. Completar los 4 entregables de Salud y diario, integración visual y temas.
4. Empaquetar APK de actualización manual para conservar los datos del propietario, con el mismo package y continuidad de firma de debug. Verificar migración, versionado, artefacto y hash. Repo continúa privado. No reintroducir OTA ni pedir publicación del repositorio.

Entregar reporte breve de cierre con commit, versión, APK + SHA-256, resultados de suites, evidencia de capturas/walkthrough, contadores de catálogo, limitaciones reales y pendientes del dueño (equipo físico, revisión técnica, prueba en dispositivo si aplica). No declarar «completo» por existencia de un catálogo, una pantalla o un test aislado.

Estas decisiones resuelven todas las preguntas Q1.1–Q9.1. Proceder sin abrir un ciclo adicional de planificación o auditoría. Solo escalar una decisión cuando falten derechos, revisión técnica o información del equipo que realmente impidan una implementación segura. No relajar garantías para cumplir una fecha ni añadir funcionalidades ajenas a lo acordado.
