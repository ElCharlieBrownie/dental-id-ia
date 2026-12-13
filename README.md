# Dental ID AI

Plataforma de **apoyo pericial** para la identificación forense odontológica. Permite registrar
expedientes, cargar evidencias dentales ante mortem (AM) y post mortem (PM), extraer
características observables por pieza FDI y comparar ambos registros con un motor determinista.
El resultado es una revisión asistida pieza por pieza para un especialista — **nunca una
identificación humana concluyente automática**.

> ⚠️ **Advertencia de uso forense:** todos los hallazgos generados con ayuda de IA son
> observaciones sugeridas que requieren revisión por un especialista forense. Una discrepancia
> no excluye identidad y una concordancia no la prueba. Este software es una herramienta de
> apoyo a la revisión, no un sistema de identificación autónomo.

## Estado actual

- **Frontend DEMO (por defecto):** aplicación React completamente funcional contra un
  repositorio local en `localStorage` (datos sintéticos), incluida comparación determinista,
  odontogramas por fuente, anotaciones del revisor e informe PDF descargable.
- **Backend AWS desplegado y verificado** en `us-east-2` (stack SAM `dental-id-ia`):
  S3 privado, DynamoDB, Lambda y API Gateway HTTP, con análisis en **modo mock (SIMULADO)**.
  El cableado del frontend a esta API es el siguiente paso; el backend ya fue ejercitado de
  extremo a extremo con un script E2E sintético (`validation/e2e_deploy_check.py`).
- **Bedrock: preparado, no activado.** El proveedor real (Converse API, `amazon.nova-lite-v1:0`)
  está implementado y compilado, pero la configuración desplegada usa el proveedor *mock*
  (`AnalysisMode=mock`): no se realizan invocaciones a Bedrock en el despliegue actual.
  Una única prueba mínima autorizada en la fase T-00 midió latencia/coste y quedó registrada
  en `docs/spec/validation-log.md`.

## Arquitectura

```text
Frontend (React + Vite + TypeScript)
  │  Modo DEMO (defecto): repositorio localStorage
  │  Modo API (objetivo): REST JSON → API Gateway HTTP
  ▼
API Gateway HTTP ──► Lambda handlers (Python)
                       ├─ create-case      expedientes y personas AM
                       ├─ upload-record    URLs prefirmadas S3 + confirmación SHA-256
                       ├─ analyze-record   API (202) + worker asíncrono idempotente (S3 event)
                       └─ compare-records  motor determinista AM/PM (sin IA)
  ▼
S3 (originales inmutables, privado) · DynamoDB (1 tabla) · Bedrock (solo si AnalysisMode=bedrock)
```

Flujo de evidencia: el navegador solicita una URL prefirmada, sube la imagen **directamente a
S3** (los bytes nunca pasan por la API), confirma la carga (el backend valida tamaño/MIME desde
S3 y fija el SHA-256), y el worker procesa el evento `ObjectCreated` de forma idempotente
(clave `SHA-256(s3Key|eTag)`, reclamo condicional `PENDING → PROCESSING → COMPLETED|FAILED`).
La comparación es un motor de reglas en Python: clasifica cada característica y cada pieza
(`CONCORDANT`/`DISCREPANT`/`INDETERMINATE`/`NOT_ASSESSABLE`) con justificación registrada,
sin pesos, sin porcentajes y sin veredictos de identidad. Detalle completo en
[`docs/architecture.md`](docs/architecture.md) y `docs/spec/design.md`.

## Tecnologías

| Capa | Stack |
|---|---|
| Frontend | React 19, Vite 6, TypeScript, Lucide React (CSS propio, sin frameworks de UI) |
| Backend | Python 3.13, AWS Lambda, API Gateway HTTP API, Boto3, Pydantic 2 |
| Datos | Amazon S3 (privado, Block Public Access, SSE-S3), DynamoDB `PAY_PER_REQUEST` (tabla única + GSI1) |
| IA | Amazon Bedrock Converse (`amazon.nova-lite-v1:0`) — **preparado, desactivado** (`mock` por defecto) |
| Infraestructura | AWS SAM (`infrastructure/template.yaml`), región única `us-east-2` |

