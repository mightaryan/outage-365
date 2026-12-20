import type {
  AutomationEvent,
  DiscoverCompanyResponse,
  GlobalSummary,
  MaintenanceItem,
  NewsTrackerItem,
  ProbeResult,
  ServiceRecord,
  ServiceStatus,
  SocialPost,
  SocialPulseResponse,
  VerificationLinks,
} from '../types';
import type { CatalogDefinition } from '../../server/catalog.js';
import type { ParsedFeedResult } from '../../server/parsers.js';

export interface ServicesSnapshotPayload {
  categories: string[];
  summary: GlobalSummary;
  services: ServiceRecord[];
  customMaintenances: MaintenanceItem[];
  automationLog: AutomationEvent[];
}

export interface NewsSnapshotPayload {
  articles: NewsTrackerItem[];
  featureTracker: NewsTrackerItem[];
  fetchedAt: string;
}

interface StoredCustomService {
  id: string;
  name: string;
  shortName: string;
  category: string;
  feedUrl: string;
  feedType: string;
  statusPageUrl: string;
  accent: string;
  keywords: string[];
  subreddits: string[];
  xQuery: string;
  mastodonTag: string;
  hnQuery: string;
  createdAt: string;
}

const CUSTOM_SERVICES_KEY = 'outage365:customServices';
const COMMUNITY_REPORTS_KEY = 'outage365:communityReports';
const CORS_SYNC_INTERVAL_MS = 45_000;
const CORS_FETCH_CONCURRENCY = 24;

// Official APIs that do not send Access-Control-Allow-Origin headers; keep their snapshot telemetry cleanly.
const NON_CORS_FEED_IDS = new Set([
  'aws',
  'apple',
  'stripe',
  'microsoft-azure',
  'playstation',
  'mistral',
  'replit',
]);

const SKIP_PRODUCTS_CORS_IDS = new Set(['google-workspace']);

let snapshotCache: {
  categories: string[];
  services: ServiceRecord[];
  customMaintenances: MaintenanceItem[];
  automationLog: AutomationEvent[];
  cycleCount: number;
  lastCycleDurationMs: number;
  lastUpdatedAt: string;
  nextSyncAt: string;
} | null = null;

let newsSnapshotCache: NewsSnapshotPayload | null = null;

function resolveStaticAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  if (typeof window === 'undefined') return `${base}${relPath}`;
  return new URL(relPath, new URL(base, window.location.href)).toString();
}

function createTimeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function getCommunityCountsMap(): Record<string, number> {
  const raw = readStorageJson<Record<string, number[]>>(COMMUNITY_REPORTS_KEY, {});
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const counts: Record<string, number> = {};
  for (const [id, timestamps] of Object.entries(raw)) {
    if (Array.isArray(timestamps)) {
      const valid = timestamps.filter((ts) => typeof ts === 'number' && ts >= cutoff);
      if (valid.length > 0) counts[id] = valid.length;
    }
  }
  return counts;
}

function buildLinks(svc: {
  name: string;
  xQuery?: string;
  keywords?: string[];
  subreddits?: string[];
}): VerificationLinks {
  const xQuery = svc.xQuery || `${svc.name} (down OR outage)`;
  const redditGlobalQ = `${svc.keywords?.[0] || svc.name} down OR outage`;
  const subreddits = Array.isArray(svc.subreddits) && svc.subreddits.length > 0 ? svc.subreddits : ['sysadmin'];
  return {
    xLiveUrl: `https://x.com/search?q=${encodeURIComponent(xQuery)}&f=live`,
    redditGlobalUrl: `https://www.reddit.com/search/?q=${encodeURIComponent(redditGlobalQ)}&sort=new&t=day`,
    subredditLinks: subreddits.map((sub) => ({
      label: `r/${sub}`,
      url: `https://www.reddit.com/r/${encodeURIComponent(sub)}/new/`,
    })),
  };
}

