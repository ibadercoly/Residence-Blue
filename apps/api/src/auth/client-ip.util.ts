import { Request } from 'express';
import * as net from 'net';

type TrustedProxyRule =
  | { kind: 'exact'; ip: string }
  | { kind: 'cidr4'; networkInt: number; maskInt: number };

/**
 * Normalise une adresse IP (retire les crochets IPv6, le préfixe ::ffff:, la zone réseau ou le port IPv4)
 * et valide son format avec net.isIP. Retourne 'unknown' si la chaîne est invalide.
 */
export function normalizeIp(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') {
    return 'unknown';
  }
  let candidate = raw.trim();
  if (!candidate) {
    return 'unknown';
  }

  // Retire d'éventuels crochets [::1]:1234
  if (candidate.startsWith('[')) {
    const closeIdx = candidate.indexOf(']');
    if (closeIdx > 1) {
      candidate = candidate.slice(1, closeIdx);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // Retire :port sur IPv4
    candidate = candidate.slice(0, candidate.lastIndexOf(':'));
  }

  // Retire l'identifiant de zone IPv6 éventuel (%eth0)
  const zoneIdx = candidate.indexOf('%');
  if (zoneIdx !== -1) {
    candidate = candidate.slice(0, zoneIdx);
  }

  // Convertit une IPv4 mappée en IPv6 (::ffff:192.168.1.5 -> 192.168.1.5)
  if (/^::ffff:/i.test(candidate)) {
    const mappedV4 = candidate.slice(7);
    if (net.isIPv4(mappedV4)) {
      candidate = mappedV4;
    }
  }

  const version = net.isIP(candidate);
  if (version === 0) {
    return 'unknown';
  }
  return version === 6 ? candidate.toLowerCase() : candidate;
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number(p));
  return (
    ((parts[0] << 24) >>> 0) +
    ((parts[1] << 16) >>> 0) +
    ((parts[2] << 8) >>> 0) +
    (parts[3] >>> 0)
  ) >>> 0;
}

function buildIpv4CidrRule(cidr: string): TrustedProxyRule | null {
  const slashIdx = cidr.indexOf('/');
  if (slashIdx === -1) return null;
  const baseIp = normalizeIp(cidr.slice(0, slashIdx));
  const prefixLen = Number(cidr.slice(slashIdx + 1));
  if (
    !net.isIPv4(baseIp) ||
    !Number.isInteger(prefixLen) ||
    prefixLen < 0 ||
    prefixLen > 32
  ) {
    return null;
  }
  const maskInt = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  const networkInt = (ipv4ToInt(baseIp) & maskInt) >>> 0;
  return { kind: 'cidr4', networkInt, maskInt };
}

/**
 * Parse TRUSTED_PROXIES (liste séparée par des virgules d'IP, de CIDR IPv4 ou du mot-clé 'loopback').
 * Valeur par défaut sûre (fail-closed) : liste vide = aucun proxy n'est cru par défaut.
 */
export function parseTrustedProxies(rawEnv?: string): TrustedProxyRule[] {
  const raw = rawEnv !== undefined ? rawEnv : process.env.TRUSTED_PROXIES || '';
  const tokens = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const rules: TrustedProxyRule[] = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower === 'loopback') {
      const loRule = buildIpv4CidrRule('127.0.0.0/8');
      if (loRule) rules.push(loRule);
      rules.push({ kind: 'exact', ip: '::1' });
      continue;
    }
    if (token.includes('/')) {
      const cidrRule = buildIpv4CidrRule(token);
      if (cidrRule) rules.push(cidrRule);
      continue;
    }
    const normalized = normalizeIp(token);
    if (normalized !== 'unknown') {
      rules.push({ kind: 'exact', ip: normalized });
    }
  }
  return rules;
}

export function isTrustedProxyIp(ip: string, rules: TrustedProxyRule[]): boolean {
  if (!ip || ip === 'unknown' || rules.length === 0) {
    return false;
  }
  const isV4 = net.isIPv4(ip);
  const ipInt = isV4 ? ipv4ToInt(ip) : 0;

  for (const rule of rules) {
    if (rule.kind === 'exact' && rule.ip === ip) {
      return true;
    }
    if (rule.kind === 'cidr4' && isV4) {
      if (((ipInt & rule.maskInt) >>> 0) === rule.networkInt) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Configuration à passer à Express app.set('trust proxy', ...).
 * Retourne false par défaut si TRUSTED_PROXIES n'est pas configuré.
 */
export function resolveExpressTrustProxySetting(
  rawEnv?: string,
): boolean | string[] {
  const raw = rawEnv !== undefined ? rawEnv : process.env.TRUSTED_PROXIES || '';
  const tokens = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return tokens.length > 0 ? tokens : false;
}

/**
 * Détermine l'adresse IP réelle du client HTTP :
 * - Par défaut, ou si le pair TCP direct n'est pas un proxy de confiance, ignore tout en-tête X-Forwarded-For / X-Real-IP.
 * - Si le pair TCP direct appartient à TRUSTED_PROXIES, parcourt X-Forwarded-For de droite à gauche
 *   en sautant les proxys de confiance pour retenir la première IP client authentique.
 */
export function resolveClientIp(
  req: Pick<Request, 'headers' | 'socket' | 'ip'>,
  trustedProxiesRaw?: string,
): string {
  const directIp = normalizeIp(req?.socket?.remoteAddress || req?.ip);
  const rules = parseTrustedProxies(trustedProxiesRaw);

  if (rules.length === 0 || directIp === 'unknown' || !isTrustedProxyIp(directIp, rules)) {
    return directIp;
  }

  const forwardedHeader = req?.headers?.['x-forwarded-for'];
  const forwardedRaw = Array.isArray(forwardedHeader)
    ? forwardedHeader.join(',')
    : forwardedHeader;

  if (typeof forwardedRaw === 'string' && forwardedRaw.trim().length > 0) {
    const chain = forwardedRaw
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);

    // Lecture de droite à gauche (le proxy de confiance ajoute l'IP réelle à droite)
    for (let i = chain.length - 1; i >= 0; i--) {
      const candidate = normalizeIp(chain[i]);
      if (candidate === 'unknown') {
        // Entrée invalide rencontrée avant une IP non-proxy : repli sûr sur le pair TCP direct
        return directIp;
      }
      if (!isTrustedProxyIp(candidate, rules)) {
        return candidate;
      }
    }
    return directIp;
  }

  const realIpHeader = req?.headers?.['x-real-ip'];
  const realIpRaw = Array.isArray(realIpHeader) ? realIpHeader[0] : realIpHeader;
  const normalizedRealIp = normalizeIp(realIpRaw);
  if (normalizedRealIp !== 'unknown') {
    return normalizedRealIp;
  }

  return directIp;
}
