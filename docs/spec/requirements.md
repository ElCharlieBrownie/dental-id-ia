# Dental ID AI — Requisitos del MVP

| Campo | Valor |
|---|---|
| Proyecto | `dental-id-ia` |
| Documento | Especificación de requisitos (Spec-Driven Development) |
| Estado | **Aprobada con condiciones** (8 condiciones, §12) y alineada con el dominio T-03 (entidad Persona, §13); T-05 implementada en local con mocks |
| Fuente principal | `AGENTS.md` |
| Región AWS prevista | `us-east-2` (Ohio) — ningún recurso fuera de ella sin autorización expresa |
| Idioma | Documentación en español; identificadores, endpoints y convenciones de código en inglés |

> **Regla forense transversal (aplica a todo el documento):** Dental ID AI es una herramienta de
> apoyo pericial. Nunca emite una identificación humana concluyente de manera autónoma, nunca
> expresa probabilidades de identidad y nunca sustituye el juicio del especialista forense.
> Todo hallazgo generado por IA se presenta como *observación observable sujeta a revisión*.

---

## 1. Problema que resuelve

La identificación forense odontológica requiere comparar registros dentales *ante mortem* (AM,
en vida: radiografías, fotografías, odontogramas) con registros *post mortem* (PM) de una persona
fallecida o no identificada. Hoy ese contraste suele hacerse de forma manual: el especialista abre
dos imágenes, recorre pieza por pieza (numeración FDI) y anota concordancias y discrepancias en
documentos separados. Es un trabajo lento, propenso a omisiones y difícil de auditar: no siempre
queda claro qué imagen sustentó cada observación, ni qué era observable y qué no.

Dental ID AI ataca ese problema en tres frentes:

1. **Estructuración:** convierte cada imagen dental en una lista estructurada y validada de
   características observables por pieza (presencia/ausencia, restauraciones, coronas,
   tratamientos visibles, calidad de imagen, elementos no evaluables), extraídas con ayuda de
   Amazon Bedrock y validadas con Pydantic antes de persistirse.
2. **Comparación sistemática y reproducible:** un motor determinista en Python cruza los hallazgos
   AM y PM pieza por pieza y clasifica cada una como `CONCORDANT`, `DISCREPANT`,
   `INDETERMINATE` o `NOT_ASSESSABLE`, sin delegar la conclusión a un modelo generativo.
3. **Trazabilidad:** cada resultado queda ligado a la evidencia original (almacenada sin
   modificar en S3), al análisis que la describió y a la comparación que la contrastó, con
   marcas de tiempo y *checksum* de integridad.

El valor para el especialista no es «la IA identifica a la persona», sino **llegar a la revisión
pericial con el trabajo de contraste ya organizado, pieza por pieza, y con las incertidumbres
explícitamente marcadas**.

## 2. Objetivo general

Construir en 48–72 horas (una persona) una demostración funcional extremo a extremo que permita:
crear un caso forense, cargar evidencias dentales AM y PM, analizarlas con IA multimodal,
compararlas con reglas deterministas y presentar un informe comparativo revisable por un
especialista, usando servicios *serverless* de AWS en `us-east-2`.

## 3. Objetivos específicos

| # | Objetivo específico | Verificable mediante |
|---|---|---|
| OE-1 | Preservar la evidencia original inmutable en S3, con acceso solo mediante URLs prefirmadas de corta expiración. | RF-05, RF-06; inspección del bucket y del flujo de carga |
| OE-2 | Extraer características odontológicas observables por pieza FDI desde imágenes, con validación Pydantic estricta y expresión explícita de incertidumbre. | RF-07…RF-10; pruebas con imágenes sintéticas de la demo |
| OE-3 | Comparar registros AM/PM con un motor determinista, reproducible y testeado unitariamente, sin intervención de un modelo generativo en la decisión. | RF-11…RF-13 |
| OE-4 | Presentar concordancias, discrepancias e indeterminados en una interfaz clara, con aviso permanente de que se requiere revisión especializada. | RF-14, RF-15 |
| OE-5 | Mantener trazabilidad completa evidencia → análisis → comparación, incluyendo modelo/prompt usados, tiempos y errores. | RF-16, RNF-06 |
| OE-6 | Operar dentro de los límites del *hackathon*: una sola persona, 48–72 h, sin costos no autorizados y sin datos personales reales. | RNF-02, RNF-07; tareas T-00 |

