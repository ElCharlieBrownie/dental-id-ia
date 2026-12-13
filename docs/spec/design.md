# Dental ID AI — Diseño técnico del MVP

| Campo | Valor |
|---|---|
| Estado | **Aprobado con condiciones** y alineado con el dominio Persona de T-03 (§5.1, §13); T-05 en local con adaptadores de almacenamiento mock reales intercambiables |
| Requisitos | Ver `requirements.md` (los IDs RF/RNF de ese documento se citan aquí) |
| Región | `us-east-2` para todos los recursos (salvo la cuestión de residencia de un eventual perfil de inferencia, §6, V-2) |
| Stack | React + Vite + TypeScript (frontend) · Python 3 + Lambda + API Gateway (HTTP API) + Bedrock + S3 + DynamoDB + SAM (backend/infra) |

> Principio rector: **la IA observa y describe; Python decide la comparación; el especialista
> concluye.** Ningún componente emite identificación concluyente ni probabilidades de identidad.

---

## 1. Arquitectura general

```
┌──────────────────────────── Frontend (React/Vite/TS, estático) ────────────────────────────┐
│  CaseList · CaseForm · RecordUpload · RecordList · FindingsView · ComparisonView · ReportView│
│  services/api.ts  ── fetch + VITE_API_BASE_URL ──▶  (sin SDK de AWS, sin credenciales)      │
└──────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                               │ HTTPS REST (JSON)
┌──────────────────────────────────────────────▼─────────────────────────────────────────────┐
│  Amazon API Gateway (HTTP API) — CORS por origen configurado                                 │
│   POST /cases                 GET /cases[ /{caseId}]                                          │
│   POST /cases/{caseId}/records/presign        POST /cases/{caseId}/records/{recordId}/confirm │
│   GET  /cases/{caseId}/records[ /{recordId}]  GET  .../records/{recordId}/download-url       │
│   POST /cases/{caseId}/records/{recordId}/analyze   (202, dispara al worker)                  │
│   POST /cases/{caseId}/comparisons            GET  /cases/{caseId}/comparisons[/{id}]        │
└──┬───────────────┬───────────────┬──────────────────┬──────────────────────┬─────────────────┘
   │ create-case   │ upload-record │ analyze-record   │ compare-records      │
   │ (Lambda)      │ (Lambda)      │ API + Worker ────┼──▶ Amazon Bedrock    │
   │               │               │ (Lambda ×2)      │    (Converse API)    │
   │               │               │      ▲           │                      │
   │               │     S3 ObjectCreated ─┘           │                      │
┌──▼───────────────▼───────────────▼──────────────────▼──────────────────────┐
│  Amazon S3 (privado, SSE-S3)               Amazon DynamoDB (1 tabla)       │
│  cases/{caseId}/records/{recordId}/…       CASE#…/RECORD#…/ANALYSIS#…/…    │
└────────────────────────────────────────────────────────────────────────────┘
```

Decisiones de arquitectura (D-xx), para aprobación junto con esta especificación:

| ID | Decisión | Alternativa descartada y por qué |
|---|---|---|
| D-API | **HTTP API** de API Gateway, no REST API | REST API cuesta más por petición y solo aporta funciones que el MVP no usa (WAF, usage plans, caché). HTTP API expone el mismo contrato REST que necesita el MVP. Si algún día se exige WAF/validación nativa, se migra el *stage* (el contrato no cambia). |
| D-ASYNC | El análisis con Bedrock corre en un **worker Lambda asíncrono** separado del *endpoint* de análisis. Disparadores: evento `ObjectCreated` de S3 (camino principal tras subir) y `POST .../analyze` (reintento manual, devuelve `202` e invoca al worker en modo `Event`). | Síncrono tras API Gateway: una llamada multimodal puede superar el límite de integración (~29 s en HTTP API; a confirmar en T-00) y dejar al usuario sin respuesta. El *polling* del frontend sobre el estado del registro resuelve la espera sin WebSockets. |
| D-CODE | Un único paquete Python `backend/src/` con handlers por función en `backend/src/handlers/` y dominio en `backend/src/domain/`; SAM define las funciones con el mismo `CodeUri`. | Capas Lambda (*layers*) por función: más piezas móviles y fallos de empaquetado en Windows en plena maratón. Es una desviación menor y justificada de la estructura de carpetas de `AGENTS.md` §8 (los nombres de funciones SAM y la separación por responsabilidades se mantienen). |
| D-IMG | Evidencias: solo `image/jpeg`/`image/png`, máx. 10 MB (configurable por entorno). | PDF/DICOM/CBCT: compatibilidad con el modelo no verificada y fuera de alcance. |
| D-REPORT | Informe = vista imprimible (CSS `@media print` + `window.print()`). | Generación PDF en Lambda (Chromium/weasyprint): dependencias pesadas, tiempo y riesgo sin aportar al objetivo de la demo. |
| D-AUTH | **Sin autenticación de usuarios en el MVP**; mitigación: solo datos sintéticos, bucket privado, CORS cerrado, URLs prefirmadas caducables, y retirada/protección tras la demo. Opción intermedia si se pide: API key de API Gateway. | Cognito: flujo de registro/login/reset + autorización consumiría horas del camino crítico. Queda como evolución natural post-MVP. |
| D-NAV | Navegación frontend por **estado** (`view` en `App.tsx`), sin `react-router`. | Router: dependencia y configuración sin beneficio para una demo lineal de 5 vistas. |

