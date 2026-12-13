# Dental ID AI — Plan de implementación (48–72 h, una persona)

| Campo | Valor |
|---|---|
| Estado | **Aprobado con condiciones** — T-00 ejecutado; T-01/T-02 validados; T-03/T-04 implementados; T-05/T-06/T-07 en local; **T-08/T-09 cerradas en local** (revisión pericial DEMO + informe PDF descargable, estabilización completa); T-10/T-11 pendientes de autorización |
| Base | `requirements.md` (RF/RNF/CA) + `design.md` (D-xx) |
| Regla de oro | Camino crítico primero (`★`); nada de P2 hasta demo E2E funcionando (CA-01…CA-09). |

Convenciones: cada tarea se implementa **una a una** (criterio de finalización de `AGENTS.md` §11:
flujo principal + validación + errores + test manual/automático + sin secretos + sin violar las
restricciones forenses). Las horas son estimaciones de trabajo efectivo, no de reloj transcurrido;
incluyen su verificación. «Bloquea» indica dependencia dura.

## Camino crítico (demo funcional)

```
T-00 (validación AWS/Bedrock) ─▶ T-02 (SAM base) ─▶ T-05/T-06 (subida+análisis) ─▶ T-07 (motor) ─▶ T-08/T-09 (UI/informe) ─▶ T-10 (E2E)
     └─ si Bedrock falla: ANALYSIS_MODE=mock (RF-15) desacopla T-06 del resto y el camino crítico sigue
```

*T-01 ( scaffolding)* y *T-03/T-04 (esquemas/casos)* pueden solaparse con T-02 porque no dependen
de AWS. Todo lo demás respeta el orden de dependencias de la tabla.

## Tareas

### T-00 ★ — Puerta de validación AWS/Bedrock y presupuesto (2–4 h) — BLOQUEANTE — EJECUTADO EN SOLO LECTURA
- **Objetivo:** responder V-1…V-5 de `design.md` §6 con evidencia real de la cuenta, antes de
  desplegar nada que cueste dinero. Alcance de esta ejecución: **solo consultas de lectura**
  (modelos, perfiles, cuotas, precios publicados y presupuestos *existentes*); sin invocar
  modelos, sin crear recursos y sin operaciones con coste. La invocación de prueba con imagen
  real y la **creación** de la alerta de presupuesto quedan para después de la aprobación de
  implementación (una invocación cuesta dinero; un presupuesto es un recurso nuevo). Si el
  modelo viable exigiera perfil cross-region, T-00 se detiene y presenta la alternativa (RF-25).
  Resultados en `docs/spec/validation-log.md`.
- **Dependencias:** ninguna. **Bloquea a:** T-02 (despliegue) y T-06.
- **Resultado esperado:** ficha `docs/spec/validation-log.md` con disponibilidad real en
  `us-east-2`, `modelId`/perfil candidato (monorregión) o parada por V-2, cuotas, estimación de
  coste por análisis desde precios publicados (sin inventar ninguno) y modo por defecto propuesto
  (`bedrock` o `mock`).
- **Finalización (fase de lectura):** checklist V-1…V-5 informado con evidencia o con *fallback*
  propuesto; 0 invocaciones a modelos; 0 recursos creados. La alerta de presupuesto deberá
  **crearse y estar activa antes del primer despliegue** (T-02), con el umbral que fije el usuario.
- **Resultado:** ruta viable conforme a las condiciones 7–8 identificada —Nova Lite on-demand
  monorregión en `us-east-2`, sin perfil cross-region—; precios/cuota reales en
  `validation-log.md`. La prueba mínima autorizada se ejecutó (1 invocación, 10,58 s, validación
  Pydantic correcta; exactitud débil sobre diagrama esquemático —ver limitaciones en el log—).
  Pendiente: alerta de presupuesto (V-4) antes del despliegue. **No se implementa nada más hasta
  nueva aprobación.**
- **Riesgo si se omite:** construir sobre un modelo inexistente/no autorizado en la región
  (ver `risks.md` R-01/R-03).

