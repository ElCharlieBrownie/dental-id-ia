# Dental ID AI — Registro de validación T-00 (solo lectura)

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Alcance | Consultas de solo lectura. **Sin invocar modelos, sin crear recursos, sin desplegar, sin operaciones con coste.** |
| Método | AWS CLI local (`aws-cli/2.43.7`, cumple ≥2.32) y AWS MCP (sesión con rol asumido). En local no hay credenciales configuradas (`NoCredentials` en `sts get-caller-identity`): no se ejecutó `aws login`; para despliegues locales hará falta en su momento. Las consultas se resolvieron vía MCP. |
| Identidad | `GetCallerIdentity` correcto vía MCP (principal de tipo rol asumido). El número de cuenta no se registra en este documento. |
| Requisitos de diseño | V-1…V-5 de `design.md` §6; condiciones de aprobación 7 (todo en `us-east-2`) y 8 (sin perfiles cross-region sin autorización expresa). |

## V-1 — Disponibilidad de Nova Lite en `us-east-2`: CONFIRMADA en catálogo

- `ListFoundationModels` en `us-east-2` devolvió **104 modelos**. Entre los multimodales
  (entrada con `IMAGE`, salida `TEXT`) está:
  - `amazon.nova-lite-v1:0` (Amazon) — entradas `TEXT, IMAGE, VIDEO`, salida `TEXT`,
    *streaming* soportado, tipos de inferencia **`ON_DEMAND` e `INFERENCE_PROFILE`**.
- `GetFoundationModel amazon.nova-lite-v1:0` en `us-east-2`: `modelLifecycle.status = ACTIVE`
  (inicio de vida 2024-12-03), `modelArn = arn:aws:bedrock:us-east-2::foundation-model/amazon.nova-lite-v1:0`.
- También existe el perfil de sistema `us.amazon.nova-lite-v1:0` («US Nova Lite»), con destinos
  `us-east-1`, `us-east-2`, `us-west-2`: **no se propone usarlo** (ver V-2).
- Permiso efectivo de invocación: **no probado** (invocar está prohibido en esta fase). La
  disponibilidad en catálogo no equivale a permiso IAM; el rol de la Lambda (a crear tras la
  aprobación) llevará `bedrock:InvokeModel` acotado a ese ARN monorregión.

### Alternativas multimodales en `us-east-2` (mismo listado)

| Modelo | Tipos de inferencia | ¿Viable sin autorización cross-region? |
|---|---|---|
| `amazon.nova-lite-v1:0` | `ON_DEMAND`, `INFERENCE_PROFILE` | **Sí, vía `ON_DEMAND` monorregión (propuesta)** |
| `nvidia.nemotron-nano-12b-v2`, `moonshotai.kimi-k2.5`, `google.gemma-3-{4b,12b,27b}-it`, `mistral.mistral-large-3-675b-instruct`, `mistral.ministral-3-{3b,8b,14b}-instruct`, `mistral.magistral-small-2509`, `qwen.qwen3-vl-235b-a22b`, `writer.palmyra-vision-7b` | `ON_DEMAND` | Técnicamente en región; varios son de *marketplace* (posible suscripción/EULA a verificar) y ninguno es el candidato acordado. Solo como contingencia evaluable. |
| `amazon.nova-pro-v1:0`, `amazon.nova-2-lite-v1:0`, `anthropic.claude-*`, `meta.llama4-{scout,maverick}-17b-instruct-v1:0`, `mistral.pixtral-large-2502-v1:0`, `openai.gpt-*`, `xai.grok-*`, … | Solo `INFERENCE_PROFILE` | **No**: exigen perfil `us.`/`global.` (cross-region). Excluidos salvo autorización expresa (condición 8). |

## V-2 — Residencia/perfiles cross-region: RESUELTO para la propuesta

La vía propuesta usa el `modelId` base **`amazon.nova-lite-v1:0` en modo `ON_DEMAND`**,
invocado contra el *endpoint* de `us-east-2` (ARN monorregión anterior). No requiere el perfil
`us.amazon.nova-lite-v1:0` ni ningún otro perfil cross-region, por lo que **no se necesita la
autorización de la condición 8 para esta ruta** y no se ha habilitado nada. Si en el futuro se
quisiera el perfil (p. ej. por *throughput*), habría que solicitarla antes, como manda RF-25.

## V-3 — Latencia, calidad y formatos con imágenes de demo: PENDIENTE (requiere invocación)

Sin invocar no se puede medir latencia real, tokens consumidos por imagen ni calidad de los FDI,
ni confirmar formatos/tamaños admitidos por el modelo. Queda como primera verificación tras la
aprobación de implementación: una invocación de prueba (Converse, `maxTokens` acotado) con la
imagen sintética de la demo, registrando `usage` y tiempo. Hasta entonces, los formatos
JPEG/PNG ≤10 MB siguen siendo propuesta (RF-07), no capacidad confirmada.

*Actualización tras la prueba autorizada (abajo):* una invocación real sobre un PNG sintético de
56.814 bytes tardó **10,58 s** (latencia del servicio ≈9,8 s). Latencia y formato PNG quedan
probados para esa imagen; la calidad sobre imágenes tipo radiografía/panorámica sigue por
verificar en T-06/T-10.

## V-4 — Cuotas y costes: precios reales obtenidos; presupuesto por verificar

Cuotas Bedrock en `us-east-2` (928 cuotas consultadas vía `ListServiceQuotas`):

- Nova Lite: **máx. 564.480.001 tokens/día** en invocación de modelos
  (`L-45E0AD92`, «doubled for cross-region calls» — la cifra base observada es esa).
- No se encontró cuota dedicada on-demand de RPM/TPM con nombre de Nova Lite en el listado
  (a diferencia de Nova Pro, que sí lista 25 RPM / 1.000.000 TPM on-demand, pero Nova Pro solo
  es invocable vía perfil: no aplica). Las cuotas *cross-region* de Nova Lite
  (400 RPM / 8.000.000 TPM) existen pero **no se usarán**.
- Para el volumen de una demo (decenas de análisis), la cuota diaria observada no es la
  restricción práctica; el riesgo operativo sigue siendo `ThrottlingException`, ya cubierto
  con *backoff* adaptativo y `maxTokens` acotado.

Precios publicados (Pricing API, servicio `AmazonBedrock`, `model=Nova Lite`,
`location=US East (Ohio)`, 6 productos on-demand; **no batch**):

| Concepto | Precio publicado (us-east-2) |
|---|---|
| Tokens de entrada | 0,00006 USD / 1K tokens |
| Tokens de salida | 0,00024 USD / 1K tokens |
| Lectura de caché de entrada | 0,000015 USD / 1K tokens |

