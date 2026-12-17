export const PROMPT_CATEGORIES = [
  'Python',
  'Rust',
  'Kubernetes',
  'Docker',
  'Ansible',
  'Linux',
  'IA',
  'LLM',
  'MCP',
  'Skills',
  'Redes',
  'PHP',
  'JavaScript',
  'Excel',
  'Seguridad',
] as const;

export type PromptCategory = (typeof PROMPT_CATEGORIES)[number];

export interface PromptCard {
  id: string;
  category: PromptCategory;
  title: string;
  prompt: string;
}

interface PromptSeed {
  title: string;
  prompt: string;
}

const PROMPTS: Record<PromptCategory, PromptSeed[]> = {
  Python: [
    {
      title: 'Depurar un CSV enorme',
      prompt:
        'Tengo un script de Python que agota la memoria al leer un CSV de 2 GB. Explícame cómo procesarlo por bloques y dame un ejemplo con pandas y chunksize.',
    },
    {
      title: 'API rápida con FastAPI',
      prompt:
        'Crea una API REST con FastAPI para gestionar tareas: modelos Pydantic, validación, manejo de errores y endpoint de salud. Incluye ejemplos de peticiones.',
    },
    {
      title: 'Tests sólidos con pytest',
      prompt:
        'Muéstrame cómo estructurar tests con pytest para una función que calcula impuestos, usando fixtures, parametrización y mocks.',
    },
    {
      title: 'Async, threads o procesos',
      prompt:
        'Explícame cuándo usar asyncio, hilos o multiprocessing en Python y dame un ejemplo práctico de cada enfoque.',
    },
    {
      title: 'Consultas SQL lentas',
      prompt:
        'Tengo una consulta SQL lenta lanzada desde Python con SQLAlchemy. Enséñame a detectar el problema, añadir índices y medir la mejora.',
    },
    {
      title: 'Publicar en PyPI',
      prompt:
        'Guíame para publicar un paquete de Python en PyPI con pyproject.toml, versionado, tests y un flujo de GitHub Actions.',
    },
    {
      title: 'Decoradores paso a paso',
      prompt:
        'Explícame cómo funcionan los decoradores en Python: funciones de orden superior, functools.wraps y un decorador con parámetros. Incluye ejemplos ejecutables.',
    },
    {
      title: 'Tipos con mypy',
      prompt:
        'Muéstrame cómo anotar tipos en un proyecto Python real, configurar mypy en modo estricto y corregir los errores más habituales.',
    },
    {
      title: 'Logging útil',
      prompt:
        'Diseña una configuración de logging para una aplicación Python en producción: niveles, formato, rotación de archivos y correlación de peticiones.',
    },
    {
      title: 'Dependencias reproducibles',
      prompt:
        'Explícame cómo fijar dependencias con venv y pyproject.toml o uv, y cómo reproducir el mismo entorno en otro equipo sin sorpresas.',
    },
  ],
  Rust: [
    {
      title: 'Entender ownership',
      prompt:
        'Explícame ownership, borrowing y lifetimes en Rust con ejemplos que comparen lo que acepta el compilador y lo que no.',
    },
    {
      title: 'CLI con clap',
      prompt:
        'Crea una herramienta de línea de comandos en Rust con clap que procese archivos de texto, incluya subcomandos y valide argumentos.',
    },
    {
      title: 'API con Axum y Tokio',
      prompt:
        'Implementa una API REST en Rust con Axum y Tokio: rutas, estado compartido, manejo de errores y tests de integración.',
    },
    {
      title: 'Async de verdad',
      prompt:
        'Explícame el modelo async de Rust, cuándo usar Tokio y cómo escribir un servidor que atienda peticiones concurrentes.',
    },
    {
      title: 'Errores con contexto',
      prompt:
        'Diseña una jerarquía de errores en Rust con thiserror y anyhow, y muestra cómo propagarlos sin perder contexto.',
    },
    {
      title: 'Perfilar y optimizar',
      prompt:
        'Tengo una función Rust que tarda demasiado. Enséñame a perfilizarla con perf y cargo-flamegraph, interpretar el resultado y optimizarla.',
    },
    {
      title: 'JSON con serde',
      prompt:
        'Muéstrame cómo serializar y deserializar JSON en Rust con serde: atributos, enums etiquetados y mensajes de error claros.',
    },
    {
      title: 'Tests y benchmarks',
      prompt:
        'Enséñame a escribir tests unitarios y de integración en Rust con cargo test, y a medir el rendimiento con criterion.',
    },
    {
      title: 'Concurrencia con Arc y canales',
      prompt:
        'Explícame Arc, Mutex y los canales de Rust con un ejemplo de varios hilos que comparten estado sin carreras de datos.',
    },
    {
      title: 'Rust en WebAssembly',
      prompt:
        'Explícame cómo compilar Rust a WebAssembly y llamarlo desde una página web, manteniendo el tamaño del binario bajo control.',
    },
  ],
  Kubernetes: [
    {
      title: 'CrashLoopBackOff',
      prompt:
        'Un pod entra en CrashLoopBackOff. Guíame paso a paso para revisar eventos, logs, probes y recursos hasta encontrar la causa.',
    },
    {
      title: 'Despliegue canario',
      prompt:
        'Explícame cómo hacer un despliegue canario en Kubernetes con dos Deployments y un Service, y cómo medir el éxito antes de continuar.',
    },
    {
      title: 'Autoscaling con HPA',
      prompt:
        'Configura un HorizontalPodAutoscaler con métricas de CPU y memoria, y explica cómo verificar que está escalando correctamente.',
    },
    {
      title: 'Aislar con NetworkPolicy',
      prompt:
        'Diseña NetworkPolicies para aislar un namespace de producción, permitiendo solo el tráfico necesario entre frontend, API y base de datos.',
    },
    {
      title: 'Chart de Helm',
      prompt:
        'Crea un Helm chart para una aplicación web con Deployment, Service, Ingress, ConfigMap y valores por entorno.',
    },
    {
      title: 'Persistencia con PVC',
      prompt:
        'Explícame cómo funcionan PersistentVolume, PersistentVolumeClaim y StorageClass, y monta un PVC en un StatefulSet de PostgreSQL.',
    },
    {
      title: 'ConfigMap y Secret',
      prompt:
        'Enséñame a inyectar configuración y secretos en un pod con ConfigMap y Secret, y cómo recargar la aplicación tras un cambio.',
    },
    {
      title: 'Requests y limits',
      prompt:
        'Explícame requests, limits y clases de QoS, y cómo evitar que un pod consuma toda la memoria del nodo.',
    },
    {
      title: 'Ingress con TLS',
      prompt:
        'Configura un Ingress con terminación TLS, varios hosts y redirección a HTTPS, y explica cómo verificar el certificado.',
    },
    {
      title: 'Rollback de un despliegue',
      prompt:
        'Muéstrame cómo revisar el historial de un Deployment, hacer rollback, pausar un rollout y diagnosticar uno que no avanza.',
    },
  ],
  Docker: [
    {
      title: 'Build multi-stage',
      prompt:
        'Convierte un Dockerfile de Node y Python en un multi-stage build que reduzca el tamaño de la imagen y no incluya herramientas de compilación.',
    },
    {
      title: 'Compose completo',
      prompt:
        'Escribe un docker-compose.yml con una API, PostgreSQL y Redis, usando healthchecks, volúmenes y variables de entorno.',
    },
    {
      title: 'Imagen segura',
      prompt:
        'Revisa las buenas prácticas para construir una imagen Docker segura: usuario no root, imagen base mínima, escaneo y .dockerignore.',
    },
    {
      title: 'Depurar un contenedor',
      prompt:
        'Explícame cómo investigar un contenedor que se reinicia solo: logs, inspect, exec, eventos y límites de recursos.',
    },
    {
      title: 'Redes y puertos',
      prompt:
        'Explícame la diferencia entre redes bridge, host y overlay en Docker, y cómo diagnosticar un puerto que no responde.',
    },
    {
      title: 'Caché de capas',
      prompt:
        'Optimiza la caché de capas de un Dockerfile para que los cambios de código no reinstalen dependencias en cada build.',
    },
    {
      title: 'Volúmenes y permisos',
      prompt:
        'Explícame las diferencias entre volúmenes, bind mounts y tmpfs, y cómo corregir errores de permisos dentro de un contenedor.',
    },
    {
      title: 'Healthchecks y reinicios',
      prompt:
        'Configura healthchecks y políticas de reinicio en Docker Compose para que un servicio caído se recupere solo.',
    },
    {
      title: 'Red entre contenedores',
      prompt:
        'Muéstrame cómo comunicar dos contenedores por nombre en una red definida por el usuario y por qué no funciona con la red por defecto.',
    },
    {
      title: 'Limitar CPU y memoria',
      prompt:
        'Explícame cómo limitar CPU y memoria de un contenedor, cómo ver su consumo real y qué ocurre cuando supera el límite.',
    },
  ],
  Ansible: [
    {
      title: 'Playbook idempotente',
      prompt:
        'Escribe un playbook de Ansible idempotente que instale y configure Nginx en varios servidores, con handlers y validación.',
    },
    {
      title: 'Roles y variables',
      prompt:
        'Estructura un proyecto de Ansible con roles, group_vars, host_vars y vault para separar configuración y secretos.',
    },
    {
      title: 'Inventario dinámico',
      prompt:
        'Muéstrame cómo usar un inventario dinámico de Ansible con AWS o Proxmox y cómo agrupar hosts por etiquetas.',
    },
    {
      title: 'Plantillas Jinja2',
      prompt:
        'Crea una plantilla Jinja2 para generar la configuración de una aplicación con valores por entorno y bloques condicionales.',
    },
    {
      title: 'Probar con Molecule',
      prompt:
        'Explícame cómo probar un rol de Ansible con Molecule y Docker, incluyendo escenarios de verificación e idempotencia.',
    },
    {
      title: 'Depurar un fallo',
      prompt:
        'Un playbook falla solo en un host. Enséñame a usar -vvv, --check, debug y los logs para aislar el problema.',
    },
    {
      title: 'Ansible para Windows',
      prompt:
        'Explícame cómo gestionar servidores Windows con Ansible: conexión WinRM, módulos habituales y limitaciones.',
    },
    {
      title: 'Control de errores con block',
      prompt:
        'Muéstrame cómo usar block, rescue y always en Ansible para controlar fallos y seguir con el resto de hosts.',
    },
    {
      title: 'Colecciones de galaxy',
      prompt:
        'Explícame cómo instalar colecciones con ansible-galaxy, fijar versiones en requirements.yml y evitar dependencias frágiles.',
    },
    {
      title: 'Acelerar playbooks grandes',
      prompt:
        'Explícame cómo acelerar un playbook grande: forks, serial, strategy free, pipelining y caché de hechos.',
    },
  ],
  Linux: [
    {
      title: 'Procesos y puertos',
      prompt:
        'Enséñame los comandos para encontrar qué proceso escucha en un puerto, ver sus archivos abiertos y detenerlo de forma segura.',
    },
    {
      title: 'Disco al 100%',
      prompt:
        'El disco de un servidor está al 100 %. Guíame con df, du, lsof y journalctl para encontrar y liberar espacio sin romper nada.',
    },
    {
      title: 'Servicio systemd',
      prompt:
        'Explícame cómo crear un servicio systemd para una aplicación, con reinicio automático, variables de entorno, logs y permisos.',
    },
    {
      title: 'Diagnóstico de red',
      prompt:
        'Muéstrame cómo diagnosticar latencia y paquetes perdidos con ss, ip, ping, traceroute y tcpdump en Linux.',
    },
    {
      title: 'Permisos y ACL',
      prompt:
        'Explícame permisos POSIX, umask y ACL con setfacl y getfacl mediante un caso práctico de un directorio compartido.',
    },
    {
      title: 'Logs y journal',
      prompt:
        'Guíame para buscar errores en journalctl y logs rotados, filtrar por unidad y tiempo, y configurar logrotate.',
    },
    {
      title: 'Monitorizar un servidor',
      prompt:
        'Enséñame a vigilar CPU, memoria, disco y entrada/salida de un servidor Linux con top, vmstat, iostat y sar, y a interpretar los valores.',
    },
    {
      title: 'Cron y systemd timers',
      prompt:
        'Compara cron con systemd timers y monta una tarea programada con reintentos, logs y ejecución como usuario sin privilegios.',
    },
    {
      title: 'Scripts bash a prueba de fallos',
      prompt:
        'Reescribe un script bash para que falle rápido: set -euo pipefail, trampas, comprobación de argumentos y mensajes de error claros.',
    },
    {
      title: 'SSH seguro y túneles',
      prompt:
        'Explícame cómo endurecer SSH, configurar acceso por claves y usar túneles locales y remotos para llegar a servicios internos.',
    },
  ],
  IA: [
    {
      title: 'Diseñar un prompt',
      prompt:
        'Ayúdame a diseñar un prompt para que un LLM genere documentación técnica precisa a partir de un diff de código, con criterios de evaluación.',
    },
    {
      title: 'RAG de principio a fin',
      prompt:
        'Explícame cómo funciona RAG y diseña un pipeline para buscar en documentos internos con citas verificables.',
    },
    {
      title: 'Evaluar un LLM',
      prompt:
        'Propón una batería de evaluaciones para comparar dos LLMs en precisión, formato, latencia y coste, con ejemplos de rúbricas.',
    },
    {
      title: 'Fine-tuning, RAG o prompts',
      prompt:
        'Compara fine-tuning, RAG y prompts largos para adaptar un LLM a una empresa; incluye criterios de decisión y riesgos.',
    },
    {
      title: 'Reducir alucinaciones',
      prompt:
        'Diseña una estrategia para reducir alucinaciones en un asistente técnico: prompting, recuperación, validación y abstención.',
    },
    {
      title: 'Privacidad y datos',
      prompt:
        'Analiza los riesgos de privacidad al usar un LLM local con datos de clientes y propón controles técnicos y organizativos.',
    },
  ],
  LLM: [
    {
      title: 'Tokens y contexto',
      prompt:
        'Explícame cómo funcionan los tokens, la ventana de contexto y el coste de un LLM, con un ejemplo de cálculo para una conversación larga.',
    },
    {
      title: 'Cuantización Q4, Q8, FP16',
      prompt:
        'Compara cuantización Q4, Q8 y FP16 para ejecutar LLMs en local: calidad, memoria, velocidad y cuándo elegir cada una.',
    },
    {
      title: 'Temperatura y sampling',
      prompt:
        'Explícame temperatura, top_p, top_k y repetition penalty, y cómo ajustarlos para respuestas técnicas frente a creativas.',
    },
    {
      title: 'Streaming con SSE',
      prompt:
        'Diseña un endpoint SSE para streaming de tokens de un LLM, incluyendo cancelación, errores y reconexión del cliente.',
    },
    {
      title: 'Embeddings y búsqueda',
      prompt:
        'Explícame qué son los embeddings, cómo elegir un modelo y cómo implementar búsqueda semántica con una base vectorial.',
    },
    {
      title: 'Servir modelos locales',
      prompt:
        'Compara Ollama, llama.cpp y vLLM para servir LLMs en local, según hardware, concurrencia y facilidad de operación.',
    },
  ],
  MCP: [
    {
      title: 'Qué es MCP',
      prompt:
        'Explícame el protocolo MCP: arquitectura cliente-servidor, transporte, capacidades y diferencias con una API tradicional.',
    },
    {
      title: 'Servidor MCP en TypeScript',
      prompt:
        'Guíame para crear un servidor MCP en TypeScript que exponga herramientas de solo lectura para consultar una base de datos.',
    },
    {
      title: 'Herramientas y recursos',
      prompt:
        'Diseña las herramientas, recursos y prompts de un servidor MCP para gestionar incidencias, y explica cómo documentar sus esquemas.',
    },
    {
      title: 'Seguridad en MCP',
      prompt:
        'Analiza los riesgos de seguridad de MCP y propón controles: permisos mínimos, validación de argumentos, auditoría y aislamiento.',
    },
    {
      title: 'Integrar MCP en el cliente',
      prompt:
        'Explícame cómo integrar un servidor MCP en un cliente de escritorio, gestionar el ciclo de vida y mostrar errores al usuario.',
    },
    {
      title: 'MCP frente a plugins',
      prompt:
        'Compara MCP con function calling y plugins propietarios; indica cuándo conviene cada enfoque y cómo migrar.',
    },
  ],
  Skills: [
    {
      title: 'Qué es una Skill',
      prompt:
        'Explícame qué es una Skill para agentes, cómo se estructura, cómo se descubre y en qué se diferencia de una herramienta.',
    },
    {
      title: 'Crear una Skill',
      prompt:
        'Guíame para crear una Skill que audite un repositorio en busca de secretos, con instrucciones, scripts y criterios de salida.',
    },
    {
      title: 'Skills, prompts y subagentes',
      prompt:
        'Compara Skills, prompts de sistema y subagentes para organizar conocimiento operativo; incluye ventajas y cuándo combinarlos.',
    },
    {
      title: 'Versionar Skills',
      prompt:
        'Propón un flujo para versionar, probar y desplegar Skills en equipo, con revisión, changelog y rollback.',
    },
    {
      title: 'Riesgos de una Skill',
      prompt:
        'Analiza cómo una Skill maliciosa o mal escrita puede afectar a un agente y diseña un modelo de permisos y revisión.',
    },
    {
      title: 'Catálogo DevOps',
      prompt:
        'Diseña un catálogo de Skills para un equipo DevOps: nombres, disparadores, entradas, salidas y límites de actuación.',
    },
  ],
  Redes: [
    {
      title: 'Qué es una VLAN',
      prompt:
        'Explícame qué es una VLAN, cómo se configuran los puertos trunk y access en un switch, y cuándo conviene segmentar una red.',
    },
    {
      title: 'Subredes para departamentos',
      prompt:
        'Enséñame a dividir una red 10.20.0.0/16 en subredes para varios departamentos y a calcular máscara, rango útil y broadcast de cada una.',
    },
    {
      title: 'Capturar tráfico con tcpdump',
      prompt:
        'Muéstrame cómo capturar y filtrar tráfico con tcpdump para encontrar por qué una aplicación no conecta, sin guardar datos sensibles.',
    },
    {
      title: 'DNS que no resuelve',
      prompt:
        'Guíame para diagnosticar un problema de resolución DNS en Linux: resolv.conf, systemd-resolved, dig, nslookup y caché.',
    },
    {
      title: 'Firewall con nftables',
      prompt:
        'Escribe reglas de nftables que permitan solo 80, 443 y SSH desde la red de administración, con política por defecto de descarte.',
    },
  ],
  PHP: [
    {
      title: 'PHP 8 con tipos',
      prompt:
        'Explícame las novedades útiles de PHP 8: tipos de unión, enums, promoción del constructor y propiedades readonly, con ejemplos.',
    },
    {
      title: 'PDO sin inyección SQL',
      prompt:
        'Muéstrame cómo usar PDO con consultas preparadas para evitar inyección SQL, y cómo manejar transacciones y errores.',
    },
    {
      title: 'Composer y autoload',
      prompt:
        'Guíame para organizar un proyecto PHP con Composer: autocarga PSR-4, dependencias, scripts y versiones fijas.',
    },
    {
      title: 'Sesiones y cookies',
      prompt:
        'Explícame cómo manejar sesiones y cookies en PHP de forma segura: regenerar el identificador, flags, expiración y cierre de sesión.',
    },
    {
      title: 'Depurar con Xdebug',
      prompt:
        'Enséñame a configurar Xdebug con PHP-FPM o el servidor integrado para depurar paso a paso desde el editor.',
    },
  ],
  JavaScript: [
    {
      title: 'Callbacks, promesas y async',
      prompt:
        'Explícame la diferencia entre callbacks, promesas y async/await en JavaScript, y cómo manejar errores en cada caso.',
    },
    {
      title: 'Fetch con tiempo límite',
      prompt:
        'Muéstrame cómo hacer peticiones con fetch que tengan tiempo límite, cancelación y reintentos con espera creciente.',
    },
    {
      title: 'Módulos y empaquetadores',
      prompt:
        'Compara ES modules, CommonJS, Vite y esbuild: cuándo usar cada uno y cómo evitar problemas de compatibilidad.',
    },
    {
      title: 'DOM sin frameworks',
      prompt:
        'Enséñame a crear, actualizar y eliminar elementos del DOM con JavaScript moderno, sin frameworks, y a evitar fugas de memoria.',
    },
    {
      title: 'Depurar en el navegador',
      prompt:
        'Explícame cómo usar las herramientas del navegador: puntos de interrupción, watch, red, rendimiento y memoria, con un caso práctico.',
    },
  ],
  Excel: [
    {
      title: 'Primera tabla dinámica',
      prompt:
        'Guíame paso a paso para crear una tabla dinámica en Excel a partir de una lista de ventas, y explicar filas, columnas, valores y filtros.',
    },
    {
      title: 'Segmentaciones y escala de tiempo',
      prompt:
        'Enséñame a añadir segmentaciones y escalas de tiempo a una tabla dinámica para filtrar por departamento y por mes.',
    },
    {
      title: 'Campos calculados',
      prompt:
        'Explícame cuándo usar un campo calculado y cuándo una columna calculada en los datos, con un ejemplo de margen por venta.',
    },
    {
      title: 'Actualizar al abrir el archivo',
      prompt:
        'Muéstrame cómo convertir un rango en tabla para que la tabla dinámica crezca sola y cómo actualizarla al abrir el archivo.',
    },
    {
      title: 'Gráficos dinámicos',
      prompt:
        'Enséñame a crear un gráfico dinámico y una minigráfica a partir de una tabla dinámica, y a evitar que se desordene al filtrar.',
    },
    {
      title: 'Errores frecuentes',
      prompt:
        'Revisa los errores habituales en tablas dinámicas —huecos en los datos, números guardados como texto, agrupar por fecha— y cómo corregirlos.',
    },
  ],
  Seguridad: [
    {
      title: 'Contraseñas y doble factor',
      prompt:
        'Propón una política de contraseñas y segundo factor para una empresa pequeña, y explica por qué la longitud importa más que la complejidad.',
    },
    {
      title: 'Reconocer un phishing',
      prompt:
        'Explícame las señales de un correo de phishing y diseña una lista de comprobación para los usuarios y para el equipo de soporte.',
    },
    {
      title: 'Parcheo ordenado',
      prompt:
        'Diseña un proceso mensual de parcheo para servidores Linux y Windows: inventario, ventana, pruebas y vuelta atrás.',
    },
    {
      title: 'Mínimo privilegio',
      prompt:
        'Explícame cómo aplicar el mínimo privilegio en cuentas de servicio, sudoers y permisos de archivos, con ejemplos concretos.',
    },
    {
      title: 'Responder a un incidente',
      prompt:
        'Guíame por los pasos de respuesta a un incidente: detectar, contener, erradicar, recuperar y documentar, y quién hace cada cosa.',
    },
  ],
};