### T-01 — Andamiaje del repositorio (2 h)
- **Objetivo:** `frontend/` Vite+React+TypeScript (+`lucide-react`), `backend/src/`, estructura
  `docs/spec/` (esta especificación), `.gitignore` (node_modules, `.aws-sam`, `.env`), variables
  de ejemplo (`frontend/.env.example` solo con `VITE_API_BASE_URL`). Sin lógica de negocio.
- **Dependencias:** puede ir en paralelo a T-00. **Bloquea a:** T-04, T-08.
- **Finalización:** `npm run dev` muestra la *shell* con el aviso forense; `python -m compileall`
  sin errores; ningún secreto en el repo.
- **Resultado (local, sin despliegue):** andamiaje creado (`backend/src/handlers/` *stubs* 501,
  `domain/` vacío a propósito, `frontend/` Vite+React+TS con shell y aviso forense, tipos del
  contrato, `.env.example`, `.gitignore`). Verificado: `compileall` OK y tests unitarios locales
  en verde. Posteriormente (autorizado): `npm install` ejecutado, rediseño visual del frontend
  aplicado (sidebar/clínica SaaS, DEMO) y `typecheck` + `build` + arranque `dev` verificados en
  local (servidor detenido tras la comprobación). Sin lógica T-03/T-04.

### T-02 ★ — Infraestructura SAM base (4 h)
- **Objetivo:** `infrastructure/template.yaml`: bucket privado (SSE-S3, bloqueo público, evento
  `ObjectCreated`), tabla DynamoDB única + GSI1, HTTP API con CORS por parámetro, las 5 funciones
  Lambda con roles mínimos y variables de entorno (§10 de `design.md`), *health* temporal si
  ayuda al *smoke test*. Desplegar solo tras T-00.
- **Dependencias:** T-00 (dinero/región) y T-01 (código mínimo). **Bloquea a:** T-04…T-07.
- **Finalización:** alerta de presupuesto activa **antes** de desplegar; `sam deploy` correcto en
  `us-east-2`; Block Public Access total y acceso anónimo al bucket denegado (probado);
  ningún perfil cross-region en la plantilla ni en las variables (`MODEL_ID` monorregión o
  `ANALYSIS_MODE=mock` por defecto hasta autorización expresa, RF-25); roles sin `*` genéricos
  revisados a ojo; coste en reposo ≈ 0 verificado en la consola.
- **Resultado (preparación, sin desplegar):** `infrastructure/template.yaml` creado con bucket
  privado (Block Public Access total, SSE-S3), tabla única `PAY_PER_REQUEST`+GSI1, HTTP API con
  las 12 rutas del diseño, 5 Lambdas con IAM mínimo privilegio, worker con evento S3 `cases/` y
  `MODEL_ID=amazon.nova-lite-v1:0` monorregión (`ANALYSIS_MODE` por defecto `mock`). Verificado en
  local por tests YAML/estructurales. Posteriormente (autorizado): SAM CLI 1.175.0 instalado en
  un *venv* temporal fuera del repo; `sam validate` (con `--lint`) y `sam build` **OK** tras
  corregir el formato de `Policies`/`CorsConfiguration` que detectó el propio validador (runtime
  `python3.13` y `requirements.txt` dentro de `backend/src/` para el *build*). **Sigue sin
  desplegar**: faltan autorización adicional de despliegue y la alerta de presupuesto.

### T-03 — Esquemas y capa de dominio (3 h)
- **Objetivo:** `backend/src/domain/schemas.py` (Pydantic estricto, §7.1 de `design.md`),
  `prompt.py` del análisis (con `PROMPT_VERSION`), y acceso a datos fino (consultas por patrones
  §5.1, sin `Scan`). Tests unitarios de esquemas: FDI inválido/duplicado, campo extra, *enums*.
- **Dependencias:** T-01. **Bloquea a:** T-04, T-06, T-07.
- **Finalización:** `pytest` verde para esquemas; ningún handler habla con DynamoDB con dicts crudos.
- **Resultado:** modelos Pydantic definitivos en `backend/src/domain/` (`schemas.py` con
  expediente/persona AM/evidencia AM-PM/metadatos de imagen/análisis/comparación solo-esquema,
  `prompt.py` con `PROMPT_VERSION=1`, `errors.py`, `repository.py` con puerto + adaptadores
  memoria/Dynamo sin `Scan`, `services.py`). `StrictBool` en características comparables tras un
  test que detectó coerción laxa. Sin motor de comparación (T-07) ni invocación alguna.