Coste por análisis = `(tokens_entrada/1000 × 0,00006) + (tokens_salida/1000 × 0,00024)`.
Los tokens reales por imagen se conocerán en V-3; a modo ilustrativo (supuestos declarados):

| Supuesto entrada/salida por análisis | Coste/análisis | Coste × 100 análisis |
|---|---|---|
| 2.000 / 1.000 tokens | 0,00036 USD | 0,036 USD |
| 5.000 / 1.500 tokens | 0,00066 USD | 0,066 USD |
| 10.000 / 2.000 tokens | 0,00108 USD | 0,108 USD |
| 20.000 / 2.000 tokens | 0,00168 USD | 0,168 USD |

No se estiman aquí S3/DynamoDB/Lambda/API Gateway (no hay recursos; su coste se controla con la
alerta de presupuesto previa a T-02). **Existencia de alerta de presupuesto: no verificada** en
esta pasada (CLI local sin credenciales y operación de presupuestos no disponible en el catálogo
MCP consultado). Verificarla/crearla con el umbral del usuario sigue siendo paso previo y
bloqueante del primer despliegue (T-02).

## V-5 — Parámetros y acceso adicional: PARCIAL

- Según la skill `amazon-bedrock`, la mayoría de modelos *serverless* están disponibles sin
  habilitación manual; el formulario de uso único aplica a Anthropic y la suscripción de
  *marketplace* a ciertos modelos de terceros. Para **Nova Lite (Amazon), no se identificó en
  el catálogo ningún requisito de acceso adicional** equivalente; permiso fino pendiente de la
  prueba de invocación autorizada (V-3) con el rol de la Lambda.
- Parámetros admitidos (`temperature`, límites de imagen, etc.) se fijarán con esa misma prueba;
  el diseño ya prohíbe depender de ellos sin verificar.

*Actualización tras la prueba autorizada (abajo):* permiso efectivo **confirmado** (simulación
IAM `allowed` + invocación real correcta con el perfil `dental-id-ia`). Solo se envió
`maxTokens` explícito (2.048); `temperature` no se probó en esta pasada.

## Conclusión de T-00 (lectura)

Existe una **ruta viable y conforme** con las 8 condiciones: **Amazon Nova Lite
(`amazon.nova-lite-v1:0`) en modo on-demand desde `us-east-2`, sin perfil cross-region**, con
precio publicado por token y cuota diaria amplia para una demo. No ha sido necesario activar la
parada por región: la capacidad propuesta no requiere otra región. Pendiente tras la prueba
autorizada (sección siguiente): verificar/crear la alerta de presupuesto antes de T-02. Las
credenciales locales del perfil `dental-id-ia` quedaron verificadas con la prueba (sin iniciar
sesiones nuevas).

## Prueba mínima de invocación autorizada (2026-12-13)

Autorización: una sola invocación Converse a `amazon.nova-lite-v1:0` en `us-east-2`, perfil
`dental-id-ia`, imagen local sin pasar por S3, `maxTokens=2048` explícito, reintentos desactivados
(`max_attempts=1`), sin recursos creados ni cambios de configuración/permisos. Script:
`validation/bedrock_minimal_test.py` (fuera de la arquitectura de la aplicación; esquema Pydantic
mínimo temporal equivalente a `design.md` §7.1). Imagen: `validation/synthetic-dental-chart.png`
(1.600×1.080 px, 56.814 bytes; diagrama esquemático generado con PIL, rotulado «SYNTHETIC TEST
IMAGE - NOT A PATIENT»; no existía ninguna imagen en el proyecto). Artefactos: generador
`validation/make_synthetic_image.py` y resultado bruto `validation/bedrock-test-result.json`.
Entorno local: *venv* temporal fuera del repo con `boto3` + `pydantic` (+`botocore[crt]`, necesario
en local para el proveedor de credenciales tipo `aws login` del perfil; incidencia previa a la
invocación —el primer intento abortó en local al crear el cliente, sin llamada a AWS—; en Lambda
no aplica: las credenciales vendrán del rol de ejecución).

| Campo | Resultado |
|---|---|
| Modelo / región / perfil | `amazon.nova-lite-v1:0` / `us-east-2` / `dental-id-ia` (sin perfil cross-region) |
| Permiso efectivo (previo) | Simulación IAM `bedrock:InvokeModel` sobre `arn:aws:bedrock:us-east-2::foundation-model/amazon.nova-lite-v1:0` → `allowed` |
| Invocaciones | **1** (sin reintentos; `stopReason=end_turn`) |
| Tiempo de respuesta | 10,58 s en total (≈9,8 s reportados por el servicio) |
| Tokens (reportados) | Entrada 2.091 · Salida 1.723 · Total 3.814 |
| Coste estimado | 2,091×0,00006 + 1,723×0,00024 ≈ **0,000539 USD** (precios V-4) |
| Validación Pydantic | **Válida**: `imageQuality.level=LIMITED` (limitación: «Synthetic image…»), 32 hallazgos, FDI 11–48 sin duplicados, extrajo el JSON pese a venir con cercos de código |
| Errores | Ninguno en la invocación. Límite observado: 1.723/2.048 tokens de salida —con 32 piezas y notas, `maxTokens=2048` queda justo; una respuesta más larga se truncaría y fallaría la validación (comportamiento ya previsto: análisis `FAILED`) |

### Exactitud frente a la verdad del dibujo (honestidad obligatoria)

Verdad dibujada: ausentes 18 y 46; corona en 16; restauraciones en 11 y 25; endodoncia en 36.
El modelo devolvió las 32 piezas como `PRESENT`, todas con confianza `MEDIUM` y notas genéricas:
**no detectó** las ausencias 18/46, ni las restauraciones 11/25, ni la endodoncia 36; en 16 marcó
`restorationVisible=true` y `crownVisible=false` (detectó «algo» pero lo clasificó mal); y añadió
un **falso positivo** de endodoncia en 24. Es decir: el *pipeline* (invocación → JSON → Pydantic →
coste/latencia) funciona, pero la **observación fina sobre un diagrama esquemático de líneas es
débil**. Un esquema no es una radiografía panorámica, así que esto no mide el rendimiento clínico
—que el MVP nunca afirma—, pero sí confirma el riesgo R-04 y obliga a: (a) elegir imágenes de
demo tipo panorámica/fotografía realista sintética y **probarlas en T-06 antes de prometer
resultados**; (b) iterar *prompt* (notas más cortas, `maxTokens` con más margen, p. ej. 3.072);
(c) mantener incertidumbre explícita y revisión del especialista en cada pantalla; (d) conservar
el modo `mock` «SIMULADO» como contingencia de guion.

