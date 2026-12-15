import { buildApp } from './app.ts';
import { config } from './config.ts';
import { db } from './db.ts';
import { deleteExpiredSessions, pruneUnattachedAttachments } from './store.ts';

const app = await buildApp();

const removed = deleteExpiredSessions();

// Archivos subidos que nunca se enviaron (la pestaña se cerró, por ejemplo).
try {
  const orphans = pruneUnattachedAttachments(24);
  if (orphans > 0) app.log.info(`Archivos adjuntos sin usar eliminados: ${orphans}`);
} catch (err) {
  app.log.error({ err }, 'no se pudieron limpiar los archivos adjuntos sin usar');
}

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Las sesiones caducadas se limpian al arrancar y cada 6 horas, para que la
// tabla no crezca sin límite en procesos de larga vida.
const SESSION_SWEEP_MS = 6 * 60 * 60 * 1000;
const sweep = setInterval(() => {
  try {
    const count = deleteExpiredSessions();
    if (count > 0) app.log.info(`Sesiones expiradas eliminadas: ${count}`);
  } catch (err) {
    app.log.error({ err }, 'no se pudieron limpiar las sesiones expiradas');
  }
}, SESSION_SWEEP_MS);
sweep.unref();

if (removed > 0) app.log.info(`Sesiones expiradas eliminadas: ${removed}`);
app.log.info(`Ollama: ${config.ollamaUrl} · modelos: ${config.modelPattern}`);
if (config.ldap.enabled) {
  app.log.info(`LDAP: ${config.ldap.url} · base ${config.ldap.userBaseDn}`);
  if (config.ldap.url.startsWith('ldaps://') && !config.ldap.tlsRejectUnauthorized) {
    app.log.warn('LDAP_TLS_REJECT_UNAUTHORIZED=0: no se valida el certificado del directorio LDAP.');
  }
}
const scheme = config.https ? 'https' : 'http';
app.log.info(`IA Local escuchando en ${scheme}://${config.host}:${config.port}`);

if (config.https && !config.cookieSecure) {
  app.log.warn('HTTPS activo pero COOKIE_SECURE=0: las cookies de sesión viajarán sin la marca Secure.');
}
if (!config.https && config.host !== '127.0.0.1' && config.host !== 'localhost' && !config.cookieSecure) {
  app.log.warn('Expuesto en red sin HTTPS. Usa un proxy con TLS y activa COOKIE_SECURE=1.');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    app.log.info(`Cerrando por ${signal}…`);
    try {
      await app.close();
      db.close();
    } finally {
      process.exit(0);
    }
  });
}