### Condiciones de aprobación incorporadas (2026-12-13)

Las 8 condiciones del usuario quedan fijadas así en este diseño: **(1)** HTTP API + worker asíncrono
(D-API/D-ASYNC); **(2)** idempotencia de eventos S3 (§4, paso 0–1); **(3)** estados de análisis
`PENDING`/`PROCESSING`/`COMPLETED`/`FAILED` (§4–§5.1, con mapeo al estado del registro);
**(4)** trazabilidad evidencia/*prompt*/modelo/fecha (§5.1, §13); **(5)** S3 privado con Block
Public Access total (§5.2); **(6)** `mock` siempre rotulado «SIMULADO» con `simulated=true` (§4 paso 2, §9);
**(7)** infraestructura de la aplicación solo en `us-east-2` (§6); **(8)** prohibido habilitar perfiles
cross-region sin autorización expresa: si el modelo viable lo exigiera, se detiene el trabajo y se
presenta la alternativa (RF-25, CA-11).

## 2. Responsabilidades por componente

| Componente | Responsabilidad | No hace |
|---|---|---|
| **Frontend** | Interacción, formularios con validación básica, subida directa a S3, *polling* de estado, presentación lado a lado e informe imprimible. Aviso permanente de revisión especializada. | Ningún acceso a AWS/Bedrock; ninguna conclusión forense; ningún cálculo de comparación. |
| **`create-case` (Lambda)** | Crear, listar, consultar y actualizar campos permitidos de expedientes; asociar/listar personas AM del expediente. Valida entrada con Pydantic. | Gestionar evidencias; borrar expedientes. |
| **`upload-record` (Lambda)** | Generar URLs prefirmadas `PUT`/`GET`, crear el registro en `PENDING_UPLOAD`, confirmar la subida (valida `HEAD`: tamaño/tipo; calcula `SHA-256` en *streaming* sin alterar el objeto), listar/consultar registros. | Analizar imágenes; recibir los bytes. |
| **`analyze-record` (Lambda API + Worker)** | API: aceptar petición de (re)análisis y disparar al worker (`202`), devolviendo el intento en curso si ya hay uno `PENDING`/`PROCESSING`. Worker: absorber duplicados por clave de idempotencia, reclamar el análisis (transición condicional `PENDING`→`PROCESSING`), descargar la imagen de S3, invocar Bedrock (o el *mock*), parsear/validar con Pydantic, guardar respuesta cruda en S3 y hallazgos + estado en DynamoDB. | Comparar; decidir identidad; loguear contenido. |
| **`compare-records` (Lambda + motor)** | Validar tipos de registro y que ambos análisis son válidos; ejecutar el motor determinista (§7.3); persistir y devolver la comparación. | Invocar modelos generativos; inferir probabilidades. |
| **S3** | Almacenamiento inmutable de originales y de respuestas crudas de análisis. | Metadatos de negocio (van a DynamoDB). |
| **DynamoDB** | Casos, registros, análisis y comparaciones (§5). | Archivos binarios. |
| **Bedrock (Converse)** | Describir características observables de una imagen según un *prompt* acotado. | Comparar, concluir, identificar. |

## 3. Flujo de carga de evidencias

```
1. UI ──POST /cases/{id}/records/presign {recordType, fileName, contentType}──▶ upload-record
2. upload-record: valida tipo/tamaño declarado → crea registro PENDING_UPLOAD (recordId nuevo)
   → genera URL PUT prefirmada (expira ≤15 min) → 201 {recordId, uploadUrl, s3Key}
3. UI ──PUT uploadUrl (binario, Content-Type exacto)──▶ S3   [el backend no toca los bytes]
4. UI ──POST .../records/{recordId}/confirm──▶ upload-record
5. upload-record: HEAD del objeto (existe, ContentLength ≤ límite, ContentType admitido)
   → calcula SHA-256 en streaming → estado UPLOADED (+metadatos) — si HEAD falla: 422 y estado FAILED
6. S3 ObjectCreated (prefijo cases/) ──▶ analyze worker reclama y analiza (§4)
7. UI hace polling de GET .../records/{recordId} cada ~3 s hasta estado terminal (ANALYZED /
   NOT_ASSESSABLE / FAILED) con timeout visible (~2 min) — RF-09/RNF-04.
```

Notas de corrección: el registro existe en DynamoDB **antes** de la subida, así que el evento de
S3 (paso 6) siempre encuentra su fila. El evento puede llegar **antes** que la confirmación del
paso 4 (el `PUT` termina antes de que la UI llame a `confirm`): el worker reclama también desde
`PENDING_UPLOAD` (el objeto ya existe en S3; el worker valida `HEAD` por su cuenta antes de
invocar al modelo) y la confirmación, si llega después, fija `sha256`/metadatos **sin retroceder**
un estado ya `PROCESSING`/`ANALYZED` (actualización condicional por campo). Reconfirmar dos veces
una subida es idempotente (mismo `recordId`, mismo resultado). El *endpoint* manual
`POST .../analyze`, en cambio, sí exige `UPLOADED` (o `FAILED` reintentable).

## 4. Flujo de análisis con Bedrock