## Orden de implementación propuesto tras T-00 (pendiente de autorización)

1. **T-01/T-02** Andamiaje + SAM base (bucket privado con Block Public Access, tabla, HTTP API,
   roles mínimos), con la alerta de presupuesto creada **antes** de desplegar y `MODEL_ID=
   amazon.nova-lite-v1:0` monorregión (nunca el perfil `us.`).
2. **T-03/T-04** Esquemas Pydantic definitivos y casos (contrato ya probado en la prueba mínima).
3. **T-05** Subida directa a S3 con confirmación + `SHA-256`.
4. **T-06** Worker asíncrono e idempotente; **primera micro-iteración de *prompt* contra las
   imágenes reales de la demo** y ajuste de `maxTokens`/notas según lo observado (sin segunda
   invocación hasta tener imagen representativa); modo `mock` tras el mismo validador.
5. **T-07 → T-09** Motor determinista, UI de operación, comparación e informe «SIMULADO» cuando aplique.
6. **T-10/T-11** Demo E2E cronometrada, endurecimiento y destrucción documentada de recursos.

No se ha desplegado infraestructura ni se implementará nada más sin autorización adicional explícita.

## T-03/T-04 — Dominio y gestión de casos implementados en local (2026-12-13)

Autorización: T-03 (modelos Pydantic) + T-04 (casos) en backend y frontend DEMO interactivo.
Sin desplegar, sin invocaciones, sin tocar la plantilla SAM.

**Backend.** `domain/schemas.py`: `CaseFile` (expediente, sin campos de identidad personal),
`Person` (persona AM por referencia opaca ficticia, separada del expediente y de la evidencia),
`DentalRecord` (evidencia con metadatos de imagen: nombre sin rutas, JPEG/PNG, ≤10 MiB, `sha256`
opcional con patrón; AM exige `personId`, PM lo prohíbe — candidato no identificado),
`Finding`/`AnalysisOutput` con FDI permanente estricto, duplicados rechazados, características
solo `StrictBool|null`, confianza cualitativa y pieza omitida ≠ ausente; `AnalysisRecord` con
trazabilidad completa; esquemas de comparación sin motor (T-07). `domain/repository.py`: puerto
`CaseRepository` + adaptador memoria y adaptador DynamoDB single-table (patrones §5.1, sin
`Scan`, unicidad de referencia de caso con ítem puntero condicional). `domain/services.py`:
`CaseService` con reglas de asociación (múltiples AM por persona y múltiples candidatos PM
permitidos estructuralmente; sin búsqueda 1:N, fuera de alcance), expediente cerrado sin nuevas
asociaciones, actualización limitada a descripción/estado y **sin borrado en backend**.
Handlers `create_case`/`upload_record` con inyección de repositorio y sobre de errores §8;
presign/confirmación/descarga siguen *stub* 501 explícito de T-05; análisis/comparación *stubs* intactos.

**Desviaciones y decisiones pendientes (para ratificación):**
1. *Persona como entidad*: T-03 la introduce (ítems `PERSON#` en la misma tabla) por instrucción
   expresa de esta fase; `design.md` §5.1 y `requirements.md` §9 aún describen el modelo sin
   persona y con búsqueda 1:N fuera de alcance. Queda modelada la estructura (varios AM por
   persona, varios candidatos PM), **sin** implementar búsqueda ni comparación entre candidatos.
   Pendiente: enmendar la especificación o revertir el concepto.
2. *Actualizar campos*: la especificación del MVP excluía editar casos; T-04 lo incluye por
   instrucción expresa (solo descripción/estado; referencia inmutable). Sin endpoint de borrado en backend.
3. *Rutas handler no reflejadas en SAM*: `PATCH /cases/{caseId}`, `POST/GET /cases/{id}/persons`,
   `GET .../persons/{personId}` y `POST /cases/{id}/records` (registro de metadatos) existen en
   los handlers y sus tests, pero **la plantilla no se modificó** (restricción de la fase). Antes
   de un despliegue habrá que decidir si se añaden a `template.yaml` (con su autorización) o se
   retiran; el registro directo de metadatos deberá convivir con el `presign` de T-05 reutilizando
   `CaseService.register_record`.
4. *Frontend DEMO vs backend*: el borrado con confirmación y la restauración existen solo en el
   repositorio `localStorage` de demostración, no en la API. Los handlers locales sin `TABLE_NAME`
   usan memorias en proceso separadas por función (en Lambda ambos usan DynamoDB); el adaptador
   DynamoDB está compilado pero no ejercitado contra AWS (sin despliegue).

**Frontend.** Repositorio `services/demoRepository.ts` (semilla ficticia DEMO, persistencia en
`localStorage`, mismas reglas AM/persona y PM/sin-persona) y vistas interactivas: panel con
indicadores/detalle búsquable, Casos (crear/buscar/filtrar/detalle/editar/asociar persona/
eliminar con confirmación), Registros (filtros, alta de metadatos sin subir imágenes) y
Comparación como estado vacío honesto hacia T-07 (sin controles inertes). Notificaciones toast,
validación de formularios con errores en línea y aviso forense permanente conservados.

**Pruebas:** backend 36/36 (`unittest`: esquemas, reglas de servicio, handlers con eventos
simulados, *stubs* restantes y plantilla) + `compileall`; frontend `typecheck` OK, Vitest 9/9
(navegación, creación de caso, validación, AM sin persona, persistencia DEMO) y `build` OK.
Dependencias de test añadidas solo en frontend (`vitest`, `jsdom`, `@testing-library/react`,
`@testing-library/dom`), justificadas por las pruebas obligatorias. Sin T-05 en adelante.

## T-05 — Carga y preservación de evidencia en local (2026-12-13)

Autorización: alineación de especificación (Persona) + T-05 **exclusivamente local con mocks**.
Sin buckets, sin URLs reales, sin subidas a AWS, sin desplegar, sin Bedrock.

**Alineación (Parte 1).** `requirements.md`: RF-04 reescrito (AM↔persona del expediente, PM
candidato sin persona), nuevos RF-26 (persona AM por referencia opaca) y RF-27 (múltiples
candidatos AM/PM sin búsqueda automática 1:N; comparación futura por pares del especialista),
fuera-de-alcance precisado y §13 de alineación. `design.md`: entidad Persona en §5.1 (ítems
`PERSON#`, patrón de acceso y `personId` en evidencia), responsabilidades en §2, trazabilidad
§13 y subsección en §8 con las rutas implementadas aún no reflejadas en SAM (`PATCH` caso,
personas, registro directo de metadatos). `risks.md`: nuevo R-14 (persona como identidad real).
La plantilla SAM **no se modificó**: las rutas `presign`/`confirm`/`download-url` y las variables
(`BUCKET_NAME`, `PRESIGN_TTL_SECONDS`, `TABLE_NAME`) ya existían desde T-02.