## Instalación local

Requisitos: Node 18+, Python 3.11+.

```bash
# Frontend (modo DEMO, sin AWS)
cd frontend
cp .env.example .env
npm install
npm run dev            # http://127.0.0.1:5173

# Backend: sin servicios que arrancar; la lógica se prueba con tests unitarios
python -m unittest discover -s backend/tests -v
```

Variables de entorno (ver `.env.example` en cada carpeta): el frontend solo necesita
`VITE_API_BASE_URL` (URL pública de la API desplegada) cuando se cablee al backend real; el
backend se configura por variables de entorno de Lambda (tabla, bucket, `STORAGE_BACKEND`,
`ANALYSIS_MODE`, `MODEL_ID`, TTL de URLs). Nunca hay credenciales en el frontend ni en el repo.

### Modo DEMO (`localStorage`, por defecto)

Toda la aplicación funciona sin AWS: expedientes, personas, registros (solo metadatos; los
bytes de imagen no se persisten), análisis semilla SIMULADOS, comparación determinista
espejo en TypeScript, anotaciones del revisor, odontogramas AM/PM por fuente e informe PDF
generado en el navegador. Los datos semilla son **sintéticos** y están etiquetados DEMO/SIMULADO.

### Modo AWS (backend desplegado)

El stack SAM está desplegado en `us-east-2` con `StorageBackend=s3` y `AnalysisMode=mock`.
La verificación extremo a extremo (caso → persona → subida → worker → comparación) se ejecutó
con `validation/e2e_deploy_check.py` contra la API real. Despliegue paso a paso en
[`docs/deployment.md`](docs/deployment.md). **No desplegar sin autorización expresa** y sin
alerta de presupuestos activa.

## Pruebas

```bash
# Backend (sin AWS; adaptadores mock)
python -m unittest discover -s backend/tests -v

# Frontend
cd frontend
npm run typecheck
npm test               # Vitest: navegación, formularios, repositorio DEMO, motor espejo, PDF
npm run build

# Infraestructura (local; no despliega)
sam validate --template-file infrastructure/template.yaml --lint
sam build --template infrastructure/template.yaml

# PDF generado: revisión estructural + lector independiente (opcional)
python validation/check_pdfs.py validation/pdf-samples
```

## Estructura

```text
frontend/          React + Vite + TypeScript (app DEMO; cliente API en services/)
backend/src/       Python: handlers/ (Lambda) y domain/ (esquemas, servicios, repositorios, motor)
backend/tests/     Tests unitarios de dominio, servicios, handlers y plantilla SAM
infrastructure/    template.yaml (SAM)
docs/spec/         Especificación SDD: requisitos, diseño, tareas, riesgos, registro de validación
docs/              architecture.md · deployment.md
validation/        Scripts y artefactos de las pruebas autorizadas (sintéticos, sin datos reales)
```

## Limitaciones conocidas

- **Sin autenticación de usuarios** en el MVP: no usar con datos reales; la API desplegada solo
  debe manipular datos sintéticos de demostración.
- Evidencias JPEG/PNG ≤ 10 MB; numeración FDI **permanente** en análisis/comparación (el catálogo
  cubre también la dentición temporal para consulta, sin proponerla en el motor).
- El PDF es un artefacto **DEMO/SIMULADO** generado en el navegador, sin validez pericial.
- La exactitud observacional del modelo sobre diagramas esquemáticos fue débil en la prueba
  mínima autorizada (T-00); la calidad sobre panorámicas reales debe medirse antes de cualquier
  uso más allá de la demostración (ver `docs/spec/validation-log.md`).
- Los informes PDF descargados en un equipo no los puede borrar la aplicación; solo se limpia el
  historial DEMO interno cuando cambia la versión del generador.
- Retención de logs de Lambda y alerta de presupuestos: pendientes de endurecimiento (T-11).

## Especificación

Desarrollo dirigido por especificaciones en `docs/spec/`:
`requirements.md` (RF/RNF y criterios de aceptación), `design.md` (arquitectura y contratos),
`tasks.md` (plan T-00…T-11), `risks.md` y `validation-log.md` (evidencia de cada fase).
