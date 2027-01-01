import Fastify, { type FastifyInstance } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { config } from './config.ts';
import ipaddr from 'ipaddr.js';
import { requestSerializer } from './logging.ts';
import { securityPlugin } from './security.ts';
import { HttpError } from './errors.ts';
import authRoutes from './routes/auth.ts';
import modelRoutes from './routes/models.ts';
import conversationRoutes from './routes/conversations.ts';
import assistantRoutes from './routes/assistants.ts';
import adminRoutes from './routes/admin.ts';
import documentRoutes from './routes/documents.ts';
import attachmentRoutes from './routes/attachments.ts';
import platformRoutes from './routes/platform.ts';
import openaiRoutes from './routes/openai.ts';

const TRUSTED_PROXY_RANGES = new Set(['private', 'loopback', 'linkLocal', 'uniqueLocal']);

export function isTrustedProxyAddress(address: string): boolean {
  try {
    const ip = ipaddr.parse(address.replace(/^::ffff:/, ''));
    // Solo se confía en loopback, rangos privados, enlace local o únicos
    // locales (RFC1918/RFC4193). No se confía en rangos reservados,
    // documentación, benchmarking ni CGNAT.
    return TRUSTED_PROXY_RANGES.has(ip.range());
  } catch {
    return false;
  }
}

export function trustProxyHop(address: string, hop: number): boolean {
  return hop < config.trustProxy && isTrustedProxyAddress(address);
}

export async function buildApp(): Promise<FastifyInstance> {
  let https: { cert: Buffer; key: Buffer } | undefined;
  if (config.https) {
    for (const file of [config.tlsCertFile, config.tlsKeyFile]) {
      if (!existsSync(file)) throw new Error(`No se encuentra el archivo TLS: ${file}`);
    }
    https = {
      cert: readFileSync(config.tlsCertFile),
      key: readFileSync(config.tlsKeyFile),
    };
  }

  const options = {
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // Nunca escribir en los logs el token de un enlace público.
      serializers: { req: requestSerializer },
    },
    bodyLimit: config.maxBodyBytes,
    // Confía como máximo en TRUST_PROXY saltos, y solo si cada salto viene de
    // una dirección privada/loopback (el contenedor de Nginx o localhost).
    // Así un cliente externo no puede inyectar X-Forwarded-For para suplantar
    // su IP.
    trustProxy: config.trustProxy > 0 ? trustProxyHop : false,
    requestTimeout: 0,
    connectionTimeout: 0,
    keepAliveTimeout: 72_000,
  };

  // Fastify tipa distinto las instancias HTTP y HTTPS, pero el resto de la app
  // usa solo la interfaz común.
  const app = (https ? Fastify({ ...options, https }) : Fastify(options)) as FastifyInstance;

  await app.register(fastifyCookie);

  // Los archivos subidos llegan como bytes en bruto; el límite de esa ruta
  // se define aparte porque supera el de una petición JSON normal.
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) =>
    done(null, body),
  );

  securityPlugin(app);

  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
    errorResponseBuilder: () =>
      Object.assign(new Error('Demasiadas peticiones. Espera un momento.'), { statusCode: 429 }),
  });

  await app.register(helmet, {
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // Shiki aplica colores con atributos style en línea.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof z.ZodError) {
      const issue = err.issues[0];
      return reply.code(400).send({
        error: issue?.message ?? 'Datos inválidos',
        field: issue?.path?.join('.') ?? null,
      });
    }

    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.message });
    }

    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      if (status === 429)
        return reply.code(429).send({ error: 'Demasiadas peticiones. Espera un momento.' });
      return reply
        .code(status)
        .send({ error: err instanceof Error ? err.message : 'Petición inválida' });
    }

    req.log.error(err);
    return reply.code(500).send({ error: 'Error interno del servidor' });
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Ruta no encontrada' });

    const index = join(config.webDir, 'index.html');
    if (req.method === 'GET' && existsSync(index)) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'No encontrado' });
  });

  if (existsSync(config.webDir)) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      prefix: '/',
      index: ['index.html'],
      cacheControl: false,
      setHeaders: (reply, filePath) => {
        // Los assets de Vite llevan hash en el nombre; el HTML nunca se cachea.
        // @fastify/static 10 entrega la FastifyReply, no el ServerResponse.
        if (/[\\/]assets[\\/]/.test(filePath)) {
          reply.header('cache-control', 'public, max-age=31536000, immutable');
        } else {
          reply.header('cache-control', 'no-cache');
        }
      },
    });
  }

  await app.register(authRoutes);
  await app.register(modelRoutes);
  await app.register(conversationRoutes);
  await app.register(assistantRoutes);
  await app.register(adminRoutes);
  await app.register(documentRoutes);
  await app.register(attachmentRoutes);
  await app.register(platformRoutes);
  await app.register(openaiRoutes);

  return app;
}