**Backend.** Puerto `domain/storage.py`: `EvidenceStorage` con `MockEvidenceStorage` (tokens
firmados con expiración comprobable por reloj inyectable, objetos en memoria, `simulate_put/get`)
y `S3EvidenceStorage` real (boto3, presign `put_object`/`get_object`, `head_object`, lectura en
*chunks*), seleccionado solo si `BUCKET_NAME` está presente (entorno desplegado). `EvidenceUploadService`:
`presign_upload` valida expediente abierto y asociación AM/persona o PM/sin-persona, crea el
registro `PENDING_UPLOAD` con clave inmutable y emite la URL; `confirm_upload` es idempotente en
estados de éxito, 422 reintentable si el objeto no existe (URL expirada o subida incompleta),
`FAILED` + 422 si difieren tamaño/MIME/SHA-256 declarado, 409 si el contenido ya existe confirmado
en el expediente, y en éxito fija `UPLOADED`+`sha256` calculado en *streaming*. `create_download_url`
exige evidencia cargada y objeto presente. El handler `upload_record` expone el flujo completo
con el sobre de errores §8. Sin escrituras del backend sobre originales.

**Frontend.** El formulario de Registros acepta un archivo real: valida extensión/MIME/tamaño,
calcula SHA-256 con WebCrypto, muestra progreso por etapas (calculando hash → registrando →
completado) y persiste solo metadatos (`UPLOADED`, `sha256`) vía `DemoRepository.createRecordFromFile`,
con detección de duplicados por contenido en el mismo expediente. La tabla muestra SHA-256 abreviado.

**Pruebas:** backend 48/48 (nuevos: *mock* con expiración por reloj falso, happy path AM/PM,
confirmación idempotente, URL expirada, MIME/tamaño/SHA incorrectos → `FAILED`, duplicado → 409,
reglas de asociación y flujo completo por handler); frontend 12/12 (repositorio: archivo válido,
duplicado, formato rechazado; UI: AM sin persona, subida local con progreso) + `typecheck`/`build` OK.

**Mock vs. S3 real (diferencias conocidas):** el *mock* guarda objetos en memoria del proceso (se
pierden al reiniciar), valida expiración/MIME en el cliente simulado y calcula ETag MD5 en
proceso; S3 real exige bucket/firmado IAM, aplica la expiración y el MIME en el borde del
servicio, y su ETag no es un SHA-256 (la huella forense sale siempre del *streaming* en
confirmación). El adaptador real no se ha ejercitado (sin despliegue): pendientes su primera
prueba de integración autorizada, el *chunks* de `get_object` con objetos grandes y la decisión
sobre `POST /cases/{id}/records` (registro directo) frente a mantener solo `presign` como vía de
creación. Sin T-06 en adelante.

## T-06 — Worker asíncrono idempotente y selección explícita (2026-12-13)

Autorización: (1) selección explícita de almacenamiento y (2) T-06 completo **en local, sin
invocar Bedrock, sin recursos AWS, sin nuevo `sam deploy/package`**. La única modificación de
plantilla es el parámetro `StorageBackend` (defecto `mock`), justificada porque sin él un
despliegue podría activar S3 solo por existir el bucket; `sam validate --lint` sigue en verde.

**Selección explícita.** `build_evidence_storage()`: `STORAGE_BACKEND` ausente/`mock` → mock
(`BUCKET_NAME` ignorado); `s3` exige `BUCKET_NAME` (si falta, `StorageConfigError` ruidoso, sin
fallback); cualquier otro valor → error claro. Igual filosofía para el proveedor
(`ANALYSIS_MODE`, defecto `mock`; desconocido → `INVALID_ANALYSIS_MODE`). Probado en los 6 escenarios.

**Worker.** `AnalysisWorkerService` + repositorio de análisis: clave
`SHA-256(s3Key|eTag)`, `analysisId=auto-<32 hex>`, creación condicional `PENDING`, reclamo atómico
`PENDING→PROCESSING` (memoria y Dynamo con condición), proveedor tras el puerto (mock SIMULADO
determinista con hallazgos ficticios rotulados y `model_id=mock-synthetic-demo`, o Bedrock real
preparado con cliente perezoso, *prompt* versionado y `maxTokens` explícito — **nunca instanciado
para invocar en esta fase**), extracción tolerante de JSON, validación Pydantic estricta,
respuesta cruda persistida en `…/analysis/{id}/raw-response.json`, mapeo de estados a la evidencia
(`COMPLETED`+buena/limitada → `ANALYZED`; pobre/no evaluable → `NOT_ASSESSABLE`; fallo → `FAILED`
sin hallazgos) y trazabilidad completa (`recordId` evidencia, `caseId`, `modelId`,
`promptVersion`, `simulated`, `sourceETag`, `idempotencyKey`, marcas). Duplicados (evento repetido,
perdedor de la carrera y estado terminal) terminan sin reinvocar; un `FAILED` no se reintenta solo:
solo el reanálisis manual (`request_analysis`, nuevo intento con `202` asíncrono) lo recupera.
El éxito del *mock* se presenta siempre como SIMULADO, jamás como éxito de Bedrock.

**Pruebas:** backend 65/65 (nuevos: selección mock/S3/errores; evento válido con trazabilidad y
respuesta cruda verificable; duplicado con proveedor espía = 1 llamada; doble reclamo = un
ganador; fallo de proveedor → `FAILED` sin hallazgos; duplicado tras fallo no reintenta y el
reanálisis manual sí recupera; handlers API/worker incluyendo que el 202 no invoca al proveedor)
y frontend 12/12 + `typecheck`/`build`. **Cero invocaciones a Bedrock en toda la fase** (el
proveedor real ni siquiera construye su cliente salvo llamada explícita bajo `bedrock`).

**Limitaciones:** el proveedor Bedrock y el reclamo DynamoDB están preparados/compilados pero no
ejercitados contra servicios reales (requieren despliegue e invocación autorizados); la latencia
real ya medida en T-00 (10,58 s) respalda D-ASYNC. El invocador directo local procesa síncrono
solo en tests/dev; en Lambda se usa invocación `Event`. Sin T-07 en adelante.

## T-07 — Motor determinista de comparación AM/PM (2026-12-13)

Autorización: implementar exclusivamente el motor en local; sin LLM, sin búsqueda automática,
sin AWS/Bedrock, sin T-08/T-09. Comparación solo por el par AM/PM elegido explícitamente.

