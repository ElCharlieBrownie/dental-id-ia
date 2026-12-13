# Arquitectura de Dental ID AI (resumen público)

Documento de arquitectura para el repositorio público. La especificación completa y vigente
está en [`spec/design.md`](spec/design.md); este resumen no incluye secretos ni datos de cuenta.

## Vista del sistema

```text
┌─ Frontend (React/Vite/TS) ──────────────────────────────┐
│ DEMO (defecto): DemoRepository sobre localStorage        │
│ API (objetivo): services/api.ts → REST JSON              │
└──────────────────────┬───────────────────────────────────┘
                       │ HTTPS
┌──────────────────────▼───────────────────────────────────┐
│ API Gateway (HTTP API, CORS de un único origen)          │
│  POST/GET /cases · PATCH /cases/{id}                     │
│  POST/GET /cases/{id}/persons[/{personId}]               │
│  POST /cases/{id}/records/presign | /confirm | GET …     │
│  POST /cases/{id}/records/{id}/analyze  (202 asíncrono)   │
│  POST/GET /cases/{id}/comparisons[/{comparisonId}]       │
└──┬───────────────┬───────────────┬──────────────────────┘
   │ create-case   │ upload-record │ analyze-record (API + worker)
   │               │               │       ▲ S3 ObjectCreated (idempotente)
   │               │          compare-records (motor determinista)
┌──▼───────────────▼───────────────▼──────────────────────┐
│ S3 privado (originales inmutables + respuestas crudas)   │
│ DynamoDB 1 tabla (casos, personas, registros, análisis, │
│                  comparaciones) — PAY_PER_REQUEST + GSI1 │
│ Bedrock Nova Lite: PREPARADO, NO ACTIVADO (mock)         │
└─────────────────────────────────────────────────────────┘
```

## Principios

- **La IA observa y describe; Python decide la comparación; el especialista concluye.**
  Ningún componente emite identificación concluyente ni probabilidades de identidad.
- El worker de análisis es **asíncrono e idempotente**: clave `SHA-256(s3Key|eTag)`,
  `analysisId` determinista, reclamo condicional `PENDING → PROCESSING → COMPLETED|FAILED`.
  Duplicados de eventos S3 no reinvocan al proveedor; la recuperación es manual (nuevo intento).
- Selección de almacenamiento y de proveedor **explícitas y sin fallback silencioso**:
  `STORAGE_BACKEND=mock|s3` (defecto `mock`; `s3` exige opt-in + bucket) y
  `ANALYSIS_MODE=mock|bedrock` (defecto `mock` SIMULADO).

## Dominio

- **Expediente** (`CaseFile`): unidad de investigación, sin datos personales reales.
- **Persona AM** (`Person`): identidad ante-mortem por referencia opaca (`displayReference`),
  nunca nombre/documento. Varias evidencias AM pueden asociarse a una persona.
- **Evidencia** (`DentalRecord`): AM ⇒ `personId` obligatorio del mismo expediente;
  PM ⇒ candidato no identificado sin persona. Varios candidatos PM por expediente son válidos.
- **Catálogo FDI** (`domain/fdi_catalog.py` + espejo frontend): notación FDI (ISO 3950),
  32 permanentes + 20 temporales; el código es el identificador y el nombre anatómico acompaña
  siempre (`16 — Primer molar superior derecho`). El motor compara solo dentición permanente.
- **Comparación determinista**: por característica (`CONCORDANT/DISCORDANT/INDETERMINATE/
  NOT_COMPARABLE` con justificación) y agregación por pieza a
  `CONCORDANT/DISCREPANT/INDETERMINATE/NOT_ASSESSABLE`. Pieza omitida = información faltante,
  nunca ausencia dental. Sin pesos, porcentajes ni veredictos.

## Flujo de evidencia

1. El navegador pide una URL prefirmada; la imagen sube **directamente a S3** (los bytes no
   pasan por la API).
2. Al confirmar, el backend valida existencia/tamaño/MIME (HEAD) y fija el **SHA-256** en
   streaming. Original inmutable; duplicado por contenido en el expediente → conflicto.
3. El evento `ObjectCreated` dispara el worker, que descarga la imagen, invoca al proveedor
   configurado (mock SIMULADO por defecto), valida la salida con Pydantic estricto, guarda la
   respuesta cruda y persiste hallazgos con trazabilidad (evidencia, modelo, prompt, fechas).
4. La comparación se ejecuta por el par AM/PM elegido explícitamente por el especialista.

## Seguridad

S3 privado con Block Public Access total y cifrado SSE-S3; URLs prefirmadas ≤ 15 min;
roles IAM por función de mínimo privilegio; ninguna credencial en el frontend ni en el repo;
logs sin imágenes ni datos personales. Región única `us-east-2`; sin perfiles cross-region de
Bedrock. Sin autenticación de usuarios en el MVP (solo datos sintéticos).

## Variables de entorno (backend, por función)

`TABLE_NAME`, `BUCKET_NAME`, `STORAGE_BACKEND`, `WORKER_FUNCTION_NAME`, `MODEL_ID`,
`ANALYSIS_MODE`, `BEDROCK_MAX_TOKENS`, `MAX_UPLOAD_BYTES`, `PRESIGN_TTL_SECONDS`.
En el frontend: `VITE_API_BASE_URL`.
