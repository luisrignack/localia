/**
 * Los enlaces públicos usan el token de la URL como credencial bearer. Ni los
 * logs de Fastify ni los de Nginx deben conservarlo: cualquiera con acceso a
 * los logs podría abrir conversaciones compartidas.
 */
export function redactUrl(url: string): string {
  if (!url) return url;
  return (
    url
      .replace(/^(\/api\/shared\/)[^/?#]+/, '$1[redacted]')
      // Por si algún día el token viaja en la query en vez de en la ruta.
      .replace(/([?&](?:token|share_token)=)[^&#]+/gi, '$1[redacted]')
  );
}

interface RequestLike {
  method?: string;
  url?: string;
  hostname?: string;
  ip?: string;
  socket?: { remotePort?: number };
}

/** Serializador de peticiones para el logger de Fastify. */
export function requestSerializer(req: RequestLike): Record<string, unknown> {
  return {
    method: req.method,
    url: redactUrl(req.url ?? ''),
    hostname: req.hostname,
    remoteAddress: req.ip,
    remotePort: req.socket?.remotePort,
  };
}