**Reglas (dos niveles).** Por característica (presencia, restauración, corona, endodoncia):
`CONCORDANT` (valores explícitos iguales), `DISCORDANT` (valores explícitos distintos, con
justificación que exige revisión y niega exclusión automática), `INDETERMINATE` (pieza omitida en
un lado: información faltante, jamás ausencia dental) y `NOT_COMPARABLE` (pieza reportada pero
característica nula o presencia `UNKNOWN`). Agregación por pieza a los estados aprobados:
cualquier `DISCORDANT` ⇒ `DISCREPANT`; si no, cualquier `CONCORDANT` ⇒ `CONCORDANT`; todas
`NOT_COMPARABLE` ⇒ `NOT_ASSESSABLE`; resto ⇒ `INDETERMINATE`. Sin pesos clínicos, sin
porcentajes ni probabilidades de identidad, sin declarar misma persona. Resultado con
`comparisonId` determinista (mismo par + mismos análisis ⇒ mismo id y recreación idempotente),
conteos por pieza y por característica, `summary`/`limitations`/`warning` de revisión por el
especialista y justificación individual por característica. El servicio exige mismo expediente,
tipos AM/PM correctos y último análisis `COMPLETED` en ambos (si no, 404/422 según el caso).

**Frontend DEMO.** Espejo TypeScript de las mismas reglas (`services/comparisonEngine.ts`) con
análisis semilla SIMULADOS diseñados para exhibir las cuatro categorías (semilla DEMO-001:
2 concordantes, 2 discrepantes —16 corona y 18 presencia—, 1 indeterminada —46 omitida— y
1 no evaluable —36 `UNKNOWN`—). Selección de expediente/AM/PM validada, ejecución local,
detalle expandible por pieza con AM/PM/resultado/justificación e historial persistido en el
repositorio DEMO. Todo rotulado DEMO/SIMULADO.

**Pruebas:** backend 78/78 (fixtures exactos, discordancias de presencia/característica,
omitidas, `UNKNOWN`, nulos, sin comparables, determinismo byte a byte, duplicados FDI; integración
servicio+handler con upload/worker *mock* reales del flujo local, cruzando expedientes y
rechazando tipos/sin-análisis) y frontend 18/18 + `typecheck`/`build` (motor espejo y flujo UI
completo con detalle de justificaciones).

**Limitaciones científicas/técnicas.** (1) El motor solo compara las 4 características del
esquema: no valora morfología, radiología ni contexto clínico; una discrepancia puede deberse a
tratamientos entre AM y PM (p. ej. extracción o corona posterior) y **no excluye identidad** por
sí sola, igual que una concordancia no la prueba. (2) La ausencia compartida consta como
concordancia observada pero tiene bajo peso aislado (advertido en el resumen/limitaciones).
(3) La validez del resultado está acotada por la calidad de los análisis de entrada (en esta fase,
*mock*/semilla DEMO o el débil rendimiento ya observado del modelo sobre esquemas en T-00).
(4) El espejo frontend debe mantenerse en sincronía con el motor Python (mismos textos de
justificación verificados por tests en ambos lados). Sin T-08 en adelante.

### Corrección posterior (bug de migración DEMO en navegador)

Síntoma reportado: con DEMO-CASO-001 y el par semilla am-01/pm-01, la Comparación rechazaba
ambos registros («requieren un análisis COMPLETED DEMO»). Causa raíz: la clave de
`localStorage` (`dental-id-ai:demo:v1`) sobrevivió entre fases y la semilla de análisis se
añadió en T-07; un navegador con estado guardado de T-04/T-05/T-06 cargaba ese estado y
`load()` lo normalizaba a `analyses: []`, sin aplicar nunca la nueva semilla (los tests, con
almacenamiento vacío, no lo veían). La comparación validaba correctamente contra datos ausentes.
Corrección sin relajar validaciones: migración en `load()` que, si faltan análisis, reinyecta
los de semilla correspondientes a registros semilla aún presentes, y persistencia del estado
migrado; además se alineó el contrato TS `Analysis` con Pydantic añadiendo `caseId` y se
completaron las etiquetas de badge `CONCORDANT`/`INDETERMINATE` que faltaban en la UI.
Pruebas nuevas: migración con estado legacy (sin campo `analyses` y con `analyses: []`),
flujo UI completo desde un `localStorage` legacy, rechazo sin análisis `COMPLETED`, rechazo
cross-expediente (opciones filtradas por expediente) y las cuatro categorías en la semilla.
Resultado: backend 78/78, frontend 23/23 + typecheck/build en verde.

## Ampliación — Catálogo anatómico FDI (2026-12-13)

Autorizado: incorporar nombres anatómicos sin tocar reglas/resultados T-07 ni avanzar a T-08/T-10/T-11.
Fuente de referencia: notación FDI de la Federación Dental Mundial (ISO 3950) — cuadrante
(1-4 permanente, 5-8 temporal) + posición desde la línea media (permanente 1-8; temporal 1-5).
Implementación: `backend/src/domain/fdi_catalog.py` genera las 52 entradas desde tablas
cuadrante/posición (sin asignaciones manuales una a una); `frontend/src/services/fdiCatalog.ts`
es su espejo con idénticas tablas y cadenas. El FDI se conserva siempre como identificador y se
muestra como `16 — Primer molar superior derecho`; códigos desconocidos pasan sin nombre inferido.
Cada pieza comparada incluye ahora `anatomicalName` en el payload (listo para las tablas del PDF
de T-09, aún no implementado) y la UI lo muestra en tabla y encabezado de detalle. Alcance sin
cambios: `Finding` y el motor siguen aceptando solo dentición permanente (los códigos temporales
resuelven en el catálogo para completitud/futuro, sin ampliar comparaciones).
Pruebas: backend 86/86 (52 piezas, 4 cuadrantes por dentición, unicidad de nombres, formato de
etiqueta, no-inferencia y que `anatomicalName` no altera la clasificación) y frontend 27/27 +
typecheck/build (mismas verificaciones y formato visible en la comparación DEMO).

## Cierre T-08/T-09 — Revisión pericial e informe PDF (estabilización local, 2026-12-13)

Autorización: cerrar T-08 (revisión pericial) y T-09 (informe) con pulido visual/funcional y
estabilización completa, solo en local; sin Bedrock/AWS/despliegue y sin avanzar a T-10/T-11.

**T-08.** Comparación con filtros por resultado y búsqueda por FDI/nombre anatómico, navegación
anterior/siguiente entre piezas del listado filtrado, detalle AM vs. PM con justificación por
característica y **anotaciones del revisor** (generales y por pieza) persistidas en
`DemoRepository` en una colección separada que nunca altera el resultado automático (con
confirmación previa al eliminar); historial de comparaciones consultable; Casos muestra los
registros asociados en el detalle y Registros incorpora ficha del registro seleccionado
(metadatos + SHA-256 completo). Limitaciones y advertencias visibles en el resultado.