const rounds = Math.max(...Object.values(PROMPTS).map((list) => list.length));

/** Intercala categorías para que cada lote muestre temas variados. */
export const PROMPT_CARDS: PromptCard[] = Array.from({ length: rounds }, (_, round) =>
  PROMPT_CATEGORIES.flatMap((category) => {
    const seed = PROMPTS[category][round];
    if (!seed) return [];
    return [
      {
        id: `${category.toLowerCase()}-${round + 1}`,
        category,
        title: seed.title,
        prompt: seed.prompt,
      },
    ];
  }),
).flat();

export const PROMPT_BATCH_SIZE = 6;

export function promptBatchAt(cursor: number, size = PROMPT_BATCH_SIZE): PromptCard[] {
  const total = PROMPT_CARDS.length;
  if (total === 0) return [];
  const start = ((Math.floor(cursor) % total) + total) % total;
  return Array.from({ length: Math.min(size, total) }, (_, index) => {
    return PROMPT_CARDS[(start + index) % total];
  });
}

/**
 * Devuelve el siguiente lote y avanza el cursor del usuario. Guardarlo en
 * localStorage hace que cada entrada al sistema empiece por tarjetas distintas.
 */
export function nextPromptBatch(
  userId: string,
  size = PROMPT_BATCH_SIZE,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined'
    ? null
    : localStorage,
): PromptCard[] {
  const key = `localia.prompts.v1.${userId}`;
  const total = PROMPT_CARDS.length;
  let cursor = Math.floor(Math.random() * total);

  if (storage) {
    try {
      const stored = storage.getItem(key);
      if (stored !== null) {
        const parsed = Number(stored);
        if (Number.isFinite(parsed)) cursor = Math.floor(parsed);
      }
    } catch {
      // Sin almacenamiento seguimos rotando con el valor aleatorio.
    }
  }

  const batch = promptBatchAt(cursor, size);

  if (storage) {
    try {
      storage.setItem(
        key,
        String(((((Math.floor(cursor) % total) + total) % total) + size) % total),
      );
    } catch {
      // El lote ya está calculado; el fallo de almacenamiento no debe romper la UI.
    }
  }

  return batch;
}