function computeSubCounts(subServices: ServiceRecord['subServices']) {
  return {
    total: subServices.length,
    healthy: subServices.filter((s) => s.status === 'operational').length,
    issues: subServices.filter((s) => s.status !== 'operational' && s.status !== 'unknown').length,
  };
}

function summarizeServices(
  services: ServiceRecord[],
  customMaintenances: MaintenanceItem[],
  meta: {
    cycleCount: number;
    lastCycleDurationMs: number;
    lastUpdatedAt: string;
    nextSyncAt: string;
    isSyncing: boolean;
  }
): GlobalSummary {
  return {
    totalServices: services.length,
    operational: services.filter((s) => s.status === 'operational').length,
    degraded: services.filter((s) => s.status === 'degraded').length,
    outage: services.filter((s) => s.status === 'outage').length,
    maintenance: services.filter((s) => s.status === 'maintenance').length,
    unknown: services.filter((s) => s.status === 'unknown').length,
    totalSubServices: services.reduce((acc, s) => acc + s.subServices.length, 0),
    activeIncidents: services.reduce((acc, s) => acc + s.activeIncidents.length, 0),
    plannedUpdates:
      services.reduce((acc, s) => acc + s.maintenances.length, 0) +
      customMaintenances.filter((m) => m.serviceId === 'custom').length,
    lastUpdatedAt: meta.lastUpdatedAt,
    nextSyncAt: meta.nextSyncAt,
    syncIntervalSec: Math.round(CORS_SYNC_INTERVAL_MS / 1000),
    cycleCount: meta.cycleCount,
    lastCycleDurationMs: meta.lastCycleDurationMs,
    isSyncing: meta.isSyncing,
    autoSyncActive: true,
  };
}

function mergeLocalAdditions(baseServices: ServiceRecord[]): ServiceRecord[] {
  const counts = getCommunityCountsMap();
  const customList = readStorageJson<StoredCustomService[]>(CUSTOM_SERVICES_KEY, []);
  const existingIds = new Set(baseServices.map((s) => s.id));

  const customRecords: ServiceRecord[] = customList
    .filter((c) => !existingIds.has(c.id))
    .map((c) => ({
      id: c.id,
      name: c.name,
      shortName: c.shortName,
      category: c.category || 'Custom',
      accent: c.accent || '#38bdf8',
      feedType: c.feedType || 'http-probe',
      feedUrl: c.feedUrl,
      statusPageUrl: c.statusPageUrl || c.feedUrl,
      keywords: c.keywords || [c.name.toLowerCase()],
      status: 'operational',
      latencyMs: 0,
      sourceState: 'live-probe',
      httpStatus: 200,
      checkedAt: c.createdAt,
      subServices: [
        {
          id: 'endpoint',
          name: 'Primary Endpoint',
          group: 'Health Check',
          status: 'operational',
          updatedAt: c.createdAt,
        },
      ],
      subServiceCounts: { total: 1, healthy: 1, issues: 0 },
      activeIncidents: [],
      recentIncidents: [],
      maintenances: [],
      workarounds: [],
      alternatives: [],
      verificationLinks: buildLinks(c),
      communityReports24h: counts[c.id] || 0,
      isCustom: true,
    }));

  return [...baseServices, ...customRecords].map((svc) => ({
    ...svc,
    communityReports24h: Math.max(svc.communityReports24h || 0, counts[svc.id] || 0),
  }));
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, next));
  return results;
}