```
Estados de análisis (condición 3): PENDING → PROCESSING → COMPLETED | FAILED. El estado del
registro es una proyección: PROCESSING ⇒ PROCESSING; COMPLETED con imageQuality GOOD|LIMITED
⇒ ANALYZED; COMPLETED con POOR|NOT_ASSESSABLE ⇒ NOT_ASSESSABLE (no comparable); FAILED ⇒ FAILED.

Worker (analyze-record):
0. IDEMPOTENCIA (condición 2; S3 entrega at-least-once): clave =
   SHA-256(s3Key + "|" + sourceETag) del objeto; el intento automático usa analysisId
   determinista derivado de esa clave. Al recibir un evento, el worker busca un análisis con esa
   idempotencyKey para el recordId: si existe en estado PROCESSING, COMPLETED o FAILED,
   termina sin efecto (duplicado absorbido, sin invocar al modelo). Si no existe, crea el ítem
   de análisis en PENDING con PutItem condicional (attribute_not_exists sobre su SK
   determinista): dos entregas concurrentes convergen en el mismo ítem y solo una gana.
1. Reclama el análisis: UPDATE condicional DynamoDB (status PENDING → PROCESSING, fija
   claimedAt; el registro pasa a PROCESSING). Quien pierde la condición (otro worker ya lo
   reclamó, o ya es terminal) aborta como duplicado sin error. PENDING_UPLOAD del registro
   cubre el evento S3 que llega antes que `confirm`. Antes de invocar al modelo, revalida con
   HEAD que el objeto cumple tipo/tamaño (defensa en profundidad tras la carrera).
   El endpoint manual POST .../analyze sigue la misma regla: si el último análisis está
   PENDING/PROCESSING devuelve ese analysisId (202) sin crear otro; solo crea un intento nuevo
   (analysisId aleatorio) cuando el anterior es terminal — reanalizar es un intento nuevo
   deliberado del usuario, no una entrega duplicada de evento.
2. Si ANALYSIS_MODE=mock → genera hallazgos precargados/deterministas por recordId de prueba,
   los valida igual que los reales, los marca simulated=true y la UI/informe los rotula
   «SIMULADO». Fin (ver paso 6).
3. Descarga la imagen de S3 a memoria (≤10 MB validado) y la adjunta a la llamada Converse
   (bedrock-runtime) con: system prompt acotado + bloque de imagen + texto que exige SOLO el
   JSON del esquema §7.1. maxTokens explícito acotado (3072 por defecto tras la prueba mínima de T-00: 1.723 tokens de salida observados),
   temperature baja (0) SOLO si el modelo/perfil lo admite — parámetros a fijar en el spike T-00.
4. Extrae el texto de salida: retira cercos ```json si los hubiera, localiza el primer objeto
   JSON, json.loads. Sin Structured Outputs: nada se asume del modelo a este respecto.
5. Valida con Pydantic (strict, §7.1). FALLO ⇒ análisis FAILED (errorCode=FAILED_VALIDATION),
   registro FAILED, se guarda la respuesta cruda en S3 para diagnóstico, NO se persiste ningún
   hallazgo, el usuario puede reintentar con POST .../analyze. Sin reintentos automáticos de
   inferencia en el MVP (costo y control; el reintento humano es explícito).
6. ÉXITO ⇒ análisis COMPLETED con findings, imageQuality, modelId, promptVersion, simulated,
   recordId (evidencia), sourceETag, idempotencyKey y fechas; registro ANALYZED o
   NOT_ASSESSABLE según la calidad (ver mapeo arriba). Respuesta cruda en S3 (§5.2).
7. Errores Bedrock: reintentables (ThrottlingException, ModelTimeoutException,
   ServiceUnavailableException) con backoff adaptativo de boto3 (max_attempts 5); no reintentables
   (ValidationException, AccessDeniedException, ResourceNotFoundException) ⇒ análisis FAILED
   inmediato con errorCode registrado (sin contenido) y mensaje comprensible en UI.
```

El *prompt* (en inglés, como el código; la UI traduce las etiquetas) ordena, en síntesis:
«Describe **únicamente** lo observable. No diagnostiques ni infieras historial. Por cada pieza FDI
permanente visible indica presencia y las tres características comparables o `null` si no son
evaluables. Si una pieza no se ve, **omítela** (omitir = no evaluable, jamás ausente). Devuelve
**solo** JSON con esta forma exacta…». `promptVersion` se incrementa con cada cambio del texto.

## 5. Modelo de datos

### 5.1 DynamoDB — tabla única `dental-id-ia-table` (nombre final por parámetro SAM)

Claves: `PK` (partición) / `SK` (ordenación) + un índice global disperso `GSI1`.

| Entidad | PK | SK | GSI1PK | GSI1SK | Atributos clave |
|---|---|---|---|---|---|
| Caso (expediente) | `CASE#<caseId>` | `CASE#<caseId>` | `CASES` | `<createdAt>#<caseId>` | `caseReference`, `description`, `status: OPEN\|CLOSED`, `createdAt`, `updatedAt`. La unicidad de `caseReference` se reserva con un ítem puntero `CASEREF#<caseReference>` (misma tabla). |
| Persona AM | `CASE#<caseId>` | `PERSON#<personId>` | — | — | `personId`, `caseId`, `displayReference` (opaco, sin datos personales), `status: ACTIVE\|INACTIVE`, `createdAt`, `updatedAt`. Varias personas por expediente; varias evidencias AM por persona (RF-26). |
| Registro (evidencia) | `CASE#<caseId>` | `RECORD#<recordId>` | — | — | `recordType`, `personId` (obligatorio en AM del mismo expediente; nulo en PM candidato, RF-04/RF-27), `status`, `s3Key`, `contentType`, `sizeBytes`, `sha256`, `originalFileName`, `createdAt`, `updatedAt` |
| Análisis | `CASE#<caseId>` | `ANALYSIS#<recordId>#<analysisId>` | — | — | `recordId` (= identificador de evidencia), `analysisId`, `status` (`PENDING`\|`PROCESSING`\|`COMPLETED`\|`FAILED`), `idempotencyKey`, `sourceETag`, `modelId`, `promptVersion`, `simulated`, `imageQuality`, `findings[]`, `limitations[]`, `rawResponseS3Key`, `errorCode?`, `createdAt`, `claimedAt?`, `completedAt?` (fecha del análisis) |
| Comparación | `CASE#<caseId>` | `COMPARISON#<comparisonId>` | — | — | `anteMortemRecordId`, `postMortemRecordId`, `amAnalysisId`, `pmAnalysisId`, `engineVersion`, `counts`, `toothResults[]`, `createdAt` |