## 4. Actores del sistema

| Actor | Descripción | Interacción con el MVP |
|---|---|---|
| **Especialista forense / usuario de la demo** | Persona que opera la plataforma. En el MVP no hay cuentas individuales (ver §10 y riesgos). | Crea casos, sube imágenes AM/PM, revisa análisis, ejecuta comparaciones, genera el informe. |
| **Operador del sistema** (la misma persona desarrolladora) | Despliega y supervisa la infraestructura con AWS SAM. | Valida credenciales y región, despliega, revisa logs y costos (presupuestos). |
| **Amazon Bedrock** (actor externo) | Servicio de IA multimodal invocado desde el backend. | Recibe imagen + *prompt* acotado; devuelve texto JSON que el backend valida. Nunca decide la comparación. |
| **AWS (S3, DynamoDB, Lambda, API Gateway)** | Infraestructura gestionada. | Almacenamiento, persistencia, cómputo y exposición REST. |

No existen en el MVP: administradores, pacientes, instituciones ni múltiples *tenants*.

## 5. Requisitos funcionales

Prioridad: **P0** = camino crítico de la demo; **P1** = deseable si queda tiempo; **P2** = fuera del
MVP salvo autorización.

### 5.1 Casos

| ID | Requisito | Prioridad |
|---|---|---|
| RF-01 | El sistema permite **crear un caso** con una referencia interna (`caseReference`, texto corto sin datos personales) y una descripción opcional. Cada caso recibe un `caseId` único (UUID) generado por el backend. | P0 |
| RF-02 | El sistema permite **listar los casos** creados (ordenados por fecha de creación descendente) y **consultar un caso** concreto con sus metadatos. | P0 |
| RF-03 | El caso no recoge nombre, documento de identidad ni ningún dato identificable de personas reales; la interfaz lo advierte al crear el caso. | P0 |

### 5.2 Evidencias (registros) e imágenes

| ID | Requisito | Prioridad |
|---|---|---|
| RF-04 | Cada evidencia se clasifica como `ANTE_MORTEM` o `POST_MORTEM` y pertenece a exactamente un expediente. Una evidencia AM se asocia a una **persona AM** del expediente (varias evidencias AM pueden compartir persona); una evidencia PM es un **candidato no identificado** sin persona asociada. Un expediente puede contener varias personas AM y varios candidatos PM. | P0 |
| RF-05 | La carga de la imagen se realiza **directamente del navegador a S3** mediante URL prefirmada `PUT` de corta expiración (p. ej. 15 min), solicitada primero al backend. El backend nunca recibe los bytes de la imagen ni expone credenciales AWS al frontend. | P0 |
| RF-06 | La evidencia original se almacena **sin modificar** en S3, cifrada en reposo (SSE-S3 por defecto del bucket) y con acceso público bloqueado. Al confirmar la carga, el backend valida tamaño/tipo con `HEAD` sobre el objeto y calcula su `SHA-256` como huella de integridad. | P0 |
| RF-07 | Formatos admitidos en el MVP: `image/jpeg` e `image/png`; tamaño máximo configurable (propuesta: 10 MB). Fuera de eso, la carga se rechaza con error claro. La compatibilidad exacta de formatos con el modelo elegido **debe validarse en T-00**. | P0 |
| RF-08 | El sistema permite **descargar/ver** una evidencia ya cargada mediante URL prefirmada `GET` de corta expiración, generada bajo demanda. | P0 |
| RF-09 | Estados de una evidencia: `PENDING_UPLOAD` → `UPLOADED` → (`PROCESSING`) → `ANALYZED` \| `NOT_ASSESSABLE` \| `FAILED`. Las transiciones quedan registradas con marcas de tiempo. Los estados de **cada análisis** asociado son exclusivamente `PENDING` → `PROCESSING` → `COMPLETED` \| `FAILED` (condición de aprobación 3; mapeo en `design.md` §4). | P0 |

### 5.3 Análisis mediante IA (Amazon Bedrock)

