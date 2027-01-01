import { buildApp } from './app.ts';
import { activeStreams } from './routes/conversation-helpers.ts';
import { config } from './config.ts';
import { db } from './db.ts';
import {
  deleteExpiredSessions,
  deleteIdleSessions,
  pruneAudit,
  pruneExpiredShares,
  pruneExpiredMfaChallenges,
  pruneLoginAttempts,
  pruneUnattachedAttachments,
} from './store.ts';

const app = await buildApp();

const removed = deleteExpiredSessions();

function sweepData(): void {
  try {
    // Archivos subidos que nunca se enviaron (la pestaña se cerró, por ejemplo).
    const orphans = pruneUnattachedAttachments(config.attachmentOrphanHours);
    if (orphans > 0) app.log.info(`Archivos adjuntos sin usar eliminados: ${orphans}`);

    const expiredShares = pruneExpiredShares();
    if (expiredShares > 0) app.log.info(`Enlaces públicos vencidos limpiados: ${expiredShares}`);

    const expiredMfa = pruneExpiredMfaChallenges();
    if (expiredMfa > 0) app.log.info(`Desafíos MFA vencidos eliminados: ${expiredMfa}`);

    const oldAttempts = pruneLoginAttempts(config.loginAttemptRetentionDays);
    if (oldAttempts > 0) app.log.info(`Intentos de login antiguos eliminados: ${oldAttempts}`);

    const oldAudit = pruneAudit(config.auditRetentionDays);
    if (oldAudit > 0) app.log.info(`Registros de auditoría antiguos eliminados: ${oldAudit}`);
  } catch (err) {
    app.log.error({ err }, 'no se pudieron limpiar los datos antiguos');
  }
}

sweepData();

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Las sesiones caducadas o sin actividad se limpian al arrancar y cada hora,
// para que la tabla no crezca sin límite en procesos de larga vida.
const SESSION_SWEEP_MS = 60 * 60 * 1000;
const sweep = setInterval(() => {
  try {
    const count = deleteExpiredSessions();
    if (count > 0) app.log.info(`Sesiones expiradas eliminadas: ${count}`);
    const idle = deleteIdleSessions(config.sessionIdleHours);
    if (idle > 0) app.log.info(`Sesiones inactivas eliminadas: ${idle}`);
    pruneExpiredMfaChallenges();
  } catch (err) {
    app.log.error({ err }, 'no se pudieron limpiar las sesiones expiradas');
  }
  sweepData();
}, SESSION_SWEEP_MS);
sweep.unref();

if (removed > 0) app.log.info(`Sesiones expiradas eliminadas: ${removed}`);
app.log.info(`Ollama: ${config.ollamaUrl} · modelos: ${config.modelPattern}`);
if (config.ldap.enabled) {
  app.log.info(`LDAP: ${config.ldap.url} · base ${config.ldap.userBaseDn}`);
  if (config.ldap.url.startsWith('ldaps://') && !config.ldap.tlsRejectUnauthorized) {
    app.log.warn(
      'LDAP_TLS_REJECT_UNAUTHORIZED=0: no se valida el certificado del directorio LDAP.',
    );
  }
}
const scheme = config.https ? 'https' : 'http';
app.log.info(`IA Local escuchando en ${scheme}://${config.host}:${config.port}`);

if (config.https && !config.cookieSecure) {
  app.log.warn(
    'HTTPS activo pero COOKIE_SECURE=0: las cookies de sesión viajarán sin la marca Secure.',
  );
}
// Secretos: avisa si .env puede leerlo otro usuario de la máquina.
if (config.envFileMode !== null && (config.envFileMode & 0o077) !== 0) {
  app.log.warn('.env es legible por grupo u otros. Ejecuta: chmod 600 .env');
}
if (config.ldap.enabled && !config.ldap.bindPassword) {
  app.log.warn('LDAP activo sin contraseña de servicio (LDAP_BIND_PASSWORD vacía).');
}
if (process.env.NODE_ENV === 'production' && !config.encryptedVolume) {
  app.log.warn(
    'ENCRYPTED_VOLUME no está activo: los datos en reposo (localia.db, adjuntos y documentos) no están declarados como cifrados. Cifra el volumen con LUKS/dm-crypt o usa SQLCipher y define ENCRYPTED_VOLUME=1.',
  );
}
if (
  !config.https &&
  config.host !== '127.0.0.1' &&
  config.host !== 'localhost' &&
  !config.cookieSecure
) {
  app.log.warn('Expuesto en red sin HTTPS. Usa un proxy con TLS y activa COOKIE_SECURE=1.');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    app.log.info(`Cerrando por ${signal}…`);
    // Espera a que terminen las generaciones en curso (hasta 30 s) antes de
    // cerrar, para no cortar respuestas a mitad.
    const deadline = Date.now() + 30_000;
    while (activeStreams.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (activeStreams.size > 0) {
      app.log.warn(`Se cierra con ${activeStreams.size} generación(es) en curso`);
    }
    try {
      await app.close();
      db.close();
    } finally {
      process.exit(0);
    }
  });
}