Patrones de acceso cubiertos (sin `Scan` en ningún handler):

| Consulta | Operación |
|---|---|
| Listar casos recientes | `Query GSI1PK=CASES`, `ScanIndexForward=false`, `Limit` |
| Detalle de caso / registro / comparación | `GetItem PK+SK` (la clave S3 `cases/<caseId>/records/<recordId>/…` lleva ambos IDs: el worker no necesita GSI para localizar la fila) |
| Registros de un caso (filtrar AM/PM en memoria tras traerlos: pocos por caso) | `Query PK=CASE#… AND begins_with(SK, RECORD#)` |
| Personas AM de un caso | `Query PK=CASE#… AND begins_with(SK, PERSON#)` |
| Último análisis de un registro | `Query PK=CASE#… AND begins_with(SK, ANALYSIS#<recordId>#)`, `ScanIndexForward=false`, `Limit=1` |
| Comparaciones de un caso | `Query … begins_with(SK, COMPARISON#)` |

Modo de capacidad: `PAY_PER_REQUEST` (sin coste en reposo; coste por petición fuera de la capa
gratuita — a verificar en T-00, no se presuponen cuotas). Condiciones de escritura en las
transiciones de estado (`attribute_not_exists`, `status = UPLOADED`…) para idempotencia.

### 5.2 S3 — bucket `dental-id-ia-evidence-<suffix>` (privado)

Bloqueo de acceso público **total** (Block Public Access: `BlockPublicAcls`, `IgnorePublicAcls`,
`BlockPublicPolicy`, `RestrictPublicBuckets` todos en `true`), cifrado SSE-S3 por defecto,
propiedad de objetos *enforced* (condición 5).
Sin *versioning* en el MVP (los originales nunca se sobreescriben: cada subida usa `recordId`
nuevo; la inmutabilidad la dan la clave única + la política de que ningún handler hace `PutObject`
sobre originales).

```
cases/{caseId}/records/{recordId}/original/{fileNameSanitizado}   ← evidencia original (RF-06)
cases/{caseId}/records/{recordId}/analysis/{analysisId}/raw-response.json  ← respuesta cruda (RF-14)
```

`fileNameSanitized`: se conserva solo el nombre base, sin rutas ni caracteres de control; el
`recordId` (UUID) es la parte autoritativa de la clave. URLs prefirmadas: `PUT`/`GET` ≤ 15 min.
No hay lifecycle ni borrado automático en el MVP (retención manual documentada en el README).

## 6. Integración con Bedrock: qué está confirmado y qué está por validar

Confirmado por la skill `amazon-bedrock` (fuente primaria de esta sección):

- Para invocar modelos en `bedrock-runtime` se prefiere la **API Converse** sobre `InvokeModel`
  (formato unificado entre proveedores); siempre con `maxTokens` explícito (si se omite, se
  reserva la cuota del máximo del modelo y provoca `ThrottlingException`).
- La disponibilidad y los `modelId` se descubren en tiempo de ejecución con
  `aws bedrock list-foundation-models --region us-east-2` y
  `aws bedrock list-inference-profiles --region us-east-2`; algunos modelos **no admiten**
  invocación *on-demand* con el `modelId` base y exigen un **perfil de inferencia**.
- Reintentos adaptativos (`Config(retries={"max_attempts": 5, "mode": "adaptive"})`) y
  clasificación de errores reintentables/no reintentables según §4.

**Resultado de T-00 en solo lectura (2026-12-13, detalle en `validation-log.md`):** V-1 confirmado
en catálogo (`amazon.nova-lite-v1:0` con `ON_DEMAND` en `us-east-2`, estado `ACTIVE`); V-2
resuelto sin autorización cross-region (se usará el `modelId` base on-demand, no el perfil
`us.amazon.nova-lite-v1:0`); V-4 precios reales obtenidos vía Pricing API (entrada
0,00006 USD/1K, salida 0,00024 USD/1K en Ohio) y cuota diaria observada, con la existencia de
alerta de presupuesto aún por verificar/crear antes del despliegue. **Prueba mínima autorizada
ejecutada (2026-12-13):** una sola invocación Converse (10,58 s; 2.091/1.723 tokens;
≈0,000539 USD) con validación Pydantic correcta —permiso efectivo confirmado (V-5 parcial:
`temperature` no probado) y latencia/medición reales (V-3 parcial: la exactitud sobre el diagrama
esquemático fue débil; la calidad sobre imágenes tipo panorámica se medirá en T-06 con las
imágenes de la demo). Detalle y limitaciones en `validation-log.md`.