async function pollSingleCorsFeed(
  svc: ServiceRecord,
  catalogDef: CatalogDefinition | undefined,
  parsers: typeof import('../../server/parsers.js')
): Promise<ServiceRecord> {
  if (svc.feedType === 'http-probe' || NON_CORS_FEED_IDS.has(svc.id)) {
    return svc;
  }

  const baseline =
    catalogDef?.baselineSubServices ||
    svc.subServices.map((s) => ({ id: s.id, name: s.name, group: s.group }));
  const productsUrl =
    catalogDef?.productsUrl && !SKIP_PRODUCTS_CORS_IDS.has(svc.id) ? catalogDef.productsUrl : undefined;

  const started = performance.now();
  try {
    const [res, prodData] = await Promise.all([
      fetch(svc.feedUrl, { signal: createTimeoutSignal(6500) }),
      productsUrl
        ? fetch(productsUrl, { signal: createTimeoutSignal(5000) })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!res.ok) return svc;

    const latencyMs = Math.round(performance.now() - started);
    const rawText = await res.text();
    let parsed: ParsedFeedResult | null = null;

    if (svc.feedType === 'xbox-xml') {
      parsed = parsers.parseXboxXml(rawText, baseline);
    } else {
      const json = JSON.parse(rawText);
      switch (svc.feedType) {
        case 'statuspage':
          parsed = parsers.parseStatuspageV2(json, baseline);
          break;
        case 'google-incidents':
          parsed = parsers.parseGoogleIncidents(json, baseline, {
            isSeoFeed: svc.id === 'google-search',
            products: prodData?.products || [],
          });
          break;
        case 'meta-orgs':
          parsed = parsers.parseMetaOrgs(json);
          break;
        case 'slack':
          parsed = parsers.parseSlackStatus(json, baseline);
          break;
        case 'azure-devops':
          parsed = parsers.parseAzureDevOps(json);
          break;
        case 'gitlab-statusio':
          parsed = parsers.parseGitLabStatusIo(json);
          break;
        case 'heroku':
          parsed = parsers.parseHerokuStatus(json);
          break;
        case 'betterstack':
          parsed = parsers.parseBetterStack(json, baseline);
          break;
        default:
          parsed = null;
      }
    }

    if (!parsed) return svc;

    return {
      ...svc,
      ...parsed,
      subServiceCounts: computeSubCounts(parsed.subServices),
      latencyMs,
      sourceState: 'live-api',
      httpStatus: res.status,
      checkedAt: new Date().toISOString(),
      error: undefined,
    };
  } catch {
    // Preserve snapshot telemetry if a browser CORS request times out or fails
    return svc;
  }
}

async function buildBaselineFromCatalog(): Promise<{
  categories: string[];
  services: ServiceRecord[];
  catalogMap: Map<string, CatalogDefinition>;
}> {
  const { CATEGORIES, SERVICE_CATALOG } = await import('../../server/catalog.js');
  const nowIso = new Date().toISOString();
  const catalogMap = new Map<string, CatalogDefinition>();

  const services: ServiceRecord[] = SERVICE_CATALOG.map((def) => {
    catalogMap.set(def.id, def);
    const subServices = def.baselineSubServices.map((s) => ({
      ...s,
      status: 'operational' as const,
      updatedAt: nowIso,
    }));
    return {
      id: def.id,
      name: def.name,
      shortName: def.shortName,
      category: def.category,
      accent: def.accent,
      feedType: def.feedType,
      feedUrl: def.feedUrl,
      statusPageUrl: def.statusPageUrl,
      logoDomain: def.logoDomain,
      keywords: def.keywords || [],
      workarounds: def.workarounds || [],
      alternatives: def.alternatives || [],
      verificationLinks: buildLinks(def),
      status: 'operational',
      latencyMs: 0,
      sourceState: def.feedType === 'http-probe' ? 'live-probe' : 'live-api',
      httpStatus: 200,
      checkedAt: nowIso,
      subServices,
      subServiceCounts: computeSubCounts(subServices),
      activeIncidents: [],
      recentIncidents: [],
      maintenances: [],
      communityReports24h: 0,
    };
  });

  return { categories: CATEGORIES, services, catalogMap };
}

async function tryFetchPublishedServicesSnapshot(): Promise<ServicesSnapshotPayload | null> {
  try {
    const res = await fetch(resolveStaticAssetUrl('snapshot/services.json'), {
      cache: 'no-cache',
      signal: createTimeoutSignal(6000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('json') && !ct.includes('text/plain')) return null;
    const data = (await res.json()) as ServicesSnapshotPayload;
    if (!Array.isArray(data?.services) || data.services.length === 0) return null;
    return data;
  } catch {
    return null;
  }
}

export async function getStaticServicesSnapshot(forceLiveCors = false): Promise<ServicesSnapshotPayload> {
  if (!snapshotCache) {
    const published = await tryFetchPublishedServicesSnapshot();
    if (published) {
      snapshotCache = {
        categories: published.categories || [],
        services: published.services,
        customMaintenances: published.customMaintenances || [],
        automationLog: published.automationLog || [],
        cycleCount: published.summary?.cycleCount || 1,
        lastCycleDurationMs: published.summary?.lastCycleDurationMs || 0,
        lastUpdatedAt: published.summary?.lastUpdatedAt || new Date().toISOString(),
        nextSyncAt: new Date(Date.now() + CORS_SYNC_INTERVAL_MS).toISOString(),
      };
    } else {
      const baseline = await buildBaselineFromCatalog();
      snapshotCache = {
        categories: baseline.categories,
        services: baseline.services,
        customMaintenances: [],
        automationLog: [
          {
            id: `static-init-${Date.now()}`,
            timestamp: new Date().toISOString(),
            kind: 'sync',
            serviceId: 'system',
            serviceName: 'Outage 365 Browser Telemetry',
            detail: `Loaded ${baseline.services.length} platforms; syncing CORS-enabled official feeds in browser.`,
          },
        ],
        cycleCount: 0,
        lastCycleDurationMs: 0,
        lastUpdatedAt: new Date().toISOString(),
        nextSyncAt: new Date(Date.now() + CORS_SYNC_INTERVAL_MS).toISOString(),
      };
      // Without a prebuilt snapshot JSON, populate live CORS statuses right away
      forceLiveCors = true;
    }
  }

  if (forceLiveCors) {
    const started = performance.now();
    const [{ SERVICE_CATALOG }, parsers] = await Promise.all([
      import('../../server/catalog.js'),
      import('../../server/parsers.js'),
    ]);
    const catalogMap = new Map(SERVICE_CATALOG.map((def) => [def.id, def]));
    const updated = await runWithConcurrency(
      snapshotCache.services,
      CORS_FETCH_CONCURRENCY,
      (svc) => pollSingleCorsFeed(svc, catalogMap.get(svc.id), parsers)
    );
    const duration = Math.round(performance.now() - started);
    const nowIso = new Date().toISOString();
    snapshotCache = {
      ...snapshotCache,
      services: updated,
      cycleCount: snapshotCache.cycleCount + 1,
      lastCycleDurationMs: duration,
      lastUpdatedAt: nowIso,
      nextSyncAt: new Date(Date.now() + CORS_SYNC_INTERVAL_MS).toISOString(),
    };
  }

  const servicesWithLocal = mergeLocalAdditions(snapshotCache.services);
  return {
    categories: snapshotCache.categories,
    services: servicesWithLocal,
    customMaintenances: snapshotCache.customMaintenances,
    automationLog: snapshotCache.automationLog,
    summary: summarizeServices(servicesWithLocal, snapshotCache.customMaintenances, {
      cycleCount: snapshotCache.cycleCount,
      lastCycleDurationMs: snapshotCache.lastCycleDurationMs,
      lastUpdatedAt: snapshotCache.lastUpdatedAt,
      nextSyncAt: snapshotCache.nextSyncAt,
      isSyncing: false,
    }),
  };
}

async function fetchLiveCorsNewsArticles(): Promise<NewsTrackerItem[]> {
  const [hnOutage, hnPostmortem, devto] = await Promise.allSettled([
    fetch('https://hn.algolia.com/api/v1/search_by_date?query=outage&tags=story&hitsPerPage=6', {
      signal: createTimeoutSignal(4500),
    }).then((r) => (r.ok ? r.json() : null)),
    fetch('https://hn.algolia.com/api/v1/search_by_date?query=postmortem&tags=story&hitsPerPage=6', {
      signal: createTimeoutSignal(4500),
    }).then((r) => (r.ok ? r.json() : null)),
    fetch('https://dev.to/api/articles?tag=devops&per_page=8', {
      signal: createTimeoutSignal(4500),
    }).then((r) => (r.ok ? r.json() : null)),
  ]);

  const items: NewsTrackerItem[] = [];
  const seen = new Set<string>();

  for (const res of [hnOutage, hnPostmortem]) {
    if (res.status !== 'fulfilled' || !Array.isArray(res.value?.hits)) continue;
    for (const h of res.value.hits) {
      if (!h.title || seen.has(`hn-${h.objectID}`)) continue;
      seen.add(`hn-${h.objectID}`);
      const isPostmortem = /postmortem|incident|outage|down|bgp|dns/i.test(h.title);
      items.push({
        id: `hn-${h.objectID}`,
        title: h.title,
        summary: `${h.points ?? 0} points · ${h.num_comments ?? 0} community comments on Hacker News.`,
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        source: 'Hacker News',
        author: h.author || 'community',
        kind: 'article',
        badge: isPostmortem ? 'Incident Report' : 'Tech Pulse',
        publishedAt: h.created_at,
      });
    }
  }

  if (devto.status === 'fulfilled' && Array.isArray(devto.value)) {
    for (const a of devto.value) {
      items.push({
        id: `devto-${a.id}`,
        title: a.title,
        summary: String(a.description || a.title).replace(/\s+/g, ' ').trim().slice(0, 220),
        url: a.url,
        source: 'DEV Community',
        author: a.user?.name || a.user?.username || 'dev.to',
        kind: 'article',
        badge: 'Engineering Blog',
        publishedAt: a.published_at || new Date().toISOString(),
      });
    }
  }

  return items;
}

export async function getStaticNewsSnapshot(services: ServiceRecord[] = []): Promise<NewsSnapshotPayload> {
  if (!newsSnapshotCache) {
    try {
      const res = await fetch(resolveStaticAssetUrl('snapshot/news.json'), {
        cache: 'no-cache',
        signal: createTimeoutSignal(5000),
      });
      if (res.ok && (res.headers.get('content-type') || '').includes('json')) {
        const data = (await res.json()) as NewsSnapshotPayload;
        if (Array.isArray(data?.articles)) {
          newsSnapshotCache = data;
        }
      }
    } catch {
      // Ignore missing static news snapshot and fetch CORS feeds directly
    }
  }

  const liveArticles = await fetchLiveCorsNewsArticles().catch(() => []);
  const byId = new Map<string, NewsTrackerItem>();
  for (const item of [...liveArticles, ...(newsSnapshotCache?.articles || [])]) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  const articles = [...byId.values()]
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .slice(0, 28);

  const seoService = services.find((s) => s.id === 'google-search');
  const seoItems: NewsTrackerItem[] = seoService
    ? [...seoService.maintenances, ...seoService.activeIncidents, ...seoService.recentIncidents.slice(0, 3)].map((ev) => ({
        id: `seo-track-${ev.id}`,
        title: ev.title,
        summary: String(ev.summary || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220),
        url: 'https://status.search.google.com/',
        source: 'Google Search Status',
        author: 'Google Search',
        kind: 'feature',
        badge: 'resolvedAt' in ev && ev.resolvedAt ? 'SEO Completed' : 'SEO Rollout',
        publishedAt: 'startedAt' in ev ? ev.startedAt : ev.scheduledFor,
      }))
    : [];

  const featureMap = new Map<string, NewsTrackerItem>();
  for (const item of [...seoItems, ...(newsSnapshotCache?.featureTracker || [])]) {
    if (!featureMap.has(item.id)) featureMap.set(item.id, item);
  }
  const featureTracker = [...featureMap.values()].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );

  return {
    articles,
    featureTracker,
    fetchedAt: new Date().toISOString(),
  };
}

export async function getStaticSocialPulse(service: ServiceRecord): Promise<SocialPulseResponse> {
  const { decodeXmlEntities } = await import('../../server/parsers.js');
  const { SERVICE_CATALOG } = await import('../../server/catalog.js');
  const def = SERVICE_CATALOG.find((s) => s.id === service.id);
  const hnQuery = def?.hnQuery || `${service.name} outage`;
  const mastoTag = (def?.mastodonTag || service.shortName).replace(/[^a-zA-Z0-9_]/g, '');

  const [hnRes, mastoRes] = await Promise.allSettled([
    fetch(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(hnQuery)}&tags=story&hitsPerPage=6`, {
      signal: createTimeoutSignal(4500),
    }).then((r) => (r.ok ? r.json() : null)),
    mastoTag
      ? fetch(`https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(mastoTag)}?limit=6`, {
          signal: createTimeoutSignal(4500),
        }).then((r) => (r.ok ? r.json() : null))
      : Promise.resolve(null),
  ]);

  const posts: SocialPost[] = [];
  if (hnRes.status === 'fulfilled' && Array.isArray(hnRes.value?.hits)) {
    for (const h of hnRes.value.hits) {
      posts.push({
        id: `hn-${h.objectID}`,
        source: 'Hacker News',
        author: h.author || 'hn-user',
        text: h.title || '',
        createdAt: h.created_at,
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        engagement: `${h.points ?? 0} pts · ${h.num_comments ?? 0} comments`,
      });
    }
  }
  if (mastoRes.status === 'fulfilled' && Array.isArray(mastoRes.value)) {
    for (const item of mastoRes.value) {
      const text = decodeXmlEntities(item.content || '').slice(0, 220);
      if (!text) continue;
      posts.push({
        id: `masto-${item.id}`,
        source: 'Mastodon',
        author: `@${item.account?.acct || 'user'}`,
        text,
        createdAt: item.created_at,
        url: item.url,
        engagement: `${item.reblogs_count ?? 0} boosts`,
      });
    }
  }

  posts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const sliced = posts.slice(0, 15);
  const outageRegex = /\b(down|outage|degraded|broken|500|502|503|504|issue|disruption|update|volatility)\b/i;
  const recentCutoff = Date.now() - 48 * 60 * 60 * 1000;
  const recentSocialCount = sliced.filter(
    (p) => new Date(p.createdAt).getTime() >= recentCutoff && outageRegex.test(p.text)
  ).length;

  const communityCount24h = Math.max(
    service.communityReports24h || 0,
    getCommunityCountsMap()[service.id] || 0
  );

  let verdict: SocialPulseResponse['verdict'];
  if (service.status === 'outage' || service.status === 'degraded') {
    verdict = {
      label: 'Confirmed by Official Telemetry',
      tone: service.status === 'outage' ? 'critical' : 'warning',
      detail: 'Official provider status feed reports an active disruption.',
    };
  } else if (service.status === 'maintenance') {
    verdict = {
      label: 'Planned Update / Rollout Active',
      tone: 'info',
      detail: 'Scheduled maintenance or core rollout is actively underway.',
    };
  } else if (communityCount24h >= 5 || recentSocialCount >= 3) {
    verdict = {
      label: 'Early Social Chatter Detected',
      tone: 'warning',
      detail: 'Official page is green, but fresh outage discussions are spiking externally.',
    };
  } else {
    verdict = {
      label: 'No Verified Widespread Outage',
      tone: 'ok',
      detail: 'Official telemetry and public streams show normal behavior; check local DNS or ISP.',
    };
  }

  return {
    posts: sliced,
    recentSocialCount,
    communityCount24h,
    adapters: {
      hackerNews: true,
      mastodon: true,
      xPublic: false,
      xApi: false,
      redditApi: false,
    },
    links: service.verificationLinks,
    verdict,
    fetchedAt: new Date().toISOString(),
  };
}

export function recordStaticCommunityReport(serviceId: string): { serviceId: string; count24h: number } {
  const raw = readStorageJson<Record<string, number[]>>(COMMUNITY_REPORTS_KEY, {});
  const now = Date.now();
  const cutoff = now - 24 * 60 * 60 * 1000;
  const existing = Array.isArray(raw[serviceId]) ? raw[serviceId].filter((ts) => ts >= cutoff) : [];
  existing.push(now);
  raw[serviceId] = existing;
  writeStorageJson(COMMUNITY_REPORTS_KEY, raw);
  return { serviceId, count24h: existing.length };
}

export async function probeStaticEndpoint(rawInput: string): Promise<ProbeResult> {
  const normalized = /^https?:\/\//i.test(rawInput.trim()) ? rawInput.trim() : `https://${rawInput.trim()}`;
  const urlObj = new URL(normalized);
  const candidates = [urlObj.toString()];
  if (urlObj.pathname === '/' || urlObj.pathname === '') {
    candidates.unshift(`${urlObj.origin}/api/v2/summary.json`);
  }

  const parsers = await import('../../server/parsers.js');
  for (const target of [...new Set(candidates)]) {
    const started = performance.now();
    try {
      const res = await fetch(target, { signal: createTimeoutSignal(6000) });
      const latencyMs = Math.round(performance.now() - started);
      const text = await res.text();
      let detectedFeedType = 'http-probe';
      let derivedStatus: ServiceStatus = res.ok ? 'operational' : res.status >= 500 ? 'outage' : 'degraded';
      let subServicesCount = 0;
      let activeIncidentsCount = 0;
      let maintenancesCount = 0;

      try {
        const json = JSON.parse(text);
        if (json?.page && Array.isArray(json?.components)) {
          const parsed = parsers.parseStatuspageV2(json, []);
          detectedFeedType = 'statuspage';
          derivedStatus = parsed.status;
          subServicesCount = parsed.subServices.length;
          activeIncidentsCount = parsed.activeIncidents.length;
          maintenancesCount = parsed.maintenances.length;
        } else if (Array.isArray(json?.included) && json?.data?.attributes?.aggregate_state !== undefined) {
          const parsed = parsers.parseBetterStack(json, []);
          detectedFeedType = 'betterstack';
          derivedStatus = parsed.status;
          subServicesCount = parsed.subServices.length;
          activeIncidentsCount = parsed.activeIncidents.length;
          maintenancesCount = parsed.maintenances.length;
        }
      } catch {
        // Non-JSON probe
      }

      if (detectedFeedType !== 'http-probe' || target === urlObj.toString()) {
        return {
          ok: res.ok,
          url: target,
          httpStatus: res.status,
          statusText: res.statusText || (res.ok ? 'OK' : 'Error'),
          latencyMs,
          contentType: res.headers.get('content-type') || 'unknown',
          detectedFeedType,
          derivedStatus,
          subServicesCount,
          activeIncidentsCount,
          maintenancesCount,
          preview: text.slice(0, 700),
          checkedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Try next candidate
    }
  }

  throw new Error(
    'Direct browser probe blocked by target CORS policy in static hosting mode. Run locally via "npm start" for server-side SSRF-safe probing.'
  );
}

export async function discoverStaticCompany(rawQuery: string): Promise<DiscoverCompanyResponse> {
  const clean = rawQuery.trim();
  if (clean.length < 2) {
    throw new Error('Company name or domain must be at least 2 characters.');
  }
  const looksLikeUrl = /^https?:\/\//i.test(clean) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(clean);
  const slug = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
  const candidates: string[] = [];

  if (looksLikeUrl) {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const u = new URL(withProto);
    const rootDomain = u.hostname.replace(/^www\./, '').split('.').slice(-2).join('.');
    if (!u.hostname.startsWith('status.')) {
      candidates.push(`https://status.${rootDomain}/api/v2/summary.json`);
    }
    candidates.push(`${u.origin}/api/v2/summary.json`, u.toString());
  } else if (slug.length >= 2) {
    candidates.push(
      `https://status.${slug}.com/api/v2/summary.json`,
      `https://www.${slug}status.com/api/v2/summary.json`,
      `https://status.${slug}.io/api/v2/summary.json`,
      `https://status.${slug}.ai/api/v2/summary.json`
    );
  }

  const brandTerm = looksLikeUrl
    ? clean.replace(/^https?:\/\/(www\.|status\.)?/i, '').split(/[./]/)[0] || clean
    : clean;

  const [probeAttempts, hnData] = await Promise.all([
    Promise.allSettled(candidates.map((u) => probeStaticEndpoint(u))),
    fetch(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(`${brandTerm} outage`)}&tags=story&hitsPerPage=4`, {
      signal: createTimeoutSignal(4500),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  const bestProbe =
    probeAttempts
      .filter((r): r is PromiseFulfilledResult<ProbeResult> => r.status === 'fulfilled')
      .map((r) => r.value)
      .sort((a, b) => (b.detectedFeedType !== 'http-probe' ? 100 : 0) - (a.detectedFeedType !== 'http-probe' ? 100 : 0))[0] ||
    null;

  const xPosts: SocialPost[] = Array.isArray(hnData?.hits)
    ? hnData.hits.map((h: { objectID: string; author?: string; title: string; created_at: string; url?: string; points?: number; num_comments?: number }) => ({
        id: `hn-disc-${h.objectID}`,
        source: 'Hacker News',
        author: h.author || 'hn-user',
        text: h.title,
        createdAt: h.created_at,
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        engagement: `${h.points ?? 0} pts · ${h.num_comments ?? 0} comments`,
      }))
    : [];

  return {
    query: clean,
    companyName: clean,
    found: Boolean(bestProbe && bestProbe.httpStatus > 0),
    probe: bestProbe,
    xPosts,
    xLiveUrl: `https://x.com/search?q=${encodeURIComponent(`${brandTerm} (down OR outage)`)}&f=live`,
    redditLiveUrl: `https://www.reddit.com/search/?q=${encodeURIComponent(`${brandTerm} down OR outage`)}&sort=new&t=day`,
    checkedAt: new Date().toISOString(),
  };
}

export function addStaticCustomService(input: {
  name: string;
  feedUrl: string;
  statusPageUrl?: string;
  category?: string;
  feedType?: string;
}): StoredCustomService {
  const existing = readStorageJson<StoredCustomService[]>(CUSTOM_SERVICES_KEY, []);
  const item: StoredCustomService = {
    id: `custom-${Math.random().toString(36).slice(2, 10)}`,
    name: input.name.trim(),
    shortName: input.name.trim().slice(0, 18),
    category: input.category || 'Custom',
    feedUrl: input.feedUrl.trim(),
    feedType: input.feedType || 'http-probe',
    statusPageUrl: (input.statusPageUrl || input.feedUrl).trim(),
    accent: '#38bdf8',
    keywords: [input.name.toLowerCase()],
    subreddits: ['sysadmin'],
    xQuery: `${input.name} (down OR outage)`,
    mastodonTag: input.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
    hnQuery: `${input.name} outage`,
    createdAt: new Date().toISOString(),
  };
  existing.push(item);
  writeStorageJson(CUSTOM_SERVICES_KEY, existing);
  return item;
}

export function removeStaticCustomService(id: string): boolean {
  const existing = readStorageJson<StoredCustomService[]>(CUSTOM_SERVICES_KEY, []);
  const next = existing.filter((s) => s.id !== id);
  writeStorageJson(CUSTOM_SERVICES_KEY, next);
  return next.length !== existing.length;
}

export function getStaticHealthUrl(): string {
  return resolveStaticAssetUrl('snapshot/health.json');
}
