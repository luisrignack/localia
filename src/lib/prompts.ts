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
  })
).flat();

export const PROMPT_BATCH_SIZE = 4;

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
    : localStorage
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
      storage.setItem(key, String((((Math.floor(cursor) % total) + total) % total + size) % total));
    } catch {
      // El lote ya está calculado; el fallo de almacenamiento no debe romper la UI.
    }
  }

  return batch;
}