**Por validar en T-00 (bloqueante, antes de desplegar nada que invoque al modelo):**

| # | Validación | Método | Plan B si falla |
|---|---|---|---|
| V-1 | ¿Existe Amazon Nova Lite (u otro multimodal) invocable *on-demand* desde `us-east-2` con la identidad disponible? ¿`modelId` base o perfil `us.amazon.nova-lite-v1:0` (u otro)? | `list-foundation-models` + `list-inference-profiles` en la región | Otro modelo multimodal disponible en la región (p. ej. familia Claude/Haiku) **con aprobación del usuario**; si el coste no se autoriza → modo `mock` (RF-15). |
| V-2 | **Residencia de datos del perfil:** un perfil geográfico `us.` puede procesar fuera de `us-east-2` (otras regiones US). Condición de aprobación 8: **prohibido habilitar perfiles cross-region sin autorización expresa**. Si el único candidato viable exigiera perfil, T-00 se detiene en este punto y presenta la alternativa al usuario antes de cualquier uso. | Leer destinos del perfil en la documentación/consola | Sin autorización registrada → `modelId` monorregión invocable en `us-east-2` o modo `mock`. Nunca se crea un recurso de aplicación fuera de `us-east-2`. |
| V-3 | Latencia y calidad reales con **las imágenes de la demo** (panorámica/odontograma sintético), formatos JPEG/PNG y límites (tamaño de imagen que acepta el modelo). | Invocación de prueba vía Converse con 1–2 imágenes; medir tiempo y revisar el JSON a ojo | Ajustar imágenes de demo (recorte/resolución), *prompt* o modelo; el worker asíncrono ya absorbe latencias de minutos. |
| V-4 | Coste por análisis (tokens entrada/salida × precio vigente) y saldo/créditos de la cuenta bajo el nuevo Free Tier. | Precios publicados de Bedrock + consola de facturación/Budgets de la cuenta | `maxTokens` menor, imágenes más ligeras, tope de análisis en la demo, o `mock`. **No se presupone precio alguno en esta especificación.** |
| V-5 | Parámetros admitidos (p. ej. `temperature`) y cuotas de *throughput* por modelo en la cuenta. | Llamada de prueba; `aws service-quotas` si hiciera falta | Omitir parámetros no admitidos; *backoff* ya previsto. |

Consecuencia de diseño: `modelId` (o perfil) y `ANALYSIS_MODE` son **variables de entorno por
función**, nunca literales en el código. Cambiar de modelo el día de la demo = cambiar una
variable, no redesplegar lógica.

## 7. Contratos de dominio

### 7.1 Esquemas Pydantic (backend, `backend/src/domain/schemas.py`)

Entrada HTTP: validación estricta de cada *endpoint* (tipos, longitudes, *enums*, patrones).
Salida de IA: `strict=True`-equivalente, `extra="forbid"`:

- `FdiCode`: patrón `^[1-4][1-8]$` (permanente). Cualquier otro valor invalida el análisis.
- `Presence`: `PRESENT | ABSENT | UNKNOWN`. `Confidence`: `HIGH | MEDIUM | LOW` (confianza en la
  **observación**, nunca probabilidad de identidad).
- `Finding{fdiCode, presence, restorationVisible: bool|None, crownVisible: bool|None,
  endodonticTreatmentVisible: bool|None, confidence, note: str ≤ 200}`.
- `ImageQuality{level: GOOD|LIMITED|POOR|NOT_ASSESSABLE, limitations: list[str] ≤ 10}`.
- `AnalysisOutput{imageQuality, findings: list[Finding]}` con validador de lista: sin
  `fdiCode` duplicados (duplicado ⇒ análisis inválido, no deduplicación silenciosa).
- Sin *Structured Outputs* nativo: la garantía es el *prompt* + extracción tolerante (cercos
  markdown) + validación; si no valida, se descarta entero (RF-11).

### 7.2 Comparación determinista (`backend/src/domain/comparison.py`, `engineVersion=1`)

Entrada: `findings_am`, `findings_pm` (mapas por `fdiCode` **solo hallazgos**; la ausencia en el
mapa = *no reportada por el modelo*, jamás `ABSENT`). Se distinguen dos incógnitas: una pieza
**reportada explícitamente** como `presence=UNKNOWN` («vista pero no evaluable») frente a una
pieza **ausente del mapa** («no reportada»): la primera produce `NOT_ASSESSABLE` por pieza; la
segunda, `INDETERMINATE` si la otra parte sí aporta un valor. Por cada `fdiCode` de la unión:

| AM \ PM | PM `PRESENT` | PM `ABSENT` | PM `UNKNOWN` explícito | PM no reportada |
|---|---|---|---|---|
| **AM `PRESENT`** | Comparar cada característica con ambos valores conocidos: ≥1 discrepancia ⇒ `DISCREPANT`; sin discrepancias y con ≥1 característica comparable coincidente ⇒ `CONCORDANT`; ninguna característica comparable ⇒ `INDETERMINATE` | `DISCREPANT` | `NOT_ASSESSABLE` | `INDETERMINATE` |
| **AM `ABSENT`** | `DISCREPANT` | `CONCORDANT` (la ausencia compartida consta como concordancia observada; el informe recuerda su bajo peso por sí sola) | `NOT_ASSESSABLE` | `INDETERMINATE` |
| **AM `UNKNOWN` explícito** | `NOT_ASSESSABLE` | `NOT_ASSESSABLE` | `NOT_ASSESSABLE` | `NOT_ASSESSABLE` |
| **AM no reportada** | `INDETERMINATE` | `INDETERMINATE` | `NOT_ASSESSABLE` | no se emite pieza (no reportada en ninguno) |

Implementación T-07 (dos niveles, sin pesos ni veredictos): cada característica comparable
(`presence`, `restorationVisible`, `crownVisible`, `endodonticTreatmentVisible`) se clasifica como
`CONCORDANT`/`DISCORDANT`/`INDETERMINATE`/`NOT_COMPARABLE` con justificación registrada
(`characteristicCounts` incluye los cuatro conteos). `INDETERMINATE` = pieza omitida en un lado
(información faltante); `NOT_COMPARABLE` = pieza reportada pero característica/presencia nula o
`UNKNOWN` en al menos un lado. La pieza se agrega a los estados aprobados de arriba: cualquier
`DISCORDANT` ⇒ `DISCREPANT`; si no, cualquier `CONCORDANT` ⇒ `CONCORDANT`; si todas son
`NOT_COMPARABLE` ⇒ `NOT_ASSESSABLE`; en otro caso, `INDETERMINATE`. El resultado incluye
`summary`, `limitations` y `warning` de revisión por el especialista.

Catálogo anatómico FDI (ampliación aprobada): `domain/fdi_catalog.py` es la fuente backend y
`frontend/src/services/fdiCatalog.ts` su espejo generado con las mismas tablas cuadrante→posición
(notación FDI de la Federación Dental Mundial, ISO 3950). Cubre 32 permanentes y 20 temporales con
nombres únicos; `formatFdiLabel` produce `16 — Primer molar superior derecho` y nunca infiere
nombre para códigos desconocidos. Cada `ToothComparisonResult` incluye `anatomicalName` para su
uso en presentaciones e informes (PDF de T-09 incluirá ambas denominaciones). El catálogo no
modifica reglas ni clasificaciones: el motor y el esquema `Finding` siguen siendo de dentición
permanente (los temporales solo resuelven en el catálogo).

Casos borde: si el último análisis de un lado no está `COMPLETED`, o el registro está
`NOT_ASSESSABLE` (calidad que lo impide) o `FAILED`, la comparación ni siquiera se crea (`422`);
el `NOT_ASSESSABLE` por pieza de la matriz sí es un resultado válido dentro de una comparación creada. El resultado persistido: `toothResults[]{fdiCode, status, amPresence, pmPresence,
discrepantCharacteristics[]}` + `counts{concordant, discrepant, indeterminate, notAssessable}`
+ textos de resumen generados por plantilla determinista en español (p. ej. «Se observaron 18
piezas concordantes, 2 discrepantes y 3 indeterminadas. Las discrepancias requieren revisión del
especialista; este informe no constituye una identificación.»). Sin porcentajes, sin veredicto
global de identidad. Tests unitarios exhaustivos de la matriz (T-07).

## 8. Contratos de API REST

Base: `https://{apiId}.execute-api.us-east-2.amazonaws.com` (etiqueta según SAM). Errores:
`{ "error": { "code": "<EN_US_SCREAMING_SNAKE>", "message": "<español comprensible>", "requestId": "…" } }`
con códigos HTTP `400` validación, `404` no encontrado, `409` conflicto de estado, `413` demasiado
grande, `422` no procesable (p. ej. subir/comparar sin análisis válido), `429` throttling propagado,
`500` interno, `502` Bedrock no disponible.

| Método y ruta | Entrada | Salida | Errores clave |
|---|---|---|---|
| `POST /cases` | `{caseReference, description?}` | `201 Case` | `400` |
| `GET /cases?limit=` | — | `200 {items: Case[]}` | — |
| `GET /cases/{caseId}` | — | `200 Case` | `404` |
| `POST /cases/{caseId}/records/presign` | `{recordType, fileName, contentType, sizeBytes}` | `201 {recordId, uploadUrl, s3Key, expiresInSeconds}` | `400` tipo/tamaño, `404` caso |
| `POST /cases/{caseId}/records/{recordId}/confirm` | `{}` | `200 Record` (con `sha256`) | `404`, `422` objeto inválido/ausente |
| `GET /cases/{caseId}/records?recordType=` | — | `200 {items: Record[]}` | `404` |
| `GET /cases/{caseId}/records/{recordId}` | — | `200 Record + latestAnalysis?` | `404` |
| `GET /cases/{caseId}/records/{recordId}/download-url` | — | `200 {downloadUrl, expiresInSeconds}` | `404`, `409` aún sin objeto |
| `POST /cases/{caseId}/records/{recordId}/analyze` | `{}` | `202 {analysisId, status: "PROCESSING"}` | `404`, `409` ya procesando/sin subir |
| `POST /cases/{caseId}/comparisons` | `{anteMortemRecordId, postMortemRecordId}` | `201 Comparison` | `400` tipos/caso cruzado, `422` análisis no válido |
| `GET /cases/{caseId}/comparisons` · `GET …/{comparisonId}` | — | `200` ídem | `404` |

