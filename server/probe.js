import dns from 'node:dns/promises';
import net from 'node:net';
import {
  decodeTextBuffer,
  parseAppleStatus,
  parseAzureDevOps,
  parseAzureRss,
  parseBetterStack,
  parseGitLabStatusIo,
  parseGoogleIncidents,
  parseHerokuStatus,
  parseMetaOrgs,
  parsePlayStationStatus,
  parseSlackStatus,
  parseStatuspageV2,
  parseStripeStatus,
  parseXboxXml,
} from './parsers.js';
import { fetchPublicX } from './social.js';

function isPrivateIp(ip) {
  if (!net.isIP(ip)) return true;
  if (ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) {
    return true;
  }
  const normalized = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const parts = normalized.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return false;
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Validate external HTTP/HTTPS URL and block loopback/private targets against SSRF.
 */
export async function validatePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// endpoints are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local and private hostnames are not permitted.');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private IP addresses are not permitted.');
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('DNS resolution failed for host.');
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error('Resolved IP points to a private or restricted network.');
    }
  }
  return parsed;
}

/**
 * Probe any public endpoint or status feed, measure latency, and auto-detect format.
 * Automatically checks Statuspage v2 /api/v2/summary.json when given a root status page URL.
 */
export async function probeEndpoint(rawInput) {
  const normalizedInput = /^https?:\/\//i.test(String(rawInput).trim())
    ? String(rawInput).trim()
    : `https://${String(rawInput).trim()}`;
  const initialResult = await probeSingleUrl(normalizedInput);

  // Smart auto-discovery: if given a status page HTML root, check Statuspage v2 JSON endpoint
  if (
    initialResult.ok &&
    initialResult.detectedFeedType === 'http-probe' &&
    initialResult.contentType.includes('text/html')
  ) {
    try {
      const u = new URL(initialResult.url);
      if (u.pathname === '/' || u.pathname === '') {
        const spUrl = `${u.origin}/api/v2/summary.json`;
        const spProbe = await probeSingleUrl(spUrl);
        if (spProbe.ok && spProbe.detectedFeedType === 'statuspage') {
          return spProbe;
        }
      }
    } catch {
      // Keep original HTTP probe result
    }
  }

  return initialResult;
}

async function probeSingleUrl(rawUrl) {
  const parsed = await validatePublicUrl(rawUrl);
  const started = performance.now();

  try {
    const res = await fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'Outage365-Probe/2.0 (+https://outage365.local)',
        Accept: 'application/json, application/xml, text/plain, */*',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
    });

    const latencyMs = Math.round(performance.now() - started);
    const contentType = res.headers.get('content-type') || 'unknown';
    const buf = await res.arrayBuffer();
    const rawText = decodeTextBuffer(buf);

    let detectedFeedType = 'http-probe';
    let parsedSummary = null;
    let derivedStatus = res.ok ? 'operational' : res.status >= 500 ? 'outage' : 'degraded';

    if (rawText.includes('<ServiceStatus') && rawText.includes('<CoreServices>')) {
      detectedFeedType = 'xbox-xml';
      parsedSummary = parseXboxXml(rawText);
      derivedStatus = parsedSummary.status;
    } else if (rawText.includes('<rss') && rawText.includes('Azure Status')) {
      detectedFeedType = 'azure-rss';
      parsedSummary = parseAzureRss(rawText, []);
      derivedStatus = parsedSummary.status;
    } else if (
      contentType.includes('json') ||
      contentType.includes('javascript') ||
      rawText.trimStart().startsWith('{') ||
      rawText.trimStart().startsWith('[')
    ) {
      try {
        const json = JSON.parse(rawText);
        if (json?.page && Array.isArray(json?.components)) {
          detectedFeedType = 'statuspage';
          parsedSummary = parseStatuspageV2(json);
          derivedStatus = parsedSummary.status;
        } else if (Array.isArray(json) && json[0]?.external_desc !== undefined) {
          detectedFeedType = 'google-incidents';
          parsedSummary = parseGoogleIncidents(json, []);
          derivedStatus = parsedSummary.status;
        } else if (Array.isArray(json) && json[0]?.services && json[0]?.rss_file_paths) {
          detectedFeedType = 'meta-orgs';
          parsedSummary = parseMetaOrgs(json);
          derivedStatus = parsedSummary.status;
        } else if (Array.isArray(json?.services) && json?.services[0]?.serviceName) {
          detectedFeedType = 'apple-status';
          parsedSummary = parseAppleStatus(json);
          derivedStatus = parsedSummary.status;
        } else if (json?.result?.status_overall && Array.isArray(json?.result?.status)) {
          detectedFeedType = 'gitlab-statusio';
          parsedSummary = parseGitLabStatusIo(json);
          derivedStatus = parsedSummary.status;
        } else if (json?.status?.health && Array.isArray(json?.services)) {
          detectedFeedType = 'azure-devops';
          parsedSummary = parseAzureDevOps(json);
          derivedStatus = parsedSummary.status;
        } else if (Array.isArray(json?.status) && json?.status[0]?.system) {
          detectedFeedType = 'heroku';
          parsedSummary = parseHerokuStatus(json);
          derivedStatus = parsedSummary.status;
        } else if (json?.regionName && Array.isArray(json?.countries)) {
          detectedFeedType = 'psn-json';
          parsedSummary = parsePlayStationStatus(json);
          derivedStatus = parsedSummary.status;
        } else if (json?.statuses && json?.largestatus) {
          detectedFeedType = 'stripe';
          parsedSummary = parseStripeStatus(json);
          derivedStatus = parsedSummary.status;
        } else if (Array.isArray(json?.active_incidents) && typeof json?.status === 'string') {
          detectedFeedType = 'slack';
          parsedSummary = parseSlackStatus(json, []);
          derivedStatus = parsedSummary.status;
        } else if (Array.isArray(json?.included) && json?.data?.attributes?.aggregate_state !== undefined) {
          detectedFeedType = 'betterstack';
          parsedSummary = parseBetterStack(json, []);
          derivedStatus = parsedSummary.status;
        } else if (typeof json?.status === 'string') {
          const s = json.status.toLowerCase();
          if (['down', 'error', 'fail', 'unhealthy'].some((w) => s.includes(w))) {
            derivedStatus = 'outage';
          } else if (['degraded', 'warn', 'maintenance'].some((w) => s.includes(w))) {
            derivedStatus = s.includes('maintenance') ? 'maintenance' : 'degraded';
          }
        }
      } catch {
        // Non-JSON payload; keep HTTP status evaluation.
      }
    }

    return {
      ok: res.ok,
      url: parsed.toString(),
      httpStatus: res.status,
      statusText: res.statusText,
      latencyMs,
      contentType,
      detectedFeedType,
      derivedStatus,
      subServicesCount: parsedSummary?.subServices?.length || 0,
      activeIncidentsCount: parsedSummary?.activeIncidents?.length || 0,
      maintenancesCount: parsedSummary?.maintenances?.length || 0,
      preview: rawText.slice(0, 700),
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      url: parsed.toString(),
      httpStatus: 0,
      statusText: err.name === 'TimeoutError' ? 'Request Timeout' : 'Connection Failed',
      latencyMs: Math.round(performance.now() - started),
      contentType: 'none',
      detectedFeedType: 'http-probe',
      derivedStatus: 'outage',
      subServicesCount: 0,
      activeIncidentsCount: 0,
      maintenancesCount: 0,
      preview: err.message,
      checkedAt: new Date().toISOString(),
    };
  }
}

