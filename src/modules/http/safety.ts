import dns from 'dns/promises';
import net from 'net';

export interface UrlSafetyResult {
  allowed: boolean;
  reason?: string;
  outcomeClass?: 'DESTINATION_BLOCKED' | 'UNSAFE_REDIRECT';
  resolvedIps?: string[];
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + parts[3]) >>> 0;
}

function inCidrV4(ip: string, base: string, maskBits: number): boolean {
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const v4 = ip.slice(7);
    if (net.isIPv4(v4)) return isBlockedIpAddress(v4);
  }

  if (net.isIPv4(ip)) {
    return (
      inCidrV4(ip, '0.0.0.0', 8) || // Unspecified
      inCidrV4(ip, '10.0.0.0', 8) || // RFC 1918
      inCidrV4(ip, '100.64.0.0', 10) || // CGNAT
      inCidrV4(ip, '127.0.0.0', 8) || // Loopback
      inCidrV4(ip, '169.254.0.0', 16) || // Link-local & cloud metadata 169.254.169.254
      inCidrV4(ip, '172.16.0.0', 12) || // RFC 1918
      inCidrV4(ip, '192.168.0.0', 16) || // RFC 1918
      inCidrV4(ip, '224.0.0.0', 4) || // Multicast
      inCidrV4(ip, '240.0.0.0', 4) // Reserved
    );
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'postgres',
  'zadloop-postgres',
]);

export async function validateOutboundUrl(
  rawUrl: string,
  isRedirect = false
): Promise<UrlSafetyResult> {
  const outcomeClass = isRedirect ? 'UNSAFE_REDIRECT' : 'DESTINATION_BLOCKED';
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'Malformed URL', outcomeClass };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { allowed: false, reason: `Disallowed protocol: ${parsed.protocol}`, outcomeClass };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'URL userinfo credentials are prohibited', outcomeClass };
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
  if (port !== 443 && port !== 80) {
    return { allowed: false, reason: `Disallowed port: ${port}`, outcomeClass };
  }

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    return { allowed: false, reason: `Blocked internal hostname: ${host}`, outcomeClass };
  }

  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      return { allowed: false, reason: `Blocked non-public IP literal: ${host}`, outcomeClass };
    }
    return { allowed: true, resolvedIps: [host] };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      return { allowed: false, reason: 'DNS returned zero addresses', outcomeClass };
    }
    const ips = records.map((r) => r.address);
    for (const ip of ips) {
      if (isBlockedIpAddress(ip)) {
        return {
          allowed: false,
          reason: `DNS resolved ${host} to blocked internal IP ${ip}`,
          outcomeClass,
          resolvedIps: ips,
        };
      }
    }
    return { allowed: true, resolvedIps: ips };
  } catch {
    return { allowed: false, reason: `DNS lookup failed for ${host}`, outcomeClass };
  }
}

export async function validateDestinationUrl(rawUrl: string): Promise<{
  safe: boolean;
  reasonCode?: string;
  message?: string;
}> {
  const res = await validateOutboundUrl(rawUrl, false);
  return {
    safe: res.allowed,
    reasonCode: res.outcomeClass,
    message: res.reason,
  };
}

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'api_key',
  'apikey',
  'key',
  'secret',
  'password',
  'auth',
  'session',
  'cookie',
  'email',
]);

export function redactUrlForLogs(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.username = '';
    u.password = '';
    for (const key of Array.from(u.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        u.searchParams.set(key, '[REDACTED]');
      }
    }
    return u.toString();
  } catch {
    return '[INVALID_URL]';
  }
}