### T-04 — Casos: crear/listar/consultar (3 h)
- **Objetivo:** `create-case` (`POST/GET /cases`) completo con sobre de errores §8 y avisos de
  «sin datos personales reales» en el contrato (RF-01…RF-03).
- **Dependencias:** T-02, T-03. **Bloquea a:** T-05 (valida que el caso existe).
- **Finalización:** CA-01 verificado con `curl` y desde la UI mínima; `400` ante payload inválido.
- **Resultado:** `CaseService` (crear/listar/consultar/actualizar campos permitidos, asociar
  personas AM y registros AM/PM con validación de relaciones y estados, sin borrado en backend) y
  handlers `create_case`/`upload_record` con sobre de errores §8, probados con eventos simulados.
  Frontend interactivo DEMO (`localStorage`, capa `DemoRepository` sustituible por API) con
  navegación, búsqueda/filtros, formularios validados, detalle, confirmaciones y toasts; sin
  subida real, sin IA, sin comparación ni informes. Rutas nuevas de handler
  (`PATCH` caso, personas, registro directo) pendientes de reflejar en SAM (decisión documentada
  en `validation-log.md`); plantilla sin tocar y sin desplegar.

### T-05 ★ — Evidencias: presign, subida directa, confirmación con huella (4 h)
- **Objetivo:** `upload-record`: `presign` (crea registro `PENDING_UPLOAD`), `confirm` (`HEAD` +
  validación tipo/tamaño + `SHA-256`, RF-05…RF-09), listado/detalle y `download-url`. El evento
  S3 ya quedará cableado al worker en T-06; aquí basta dejar el registro en `UPLOADED`.
- **Dependencias:** T-02, T-03, T-04. **Bloquea a:** T-06, T-08.
- **Finalización:** CA-02 (subida navegador→S3 sin tocar el backend; >10 MB o tipo no admitido ⇒
  rechazo claro); URL caduca verificada; `sha256` presente tras confirmar.
- **Resultado (local, solo mocks):** puerto `EvidenceStorage` con `MockEvidenceStorage` (URLs
  firmadas simuladas con expiración y reloj inyectable) y `S3EvidenceStorage` real intercambiable;
  `EvidenceUploadService` con presign (crea registro `PENDING_UPLOAD` en la clave inmutable
  `cases/{caseId}/records/{recordId}/original/{fileName}`), confirmación idempotente (HEAD +
  validación extensión/MIME/tamaño + SHA-256 en *streaming*, duplicado por contenido → 409,
  URL expirada/objeto ausente → 422 reintentable, desajustes de integridad/tamaño/tipo →
  registro `FAILED`) y URL de descarga. Handler `upload_record` cableado (sin cambios en SAM:
  rutas y variables ya existían desde T-02). Frontend DEMO: selección de archivo real, validación,
  SHA-256 en cliente, progreso y registro `UPLOADED` solo con metadatos (nunca bytes persistidos).
  La especificación se alineó con la entidad Persona (RF-26/RF-27, §13; diseño §5.1/§8).

### T-06 ★ — Análisis Bedrock (o *mock*) + worker asíncrono (5–6 h)
- **Objetivo:** `analyze-record` (API `202` + worker): reclamo condicional en DynamoDB, descarga,
  llamada Converse con `maxTokens` acotado y parámetros fijados en T-00, extracción tolerante de
  JSON, validación Pydantic, persistencia de hallazgos y de respuesta cruda en S3, estados y
  clasificación de errores (§4 de `design.md`). Modo `mock` tras el mismo validador, marcado
  `simulated=true` (RF-15). *Reanalizar* (P1) reutiliza el *endpoint* `POST …/analyze`.