**Rutas implementadas en handlers (T-04/T-05) aún no reflejadas en la plantilla SAM** [decisión pendiente, plantilla intacta por instrucción]: `PATCH /cases/{caseId}` (actualizar descripción/estado), `POST /cases/{caseId}/persons`, `GET /cases/{caseId}/persons`, `GET /cases/{caseId}/persons/{personId}` y `POST /cases/{caseId}/records` (registro/ asociación de metadatos reutilizado por el flujo `presign` de T-05). Las rutas `presign`/`confirm`/`download-url` ya existen en la plantilla desde T-02 y su handler implementa el flujo contra el puerto de almacenamiento (adaptador mock en local; adaptador S3 real tras despliegue autorizado).

Tipos principales (nombres en inglés; la UI los presenta en español):

```ts
type RecordType = "ANTE_MORTEM" | "POST_MORTEM";
type RecordStatus = "PENDING_UPLOAD" | "UPLOADED" | "PROCESSING" | "ANALYZED" | "NOT_ASSESSABLE" | "FAILED";
type ComparisonStatus = "CONCORDANT" | "DISCREPANT" | "INDETERMINATE" | "NOT_ASSESSABLE";
interface CaseSummary { caseId: string; caseReference: string; description?: string; status: string; createdAt: string; updatedAt: string }
interface DentalRecord { recordId: string; caseId: string; recordType: RecordType; status: RecordStatus; contentType: string; sizeBytes: number; sha256?: string; createdAt: string; updatedAt: string }
interface DentalFinding { fdiCode: string; presence: "PRESENT"|"ABSENT"|"UNKNOWN"; restorationVisible: boolean|null; crownVisible: boolean|null; endodonticTreatmentVisible: boolean|null; confidence: "HIGH"|"MEDIUM"|"LOW"; note: string }
type AnalysisStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
interface Analysis { analysisId: string; recordId: string; status: AnalysisStatus; simulated: boolean; modelId?: string; promptVersion?: string; errorCode?: string; imageQuality: { level: string; limitations: string[] }; findings: DentalFinding[]; createdAt: string; completedAt?: string }
interface Comparison { comparisonId: string; anteMortemRecordId: string; postMortemRecordId: string; engineVersion: string; counts: { concordant: number; discrepant: number; indeterminate: number; notAssessable: number }; toothResults: { fdiCode: string; status: ComparisonStatus; discrepantCharacteristics: string[] }[]; createdAt: string }
```

## 9. Frontend (`frontend/src/`)

```
App.tsx               → navegación por estado (D-NAV), aviso global de revisión especializada
types/index.ts        → espejo manual de los tipos §8 (lista de sincronía en README)
services/api.ts       → cliente fetch (base desde VITE_API_BASE_URL): casos, presign/confirm,
                        polling, comparaciones; errores → ErrorBanner con message del backend
components/           → CaseList, CaseForm, RecordUpload, RecordList, RecordStatusBadge,
                        FindingsTable, ComparisonSelector, ComparisonTable, ReportView
                        (imprimible), DisclaimerBanner, ErrorBanner, LoadingState
```

Sin `aws-sdk` en el frontend (RNF-01). Iconos con `lucide-react`. La subida limita a JPEG/PNG y
10 MB también en cliente (la validación autoritativa es del backend). El informe (RF-22) se monta
desde `Comparison` + metadatos de evidencias ya cargados por la API; `Descargar` de una evidencia
usa su URL prefirmada bajo demanda. Todo análisis con `simulated=true` se presenta con el rótulo
visible **«SIMULADO»** en su vista y en el informe (condición 6) — sin estados intermedios de
etiquetado que puedan inducir a confusión con resultados reales.

## 10. Infraestructura como código (AWS SAM, `infrastructure/template.yaml`)

Recursos: bucket S3 (§5.2, evento `ObjectCreated` → worker), tabla DynamoDB §5.1
(`PAY_PER_REQUEST` + `GSI1`), HTTP API con CORS por parámetro `CorsOrigin`, y funciones:
`CreateCaseFunction`, `UploadRecordFunction`, `AnalyzeRecordApiFunction`,
`AnalyzeRecordWorkerFunction`, `CompareRecordsFunction` (mismo `CodeUri`, `Handler` distinto;
D-CODE). Cada función con **rol IAM propio** y variables de entorno mínimas:

| Función | Permisos (mínimos) | Entorno |
|---|---|---|
| create-case | `dynamodb:PutItem/GetItem/Query` (tabla e índice) | `TABLE_NAME` |
| upload-record | Dynamo (Put/Get/Query/UpdateItem) + `s3:PutObject/GetObject/HeadObject` acotado a `cases/*` del bucket (presignar exige el permiso de la acción firmada), `s3:GetObject` para el `SHA-256` | `TABLE_NAME`, `BUCKET_NAME`, `MAX_UPLOAD_BYTES`, `PRESIGN_TTL_SECONDS=900` |
| analyze (API) | `lambda:InvokeFunction` **solo** sobre el worker + Dynamo lectura/Update condicional | `WORKER_FUNCTION_NAME`, `TABLE_NAME` |
| analyze (worker) | `s3:GetObject` + `s3:PutObject` solo `…/analysis/*`, Dynamo Update/Query, `bedrock:InvokeModel` (la acción de la API Converse síncrona) acotado al ARN del modelo **y**, si se usa perfil, también al ARN `foundation-model` con región comodín (exigencia documentada para perfiles) | `TABLE_NAME`, `BUCKET_NAME`, `STORAGE_BACKEND` (explícito: `mock` por defecto; `s3` solo por opt-in, sin fallback), `MODEL_ID`, `ANALYSIS_MODE=bedrock\|mock`, `BEDROCK_MAX_TOKENS` |
| compare-records | Dynamo Get/Query/Put | `TABLE_NAME` |

