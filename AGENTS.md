# AGENTS.md — Dental ID AI

## 1. Descripción del proyecto

**Nombre:** Dental ID AI  
**Propósito:** Plataforma de apoyo a la identificación forense mediante comparación de registros odontológicos.  
**Tipo de proyecto:** Hackathon individual.  
**Tiempo de desarrollo:** 48-72 horas.  
**Idioma de documentación:** Español.  
**Idioma del código:** Inglés.

Dental ID AI es una plataforma que utiliza inteligencia artificial y servicios de AWS para apoyar a especialistas forenses en la comparación de registros odontológicos ante mortem (AM) y post mortem (PM).

La plataforma permite almacenar evidencias dentales, analizar imágenes mediante inteligencia artificial, extraer características observables y comparar registros para identificar concordancias, discrepancias y elementos que requieren revisión especializada.

**La plataforma es una herramienta de apoyo pericial. Nunca debe emitir una identificación humana concluyente de manera autónoma.**

## 2. Objetivos del producto

El MVP debe permitir:

1. Crear y administrar casos forenses.
2. Cargar imágenes odontológicas ante mortem y post mortem.
3. Almacenar las evidencias digitales originales.
4. Analizar imágenes mediante Amazon Bedrock.
5. Extraer observaciones odontológicas estructuradas.
6. Comparar registros AM y PM.
7. Mostrar concordancias, discrepancias y resultados indeterminados.
8. Generar informes comparativos para revisión de especialistas.

### Funcionalidades fuera del MVP

No implementar, salvo autorización expresa:

- Identificación biométrica autónoma de personas.
- Entrenamiento de modelos propios de aprendizaje automático.
- Procesamiento avanzado de tomografías 3D.
- Administración integral de expedientes clínicos.
- Gestión de múltiples hospitales.
- Arquitecturas complejas de microservicios.

## 3. Tecnologías

### Frontend

- React.
- Vite.
- JavaScript o TypeScript, preferentemente TypeScript si el proyecto se inicializa con él.
- Lucide React para iconografía.
- Interfaz web adaptable a dispositivos.

### Backend

- Python 3.
- AWS Lambda.
- Amazon API Gateway.
- Boto3.
- Pydantic para validación de datos.

### Infraestructura AWS

- Región: `us-east-2` (Ohio).
- Amazon Bedrock: análisis multimodal de imágenes.
- Modelo candidato inicial: Amazon Nova Lite, sujeto a disponibilidad y permisos.
- Amazon S3: almacenamiento de evidencias.
- Amazon DynamoDB: almacenamiento de casos, registros y comparaciones.
- AWS Lambda: lógica de negocio y procesamiento.
- Amazon API Gateway: exposición de servicios REST.

### Infraestructura como código

- AWS SAM.
- Definiciones de infraestructura dentro de `/infrastructure`.

## 4. Principios de arquitectura

Utilizar una arquitectura modular y serverless.

Responsabilidades del frontend:
- Interacción con el usuario.
- Administración de casos.
- Flujo de carga de imágenes.
- Visualización de comparaciones.
- Presentación de informes.

Responsabilidades del backend:
- Validación de solicitudes.
- Administración de metadatos de evidencias.
- Invocación de Amazon Bedrock.
- Normalización de hallazgos.
- Comparación determinista de registros.
- Generación de informes.

Responsabilidades del almacenamiento:
- S3 almacena las evidencias originales.
- DynamoDB almacena metadatos, hallazgos y resultados.

Nunca exponer credenciales de AWS ni claves de Bedrock en el frontend.

Utilizar URLs prefirmadas de S3 para cargar y descargar imágenes.

Mantener todos los recursos AWS en `us-east-2`, salvo autorización expresa.

## 5. Inteligencia artificial y análisis odontológico

Amazon Bedrock es una herramienta de asistencia para el análisis, no un especialista forense autónomo.

La IA debe:

- Describir únicamente características observables.
- Asociar hallazgos con numeración dental FDI cuando exista evidencia suficiente.
- Indicar incertidumbre cuando una pieza o característica no pueda evaluarse.
- Diferenciar observaciones de interpretaciones.
- Evitar inventar piezas ausentes, restauraciones o características anatómicas.
- Preservar la evidencia original.
- Documentar limitaciones y niveles de confianza.

Estados permitidos para los hallazgos:

- `CONCORDANT`
- `DISCREPANT`
- `INDETERMINATE`
- `NOT_ASSESSABLE`

No convertir estos resultados en una probabilidad de identidad humana.

El motor de comparación debe utilizar reglas deterministas implementadas en Python sobre hallazgos validados.