- **Dependencias:** T-00 (modelo/coste), T-03, T-05. **Bloquea a:** T-07.
- **Finalización:** CA-03, CA-04 y CA-10: imagen sintética buena ⇒ análisis `COMPLETED` y
  registro `ANALYZED` con hallazgos persistidos (con evidencia, `modelId`, `promptVersion` y
  fecha); respuesta inválida (test con *mock* corrupto) ⇒ análisis `FAILED` sin hallazgos;
  **doble invocación del worker con el mismo evento ⇒ una sola invocación al modelo** (idempotencia
  RF-24, verificable contando intentos en `mock`); logs sin contenido. Incluye test manual de
  latencia real frente al límite de la HTTP API que justifica D-ASYNC.
- **Resultado (local, sin invocar Bedrock):** selección explícita de almacenamiento
  (`STORAGE_BACKEND=mock` por defecto; `s3` solo opt-in con `BUCKET_NAME`; desconocido/`s3` sin
  bucket → error claro, sin fallback) y de proveedor (`ANALYSIS_MODE`, defecto `mock` SIMULADO).
  Worker idempotente completo: clave `SHA-256(s3Key|eTag)`, `analysisId` determinista, reclamo
  condicional `PENDING→PROCESSING`, duplicados sin reinvocar, respuesta cruda persistida,
  validación Pydantic estricta, trazabilidad íntegra y recuperación solo por reanálisis manual.
  `BedrockAnalysisProvider` (Converse, `maxTokens` explícito) preparado pero **no invocado** en
  esta fase; latencia real ya medida en T-00 (10,58 s) como justificación de D-ASYNC.

### T-07 ★ — Motor determinista de comparación (3 h)
- **Objetivo:** `comparison.py` con la matriz §7.2 de `design.md` (`engineVersion="1"`), el
  *endpoint* `compare-records`, persistencia y textos de resumen por plantilla. Sin IA en la decisión.
- **Dependencias:** T-03, T-06 (contrato de hallazgos). **Bloquea a:** T-09.
- **Finalización:** tests unitarios de toda la matriz `PRESENT/ABSENT/UNKNOWN` × características;
  CA-05 (conteos coherentes, cero veredictos/porcentajes de identidad en la respuesta).
- **Resultado (local, determinista):** motor puro `domain/comparison.py` (`ENGINE_VERSION=1`,
  sin LLM ni pesos) con clasificación por característica
  (`CONCORDANT`/`DISCORDANT`/`INDETERMINATE`/`NOT_COMPARABLE` + justificación) y agregación por
  pieza a los estados aprobados; `ComparisonService`/handler por pares AM/PM del mismo expediente
  con análisis `COMPLETED` (idempotente por `comparisonId` determinista); frontend DEMO funcional
  (selección de expediente/AM/PM, ejecución local espejo, detalle por característica, historial).
  Sin búsqueda de candidatos, sin informes (T-09) y sin despliegue.
- **Ampliación catálogo FDI (aprobada):** catálogo anatómico centralizado backend+frontend
  (32 permanentes + 20 temporales, fuente FDI/ISO 3950) integrado como `anatomicalName` en cada
  pieza comparada y como etiqueta `FDI — nombre` en la UI; reglas y resultados T-07 sin cambios.
  El PDF lo reutilizará en T-09 (aún no implementado).

### T-08 — Frontend de operación: casos, evidencias, análisis (6 h)
- **Objetivo:** `App.tsx` + `services/api.ts` + vistas de casos y de evidencias: crear caso,
  subir AM/PM (presign→PUT→confirm), *polling* de estado con *timeout* y reintento, visor de
  hallazgos por pieza con su confianza/limitaciones y etiqueta «simulado» cuando aplique.
  Componentes de estado (`Loading/Error/Empty`) reutilizables.
- **Dependencias:** T-01, T-04, T-05, T-06 (contratos). **Bloquea a:** T-09.
- **Finalización:** flujo completo en navegador contra el despliegue real; errores de API visibles
  y accionables; aviso forense permanente visible.
