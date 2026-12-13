# Dental ID AI — Riesgos, restricciones y alternativas

| Campo | Valor |
|---|---|
| Estado | **Aprobado con condiciones** (documento vivo: se actualiza al cerrar T-00) |
| Base | `requirements.md`, `design.md` (V-1…V-5), `tasks.md` |

Probabilidad/impacto: **A**lta, **M**edia, **B**aja, evaluados para un *hackathon* de una persona
en 48–72 h con imágenes exclusivamente sintéticas. «Disparador» = señal observable que activa la
contingencia.

## 1. Registro de riesgos

| ID | Riesgo | P | I | Mitigación (prevención) | Contingencia (si ocurre) | Disparador |
|---|---|---|---|---|---|---|
| R-01 | **Bedrock/Nova Lite no invocable en `us-east-2`** (sin modelo, sin permisos, o solo vía perfil de inferencia) | M | A | T-00 bloqueante con evidencia real antes de construir sobre el modelo; `MODEL_ID` por entorno | Otro multimodal disponible en la región con aprobación del usuario; si no, demo completa en `ANALYSIS_MODE=mock` etiquetado (RF-15) | `list-foundation-models` sin candidato o `AccessDeniedException` en la prueba |
| R-02 | **Perfil de inferencia `us.` procesa fuera de `us-east-2`** y viola la regla de región de `AGENTS.md` sin autorización | M | M | Registrar destinos del perfil en T-00 (V-2 de `design.md`); condición de aprobación 8: prohibido habilitarlo sin autorización expresa | **Detener T-00 y presentar la alternativa**; `modelId` monorregión si existe; si no, `mock`; nunca mover recursos de la app fuera de `us-east-2` | El único candidato viable exige perfil |
| R-03 | **Costo de Bedrock no previsto** (factura por token; el nuevo Free Tier con créditos no garantiza Bedrock gratuito ni cuotas concretas para estos servicios) | M | A | Alerta AWS Budgets **antes** del despliegue (T-00); `maxTokens` acotado; imágenes ≤10 MB; worker con tope de intentos; medir costo por análisis en T-00 | Bajar `maxTokens`, reducir nº de imágenes/resolución de la demo, o `mock`; parar invocaciones (el resto del sistema cuesta ~0 en reposo con `PAY_PER_REQUEST`/on-demand) | Consumo visible en la consola/Budgets cerca del umbral |
| R-04 | **El modelo «inventa» piezas o confunde la numeración FDI** (alucinación típica en odontogramas densos), minando la credibilidad forense de la demo | A | A | *Prompt* que obliga a omitir lo no visible y a usar `null`; Pydantic estricto que descarta duplicados/fuera de rango; confianza cualitativa por pieza; texto UI: «observación sujeta a revisión» | Elegir imágenes de demo donde el modelo rinda bien (validado en T-00, no el día de la entrega); mostrar limitaciones/calidad en pantalla; si el rendimiento es pobre, declararlo y apoyarse en `mock` para el guion, sin maquillar el resultado real | En T-00/T-10 los FDI no cuadran con la imagen a ojo del operador |
| R-05 | **Formato/tamaño de imagen incompatible** con el modelo (JPEG/PNG grandes, panorámicas muy densas) o latencia > límite síncrono | M | M | Worker asíncrono (D-ASYNC) elimina el límite de la HTTP API; validación de tipo/tamaño en confirmación; prueba V-3 con las imágenes *reales* de la demo | Reescalar/recortar las imágenes de demo en origen (la evidencia guardada en S3 sigue siendo la cargada; el reescalado es para análisis y debe declararse) o aceptar JPEG/PNG menores | `ValidationException` de contenido o tiempos inaceptables en T-00 |
| R-06 | **Imágenes sintéticas de demo escasas o con licencia dudosa** | M | M | Buscar dataset en T-01/T-10 temprano; guardar solo metadatos/licencia en el repo si el binario no puede redistribuirse | Generar un odontograma sintético propio (dibujo programático simple) como evidencia de prueba: suficiente para validar el pipeline, declarado como tal | Sin par AM/PM creíble a la hora ~30 |
| R-07 | **IAM/presign/CORS atascan el flujo de subida** (permisos de firma, *preflight*, origen equivocado) — clásico devorador de horas | A | M | Roles mínimos pero completos desde el diseño (§10); probar presign+PUT+confirm como primera vertical (T-05) contra despliegue real, no solo en local | Simplificar CORS a un único origen explícito (el de Vite/`sam` preview); revisar con logs de API Gateway; **nunca** abrir el bucket ni usar claves en el frontend como «atajo» | PUT 403 reproducido en T-05 |
| R-08 | **SAM en Windows**: rutas, *build* de dependencias Python, `sam local` lento/inestable | M | M | Diseñar para desplegar con `sam build/deploy` sin depender de `sam local` para AWS (S3/Bedrock no se emulan bien); tests locales solo de dominio (motor/esquemas) con `pytest` | Si `sam local` falla, la verificación E2E se hace contra el despliegue (T-10 ya lo prevé); documentar en README | `sam build` falla por rutas o binarios |
| R-09 | **Latencia/throttling de Bedrock** (`ThrottlingException`) por cuota del modelo o por `maxTokens` desbocado | B | M | `maxTokens` explícito y acotado (regla de la skill de Bedrock); *backoff* adaptativo con clasificación de errores; volumen de demo = decenas de análisis | Espaciar análisis en la demo; reintento manual vía `POST …/analyze`; `mock` como red | Throttling en T-06/T-10 |
| R-10 | **Alcance desbordado**: Cognito, PDF de servidor, 3D, edición/borrado… devoran el camino crítico | A | A | Alcance cerrado en `requirements.md` §9 y P2 bloqueado en `tasks.md`; regla de congelación a la hora 36 | Recortar a informe mínimo + `mock` y cerrar con T-10/T-11; todo P2 queda como «evolución propuesta» | Cualquier P2 iniciado antes de CA-01…CA-06 |
| R-11 | **Datos reales por accidente** (subir una radiografía real «de prueba» con identificadores) | B | A | RNF-07 + advertencia en UI al crear el caso; sin campos de nombre/documento en el esquema; aviso en README | Borrar el objeto/registro afectado y anotar el incidente; no hacer *screenshots* con datos | Cualquier imagen no sintética detectada en S3 |
| R-12 | **API sin autenticación expuesta** si el despliegue queda público tras la demo | M | M | Solo datos sintéticos; CORS cerrado; URLs caducables; tarea T-11 incluye destrucción/protección | `sam delete` + vaciado del bucket al terminar; o API key temporal si el usuario decide mantenerla viva | Al cierre del *hackathon* o si la URL se comparte fuera del entorno controlado |
| R-13 | **Eventos S3 duplicados** (`at-least-once`) invocan Bedrock dos veces: coste doble y análisis redundantes/confusos | M | M | Idempotencia por diseño (RF-24): `idempotencyKey` = hash(s3Key+eTag), `analysisId` determinista para el intento automático, reclamo condicional `PENDING`→`PROCESSING` y absorción de duplicados en estados terminales | Si aun así hubiera duplicado: el segundo intento termina sin efecto y queda constancia por `idempotencyKey`; ningún hallazgo se sobrescribe (cada intento nuevo del usuario es un ítem distinto) | Dos entregas del mismo evento en logs/`analysisId` repetidos en T-06 |
| R-14 | **Persona AM modelada como identidad real** (nombre/documento en `displayReference` o en logs): fuga de datos personales y falsa sensación de identificación | B | A | Referencia opaca validada por patrón (RF-26), sin campos de nombre/documento en ningún esquema, datos solo sintéticos (RNF-07), logs sin referencias de persona más allá del ID interno | Retirar el dato del repositorio DEMO/backend afectado y registrar el incidente; nunca usar la referencia como identidad concluyente | Cualquier texto con formato de nombre/documento en campos de persona |

