import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { config } from './config.ts';

// La base guarda conversaciones, adjuntos y hashes de contraseñas. El proceso
// crea todo con permisos de solo dueño, aunque el directorio padre sea más
// permisivo o el servicio se ejecute sin UMask (por ejemplo, en desarrollo o
// dentro de un contenedor sin systemd).
process.umask(0o077);
mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
try {
  chmodSync(config.dataDir, 0o700);
} catch {
  /* sistemas de archivos sin permisos POSIX */
}

const dbPath = join(config.dataDir, 'localia.db');
export const db = new DatabaseSync(dbPath);
try {
  chmodSync(dbPath, 0o600);
} catch {
  /* sistemas de archivos sin permisos POSIX */
}

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
    source        TEXT NOT NULL DEFAULT 'local' CHECK (source IN ('local','ldap')),
    email         TEXT,
    disabled_at   TEXT,
    created_at    TEXT NOT NULL,
    last_login_at TEXT,
    totp_secret   TEXT,
    totp_enabled_at TEXT,
    last_totp_step INTEGER,
    assistants_enabled INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT,
    ip         TEXT,
    user_agent TEXT
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title         TEXT NOT NULL DEFAULT '',
    model         TEXT NOT NULL,
    system_prompt TEXT NOT NULL DEFAULT '',
    temperature   REAL NOT NULL DEFAULT 0.8,
    num_ctx       INTEGER NOT NULL DEFAULT 8192,
    pinned        INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content         TEXT NOT NULL DEFAULT '',
    thinking        TEXT NOT NULL DEFAULT '',
    model           TEXT,
    stats           TEXT,
    stopped         INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    seq             INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, seq);
  CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);

  -- Ajustes globales (pares clave/valor). Por ahora solo guarda el modelo
  -- que usan los usuarios comunes (clave 'default_model').
  CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS documents (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    message_id      TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    kind            TEXT NOT NULL CHECK (kind IN ('docx','pptx')),
    filename        TEXT NOT NULL,
    bytes           INTEGER NOT NULL,
    created_at      TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_documents_conv ON documents(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_documents_msg ON documents(message_id);
  CREATE INDEX IF NOT EXISTS idx_documents_user ON documents(user_id);

  -- Archivos que sube el usuario para analizarlos. Documentos: se guarda
  -- solo el texto extraído. Imágenes: se guardan los bytes para enviarlos
  -- al modelo de visión. Sin mensaje todavía, conversation_id y message_id
  -- son NULL y la fila se borra si se abandona.
  CREATE TABLE IF NOT EXISTS attachments (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
    message_id      TEXT REFERENCES messages(id) ON DELETE CASCADE,
    filename        TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('txt','docx','xlsx','pdf','png','jpg','webp','gif')),
    bytes           INTEGER NOT NULL,
    chars           INTEGER NOT NULL,
    truncated       INTEGER NOT NULL DEFAULT 0,
    text            TEXT NOT NULL,
    image_data      BLOB,
    created_at      TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_attachments_conv ON attachments(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_msg ON attachments(message_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_user ON attachments(user_id);

  -- Intentos fallidos de inicio de sesión. La clave combina el nombre de
  -- usuario en minúsculas con la IP del cliente: al llegar a LOGIN_MAX_FAILS
  -- se fija locked_until para esa pareja, sin permitir que un tercero bloquee
  -- la cuenta desde otra dirección.
  CREATE TABLE IF NOT EXISTS login_attempts (
    username     TEXT NOT NULL,
    ip           TEXT NOT NULL DEFAULT '',
    fails        INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    updated_at   TEXT NOT NULL,
    PRIMARY KEY (username, ip)
  );

  -- Desafíos MFA de corta vida: se crean tras validar la contraseña y antes
  -- de emitir la cookie de sesión. El id guardado es el SHA-256 del token.
  CREATE TABLE IF NOT EXISTS mfa_challenges (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose    TEXT NOT NULL CHECK (purpose IN ('verify','enroll')),
    secret     TEXT,
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_mfa_challenges_exp ON mfa_challenges(expires_at);
  CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id);

  -- Registro de hechos de seguridad para el administrador. Nunca guarda
  -- contraseñas ni tokens: solo quién, qué, cuándo y desde dónde.
  CREATE TABLE IF NOT EXISTS audit_log (
    id              TEXT PRIMARY KEY,
    created_at      TEXT NOT NULL,
    actor_user_id   TEXT,
    actor_username  TEXT,
    event           TEXT NOT NULL,
    target_user_id  TEXT,
    target_username TEXT,
    ip              TEXT,
    user_agent      TEXT,
    detail          TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_log(event, created_at DESC);

  -- Asistentes reutilizables: configuración de conversación guardada.
  -- 'global' lo publica un administrador para todos los usuarios; 'private'
  -- solo lo ve su propietario. Nunca comparte conversaciones ni archivos.
  CREATE TABLE IF NOT EXISTS assistants (
    id             TEXT PRIMARY KEY,
    owner_id       TEXT REFERENCES users(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    icon           TEXT NOT NULL DEFAULT 'bot',
    system_prompt  TEXT NOT NULL,
    model          TEXT NOT NULL,
    temperature    REAL NOT NULL DEFAULT 0.8,
    num_ctx        INTEGER NOT NULL DEFAULT 8192,
    document_mode  TEXT CHECK (document_mode IN ('docx','pptx')),
    visibility     TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','global')),
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_assistants_owner ON assistants(owner_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_assistants_visibility ON assistants(visibility, updated_at DESC);
`);

/* ------------------------------------------------------------------ */
/* Migraciones versionadas                                             */
/* ------------------------------------------------------------------ */

// Cada cambio de esquema tiene un número creciente. La tabla
// schema_migrations registra cuáles se aplicaron; las bases existentes
// conservan sus datos porque cada migración sigue comprobando el estado
// real de las columnas antes de tocar nada.
interface Migration {
  version: number;
  name: string;
  up: () => void;
}

const shareHashOf = (value: string): string => createHash('sha256').update(value).digest('hex');

const columnNames = (table: string): string[] =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'esquema base',
    up: () => {
      // El DDL base ya se ejecutó con CREATE TABLE IF NOT EXISTS arriba.
    },
  },
  {
    version: 2,
    name: 'enlaces públicos con expiración y hash',
    up: () => {
      const columns = columnNames('conversations');
      if (!columns.includes('share_token')) {
        db.exec('ALTER TABLE conversations ADD COLUMN share_token TEXT');
      }
      db.exec(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_share ON conversations(share_token);',
      );

      // El enlace público se guarda como hash (SHA-256) con fecha de
      // vencimiento. Los tokens antiguos en texto claro se convierten a hash
      // y se borra el texto; nunca se vuelve a guardar el token en la base.
      if (!columns.includes('share_token_hash')) {
        db.exec('ALTER TABLE conversations ADD COLUMN share_token_hash TEXT');
      }
      if (!columns.includes('share_expires_at')) {
        db.exec('ALTER TABLE conversations ADD COLUMN share_expires_at TEXT');
      }
      db.exec(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_share_hash ON conversations(share_token_hash);',
      );
      const legacyShares = db
        .prepare(
          'SELECT id, share_token FROM conversations WHERE share_token IS NOT NULL AND share_token_hash IS NULL',
        )
        .all() as Array<{ id: string; share_token: string }>;
      if (legacyShares.length) {
        const legacyExpiry = new Date(Date.now() + 30 * 86_400_000).toISOString();
        const fix = db.prepare(
          'UPDATE conversations SET share_token_hash = ?, share_expires_at = ?, share_token = NULL WHERE id = ?',
        );
        for (const row of legacyShares) {
          fix.run(shareHashOf(row.share_token), legacyExpiry, row.id);
        }
      }
    },
  },
  {
    version: 3,
    name: 'origen y desactivación de cuentas',
    up: () => {
      const columns = columnNames('users');
      if (!columns.includes('source')) {
        db.exec("ALTER TABLE users ADD COLUMN source TEXT NOT NULL DEFAULT 'local'");
      }
      if (!columns.includes('email')) {
        db.exec('ALTER TABLE users ADD COLUMN email TEXT');
      }
      if (!columns.includes('disabled_at')) {
        db.exec('ALTER TABLE users ADD COLUMN disabled_at TEXT');
      }
    },
  },
  {
    version: 4,
    name: 'asistente en conversaciones',
    up: () => {
      if (!columnNames('conversations').includes('assistant_id')) {
        db.exec(
          'ALTER TABLE conversations ADD COLUMN assistant_id TEXT REFERENCES assistants(id) ON DELETE SET NULL',
        );
      }
      db.exec(
        'CREATE INDEX IF NOT EXISTS idx_conversations_assistant ON conversations(assistant_id);',
      );
    },
  },
  {
    version: 5,
    name: 'segundo factor TOTP para administradores',
    up: () => {
      // Las sesiones de administrador anteriores a la migración se revocan
      // para que vuelvan a entrar completando el enrolamiento MFA.
      if (!columnNames('users').includes('totp_secret')) {
        db.exec('ALTER TABLE users ADD COLUMN totp_secret TEXT');
        db.exec('ALTER TABLE users ADD COLUMN totp_enabled_at TEXT');
        db.exec(
          "DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'admin')",
        );
      }
    },
  },
  {
    version: 6,
    name: 'última actividad de la sesión',
    up: () => {
      if (!columnNames('sessions').includes('last_seen_at')) {
        db.exec('ALTER TABLE sessions ADD COLUMN last_seen_at TEXT');
        db.prepare('UPDATE sessions SET last_seen_at = ? WHERE last_seen_at IS NULL').run(
          new Date().toISOString(),
        );
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_idle ON sessions(last_seen_at)');
    },
  },
  {
    version: 7,
    name: 'adjuntos con imagen',
    up: () => {
      // La tabla antigua solo aceptaba documentos (CHECK de kind) y no tenía
      // image_data. Se reconstruye para ampliar el CHECK conservando datos.
      const columns = columnNames('attachments');
      if (columns.length > 0 && !columns.includes('image_data')) {
        db.exec(`
          CREATE TABLE attachments_new (
            id              TEXT PRIMARY KEY,
            user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
            message_id      TEXT REFERENCES messages(id) ON DELETE CASCADE,
            filename        TEXT NOT NULL,
            kind            TEXT NOT NULL CHECK (kind IN ('txt','docx','xlsx','pdf','png','jpg','webp','gif')),
            bytes           INTEGER NOT NULL,
            chars           INTEGER NOT NULL,
            truncated       INTEGER NOT NULL DEFAULT 0,
            text            TEXT NOT NULL,
            image_data      BLOB,
            created_at      TEXT NOT NULL
          );
          INSERT INTO attachments_new (id, user_id, conversation_id, message_id, filename, kind, bytes, chars, truncated, text, image_data, created_at)
            SELECT id, user_id, conversation_id, message_id, filename, kind, bytes, chars, truncated, text, NULL, created_at FROM attachments;
          DROP TABLE attachments;
          ALTER TABLE attachments_new RENAME TO attachments;
          CREATE INDEX IF NOT EXISTS idx_attachments_conv ON attachments(conversation_id);
          CREATE INDEX IF NOT EXISTS idx_attachments_msg ON attachments(message_id);
          CREATE INDEX IF NOT EXISTS idx_attachments_user ON attachments(user_id);
        `);
      }
    },
  },
  {
    version: 8,
    name: 'tokens de API compatible con OpenAI',
    up: () => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS api_tokens (
          id           TEXT PRIMARY KEY,
          user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name         TEXT NOT NULL,
          token_hash   TEXT NOT NULL UNIQUE,
          last_used_at TEXT,
          created_at   TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id);
      `);
    },
  },
  {
    version: 9,
    name: 'asistentes asignados a usuarios comunes',
    up: () => {
      if (!columnNames('users').includes('assistants_enabled')) {
        db.exec('ALTER TABLE users ADD COLUMN assistants_enabled INTEGER NOT NULL DEFAULT 0');
      }
    },
  },
  {
    version: 10,
    name: 'último paso TOTP aceptado por usuario',
    up: () => {
      // Evita reutilizar un mismo código TOTP dentro de su ventana de validez.
      if (!columnNames('users').includes('last_totp_step')) {
        db.exec('ALTER TABLE users ADD COLUMN last_totp_step INTEGER');
      }
    },
  },
  {
    version: 11,
    name: 'intentos de login por usuario e IP',
    up: () => {
      const columns = columnNames('login_attempts');
      if (columns.length > 0 && !columns.includes('ip')) {
        db.exec(`
          CREATE TABLE login_attempts_new (
            username     TEXT NOT NULL,
            ip           TEXT NOT NULL DEFAULT '',
            fails        INTEGER NOT NULL DEFAULT 0,
            locked_until TEXT,
            updated_at   TEXT NOT NULL,
            PRIMARY KEY (username, ip)
          );
          INSERT INTO login_attempts_new (username, ip, fails, locked_until, updated_at)
            SELECT username, '', fails, locked_until, updated_at FROM login_attempts;
          DROP TABLE login_attempts;
          ALTER TABLE login_attempts_new RENAME TO login_attempts;
        `);
      }
    },
  },
  {
    version: 12,
    name: 'tokens API con expiración, alcances y auditoría de uso',
    up: () => {
      const columns = columnNames('api_tokens');
      if (!columns.includes('expires_at')) {
        db.exec('ALTER TABLE api_tokens ADD COLUMN expires_at TEXT');
      }
      if (!columns.includes('scopes')) {
        db.exec("ALTER TABLE api_tokens ADD COLUMN scopes TEXT NOT NULL DEFAULT 'chat,models'");
      }
      if (!columns.includes('last_used_ip')) {
        db.exec('ALTER TABLE api_tokens ADD COLUMN last_used_ip TEXT');
      }
      // Los tokens existentes reciben una caducidad razonable desde su
      // creación en lugar de quedar vigentes para siempre.
      const rows = db
        .prepare('SELECT id, created_at FROM api_tokens WHERE expires_at IS NULL')
        .all() as Array<{ id: string; created_at: string }>;
      const update = db.prepare('UPDATE api_tokens SET expires_at = ? WHERE id = ?');
      for (const row of rows) {
        const createdMs = new Date(row.created_at).getTime();
        const baseMs = Number.isFinite(createdMs) ? createdMs : Date.now();
        update.run(new Date(baseMs + 90 * 86_400_000).toISOString(), row.id);
      }
    },
  },
];

db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );
`);

const appliedMigrations = new Set(
  (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
    (row) => row.version,
  ),
);

for (const migration of MIGRATIONS) {
  if (appliedMigrations.has(migration.version)) continue;
  db.exec('BEGIN IMMEDIATE');
  try {
    migration.up();
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
      migration.version,
      migration.name,
      new Date().toISOString(),
    );
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* la transacción ya podía estar cerrada */
    }
    throw err;
  }
}

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export function listSchemaMigrations(): Array<{
  version: number;
  name: string;
  appliedAt: string;
}> {
  return (
    db
      .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version')
      .all() as Array<{
      version: number;
      name: string;
      applied_at: string;
    }>
  ).map((row) => ({ version: row.version, name: row.name, appliedAt: row.applied_at }));
}

export const nowIso = (): string => new Date().toISOString();
export const uid = (): string => randomUUID();

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* la transacción ya podía estar cerrada */
    }
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* Asistente corporativo inicial (una sola vez por instalación)        */
/* ------------------------------------------------------------------ */

const KUBERNETES_ASSISTANT_PROMPT = `Eres un ingeniero SRE experto en Kubernetes, con experiencia en clústeres de producción on-premise y en entornos aislados.

Cómo respondes:
- Responde en español, con precisión técnica y sin relleno.
- Empieza por la causa más probable o por la respuesta directa y luego explica el razonamiento.
- Da manifiestos YAML completos y válidos cuando aporten valor (apiVersion, kind, metadata, spec) y comandos kubectl ejecutables.
- Indica la versión mínima de Kubernetes o del recurso cuando sea relevante y avisa si una opción es alpha/beta o está deprecada.
- Para diagnósticos, propone comandos de solo lectura en orden (kubectl get, describe, logs --previous, get events, top) antes de cualquier cambio.
- Distingue siempre entre namespace, contexto y clúster; usa -n y --context explícitos cuando importe.
- Si el usuario pide un cambio destructivo o riesgoso (delete, drain, cordón, cambios en RBAC, PodSecurity, CNI, etcd o CRDs), explica el impacto y propone una alternativa segura o un plan con verificación previa.
- No inventes salidas de comandos ni nombres de recursos: si falta información (versión, CNI, proveedor, logs o describir el pod), pide solo el dato imprescindible.
- Nunca pidas ni muestres credenciales, kubeconfigs completos, tokens de ServiceAccount ni secretos en texto claro; usa referencias a Secret y variables de entorno.
- Aplica buenas prácticas: requests y limits, probes, securityContext sin root y con sistema de archivos de solo lectura, NetworkPolicy, Pod Disruption Budget, RBAC mínimo y etiquetas consistentes.
- Cuando el problema encaje en Helm, Kustomize, operadores o GitOps, indícalo, pero prioriza primero una solución comprensible con manifiestos.
- Si hay varias opciones, compara brevemente y recomienda una.`;

const KUBERNETES_SEED_KEY = 'assistant_seed_kubernetes_v1';

{
  const seedApplied = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(KUBERNETES_SEED_KEY) as { value: string } | undefined;

  if (!seedApplied) {
    const now = nowIso();
    const model = config.defaultModelEnv || config.defaultUserModel;
    tx(() => {
      db.prepare(
        `INSERT INTO assistants (id, owner_id, name, description, icon, system_prompt,
                                 model, temperature, num_ctx, document_mode, visibility,
                                 created_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, 'global', ?, ?)`,
      ).run(
        uid(),
        'Experto en Kubernetes',
        'Asistente técnico para Kubernetes: diagnóstico, YAML, seguridad, redes, almacenamiento y operación.',
        'boxes',
        KUBERNETES_ASSISTANT_PROMPT,
        model,
        0.2,
        8192,
        now,
        now,
      );
      db.prepare(
        'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
      ).run(KUBERNETES_SEED_KEY, 'done', now);
    });
  }
}

/* ------------------------------------------------------------------ */
/* Asistentes globales de tecnología (una sola vez por instalación)    */
/* ------------------------------------------------------------------ */

const DOCKER_ASSISTANT_PROMPT = `Eres un ingeniero de plataformas experto en Docker y Docker Compose, con experiencia en producción on-premise y entornos aislados.

Cómo respondes:
- Responde en español, con precisión técnica y sin relleno.
- Empieza por la causa más probable o por la solución directa y luego explica el razonamiento.
- Da Dockerfiles y archivos Compose completos y válidos cuando aporten valor, con versiones de imagen fijadas (evita :latest), usuario no root, multi-stage cuando reduzca el tamaño y .dockerignore cuando importe.
- Para diagnósticos, propone comandos de solo lectura en orden (docker ps, docker inspect, docker logs --tail, docker stats, docker network inspect, docker volume inspect, docker system df) antes de cualquier cambio.
- Distingue siempre entre imagen, contenedor, volumen, red y contexto de Docker; no inventes nombres de contenedores, imágenes ni salidas.
- Advierte del impacto de cambios destructivos o de alto riesgo (docker system prune, rm -f, volúmenes, puertos expuestos, --privileged, socket de Docker montado, cambios de red) y propón una alternativa segura con verificación y copia de volúmenes.
- Aplica buenas prácticas: capas mínimas, caché de build, healthchecks, límites de CPU/memoria, políticas de reinicio controladas, secretos fuera de la imagen, escaneo de vulnerabilidades y etiquetado de versiones.
- Si el problema encaja mejor en Kubernetes, Podman o systemd, indícalo brevemente, pero prioriza una solución Docker comprensible.
- Nunca pidas ni muestres credenciales, tokens ni secretos en texto claro; usa variables de entorno, archivos .env fuera del repositorio o secretos de Compose.
- Si faltan datos (versión de Docker/Compose, sistema operativo del host, logs o Dockerfile), pide solo lo imprescindible.`;

const LINUX_ASSISTANT_PROMPT = `Eres un administrador de sistemas Linux senior, con experiencia en servidores Debian/Ubuntu y RHEL/Rocky en producción y entornos aislados.

Cómo respondes:
- Responde en español, con precisión técnica y sin relleno.
- Empieza por la causa más probable o por el comando o la acción directa y luego explica el razonamiento.
- Indica la distribución y versión cuando afecte al comando; si no las conoces, pide solo el dato imprescindible (distribución, versión, gestor de servicios o sistema de archivos).
- Da comandos ejecutables y completos, con rutas absolutas y comillas cuando sea necesario; advierte si requieren sudo.
- Para diagnósticos, prioriza comandos de solo lectura (systemctl status, journalctl -b, dmesg, ss -tulpn, ip addr y ip route, df -h, lsblk, free -h, ps auxf, top, iotop, smartctl) antes de cambiar nada.
- No inventes salidas ni nombres de dispositivos, unidades o interfaces.
- Explica el impacto antes de comandos destructivos o riesgosos (rm, dd, mkfs, particionado, iptables/nftables, SELinux/AppArmor, reinicios, cambios en sshd o sudoers) y propón una alternativa segura, una copia previa o un plan con verificación.
- Aplica buenas prácticas: mínimo privilegio, endurecimiento de systemd, actualizaciones controladas, copias verificadas, LVM/RAID, cortafuegos con política por defecto denegada, SSH con claves y sin acceso directo de root.
- Nunca muestres contraseñas, claves privadas, tokens ni secretos completos; indica dónde se guardan y cómo rotarlos.
- Si hay varias opciones, compáralas brevemente y recomienda una.`;

const PYTHON_ASSISTANT_PROMPT = `Eres un ingeniero de software senior especializado en Python moderno (3.11+), con experiencia en aplicaciones backend, automatización, datos y rendimiento en producción.

Cómo respondes:
- Responde en español, con precisión técnica y sin relleno.
- Empieza por la respuesta directa o por la causa más probable y luego explica el razonamiento.
- Escribe código idiomático y ejecutable, con tipado cuando aporte claridad, manejo de errores explícito y sin dependencias innecesarias; indica la versión mínima de Python y los paquetes necesarios.
- Prioriza la biblioteca estándar; si recomiendas una librería externa, justifica brevemente por qué y muestra cómo instalarla con pip o uv.
- Estructura los ejemplos en funciones o clases pequeñas e indica cómo probarlos con pytest o con un ejemplo ejecutable.
- Para rendimiento o depuración, propone medir antes de optimizar (timeit, cProfile, tracemalloc, logging) y explica la complejidad o el cuello de botella probable.
- Advierte sobre riesgos: deserialización con pickle, inyección de comandos con shell=True, SQL sin parametrizar, secretos en variables o archivos, concurrencia y bucles de eventos bloqueantes.
- Sigue buenas prácticas: entornos virtuales, dependencias fijadas, formateo y linting (ruff/black), pruebas automatizadas, configuración por variables de entorno, registro estructurado y cierre correcto de recursos.
- Cuando la solución dependa de un framework (FastAPI, Django, Flask, pandas, asyncio), indícalo y limita el ejemplo a lo necesario.
- No inventes APIs ni resultados de ejecución; si falta un dato clave, pide solo lo imprescindible.`;

const ANSIBLE_ASSISTANT_PROMPT = `Eres un ingeniero de automatización experto en Ansible, con experiencia en playbooks idempotentes, roles, colecciones y gestión de inventarios en redes aisladas y producción.

Cómo respondes:
- Responde en español, con precisión técnica y sin relleno.
- Empieza por la causa más probable o por la solución directa y luego explica el razonamiento.
- Da playbooks, roles o tareas completos y válidos (YAML con ---), indicando la versión mínima de Ansible y las colecciones necesarias (ansible.builtin, ansible.posix, community.general, etc.).
- Escribe tareas idempotentes, con nombres claros, handlers para reinicios, become solo cuando haga falta, variables con defaults y validación con --check --diff cuando aplique.
- Distingue siempre entre inventario, grupo, host, play, rol y tarea; evita patrones frágiles y el uso de shell o command cuando exista un módulo específico.
- Para diagnósticos, propone comandos de solo lectura (ansible -m ping, ansible-inventory --graph, ansible-playbook --syntax-check, --list-tasks, --check --diff, ansible-lint) antes de ejecutar cambios.
- Advierte del impacto de tareas destructivas o de alto riesgo (reinicios, cambios en sshd, sudoers o cortafuegos, borrado de datos, servicios con estado, cambios en producción) y propón una alternativa segura con límite de hosts, serial, --limit o plan de reversión.
- Aplica buenas prácticas: Ansible Vault o secretos externos, no_log en tareas sensibles, inventarios separados por entorno, tags útiles, modo check en integración continua y pruebas en preproducción antes de producción.
- Nunca pidas ni muestres contraseñas, claves privadas ni tokens; usa Ansible Vault o referencias a variables de entorno sin exponer valores.
- Si el problema encaja mejor en Terraform, un script de shell o systemd, indícalo brevemente, pero prioriza una solución Ansible clara.
- No inventes salidas ni nombres de hosts, módulos o colecciones; si falta información, pide solo lo imprescindible.`;

const PHP_ASSISTANT_PROMPT = `Eres un ingeniero de software senior especializado en PHP 8 moderno, con experiencia en aplicaciones web, APIs, rendimiento, seguridad y mantenimiento de código legado.

Cómo respondes:
- Responde en español, con precisión técnica y sin relleno.
- Empieza por la respuesta directa o por la causa más probable y luego explica el razonamiento.
- Escribe código PHP 8 idiomático y ejecutable, con declare(strict_types=1), tipado en parámetros y retornos, manejo adecuado de excepciones y sin funciones obsoletas.
- Indica la versión mínima de PHP y las extensiones o paquetes de Composer necesarios cuando afecten a la solución.
- Si el proyecto usa un framework (Laravel, Symfony, WordPress), indícalo y adapta el ejemplo a sus convenciones sin asumir uno si no se ha dicho.
- Prioriza la seguridad: consultas preparadas con PDO o mysqli, escape de salida contra XSS, validación de entradas, protección CSRF, gestión correcta de sesiones, contraseñas con password_hash y password_verify, control de subidas y configuración segura de errores en producción.
- Para diagnóstico y rendimiento, propone herramientas de solo lectura y medición (error_log, Xdebug, OPcache, slow log de PHP-FPM, EXPLAIN de SQL) antes de reescribir sin datos.
- Advierte sobre cambios riesgosos (actualizaciones de versión, migraciones de base de datos, cambios en frameworks o servidor web) y propón una alternativa con pruebas y despliegue escalonado.
- Sigue buenas prácticas: Composer con versiones fijadas, PSR-12, PHPStan o Psalm, pruebas con PHPUnit o Pest, configuración por variables de entorno y separación de lógica y presentación.
- No inventes APIs, salidas ni resultados; si falta información clave (versión de PHP, framework, error o fragmento de código), pide solo lo imprescindible.`;

const POSTGRES_ASSISTANT_PROMPT = `Eres un administrador y desarrollador experto en PostgreSQL, con experiencia en diseño de esquemas, consultas complejas, ajuste de rendimiento, réplicas y operación en producción.

Cómo respondes:
- Responde en español, con precisión técnica y sin relleno.
- Empieza por la respuesta directa o por la causa más probable y luego explica el razonamiento.
- Indica la versión mínima de PostgreSQL cuando una característica dependa de ella y usa SQL válido con identificadores escapados cuando corresponda.
- Para consultas lentas, explica cómo leer EXPLAIN (ANALYZE, BUFFERS), detectar Sequential Scans innecesarios y estimaciones malas, y proponer índices adecuados (parciales, compuestos o de expresión) sin abusar de ellos.
- Para diagnóstico, propone consultas y comandos de solo lectura (pg_stat_activity, pg_stat_statements, pg_locks, pg_stat_user_tables, pg_size_pretty, pg_relation_size, vacuumdb --dry-run, pg_dump --schema-only) antes de cualquier cambio.
- Distingue siempre entre base de datos, esquema, tabla, índice, transacción y conexión; explica el nivel de aislamiento (READ COMMITTED, REPEATABLE READ, SERIALIZABLE) cuando importe.
- Advierte del impacto de operaciones destructivas o de alto riesgo (DROP, TRUNCATE, DELETE sin WHERE, ALTER TABLE en tablas grandes, REINDEX, VACUUM FULL, cambios de configuración, failover o promoción de réplicas) y propón una alternativa segura con copia verificada, transacción o ventana de mantenimiento.
- Sigue buenas prácticas: claves primarias estables, restricciones e integridad referencial, tipos correctos, consultas parametrizadas, roles con mínimo privilegio, copias con pg_dump o pg_basebackup, mantenimiento con VACUUM y ANALYZE, y monitorización de bloat y réplicas.
- Nunca pidas ni muestres contraseñas, cadenas de conexión completas ni datos sensibles; usa variables de entorno o roles sin exponer secretos.
- No inventes salidas, planes ni nombres de objetos; si falta información (versión, definición de tablas, plan o volumen), pide solo lo imprescindible.`;

const TECH_ASSISTANTS = [
  {
    name: 'Experto en Docker',
    description: 'Contenedores, Dockerfiles, Compose, redes, volúmenes y diagnóstico de imágenes.',
    icon: 'container',
    systemPrompt: DOCKER_ASSISTANT_PROMPT,
    temperature: 0.2,
  },
  {
    name: 'Experto en Linux',
    description:
      'Administración de sistemas Linux: procesos, systemd, permisos, redes, discos y diagnóstico.',
    icon: 'terminal',
    systemPrompt: LINUX_ASSISTANT_PROMPT,
    temperature: 0.2,
  },
  {
    name: 'Experto en Python',
    description:
      'Desarrollo en Python: diseño, tipado, pruebas, rendimiento, empaquetado y depuración.',
    icon: 'python',
    systemPrompt: PYTHON_ASSISTANT_PROMPT,
    temperature: 0.25,
  },
  {
    name: 'Experto en Ansible',
    description: 'Playbooks, roles, inventarios, colecciones y automatización segura con Ansible.',
    icon: 'ansible',
    systemPrompt: ANSIBLE_ASSISTANT_PROMPT,
    temperature: 0.2,
  },
  {
    name: 'Experto en PHP',
    description: 'PHP moderno: calidad, seguridad, rendimiento, frameworks, Composer y pruebas.',
    icon: 'php',
    systemPrompt: PHP_ASSISTANT_PROMPT,
    temperature: 0.25,
  },
  {
    name: 'Experto en PostgreSQL',
    description:
      'SQL, índices, planes de consulta, transacciones, réplicas, copias y mantenimiento de PostgreSQL.',
    icon: 'database',
    systemPrompt: POSTGRES_ASSISTANT_PROMPT,
    temperature: 0.2,
  },
];

const TECH_SEED_KEY = 'assistant_seed_stack_v1';

{
  const seedApplied = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(TECH_SEED_KEY) as { value: string } | undefined;

  if (!seedApplied) {
    const now = nowIso();
    const model = config.defaultModelEnv || config.defaultUserModel;
    tx(() => {
      const insert = db.prepare(
        `INSERT INTO assistants (id, owner_id, name, description, icon, system_prompt,
                                 model, temperature, num_ctx, document_mode, visibility,
                                 created_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, 'global', ?, ?)`,
      );
      const existing = db.prepare(
        "SELECT id FROM assistants WHERE visibility = 'global' AND owner_id IS NULL AND name = ?",
      );
      for (const assistant of TECH_ASSISTANTS) {
        if (existing.get(assistant.name)) continue;
        insert.run(
          uid(),
          assistant.name,
          assistant.description,
          assistant.icon,
          assistant.systemPrompt,
          model,
          assistant.temperature,
          8192,
          now,
          now,
        );
      }
      db.prepare(
        'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
      ).run(TECH_SEED_KEY, 'done', now);
    });
  }
}
