import { createHash } from 'crypto';
import { governedFetch } from './client.ts';

export interface RobotsCheckResult {
  state: 'allowed' | 'disallowed' | 'unreachable';
  sha256: string | null;
  matchedRule?: string;
}

/**
 * RFC 9309 lightweight deterministic robots.txt evaluator for ZadLoopJobDiscovery / *.
 */
export function evaluateRobotsTxt(robotsText: string, pathAndQuery: string): {
  allowed: boolean;
  matchedRule?: string;
} {
  const lines = robotsText.split(/\r?\n/);
  let inApplicableGroup = false;
  const rules: Array<{ type: 'allow' | 'disallow'; pattern: string }> = [];

  for (const rawLine of lines) {
    const clean = rawLine.split('#')[0].trim();
    if (!clean) continue;
    const idx = clean.indexOf(':');
    if (idx === -1) continue;
    const key = clean.slice(0, idx).trim().toLowerCase();
    const val = clean.slice(idx + 1).trim();

    if (key === 'user-agent') {
      const ua = val.toLowerCase();
      inApplicableGroup = ua === '*' || ua.includes('zadloop');
    } else if (inApplicableGroup && (key === 'disallow' || key === 'allow')) {
      if (val !== '') {
        rules.push({ type: key, pattern: val });
      }
    }
  }

  // RFC 9309 longest-match precedence; Allow wins ties
  let bestMatch: { type: 'allow' | 'disallow'; pattern: string } | null = null;
  for (const rule of rules) {
    const prefix = rule.pattern.replace(/\*.*$/, '');
    if (prefix === '' || pathAndQuery.startsWith(prefix)) {
      if (
        !bestMatch ||
        rule.pattern.length > bestMatch.pattern.length ||
        (rule.pattern.length === bestMatch.pattern.length && rule.type === 'allow')
      ) {
        bestMatch = rule;
      }
    }
  }

  if (!bestMatch) return { allowed: true };
  return {
    allowed: bestMatch.type === 'allow',
    matchedRule: `${bestMatch.type}: ${bestMatch.pattern}`,
  };
}

export async function checkRobotsForUrl(targetUrl: string): Promise<RobotsCheckResult> {
  let u: URL;
  try {
    u = new URL(targetUrl);
  } catch {
    return { state: 'unreachable', sha256: null };
  }

  const robotsUrl = `${u.protocol}//${u.host}/robots.txt`;
  const res = await governedFetch(robotsUrl, { method: 'GET', timeoutMs: 6000 });

  if (res.status === 404 || res.status === 410) {
    // Per RFC 9309 §2.3.1.3: 4xx (not 429) means no crawl restrictions
    return { state: 'allowed', sha256: null, matchedRule: 'RFC9309_4XX_ALLOW' };
  }

  if (!res.ok || res.status == null || res.status >= 500 || res.status === 429) {
    return { state: 'unreachable', sha256: null };
  }

  const sha256 = createHash('sha256').update(res.bodyText).digest('hex');
  const evaluation = evaluateRobotsTxt(res.bodyText, u.pathname + u.search);
  return {
    state: evaluation.allowed ? 'allowed' : 'disallowed',
    sha256,
    matchedRule: evaluation.matchedRule,
  };
}
