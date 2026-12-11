import { buildApp } from './app.ts';
import { config } from './config.ts';
import { db } from './db.ts';
import { deleteExpiredSessions } from './store.ts';

const app = await buildApp();

const removed = deleteExpiredSessions();

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

if (removed > 0) app.log.info(`Sesiones expiradas eliminadas: ${removed}`);
app.log.info(`Ollama: ${config.ollamaUrl} · modelos: ${config.modelPattern}`);
app.log.info(`IA Local escuchando en http://${config.host}:${config.port}`);

if (config.host !== '127.0.0.1' && config.host !== 'localhost' && !config.cookieSecure) {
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