- **Resultado (local DEMO):** revisión pericial completa sobre la app existente —filtros y
  búsqueda por pieza FDI/nombre anatómico, navegación anterior/siguiente entre piezas, detalle
  AM vs. PM por característica con justificaciones, **anotaciones del revisor separadas** del
  resultado automático (persistidas en el repositorio DEMO, con confirmación al eliminar),
  historial de comparaciones consultable, detalle de registros en Casos y ficha del registro
  seleccionado en Registros. Sin backend desplegado: el flujo contra API real queda para tras el
  despliegue autorizado, reutilizando la misma capa de servicios.

### T-09 ★ — Frontend de comparación e informe (4 h)
- **Objetivo:** selector AM/PM válido, tabla por pieza (`ComparisonTable` con texto además de
  color), conteos y `ReportView` imprimible (RF-21/RF-22) con huellas, limitaciones, modelo/
  *prompt* y advertencia de revisión.
- **Dependencias:** T-07, T-08. **Bloquea a:** T-10.
- **Finalización:** CA-06: informe impreso a PDF desde el navegador contiene los 6 elementos
  exigidos; ningún `%` de identidad en pantalla.
- **Resultado (local):** informe **PDF real descargable** generado en el navegador sin
  dependencias nuevas (`services/reportPdf.ts`): portada institucional con banda DEMO/SIMULADO,
  expediente y registros con huellas, metodología y versión del motor, resultados/conteos, tabla
  FDI + nombre anatómico, justificaciones por característica, limitaciones, trazabilidad completa
  y advertencia de no-identificación; historial con fecha de descarga por comparación. Verificado
  por test de contenido (`%PDF`, textos institucionales, `%EOF`) y por la suite UI completa.
  Corrección posterior: reescrito el ensamblado `xref`/`Kids`/`Contents` multipágina (bug que
  dejaba solo la primera página y bloqueaba Acrobat); validado con parseo estructural y `pypdf`
  sobre muestras de 2/5/9 páginas (ver `validation-log.md`).

### T-09.1 — Odontograma interactivo AM/PM (ampliación de T-09, local)
- **Objetivo:** dos odontogramas SVG paralelos (AM y PM) en Comparación y en el PDF, con las 32
  piezas permanentes en posición anatómica (catálogo FDI). **Concepto corregido:** cada esquema
  representa solo los hallazgos registrados de su propia fuente (marcas para restauración,
  corona, endodoncia, ausencia documentada, desconocido y sin información); el resultado
  determinista T-07 se muestra aparte en la tabla y en el indicador de la pieza seleccionada.
- **Resultado:** `components/OdontogramChart.tsx` (SVG accesible por teclado, `<title>` por pieza
  con el resumen de hallazgos de la fuente, piezas filtradas atenuadas) integrado en
  `ComparisonView` junto a filtros/búsqueda, detalle AM/PM lado a lado con justificación del
  resultado y anotaciones; el PDF incluye ambos esquemas por fuente con leyenda de hallazgos tras
  los conteos (resumen T-07 separado), respetando la paginación corregida. Sin cambios en el motor
  T-07 ni en clasificaciones. Validado: frontend 32/32 + typecheck/build; muestras PDF
  regeneradas y verificadas con `validation/check_pdfs.py` + `pypdf` (Acrobat no disponible).
- **Correcciones pre-cierre:** escenario DEMO rehecho con coherencia cronológica AM→PM (16 y 18
  invertidas a cambios plausibles; mismas categorías T-07, motor intacto) y limpieza de informes
  PDF obsoletos del historial DEMO mediante `PDF_GENERATOR_VERSION` (las descargas ya hechas en el
  equipo no se borran; solo el historial interno). Ver `validation-log.md`.

### T-10 ★ — Dataset de demo y prueba E2E completa (3 h) — DIAGNÓSTICO PREVIO HECHO, ESPERA APROBACIÓN
- **Diagnóstico (solo lectura):** cuenta limpia sin recursos ni presupuesto; posible bloqueo por
  SCP de organización a las creaciones (simulación `explicitDeny`) con el perfil `dental-id-ia`.
  Diagnóstico profundo hecho: las SCP no son consultables desde la cuenta miembro, IAM/logs están
  permitidos por la organización y las lecturas reales funcionan; las creaciones quedan en
  incertidumbre simulador-vs-realidad (ver matriz en `validation-log.md`). Plan de despliegue y
  decisión de cuenta (ajuste SCP / credenciales de administración / intento controlado) pendientes
  de aprobación.