| ID | Requisito | Prioridad |
|---|---|---|
| RF-10 | Al confirmarse la carga de una imagen válida, el sistema inicia **automáticamente** su análisis invocando a Amazon Bedrock (vía API Converse de `bedrock-runtime`, con `maxTokens` explícito acotado y temperatura baja si el modelo lo admite), pasando la imagen y un *prompt* que exige **solo** características observables en formato JSON. La interfaz muestra el progreso mediante *polling* del estado del registro (sin WebSockets). | P0 |
| RF-11 | La respuesta de Bedrock se normaliza y valida con modelos **Pydantic estrictos** (ver §7). Si la respuesta es JSON inválido, está incompleta, contiene códigos FDI fuera de rango, FDI duplicados o cualquier campo fuera del esquema, el análisis se marca `FAILED` y el registro `FAILED`: **no se persiste ningún hallazgo** y el usuario puede reintentar (nuevo intento en `PENDING`). | P0 |
| RF-12 | Cada hallazgo válido describe, por pieza FDI (permanente, 11–48): `presence` (`PRESENT` \| `ABSENT` \| `UNKNOWN`), características observables comparables (`restorationVisible`, `crownVisible`, `endodonticTreatmentVisible`: `true` \| `false` \| `null`), un nivel cualitativo de confianza de la *observación* (`HIGH` \| `MEDIUM` \| `LOW`) y una nota breve. Una pieza **ausente en la lista** del modelo se interpreta como *no observada* (`UNKNOWN`), nunca como ausente. | P0 |
| RF-13 | El análisis incluye una valoración global de **calidad de imagen** (`GOOD` \| `LIMITED` \| `POOR` \| `NOT_ASSESSABLE`) y una lista de **limitaciones** detectadas (borrosidad, encuadre parcial, pieza no visible…). Si la calidad es `POOR`/`NOT_ASSESSABLE`, el análisis puede estar `COMPLETED` (respondió y validó) pero la evidencia queda `NOT_ASSESSABLE` y no comparable; la UI lo indica. | P0 |
| RF-14 | Se registra y conserva (en S3, privado) la **respuesta cruda** del modelo de cada análisis, junto a la trazabilidad completa (condición 4): identificador de evidencia (`recordId`), `analysisId`, estado del análisis, `modelId`, versión del *prompt* (`promptVersion`), fecha del análisis (`createdAt`/`completedAt`) y marcas de tiempo. Los logs de CloudWatch **nunca** contienen la imagen, su representación en *base64* ni la respuesta cruda completa. | P0 |
| RF-15 | El sistema debe poder operar en **modo simulado** (`ANALYSIS_MODE=mock`, hallazgos precargados sin llamar a Bedrock), como contingencia demostrable si Bedrock no está disponible, no tiene permisos o el costo no se autoriza. Todo análisis simulado lleva `simulated=true` persistido y se muestra en UI e informe con el rótulo visible **«SIMULADO»** (condición 6): nunca puede confundirse con un resultado real de IA, ni siquiera en el informe imprimible. | P0 (contingencia) |
| RF-24 | **Idempotencia de eventos (condición 2).** Los eventos S3 se entregan *at-least-once* (pueden duplicarse). La entrega duplicada del mismo objeto (misma evidencia/`eTag`) no debe invocar dos veces a Bedrock ni crear resultados duplicados: el worker reclama cada intento de forma condicional y, ante un duplicado llega a un análisis ya `PROCESSING`/`COMPLETED`/`FAILED` para esa clave, termina sin efecto (mecanismo en `design.md` §4). El reanálisis *manual* explícito es un intento nuevo, no un duplicado. | P0 |
| RF-25 | **Residencia (condiciones 7–8).** Toda la infraestructura de la aplicación permanece en `us-east-2`. **No se habilitan perfiles de inferencia cross-region** (`us.` u otros) sin autorización expresa del usuario registrada en T-00; ante su necesidad, el trabajo se detiene y se presenta la alternativa. Por defecto solo se admite un `modelId` invocable en `us-east-2` sin perfil cross-region, o el modo `mock`. | P0 |
| RF-26 | **Persona AM separada (alineación T-03).** El dominio distingue expediente, persona AM y evidencia. La persona se referencia solo con `displayReference` opaco (p. ej. `AM-DEMO-001`): prohibidos nombre, documento u otro identificador real (RF-03). Asociar una evidencia AM a una persona de otro expediente, o una PM a una persona AM, es `422`. | P0 |
| RF-27 | **Múltiples candidatos sin búsqueda automática.** Un expediente admite varias personas AM y varios registros PM candidatos para una misma evidencia PM y viceversa. La futura comparación (T-07) será **por pares AM/PM elegidos por el especialista**, sin búsqueda automática 1:N, ranking ni veredictos de identidad; la decisión final es siempre del especialista. | P0 (estructural) / T-07 (comparación) |

