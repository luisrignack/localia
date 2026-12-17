import { existsSync, readFileSync } from 'node:fs';
import { Client, Filter, InvalidCredentialsError, SizeLimitExceededError } from 'ldapts';
import { config } from './config.ts';

export interface LdapProfile {
  username: string;
  displayName: string;
  email: string | null;
}

/**
 * El directorio no responde o está mal configurado. Se distingue de unas
 * credenciales incorrectas para no confundir al usuario ni romper el login
 * local del administrador.
 */
export class LdapUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'LdapUnavailableError';
  }
}

let cachedCa: Buffer | null = null;

function ca(): Buffer | undefined {
  if (!config.ldap.tlsCaFile) return undefined;
  if (cachedCa) return cachedCa;
  if (!existsSync(config.ldap.tlsCaFile)) {
    throw new LdapUnavailableError(`No se encuentra la CA de LDAP: ${config.ldap.tlsCaFile}`);
  }
  cachedCa = readFileSync(config.ldap.tlsCaFile);
  return cachedCa;
}

function createClient(): Client {
  return new Client({
    url: config.ldap.url,
    timeout: config.ldap.timeoutMs,
    connectTimeout: config.ldap.connectTimeoutMs,
    tlsOptions: config.ldap.url.startsWith('ldaps://')
      ? { ca: ca(), rejectUnauthorized: config.ldap.tlsRejectUnauthorized }
      : undefined,
  });
}

function firstValue(value: unknown): string {
  if (Array.isArray(value)) return value.length ? String(value[0]) : '';
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  return value === undefined || value === null ? '' : String(value);
}

/**
 * Filtro de búsqueda del usuario. `Filter.escape` neutraliza los caracteres
 * especiales de LDAP para que el nombre no pueda alterar la consulta.
 * Con `subany` el nombre se busca como subcadena, sin escapar los comodines
 * que añadimos nosotros.
 */
export function ldapUserFilter(username: string): string {
  const { attrUsername, userSearchClass, userSearchBehavior } = config.ldap;
  const escaped = Filter.escape(username);
  const value = userSearchBehavior === 'subany' ? `*${escaped}*` : escaped;
  return `(&(objectClass=${Filter.escape(userSearchClass)})(${attrUsername}=${value}))`;
}

function displayName(entry: Record<string, unknown>, username: string): string {
  const given = firstValue(entry[config.ldap.attrFirstName]).trim();
  const family = firstValue(entry[config.ldap.attrLastName]).trim();
  const full = [given, family].filter(Boolean).join(' ');
  return (full || given || family || username).slice(0, 60);
}

function isInvalidCredentials(err: unknown): boolean {
  if (err instanceof InvalidCredentialsError) return true;
  const code = (err as { code?: string | number } | null)?.code;
  // 49 = invalidCredentials en LDAP.
  return code === 49 || code === '49';
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Busca la cuenta con la cuenta de servicio. Reintenta ante fallos de red
 * (LDAP_RETRIES) y devuelve null si no hay una única coincidencia: con
 * `subany`, una búsqueda ambigua no puede identificar al usuario.
 */
async function findUserEntry(username: string): Promise<Record<string, unknown> | null> {
  const attempts = config.ldap.retries + 1;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const search = createClient();
    try {
      if (config.ldap.bindDn) await search.bind(config.ldap.bindDn, config.ldap.bindPassword);

      const { searchEntries } = await search.search(config.ldap.userBaseDn, {
        scope: config.ldap.userSearchScope,
        filter: ldapUserFilter(username),
        sizeLimit: config.ldap.querySizeLimit,
        ...(config.ldap.queryTimeLimitSeconds > 0
          ? { timeLimit: config.ldap.queryTimeLimitSeconds }
          : {}),
        attributes: [
          config.ldap.attrUsername,
          config.ldap.attrFirstName,
          config.ldap.attrLastName,
          config.ldap.attrEmail,
        ],
      });

      return searchEntries.length === 1
        ? (searchEntries[0] as unknown as Record<string, unknown>)
        : null;
    } catch (err) {
      // El directorio devuelve más coincidencias de las pedidas: es ambiguo.
      if (err instanceof SizeLimitExceededError) return null;
      lastError = err;
      if (attempt < attempts - 1) await delay(250 * (attempt + 1));
    } finally {
      await search.unbind().catch(() => undefined);
    }
  }

  throw new LdapUnavailableError(
    `No se pudo consultar el directorio LDAP: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    { cause: lastError },
  );
}

/**
 * Autentica contra el directorio: busca el usuario con la cuenta de servicio
 * y después comprueba su contraseña con un bind propio. Devuelve null cuando
 * las credenciales no son válidas y lanza LdapUnavailableError si el
 * directorio no responde.
 */
export async function authenticateLdap(
  username: string,
  password: string,
): Promise<LdapProfile | null> {
  if (!config.ldap.enabled) return null;
  if (!username || !password) return null;

  const entry = await findUserEntry(username);
  if (!entry) return null;

  const dn = String(entry.dn ?? '');
  if (!dn) return null;

  const user = createClient();
  try {
    await user.bind(dn, password);
  } catch (err) {
    if (isInvalidCredentials(err)) return null;
    // Un fallo de red durante el bind no debe revelar si el usuario existe.
    if (err instanceof Error && /timeout|ECONN|socket|closed/i.test(err.message)) {
      throw new LdapUnavailableError(
        `No se pudo validar la contraseña en el directorio LDAP: ${err.message}`,
        { cause: err },
      );
    }
    return null;
  } finally {
    await user.unbind().catch(() => undefined);
  }

  const email = firstValue(entry[config.ldap.attrEmail]).trim();
  return {
    username: firstValue(entry[config.ldap.attrUsername]).trim() || username,
    displayName: displayName(entry, username),
    email: email || null,
  };
}