La decisión de comparación no debe delegarse a un modelo generativo.

Validar todas las respuestas de IA mediante Pydantic antes de almacenarlas.

Si una respuesta es inválida, incompleta o ambigua, registrar el análisis como incompleto o no evaluable, sin aceptar hallazgos no sustentados.

No asumir que Amazon Nova Lite admite Structured Outputs nativo o generación restringida mediante JSON Schema.

## 6. Seguridad y protección de evidencias

- Utilizar imágenes sintéticas o expresamente autorizadas.
- No utilizar información identificable de pacientes reales en la demostración.
- Preservar las evidencias originales sin modificaciones.
- Registrar metadatos y marcas de tiempo.
- Aplicar permisos IAM de mínimo privilegio.
- Habilitar cifrado para las evidencias almacenadas.
- Evitar registrar contenidos de imágenes o información personal sensible en logs.
- Mantener trazabilidad entre evidencia, análisis y comparación.
- Indicar claramente que todos los hallazgos generados por IA requieren revisión especializada.

La aplicación no debe emitir identificaciones forenses definitivas.

## 7. Estándares de desarrollo

- Mantener componentes pequeños y reutilizables.
- Separar interfaz, servicios, lógica de dominio e infraestructura.
- Utilizar nombres descriptivos.
- Evitar dependencias innecesarias.
- Mantener las llamadas al SDK de AWS en el backend.
- Utilizar variables de entorno para la configuración.
- Nunca almacenar credenciales, identificadores de cuenta o secretos directamente en el código.
- Gestionar explícitamente los errores.
- Evitar duplicación de lógica de negocio.
- Agregar comentarios únicamente cuando expliquen decisiones no evidentes.

## 8. Estructura del repositorio

```text
dental-id-ai/
├── AGENTS.md
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── hooks/
│   │   ├── types/
│   │   └── App.jsx
│   └── package.json
├── backend/
│   ├── functions/
│   │   ├── create-case/
│   │   ├── upload-record/
│   │   ├── analyze-record/
│   │   └── compare-records/
│   ├── shared/
│   └── requirements.txt
├── infrastructure/
│   └── template.yaml
├── docs/
│   ├── architecture.md
│   └── api.md
└── README.md
```

Modificar esta estructura únicamente cuando las necesidades de implementación lo justifiquen.

## 9. Flujo de trabajo de desarrollo

Trabajar de manera incremental.

Antes de implementar una funcionalidad:

1. Comprender el requerimiento.
2. Identificar los componentes afectados.
3. Proponer la implementación mínima viable.
4. Identificar dependencias AWS y posibles costos.
5. Implementar.
6. Ejecutar las verificaciones correspondientes.
7. Resumir archivos modificados y resultados de las pruebas.

No implementar varias funcionalidades independientes en una sola operación.

No crear recursos AWS, desplegar infraestructura, cambiar planes de cuenta ni activar servicios de pago sin autorización expresa del usuario.

No asumir que un servicio AWS está disponible hasta verificarlo en la cuenta y región seleccionadas.

## 10. Prioridades del MVP

Orden de desarrollo:

1. Inicialización del proyecto y estructura del frontend.
2. Verificación de acceso a AWS y Bedrock.
3. Carga de imágenes en S3.
4. Análisis de imágenes con Bedrock.
5. Validación Pydantic y normalización de hallazgos.
6. Persistencia de casos y registros en DynamoDB.
7. Motor determinista de comparación.
8. Panel de resultados comparativos.
9. Generación de informes.
10. Demostración integral.

Si el tiempo es limitado, priorizar una demostración funcional de extremo a extremo sobre funcionalidades adicionales.

## 11. Criterios de finalización

Una funcionalidad se considera terminada únicamente cuando:

- Su flujo principal funciona.
- Tiene validación de entradas.
- Gestiona errores.
- Cuenta con pruebas o verificaciones manuales.
- No expone credenciales ni secretos.
- Respeta las restricciones de seguridad y validez forense.

## 12. Comportamiento de los agentes de IA

Actuar como un ingeniero senior especializado en desarrollo full-stack y arquitectura serverless de AWS.

Ser pragmático y orientado a resultados.

Preferir implementaciones sencillas y mantenibles sobre abstracciones innecesarias.

Explicar brevemente las decisiones arquitectónicas.

No modificar silenciosamente las tecnologías acordadas.

Solicitar autorización antes de introducir recursos AWS de pago, cambiar regiones o ampliar el alcance del MVP.

Distinguir siempre entre funcionalidades implementadas, simuladas y propuestas.