## 2. Restricciones externas y dependencias

- **Cuenta y región:** todo en `us-east-2`; credenciales válidas con permisos para crear los
  recursos y para invocar Bedrock (a confirmar en T-00; la región del MCP, si se usa, es
  irrelevante para los recursos y no debe confundirse con esta).
- **Nuevo Free Tier / créditos promocionales:** se asume que **no** cubren necesariamente Bedrock
  ni cada servicio usado; los saldos, cuotas y precios vigentes se verifican en la cuenta
  (consola de facturación + documentación de precios) en T-00. Esta especificación no presupone
  cuota ni precio alguno.
- **Cuotas Bedrock por modelo:** pueden exigir perfil de inferencia y límites de *throughput*
  por minuto; se gestionan con `maxTokens` acotado y *backoff*, no con *provisioned throughput*
  (fuera de presupuesto/alcance).
- **Dependencias de código:** React/Vite/TypeScript/`lucide-react`; Python 3 + `boto3` (incluido
  en el *runtime* de Lambda) + `pydantic`. Nada más: cada dependencia nueva necesita justificación
  frente al reloj.
- **SAM/CLI:** AWS CLI v2 reciente y SAM CLI en la máquina del operador (verificar en T-00/T-02;
  instalarlos es tarea del operador, no de esta fase de especificación).