- **Intento controlado ejecutado (sin repetir):** bucket de artefactos SAM creado y artefactos
  subidos OK (S3 no bloqueado en la práctica), pero el changeset falló por dependencia circular
  de la plantilla (bucket↔rol/función worker). Sin recursos del proyecto creados; stack en
  `REVIEW_IN_PROGRESS` con changeset fallido. Plantilla corregida en local (ARN construido sin
  `!Ref`) y revalidada; un segundo intento requerirá nueva autorización (ver `validation-log.md`).
- **Objetivo:** obtener/preparar 1 par AM/PM **sintético** (misma arcada/panorámica, con
  diferencias conocidas: p. ej. una ausencia y una restauración distintas) con licencia/uso
  verificados y guardado fuera del repo de código si la licencia lo exige; guion de verificación
  CA-01…CA-09 ejecutado a mano; cronometrar el análisis real.
- **Dependencias:** T-09. **Bloquea a:** T-11.
- **Finalización:** demo guionizada de <10 min sin tocar la consola de AWS a mitad; incidencias
  anotadas y corregidas o aceptadas como limitación declarada.

- **Resultado (ejecutado):** segundo intento autorizado completado — changeset inspeccionado
  (solo recursos previstos) y ejecutado hasta `CREATE_COMPLETE`, con dos correcciones de
  integración destapadas por el E2E real (empaquetado con dependencias vía plantilla compilada,
  *routing* con prefijo de *stage* en payload v1 y endpoint S3 regional firmado) y E2E sintético
  verde contra AWS (caso→persona→subidas→worker *mock*→comparación→CORS). Stack en
  `UPDATE_COMPLETE`; coste del mes 0 USD. Pendiente: alerta de presupuestos (no creada), cableado
  del frontend a la API real y T-11. Ver `validation-log.md`.

### T-11 — Endurecimiento y cierre (3 h)
- **Objetivo:** CORS al origen final, retención de logs, revisión de roles/SAM, README (arranque,
  variables, **destrucción ordenada** de recursos: `sam delete` + vaciado S3), guion de demo,
  limitaciones declaradas (sin auth, solo JPEG/PNG, FDI permanente, informe de navegador).
  Limpieza de *resources* temporales de T-00.
- **Dependencias:** T-10. **Bloquea a:** entrega.
- **Finalización:** CA-07/CA-08 verificados; `grep` sin secretos; README permite a un tercero
  reproducir y **retirar** el sistema.

### P2 — Solo con tiempo y autorización (no planificar de inicio)
PDF en servidor · Autenticación Cognito · Borrado/edición con auditoría · API key · Más formatos
(PDF/DICOM) o dentición primaria · Comparación 1:N. Cada una exige reabrir la especificación.

## Presupuesto de tiempo

| Bloque | Horas |
|---|---|
| T-00 Validación AWS/Bedrock + presupuesto | 2–4 |
| T-01 Andamiaje | 2 |
| T-02 SAM base | 4 |
| T-03 Esquemas/dominio | 3 |
| T-04 Casos | 3 |
| T-05 Evidencias | 4 |
| T-06 Análisis (Bedrock+mock) | 5–6 |
| T-07 Motor de comparación | 3 |
| T-08 Frontend operación | 6 |
| T-09 Comparación + informe | 4 |
| T-10 Dataset + E2E | 3 |
| T-11 Endurecimiento/cierre | 3 |
| **Subtotal** | **42–46 h** |
| Colchón de contingencia (~25 %: errores AWS, *prompt* iterado, CORS/IAM) | 10–14 h |
| **Total** | **52–60 h** (dentro de 48–72 h dejando margen) |

Si a la hora 36 no hay demo E2E (en `mock` si hace falta), se congela alcance: informe mínimo y
cierre directo a T-10/T-11. Si Bedrock funciona tarde, se cambia `ANALYSIS_MODE` y se repite T-10
sin tocar código de dominio.
