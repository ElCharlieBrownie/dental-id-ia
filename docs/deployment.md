# Despliegue AWS (SAM) — Dental ID AI

Guía para desplegar el backend en `us-east-2`. **No ejecutar sin autorización expresa del
propietario de la cuenta** y sin alerta de presupuestos activa. Este documento no contiene
secretos ni identificadores de cuenta.

## Requisitos previos

- AWS CLI v2 con un perfil con permisos de despliegue acotados al proyecto, región fija
  `us-east-2` (define `AWS_REGION=us-east-2`; `AWS_DEFAULT_REGION=us-east-2`).
- SAM CLI instalado.
- Alerta de **AWS Budgets** creada antes del primer despliegue (umbral y notificación a fijar
  por el propietario; en el despliegue de referencia aún no existía).

## Parámetros de la plantilla (`infrastructure/template.yaml`)

| Parámetro | Valor de referencia | Notas |
|---|---|---|
| `ProjectName` | `dental-id-ia` | Prefijo de nombres de recursos |
| `StorageBackend` | **`s3`** | Explícito; `BUCKET_NAME` por sí solo nunca activa S3 |
| `AnalysisMode` | **`mock`** | SIMULADO; `bedrock` solo con autorización expresa |
| `ModelId` | `amazon.nova-lite-v1:0` | Monorregión on-demand; prohibidos perfiles cross-region |
| `CorsOrigin` | `http://127.0.0.1:5173` | Origen del frontend en local |

## Despliegue

```bash
# 1) Validar y compilar (local)
sam validate --template-file infrastructure/template.yaml --lint
sam build --template infrastructure/template.yaml

# 2) Desplegar desde la plantilla COMPILADA (incluye dependencias)
sam deploy \
  --stack-name dental-id-ia \
  --region us-east-2 \
  --profile <tu-perfil> \
  --resolve-s3 \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
    StorageBackend=s3 \
    AnalysisMode=mock \
    ModelId=amazon.nova-lite-v1:0 \
    CorsOrigin=http://127.0.0.1:5173

# La API queda en https://<api-id>.execute-api.us-east-2.amazonaws.com/Prod
# (el <api-id> sale en los Outputs del stack: HttpApiId).
```

> ⚠️ Desplegar con `--template-file infrastructure/template.yaml` **sin** compilar empaqueta
> solo el código fuente **sin dependencias** (las Lambdas fallan al importar `pydantic`).
> Usar siempre el flujo `sam build` + `sam deploy` sobre la plantilla compilada.

Recursos creados: bucket S3 privado (Block Public Access total, SSE-S3), tabla DynamoDB
`PAY_PER_REQUEST` con GSI1, HTTP API, 5 Lambdas con roles IAM de mínimo privilegio y el bucket
de artefactos que gestiona SAM (`--resolve-s3` lo crea si no existe y reutiliza el mismo).

## Verificación posterior (solo lectura + E2E sintético)

```bash
aws cloudformation describe-stacks --stack-name dental-id-ia --region us-east-2
aws s3api get-public-access-block --bucket <bucket-de-evidencias>
python validation/e2e_deploy_check.py   # caso→persona→subida→worker mock→comparación
```

El E2E usa únicamente imágenes sintéticas generadas por el proyecto y el modo *mock*:
no invoca Bedrock ni maneja datos reales. Los logs de CloudWatch no deben contener imágenes
ni datos personales; la retención de logs se endurece en la fase T-11.

## Retirada (solo con autorización)

Vaciar primero el bucket de evidencias y los artefactos, y después eliminar el stack
(`sam delete`). Nunca eliminar buckets preexistentes ajenos al proyecto. Hasta esa autorización
expresa, el stack permanece desplegado con coste recurrente despreciable (todo es
*pago por uso*; en reposo no hay recursos aprovisionados).