**T-09.** `services/reportPdf.ts` genera un PDF 1.4 real en el navegador (sin librerías nuevas):
portada con banda institucional y marca DEMO/SIMULADO, advertencia inicial, expediente y registros
con SHA-256, metodología y versión del motor, resultados y conteos por pieza y por característica,
tabla FDI + nombre anatómico, detalle con justificación por característica, limitaciones,
trazabilidad (modelos/prompts/simulated) y advertencia final de no-identificación, con pie de
página en cada página. Descarga local mediante `Blob`/anchor; el historial registra la fecha de
descarga (`reportGeneratedAt`) por comparación. La vista previa imprimible del navegador deja de
ser necesaria: el artefacto entregable es el PDF.

### Corrección crítica del PDF multipágina (post-T-09)

Síntoma: el PDF solo mostraba la primera página y Adobe Acrobat se bloqueaba al abrirlo.
Causa raíz en `assemblePdf`: los objetos se escribían intercalados (página, contenido, página,
contenido…), pero `/Kids` se calculaba como `5+i` y `/Contents` como `5+n+i` (numeración por
bloques). Con ≥2 páginas, `/Kids` incluía objetos *stream* como si fueran páginas, la segunda
página real nunca se referenciaba y el `/Contents` de la primera página apuntaba al diccionario
de la segunda página tratado como stream — estructura inválida que solo «funcionaba» con una
página, donde ambas numeraciones coincidían. Corrección (sin tocar paginación de contenido ni
T-07): IDs reales `5+2i` (página) y `6+2i` (contenido), ensamblado por **bytes** (offsets `xref`
y `/Length` calculados con `TextEncoder`, inmunes a caracteres multibyte) y `/Length` por bytes
de stream. Validación: test estructural permanente (parsea `/Count`, `/Kids`, cada `/Contents`,
`/Length`, offsets `xref` y `startxref` de un PDF de ≥2 páginas) + muestras generadas en
`validation/pdf-samples/` (`corto.pdf` 2 págs, `multipagina.pdf` 5 págs, `extenso.pdf` 9 págs)
verificadas con `validation/check_pdfs.py` (estructura byte a byte + extracción de texto con
`pypdf` 7.3.1 en el *venv* temporal, fuera del repo; nombres anatómicos y advertencias localizados
en el texto extraído). `qpdf`/`pdfinfo`/`pdftotext` **no están disponibles** en esta máquina
(comprobado) y Acrobat tampoco: no se afirma validación en Acrobat; la evidencia es el parseo
independiente con `pypdf` más el chequeo estructural propio. Suites tras la corrección:
backend 86/86, frontend 31/31 + typecheck/build.

**Estabilización verificada:** migraciones `localStorage` (estados previos sin
`analyses`/`comparisons`/`annotations` normalizados y semilla reinjectada cuando falta, sin
relajar la validación `COMPLETED`); determinismo T-07 intacto (motor sin cambios en esta fase,
anotaciones en colección separada); catálogo FDI consistente en ambos lenguajes (tests espejo);
integridad del PDF comprobada por test (cabecera `%PDF-1.4`, contenidos institucionales y
`%%EOF`); sin errores de consola en la suite jsdom. Suites finales: **backend 86/86**,
**frontend 30/30 + typecheck + build**. Pendiente fuera de esta fase: T-10 (demo E2E con backend
real) y T-11 (endurecimiento/cierre), que requerirán autorización adicional y despliegue.

## T-09.1 — Odontograma interactivo AM/PM (2026-12-13)

Autorizado: dos odontogramas SVG paralelos en Comparación y en el PDF, reutilizando el catálogo
FDI y los resultados deterministas de T-07, sin IA para colores ni clasificaciones, sin cambios
en el motor, sin AWS/Bedrock y sin avanzar a T-10/T-11.

**Implementación.** `components/OdontogramChart.tsx`: paneles AM y PM con las 32 permanentes en
orden anatómico de chart FDI (superior 18→11|21→28; inferior 48→41|31→38, línea media), formas
por posición (caninos puntiagudos, molares más anchos), color exclusivamente desde
`ToothComparisonResult.status` (concordante/discrepante/indeterminada/no-evaluable; neutro si la
pieza no está en el resultado), etiquetas FDI, `<title>` accesible por pieza y selección por
clic/Enter/Espacio sincronizada con la tabla (expandir detalle, limpiar filtros si la pieza estaba
filtrada, piezas filtradas atenuadas). Leyenda con muestras y texto. El PDF (`reportPdf.ts`)
dibuja ambos esquemas como rectángulos vectoriales con la misma paleta y leyenda, tras los conteos
y antes de la tabla, con la paginación/estructura ya corregida y revalidada.

**Pruebas:** frontend 32/32 (catálogo 32/20 y posiciones en suites existentes; UI: paneles visibles
antes de ejecutar con piezas neutras, selección desde odontograma con filtro activo que expande la
pieza en la tabla, navegación/anotación/PDF previos en verde) + typecheck/build; backend 86/86 sin
cambios. Muestras `validation/pdf-samples/` regeneradas con los esquemas (18.160 / 32.963 / 60.907
bytes) y verificadas con `validation/check_pdfs.py` + `pypdf`: estructura `xref`/`Kids`/`Length`
correcta y «Ante mortem (AM)»/«Post mortem (PM)» presentes en el texto extraído. Acrobat no
disponible en este entorno: no se afirma validación allí.

### Corrección conceptual T-09.1 — odontogramas por fuente (posterior)

Problema: AM y PM se coloreaban con el mismo estado T-07 por pieza, haciendo los esquemas
redundantes e incapaces de mostrar los hallazgos propios de cada fuente. Corrección sin tocar el
motor: cada panel recibe solo la lista de hallazgos de su análisis (`findings`) y dibuja marcas
derivadas exclusivamente de campos registrados — presente documentada (relleno marfil), ausencia
documentada (contorno discontinuo + ×), presencia desconocida (gris + ?), característica nula
(? en esquina), restauración (punto), corona (borde interior teal) y endodoncia (dos líneas);
pieza omitida = neutra sin marca, jamás ausencia inferida. Leyenda nueva de hallazgos por fuente.
El resultado T-07 permanece en la tabla y en el indicador independiente del panel de detalle de la
pieza seleccionada (hallazgos AM/PM lado a lado + justificación por característica + anotaciones
existentes), con la sincronización de filtros/navegación anterior. El PDF dibuja ambos esquemas
por fuente con la misma simbología y leyenda, manteniendo el resumen T-07 en su sección separada.
Pruebas: frontend 32/32 (incluye selección pre-comparación por fuente y leyenda/
títulos de hallazgo), backend 86/86 sin cambios, muestras PDF regeneradas y revalidadas
(`check_pdfs.py` + `pypdf`, Acrobat no disponible en este entorno).