### 5.4 Comparación determinista AM vs. PM

| ID | Requisito | Prioridad |
|---|---|---|
| RF-16 | El sistema permite comparar **un** registro `ANTE_MORTEM` con **un** registro `POST_MORTEM` del mismo caso, siempre que ambos tengan análisis válido (`ANALYZED`). En caso contrario responde `409`/`422` con explicación. | P0 |
| RF-17 | La comparación la ejecuta un **motor de reglas deterministas en Python** sobre los hallazgos validados. Ningún modelo generativo interviene en la decisión. El mismo par de análisis produce siempre el mismo resultado. | P0 |
| RF-18 | El resultado se expresa **por pieza FDI** usando exclusivamente los estados `CONCORDANT`, `DISCREPANT`, `INDETERMINATE` y `NOT_ASSESSABLE`, según la matriz de reglas de `design.md` §7.3. | P0 |
| RF-19 | El resultado global de una comparación es un **resumen de conteos** (piezas concordantes, discrepantes, indeterminadas, no evaluables) y una lista de piezas que requieren atención del especialista. **Prohibido**: veredictos de identidad, porcentajes de probabilidad de identidad o cualquier conclusión forense definitiva. | P0 |
| RF-20 | Cada comparación se persiste con referencias a ambos registros y análisis, `comparisonId`, fecha y versión del motor (`engineVersion`), y puede listarse/consultarse después. | P0 |

### 5.5 Presentación e informe

| ID | Requisito | Prioridad |
|---|---|---|
| RF-21 | La interfaz muestra, por pieza, los hallazgos AM y PM lado a lado y el estado de comparación, con codificación visual accesible (no solo por color). Un aviso permanente recuerda que los hallazgos de IA requieren revisión especializada y que el sistema no identifica personas. | P0 |
| RF-22 | El sistema genera un **informe comparativo imprimible** (vista en el navegador con «Imprimir / Guardar como PDF» del propio navegador) que incluye: referencias del caso (sin datos personales), evidencias comparadas con su huella `SHA-256`, resumen de conteos, tabla por pieza, limitaciones de ambos análisis, modelo y *prompt* usados, y la advertencia de revisión especializada. Sin librerías PDF de servidor en el MVP. | P0 |
| RF-23 | Reanalizar una evidencia (nuevo `analysisId`) y volver a comparar son posibles sin modificar la evidencia original. | P1 |

### 5.6 Fuera de los requisitos P0 (explícito)

- Editar/borrar casos o evidencias (la preservación de evidencia prima; el borrado, si algún día existe, requerirá auditoría).
- Autenticación de usuarios y roles (ver §10: limitación asumida y mitigada).
- Búsqueda automática 1:N con ranking contra una base de personas/casos (las comparaciones futuras serán por pares AM/PM elegidos por el especialista dentro del expediente, RF-27).

## 6. Requisitos no funcionales