/**
 * Search and probe any company by name, domain, or URL in real time,
 * discovering official status APIs + live X (Twitter) outage reports.
 */
export async function discoverCompanyStatus(rawQuery) {
  const clean = String(rawQuery || '').trim();
  if (clean.length < 2) {
    throw new Error('Company name or domain must be at least 2 characters.');
  }

  const looksLikeUrlOrDomain = /^https?:\/\//i.test(clean) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(clean);
  const candidates = [];

  if (looksLikeUrlOrDomain) {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    try {
      const u = new URL(withProto);
      candidates.push(u.toString());
      const parts = u.hostname.replace(/^www\./, '').split('.');
      const rootDomain = parts.slice(-2).join('.');
      if (!u.hostname.startsWith('status.')) {
        candidates.push(`https://status.${rootDomain}/api/v2/summary.json`);
        candidates.push(`https://status.${rootDomain}/index.json`);
      }
      if (u.pathname === '/' || u.pathname === '') {
        candidates.push(`${u.origin}/api/v2/summary.json`);
      }
    } catch {
      throw new Error('Invalid domain or URL format.');
    }
  } else {
    const slug = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (slug.length < 2) {
      throw new Error('Enter a valid company name or domain.');
    }
    candidates.push(
      `https://status.${slug}.com/api/v2/summary.json`,
      `https://www.${slug}status.com/api/v2/summary.json`,
      `https://${slug}status.com/api/v2/summary.json`,
      `https://status.${slug}.io/api/v2/summary.json`,
      `https://status.${slug}.ai/api/v2/summary.json`,
      `https://status.${slug}.app/api/v2/summary.json`,
      `https://status.${slug}.com/index.json`,
      `https://status.${slug}.com/`,
      `https://www.${slug}.com/`
    );
  }

  const uniqueCandidates = [...new Set(candidates)];
  const safeName = clean.replace(/"/g, '');
  const brandTerm = looksLikeUrlOrDomain
    ? clean.replace(/^https?:\/\/(www\.|status\.)?/i, '').split(/[./]/)[0] || clean
    : clean;

  const [probeResults, xResult] = await Promise.all([
    Promise.allSettled(uniqueCandidates.map((u) => probeSingleUrl(u))),
    fetchPublicX({
      query: `site:x.com "${safeName}" (outage OR "is down" OR down OR disruption OR degraded OR issue) when:30d`,
      matchTerms: [brandTerm],
      limit: 5,
      prefix: 'discover-x',
    }),
  ]);

  const fulfilled = probeResults
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);

  const scoreProbe = (p) => {
    if (!p) return -1;
    let score = 0;
    if (p.detectedFeedType !== 'http-probe') score += 100;
    if (p.ok) score += 50;
    else if (p.httpStatus > 0) score += 15;
    if (p.url.includes('status')) score += 20;
    score += Math.min(p.subServicesCount || 0, 30);
    return score;
  };

  fulfilled.sort((a, b) => scoreProbe(b) - scoreProbe(a));
  const best = fulfilled[0] || null;
  const companyLabel = looksLikeUrlOrDomain
    ? (() => {
        try {
          return new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`).hostname.replace(/^www\./, '');
        } catch {
          return clean;
        }
      })()
    : clean;

  return {
    query: clean,
    companyName: companyLabel,
    found: Boolean(best && best.httpStatus > 0),
    probe: best,
    xPosts: xResult.posts || [],
    xLiveUrl: `https://x.com/search?q=${encodeURIComponent(`${brandTerm} (down OR outage)`)}&f=live`,
    redditLiveUrl: `https://www.reddit.com/search/?q=${encodeURIComponent(`${brandTerm} down OR outage`)}&sort=new&t=day`,
    checkedAt: new Date().toISOString(),
  };
}