## Correcciones pre-cierre: escenario DEMO coherente + PDF obsoletos

**A. Coherencia del escenario semilla.** El escenario anterior era cronológicamente imposible en
la pieza 18 (ausente en AM → presente en PM) y poco explicable en la 16 (corona que «desaparece»).
Nuevo escenario sintético documentado en las notas de cada hallazgo semilla: AM (en vida) 11 sana,
16 sin corona, 18 presente, 24 restauración visible, 36 presente sin endodoncia, 46 presente;
PM (examen posterior) 11 igual, 16 con corona incorporada tras el registro AM, 18 ausencia
documentada (pérdida posterior), 24 restauración no evaluable, 36 no evaluable (`UNKNOWN`) y 46
omitida. Las categorías resultantes son idénticas a las anteriores (11 concordante, 16 y 18
discrepantes, 24 concordante con restauración no comparable, 36 no evaluable, 46 indeterminada)
y el motor T-07 no se tocó. Test nuevo de coherencia en el espejo frontend que verifica los
valores semilla pieza a pieza y sus clasificaciones exactas; el texto de anotación de ejemplo en
tests se alineó a «ausencia PM».

**B. Informes PDF obsoletos.** El historial vive en `comparisons[]` de `localStorage`
(`reportGeneratedAt`). Se añadió `PDF_GENERATOR_VERSION="2"` (el generador actual, con
odontogramas por fuente; los informes previos no llevaban versión): la carga elimina las marcas
de descarga de versiones anteriores (sin versión o ≠2) conservando comparaciones y registros,
`markReportGenerated` estampa la versión vigente y existe `clearObsoleteReportHistory()` explícito.
La UI advierte de que los archivos ya descargados en el equipo no pueden borrarse desde la app:
solo se limpia el historial interno DEMO. Muestra regenerada `validation/pdf-samples/informe-actual.pdf`
desde el par semilla actual, verificada con `check_pdfs.py` + `pypdf` (ambos esquemas AM/PM y
leyendas presentes en el texto extraído; Acrobat no disponible en este entorno).
Suites finales: backend 86/86, frontend 34/34 + typecheck/build.

## T-10 — Diagnóstico pre-despliegue (solo lectura, sin desplegar)

Alcance de esta fase: revisión de `AGENTS.md`, especificación, `README.md` y
`infrastructure/template.yaml`, más inspección de solo lectura de AWS con el perfil
`dental-id-ia` en `us-east-2`. **No se creó ningún recurso.** (Los ID de cuenta/organización se
omiten deliberadamente de este registro.)

- **Identidad:** el perfil resuelve a un rol asumido con `AdministratorAccess` adjunta y sin
  *permissions boundary* aparente en la política de identidad.
- **Recursos existentes:** cuenta limpia en `us-east-2` — sin stacks de CloudFormation, sin
  buckets `dental*`/`samcli*`, sin tablas DynamoDB, sin Lambdas `dental*` y sin APIs HTTP.
  No hay conflictos de nombre ni nada que destruir.
- **Coste reciente:** Cost Explorer (1–14 dic 2026) = **0 USD** en el mes.
- **Presupuesto:** **no existe ningún presupuesto** (`describe-budgets` vacío). Crear la alerta
  (umbral y notificación a fijar por el usuario) es paso previo obligatorio al despliegue.
- **BLOQUEO POTENCIAL (decisión requerida):** simulación de políticas del rol con ARNs realistas
  para las acciones de despliegue (`cloudformation:CreateStack`, `dynamodb:CreateTable`,
  `s3:CreateBucket`, `lambda:CreateFunction`, `apigateway:CreateApi`, e incluso
  `dynamodb:PutItem`) ⇒ `explicitDeny` con `AllowedByOrganizations=false`, pese al
  `AdministratorAccess` adjunto. La cuenta es **miembro de una organización con SCPs habilitadas**
  (no se pueden listar desde el miembro: `AccessDenied`), y la simulación sí permite
  `iam:CreateRole` y `bedrock:InvokeModel`. Interpretación: una SCP superior probablemente niega
  las creaciones en esta cuenta miembro; **un `sam deploy` con este perfil probablemente falle**
  en la creación del stack. No se ha intentado desplegar para comprobarlo (fuera de alcance en
  esta fase y con riesgo de recursos parciales).
- **Plantilla:** válida (`sam validate --lint` en verde en la fase T-06; SAM CLI 1.175.0 solo en
  *venv* temporal). Pendientes conocidos antes de un E2E real: rutas de handlers no reflejadas en
  SAM (`PATCH` caso, personas, registro directo) —sin ellas el frontend real no puede asociar
  personas AM—, retención de logs de Lambda (T-11) y que `--resolve-s3` creará el bucket de
  artefactos SAM si no existe.

### Diagnóstico profundo de permisos SCP (solo lectura/simulación)

Consultas de organización desde la cuenta miembro: `describe-organization` responde (SCP
habilitadas, conjunto ALL), pero `list-roots`, `list-parents`, `list-policies` y
`list-policies-for-target` devuelven `AccessDenied`: **las SCP aplicables no se pueden consultar
desde este perfil** (hace falta una identidad de la cuenta de administración). No se conocen, por
tanto, nombres ni contenidos SCP y no se inventan en este informe.

Simulación IAM por acción con ARNs realistas en `us-east-2` (rol `AdministratorAccess` adjunta,
sin *boundary*): **permitido por la organización** — `iam:CreateRole`, `iam:PutRolePolicy`,
`iam:PassRole` (con contexto de servicio) y `logs:CreateLogGroup/CreateLogStream/PutLogEvents`
(decisión `allowed`, `AllowedByOrganizations=true`, política coincidente `AdministratorAccess`);
más `bedrock:InvokeModel` permitido en la simulación original (no se usará: `AnalysisMode=mock`).
**Denegado en simulación** (`explicitDeny`, `AllowedByOrganizations=false`, sin política
coincidente visible): las tres acciones de CloudFormation pedidas, las tres de Lambda, `apigateway:POST/GET`,
las cuatro de S3 y las tres de DynamoDB. Matiz verificado: sondas reales de solo lectura con
recursos inexistentes devuelven «no existe» (`ValidationError`/`ResourceNotFoundException`/404),
no `AccessDenied`, y los listados reales funcionan — es decir, las **lecturas están permitidas en
la práctica** y la evaluación de organización del simulador no es predictiva al 100 % para esta
cuenta miembro. Lo que no se puede saber sin crear recursos (prohibido en esta fase) es si las
**creaciones** están realmente bloqueadas por SCP o si es un artefacto del simulador.