Sin VPC (Lambda no la necesita: S3/DynamoDB/Bedrock son APIs públicas vía IAM/TLS; se evita el
coste de NAT). Logs de Lambda con retención corta configurada en la plantilla. Nada de esto se
despliega sin la autorización del paso T-00 + tu aprobación de esta especificación.

## 11. Seguridad (resumen aplicado)

Controles: bucket privado + SSE-S3 + bloqueo público (§5.2); URLs prefirmadas ≤15 min; IAM por
función con recursos acotados y condiciones de prefijo; sin claves en el frontend ni en el repo
(la URL de API en `VITE_API_BASE_URL` no es un secreto); CORS por origen configurado; validación
Pydantic en **toda** entrada (HTTP y salida de IA); `SHA-256` de la evidencia fijado en la
confirmación y citado en el informe (toda discrepancia posterior de huella = evidencia distinta);
logs sin imágenes, sin *base64*, sin respuesta cruda y sin datos personales; imágenes solo
sintéticas/autorizadas (RNF-07). Limitación asumida: **sin autenticación de usuarios**
(D-AUTH) — la demo no debe manipular datos reales y la infraestructura debe retirarse o
protegerse al terminar. Evolución natural: Cognito + autorizer en la HTTP API, sin cambiar el
contrato REST.

## 12. Manejo de errores

| Capa | Estrategia |
|---|---|
| HTTP | Sobre de error único (§8) con `code` estable en inglés y `message` en español; la UI muestra `message` y conserva el contexto (qué evidencia falló). |
| Validación de entrada | Pydantic; `400` con detalle de campos cuando ayuda a corregir (p. ej. tipo de archivo no admitido, >10 MB). |
| Subida | `HEAD` en confirmación: objeto ausente/tamaño/tipo ⇒ `422`, registro `FAILED`, nunca `UPLOADED` fantasma. |
| IA/parseo | §4 pasos 5–7: fallo ⇒ `FAILED`/`NOT_ASSESSABLE` sin hallazgos; el usuario puede reintentar (nuevo `analysisId`). Nunca se «repara» un JSON inválido inventando valores. |
| AWS | Reintentables con *backoff* adaptativo de boto3; no reintentables ⇒ fallo rápido y registrado por código. La UI degrada a *polling* con estado terminal visible, nunca a un *spinner* infinito: timeout de *polling* con mensaje y botón de reintento. |
| Frontend | Estados vacíos/cargando/error explícitos por vista; ningún `alert` como única vía. |

## 13. Trazabilidad evidencia → análisis → comparación

- **Evidencia:** `s3Key` + `sha256` + `sizeBytes` + `contentType` + `createdAt` fijados en la
  confirmación (RF-06), junto a `caseId` y, en registros AM, `personId` (referencia opaca; en PM
  es nulo: candidato no identificado). El original no se modifica nunca; los análisis se guardan aparte.
- **Análisis:** `analysisId` único por intento, ligado al identificador de evidencia
  (`recordId`, que actúa como `evidenceId` en toda la trazabilidad y el informe); conserva
  `modelId`, `promptVersion`, `simulated`, estado (`PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`),
  `idempotencyKey`+`sourceETag`, calidad/limitaciones, fechas (`createdAt`, `claimedAt`,
  `completedAt` = fecha del análisis), *usage* si Bedrock lo devuelve, y la respuesta cruda en
  `raw-response.json` (S3 privado). Reanalizar crea análisis nuevo; el anterior permanece auditable.
- **Comparación:** referencia `anteMortemRecordId`/`postMortemRecordId` **y** los `analysisId`
  exactos comparados + `engineVersion`; si mañana se reanaliza una evidencia, las comparaciones
  viejas siguen apuntando a los análisis que las produjeron.
- **Informe:** imprime esas referencias (incluido `SHA-256` de ambas evidencias), de modo que un
  especialista puede rehacer el camino completo sin fiarse de la pantalla.

## 14. Desviaciones respecto a `AGENTS.md` (para aprobación)

1. **D-CODE** (§1): paquete único `backend/src/` en lugar de carpetas por función con *layer*;
   se mantienen los nombres de funciones y la separación de responsabilidades.
2. **D-API**: HTTP API en lugar de REST API (sin cambio de contrato funcional).
3. **Frontend**: `App.tsx`/`types/*.ts` en TypeScript (no `App.jsx` como ilustra `AGENTS.md` §8),
   tal como prefiere el encargo. Sin `react-router` (D-NAV).
4. **`docs/spec/`** se añade a la estructura de `docs/` para esta especificación.
5. El **worker** de análisis es una segunda Lambda además de las cuatro funciones nombradas en
   `AGENTS.md`: es el mecanismo que hace viable la asincronía (D-ASYNC), no una función de negocio nueva.