## 3. Capacidades: confirmadas vs. por validar

**Confirmadas (diseño apoyado en servicios/API documentados):** Converse API en `bedrock-runtime`
como vía de invocación multimodal con `maxTokens` explícito; existencia de `list-foundation-models`
y `list-inference-profiles` para descubrir disponibilidad real; URLs prefirmadas S3; DynamoDB
single-table con GSI; HTTP API como puerta REST; eventos S3→Lambda. Nada de esto se ha ejecutado
todavía en esta cuenta: «confirmado» significa *mecanismo válido y documentado*, no *probado aquí*.

**Resultado T-00 en lectura (2026-12-13, `validation-log.md`):** V-1 confirmado en catálogo
(Nova Lite on-demand en `us-east-2`, `ACTIVE`); V-2 resuelto —la ruta on-demand monorregión no
necesita perfil cross-region ni la autorización de la condición 8—; V-4 precios y cuota diaria
reales obtenidos vía Pricing API/Service Quotas. **Siguen pendientes** tras una invocación
autorizada: V-3 latencia/calidad/formatos con la imagen de demo, V-5 parámetros/permiso efectivo,
y verificar/crear la alerta de presupuesto antes del despliegue. En consecuencia, R-01 baja a
probabilidad baja para la ruta propuesta y R-02 queda en contingencia solo si se cambiara de modelo.

## 4. Alternativas si una funcionalidad no es viable

| Si esto falla… | Alternativa (ya diseñada) | Coste en la demo |
|---|---|---|
| Bedrock no disponible, sin permisos o coste no autorizado | `ANALYSIS_MODE=mock` (RF-15): pipeline completo S3→análisis→comparación→informe con hallazgos precargados, etiquetado «simulado» en UI e informe | Pierde «IA real» en el guion; gana el 100 % del flujo. **Nunca** se disfraza de real. |
| Nova Lite inadecuado (calidad/latencia) | Cambiar `MODEL_ID` a otro multimodal disponible en `us-east-2` (decisión T-00 con aprobación) | Revalidar *prompt*/formatos (horas, no días) |
| El modelo rinde mal incluso con el mejor candidato | Declararlo como limitación en la demo con ejemplos reales; el valor del MVP pasa a ser trazabilidad + comparación determinista (que sí son demostrables) | Honestidad pericial > teatro de IA |
| PDF de servidor inviable | Informe imprimible del navegador (D-REPORT, ya es el plan) | Cero: es el diseño base |
| Subida directa a S3 bloqueada por CORS/permisos en el último momento | *Fallback* de emergencia: el backend recibe la imagen solo para reenviarla a S3 (rompe RNF-01/RF-05 en espíritu) | Solo como último recurso y documentado; preferir `mock` de análisis antes que este atajo |
| Tiempo agotado | Congelar alcance (regla de la hora 36 en `tasks.md`): demo con `mock` + informe mínimo | Entrega completa pero menos brillante |

## 5. Recomendación de MVP más viable para 72 h

1. **Ejecutar T-00 en las primeras horas.** Es la única tarea que puede invalidar el plan entero
   (modelo, región, coste) y la más barata de hacer ahora.
2. **Construir la vertical completa con `mock` primero** (casos→S3→análisis simulado→motor→
   informe) y **enchufar Bedrock después** cambiando una variable: si la IA falla el último día,
   la demo sobrevive; si funciona, brilla.
3. **Aceptar las tres limitaciones declaradas** —sin autenticación, informe del navegador, solo
   FDI permanente JPEG/PNG—: ninguna compromete el objetivo (OE-1…OE-6) y todas compran horas
   para el camino crítico.
4. Preparar el **par de imágenes sintéticas con diferencias conocidas** desde T-01: la calidad de
   la demo la determinan más las imágenes que el código.