Recomendación al administrador (cuenta de administración de la organización): revisar las SCP
aplicadas a esta cuenta y, si bloquean el despliegue, permitir de forma acotada al proyecto
`dental-id-ia` en `us-east-2` (con condición de región donde el servicio la soporte):
`cloudformation:*` sobre el stack del proyecto, `s3:*` de control/datos solo sobre los buckets
`dental-id-ia-evidence-*` y de artefactos SAM, `dynamodb:*` sobre la tabla `dental-id-ia-table`
(índice incluido), `lambda:*` sobre las funciones `dental-id-ia-*`, `apigateway:*` acotado por
región para la HTTP API del proyecto, manteniendo lo ya permitido de IAM/logs; sin tocar Bedrock
(no se invocará: `AnalysisMode=mock`) y sin abrir el bucket de evidencias (Block Public Access
total en la plantilla). Alternativas: desplegar con credenciales de la cuenta de administración
(recursos en esa cuenta) o autorizar un único intento controlado de `sam deploy` con presupuesto
previo y limpieza/rollback si falla. Sin decisión sobre esta ruta no se ejecuta ningún despliegue.

### Intento controlado de despliegue (único, sin repetir)

Autorizado un solo intento con changeset previo sin ejecutar. Secuencia real: prevalidación local
(rutas `PATCH`/personas/registro añadidas a la plantilla + `sam validate --lint` + `sam build`),
tras lo cual SAM creó su **bucket de artefactos** y subió plantilla/artefactos sin denegación
—la creación de bucket y la subida funcionaron en la práctica—, pero la **creación del changeset
falló** (`Status=FAILED`) por **dependencia circular** entre recursos: la notificación S3 del
bucket → permiso de Lambda → función worker → su rol/entorno (`!Ref EvidenceBucket`) → bucket.
No fue un bloqueo SCP ni de permisos (ninguna denegación en esta fase); fue un defecto de la
plantilla. Conforme a la condición de intento único, **no se repitió el despliegue** y el
changeset no llegó a ejecutarse.

Estado residual inspeccionado (solo lectura): stack `dental-id-ia` en `REVIEW_IN_PROGRESS` con
el changeset fallido de SAM; único recurso creado, el bucket de artefactos gestionado por SAM;
sin bucket de evidencias, tablas, Lambdas ni APIs. No se eliminó nada.

Corrección local posterior (sin desplegar): los ARN del bucket en políticas IAM y
`BUCKET_NAME` de *upload*/*worker* se construyen desde pseudo-parámetros
(`arn:${AWS::Partition}:s3:::${ProjectName}-evidence-${AWS::AccountId}-${AWS::Region}`) en vez de
`!Ref EvidenceBucket`, rompiendo el ciclo; `sam validate --lint` + `sam build` + tests de
plantilla en verde. La resolución del ciclo solo podrá confirmarse en un **segundo intento** (que
requerirá borrar o sustituir el changeset fallido y nueva autorización expresa). La simulación
previa de SCP resultó no predictiva para S3: las creaciones de bucket/subida funcionaron.

**Plan propuesto (pendiente de aprobación):** (0) decisión del usuario sobre la ruta de cuenta
(ajustar SCPs desde la cuenta de administración o desplegar con credenciales de dicha cuenta);
(1) preparación local: añadir las rutas faltantes a la plantilla (+ `PATCH` en CORS), `sam
validate/build`, adaptador API del frontend conmutables por entorno y tests con *fetch* mockeado;
(2) crear la alerta de presupuestos (umbral/notificación del usuario); (3) `sam deploy` en
`us-east-2` con `StorageBackend=s3`, `AnalysisMode=mock`, `CorsOrigin=http://127.0.0.1:5173`;
(4) E2E sintético completo (caso→persona→presign→subida→confirmación→worker mock→comparación→PDF)
verificando bucket privado, logs sin contenido y trazabilidad en DynamoDB; (5) parada y reporte
antes de cualquier cambio de `ANALYSIS_MODE`. Coste estimado de la sesión E2E: < 0,10 USD
(prácticamente todo en peticiones/logs; inferencia mock = 0).

### Ejecución autorizada: segundo intento, despliegue y E2E real

Autorizado un segundo intento controlado con inspección previa del changeset. Secuencia real:
stack previo en `REVIEW_IN_PROGRESS` con su changeset fallido y solo el bucket de artefactos
conservado; validación local y *build* en verde; **nuevo changeset creado sin ejecutar** e
inspeccionado (32 recursos, todos `Add` de los tipos previstos, parámetros `StorageBackend=s3`,
`AnalysisMode=mock`, `CorsOrigin=http://127.0.0.1:5173`); ejecutado y verificado
**`CREATE_COMPLETE`** (bucket privado con Block Public Access total y AES256, tabla
`PAY_PER_REQUEST` activa, 5 Lambdas, API HTTP; acceso anónimo al bucket = 403).

La primera llamada E2E real destapó dos defectos de integración (ninguno de permisos):
(1) desplegar con `--template-file` sobre la plantilla sin compilar empaquetó solo el código
fuente (33 KB) **sin dependencias** —las Lambdas ni importaban—, corregido desplegando la
plantilla compilada de `sam build` (artefacto de 21 MB con `pydantic` Linux); (2) con payload
v1 de HTTP API el `path` incluye el *stage* (`/Prod/...`) y los handlers devolvían 404 —
corregido en el helper compartido de rutas, con test de regresión. Un tercer ajuste: las URLs
firmadas de S3 salían contra el endpoint global y S3 respondía 307; el adaptador real fija ahora
`endpoint_url` regional + estilo virtual-hosted, con test del host firmado. Tras redesplegar solo
el código (`UPDATE_COMPLETE`), el E2E sintético completo (`validation/e2e_deploy_check.py`)
pasó: crear expediente/persona → presign → PUT directo a S3 → confirmación con SHA-256 →
worker *mock* (sin Bedrock) hasta `ANALYZED` en AM y PM → comparación determinista creada y
recuperada (2 concordantes, 1 no evaluable en el escenario *mock*) → preflight CORS correcto.
Coste acumulado del mes tras el despliegue y el E2E: **0 USD** (dentro de créditos/asignaciones;
recurrente esperado a escala demo: céntimos). Pendiente fuera de esta fase: integración del
frontend con esta API (adaptador API), alerta de presupuestos (sigue sin existir en la cuenta) y
T-11 (retención de logs y destrucción ordenada, solo con autorización).