| ID | Requisito | Criterio / cómo se verifica |
|---|---|---|
| RNF-01 | **Separación de responsabilidades y secretos fuera del frontend.** El frontend es React+Vite+TypeScript estático; toda llamada a AWS/Bedrock ocurre en Lambda. Ninguna credencial ni clave aparece en el código del navegador. | Revisión de `src/services/`; la única configuración frontend es la URL pública de la API (`VITE_API_BASE_URL`). |
| RNF-02 | **Costo controlado y sin sorpresas.** Todos los recursos en `us-east-2`, *pay-as-you-go*, sin VPC/NAT, sin *provisioned throughput*, sin modelos aprovisionados. Antes del primer despliegue se crea una **alerta de presupuesto (AWS Budgets)** con el umbral que fije el usuario y se verifican créditos/cuotas de la cuenta. Bedrock se factura por token: su costo real **debe medirse en T-00**, no asumirse. | T-00; consola de facturación/Budgets. |
| RNF-03 | **Seguridad de la evidencia.** Bucket privado con **Block Public Access totalmente activado** (las cuatro opciones) y cifrado; URLs prefirmadas ≤15 min; roles IAM por función con mínimo privilegio (ni `bedrock:*` ni `s3:*` genéricos); CORS restringido a orígenes configurados por variable de entorno (nunca credenciales en el navegador). | Revisión de la plantilla SAM e IAM; prueba de acceso anónimo denegado. |
| RNF-04 | **Tiempos de respuesta.** API Gateway + Lambda deben responder los endpoints síncronos en <3 s en condiciones normales. El análisis con Bedrock se ejecuta **fuera** del ciclo petición/respuesta (worker asíncrono), porque una invocación multimodal puede superar el límite de ~29 s de la integración síncrona de API Gateway — límite que el T-00 debe confirmar con una imagen real de demo. | Medición en T-10. |
| RNF-05 | **Fiabilidad ante IA inválida y eventos duplicados.** Ningún hallazgo entra en el sistema sin pasar Pydantic; ante duda, el sistema se abstiene (`INDETERMINATE`/`NOT_ASSESSABLE`/`FAILED`) en lugar de inventar. Reintentos ante `ThrottlingException` con *backoff* adaptativo (máx. 5, según la skill de Bedrock); errores no reintentables (`ValidationException`, `AccessDeniedException`) no se reintentan en bucle. Las entregas duplicadas de eventos S3 son absorbidas sin coste adicional de inferencia (RF-24). | Pruebas unitarias del parser/validador y de doble invocación del worker (T-06). |
| RNF-06 | **Observabilidad y trazabilidad.** Cada entidad lleva `createdAt`/`updatedAt`; cada análisis guarda `modelId`+`promptVersion`; cada comparación guarda `engineVersion`. Logs estructurados en CloudWatch con `requestId`/`caseId`/`recordId`/`analysisId`, sin contenido de imágenes ni PII. Retención corta de logs configurada en la plantilla. | Revisión de logs en T-11. |
| RNF-07 | **Datos exclusivamente sintéticos o autorizados.** La demo usa imágenes sintéticas o expresamente autorizadas, sin información identificable de pacientes reales. La interfaz y el informe lo declaran. | Dataset de demo documentado en T-10. |
| RNF-08 | **Mantenibilidad en 72 h.** Componentes pequeños y reutilizables; lógica de dominio (esquemas, motor de comparación, *prompt*) separada de los adaptadores HTTP y de AWS; tests unitarios para parser y motor; nombres en inglés en código, textos de UI en español. | Estructura de `design.md` §2. |

## 7. Modelo de hallazgos esperado (resumen)

Detalle normativo en `design.md` §7.1 (esquemas) y §7.2 (comparación). Esquema conceptual de la salida del modelo (validado con
Pydantic, sin asumir *Structured Outputs* nativo de Nova Lite):

```json
{
  "imageQuality": { "level": "LIMITED", "limitations": ["distal right quadrant partially out of frame"] },
  "findings": [
    {
      "fdiCode": "11",
      "presence": "PRESENT",
      "restorationVisible": false,
      "crownVisible": false,
      "endodonticTreatmentVisible": null,
      "confidence": "MEDIUM",
      "note": "central incisor visible, slight blur"
    }
  ]
}
```

Reglas duras del esquema: códigos FDI permanentes válidos (11–48) y sin duplicados; `presence`
y calidad dentro de los *enums* permitidos; características comparables solo `true/false/null`;
sin campos extra. Cualquier violación descarta el análisis completo (RF-11).

## 8. Criterios de aceptación

Un requisito se considera cumplido solo si su flujo principal funciona de extremo a extremo con
validación de entradas, gestión de errores explícita y verificación manual o automatizada
(criterio de `AGENTS.md` §11). Aceptación del MVP por escenario:

| # | Escenario | Criterio de aceptación |
|---|---|---|
| CA-01 | Crear y listar casos | Crear un caso devuelve `201` con `caseId`; aparece en el listado; la UI advierte contra el uso de datos personales reales. |
| CA-02 | Subir evidencia AM y PM | La imagen viaja del navegador a S3 sin pasar por el backend; el registro queda `UPLOADED` con `sha256`, tamaño y tipo validados; un archivo >10 MB o de tipo no admitido es rechazado con error comprensible. |
| CA-03 | Analizar con IA (o modo simulado etiquetado) | Tras la carga, el análisis transita `PENDING` → `PROCESSING` → `COMPLETED` (registro `ANALYZED`, o `NOT_ASSESSABLE` si la calidad lo impide) o `FAILED` con motivo y sin hallazgos, en un plazo razonable observado en T-00/T-10; los hallazgos visibles en pantalla coinciden con el JSON persistido y superan la validación Pydantic; la respuesta cruda queda en S3 y fuera de los logs; cada análisis muestra evidencia, `modelId`, `promptVersion` y fecha. |
| CA-04 | IA devuelve basura | Con una imagen o respuesta simulada inválida (JSON roto, FDI duplicado, FDI «99»), el análisis **no** persiste hallazgos y el estado refleja el fallo; la comparación queda bloqueada para esa evidencia. Verificable con tests unitarios del validador. |
| CA-05 | Comparar AM vs. PM | Comparar dos análisis válidos produce una tabla por pieza con estados de RF-18, conteos coherentes con la tabla y **ningún** veredicto de identidad ni porcentaje de probabilidad en API ni UI. |
| CA-06 | Informe | El informe imprimible incluye evidencias con `SHA-256`, conteos, tabla, limitaciones, modelo/*prompt* y advertencia de revisión; se genera sin servicios adicionales de pago. |
| CA-07 | Seguridad básica | Sin credenciales en el frontend (revisión del bundle); bucket no público; URLs prefirmadas caducan; CORS solo para el origen configurado. |
| CA-08 | Costo | Existe alerta de presupuesto activa **antes** del despliegue; T-00 documenta disponibilidad real del modelo en `us-east-2`, su `modelId`/perfil y el gasto observado en las pruebas. |
| CA-09 | Degradación honesta | Si Bedrock no está disponible, la demo completa puede ejecutarse en modo simulado: cada análisis simulado se persistió con `simulated=true` y lleva el rótulo **«SIMULADO»** en la UI y en el informe; ningún resultado simulado es indistinguible de uno real. |
| CA-10 | Idempotencia | Invocar dos veces el worker con el mismo evento S3 (misma evidencia/`eTag`) produce **una sola** invocación al modelo (verificable en modo `mock` contando intentos) y un único análisis para esa clave; la segunda entrega termina sin efecto y sin error. |
| CA-11 | Residencia | La configuración desplegada no contiene ningún perfil cross-region ni recurso fuera de `us-east-2`; si T-00 concluye que el modelo elegido lo exige, consta la autorización expresa del usuario o se usa `mock`. |

## 9. Alcance del MVP

**Dentro:** casos (crear/listar/consultar); carga directa a S3 con URL prefirmada y confirmación
con huella; análisis multimodal con Bedrock + validación Pydantic (con *mock* como contingencia
etiquetada); comparación determinista AM/PM por pieza; visualización lado a lado; informe
imprimible; trazabilidad y logs sin contenido sensible; despliegue SAM en `us-east-2` con alerta
de presupuesto previa.

**Fuera (requiere autorización expresa):**

- Identificación biométrica autónoma o cualquier conclusión forense definitiva (prohibido por
  diseño, no solo por alcance).
- Autenticación/autorización de usuarios (Cognito u otro) — ver §10.
- PDF generado en servidor, envío de informes por correo, firma digital.
- Tomografía 3D/CBCT, DICOM, vídeo, formatos distintos de JPEG/PNG.
- Entrenamiento o ajuste fino de modelos propios; Knowledge Bases/RAG.
- Búsqueda automática 1:N con ranking contra bases de casos/personas (sin perjuicio de comparar por pares, elegidos por el especialista, en T-07).
- Multi-tenant, múltiples hospitales, expedientes clínicos completos.
- Edición/borrado de casos y evidencias; retención/legal hold formal.

## 10. Decisiones de alcance que condicionan requisitos (para tu aprobación)

1. **Sin autenticación en el MVP.** Añadir Cognito consumiría horas críticas y la demo usa solo
   imágenes sintéticas (RNF-07). Consecuencia honesta: si se despliega en una URL pública, la API
   queda expuesta a cualquiera que la descubra; por eso el MVP **no debe usarse con datos reales**
   y deberá retirarse o protegerse tras la demo. Alternativa de mínimo coste si quieres cerrarlo:
   proteger la API con una clave (API key de API Gateway), sabiendo que no es autenticación de
   usuario. *(Decisión D-AUTH en `design.md` §11.)*
2. **Informe = vista imprimible del navegador**, no PDF de servidor (RF-22). Suficiente para la
   demo; un PDF real es P2.
3. **Navegación por estado en React**, sin `react-router`: menos dependencias y menos riesgo en
   72 h. Las vistas son componentes intercambiables; migrar a rutas después es trivial.
   *(Decisión D-NAV en `design.md` §2.)*
4. **Piezas permanentes FDI 11–48 únicamente.** Dentición primaria (51–85) queda fuera; sus
   hallazgos, si el modelo los emite, invalidan el análisis en vez de compararse mal.

## 11. Trazabilidad requisito → diseño → tarea

| Requisitos | Componentes de diseño | Tareas |
|---|---|---|
| RF-01…RF-03 | `create-case`, tabla DynamoDB | T-04 |
| RF-04…RF-09 | `upload-record`, S3, URLs prefirmadas | T-05 |
| RF-10…RF-15 | `analyze-record` (worker), Bedrock/Converse, Pydantic, modo `mock` | T-00, T-06 |
| RF-16…RF-20 | `compare-records`, motor determinista | T-07 |
| RF-21…RF-22 | Frontend: vistas de comparación e informe | T-08, T-09 |
| RF-24 (idempotencia), RF-25 (residencia) | Worker/`analyze-record`, SAM | T-00, T-02, T-06 |
| RF-26/RF-27 (persona y candidatos) | `domain/schemas.py`, `CaseService`, repositorios | T-03, T-04 (comparación por pares: T-07) |
| RNF-02, RNF-03 | SAM/IAM, Budgets, CORS | T-00, T-02, T-11 |
| RNF-06 | Metadatos, logs estructurados | T-03, T-11 |

## 12. Condiciones de aprobación incorporadas (2026-12-13)

La propuesta se aprueba con estas 8 condiciones, ya reflejadas en el cuerpo de esta especificación:

| # | Condición | Dónde queda fijada |
|---|---|---|
| 1 | HTTP API + Bedrock asíncrono | `design.md` D-API/D-ASYNC; RF-10 |
| 2 | Idempotencia ante eventos S3 duplicados | RF-24, CA-10; mecanismo en `design.md` §4 |
| 3 | Estados de análisis `PENDING`/`PROCESSING`/`COMPLETED`/`FAILED` | RF-09, RF-11, RF-13; mapeo en `design.md` §4 |
| 4 | Trazabilidad: evidencia, *prompt*, modelo y fecha | RF-14; campos en `design.md` §5.1 y §13 |
| 5 | S3 privado, acceso público bloqueado | RNF-03; `design.md` §5.2 |
| 6 | Modo `mock` identificado como **SIMULADO** | RF-15, CA-09 |
| 7 | Infraestructura de la aplicación en `us-east-2` | RF-25; `design.md` §6 |
| 8 | Sin perfiles cross-region sin autorización expresa | RF-25, CA-11; parada en T-00 (`design.md` §6, V-2) |

Tras incorporarlas debe ejecutarse **solo T-00** (lectura) y esperar nueva aprobación antes de implementar.

## 13. Alineación de dominio T-03/T-05: entidad Persona (ratificada por el usuario)

La implementación de T-03 separó tres conceptos que la redacción inicial mezclaba en «caso/registro»:

- **Expediente (`CaseFile`)**: unidad de investigación que agrupa personas AM identificadas por
  sus registros y candidatos PM sin identificar. Sin datos personales reales.
- **Persona AM (`Person`)**: identidad ante-mortem representada por una referencia opaca
  (`displayReference`). Varias evidencias AM pueden asociarse a la misma persona; un expediente
  puede contener varias personas AM. Nunca se modela con nombre/documento (RF-03, RF-26).
- **Evidencia (`DentalRecord`)**: imagen y metadatos. AM ⇒ `personId` obligatorio del mismo
  expediente; PM ⇒ `personId` nulo (candidato). Múltiples candidatos PM por expediente son
  válidos (RF-04, RF-27). Que una pieza no conste en un análisis nunca equivale a ausencia
  dental (RF-12); los estados por pieza y de análisis se mantienen (`CONCORDANT`/`DISCREPANT`/
  `INDETERMINATE`/`NOT_ASSESSABLE`; `PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`).

La comparación futura (T-07) operará por pares AM/PM **elegidos por el especialista** dentro de
un expediente (RF-27); no existe búsqueda automática 1:N ni ranking de candidatos, y la decisión
final sigue siendo exclusivamente del especialista. Las rutas de handler implementadas en
T-04/T-05 que aún no están en la plantilla SAM constan en `design.md` §8 y en
`validation-log.md` (plantilla intacta por instrucción expresa).
