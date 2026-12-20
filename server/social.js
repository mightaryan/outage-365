/**
 * Social & Community Pulse Verification for Outage 365.
 * Queries live public X (Twitter), Hacker News & Mastodon streams, optional X/Reddit OAuth APIs,
 * and builds pre-filtered live verification links for X (Twitter) & Reddit.
 */
import { decodeXmlEntities, extractXmlTag } from './parsers.js';

function stripHtml(html = '') {
  return decodeXmlEntities(html);
}

const OUTAGE_SIGNAL_RE =
  /\b(outage|down|degraded|disruption|disrupted|investigating|mitigated|restored|incident|unavailable|unreachable|experiencing|latency|timeout|timeouts|overloaded|500|502|503|504|downdetector|sign-?in error|service issue|not working)\b|#\w*down\b/i;

const X_NOISE_RE =
  /\b(shares|stock|market cap|crashed over|rally|dividend|earnings|fired|laid off|let go from|bill gates|trump|biden|senate|down \d+%|up \d+%|touched down|shut down|calm down|slow down|locked down|countdown|break down|breaks down|turn down|write down|sit down|put down|handed down)\b/i;

const GENERIC_TERMS = new Set(['ai', 'io', 'co', 'app', 'cloud', 'web', 'api', 'pro', 'inc', 'labs', 'services', 'platform', 'search']);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectBrandTerms(service) {
  const candidates = [];
  const rawName = String(service.name || '');
  const parens = [...rawName.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]);
  const cleanName = rawName.replace(/\([^)]*\)/g, '').replace(/[&/·]/g, ' ').trim();

  candidates.push(service.shortName, cleanName, ...parens, ...(Array.isArray(service.keywords) ? service.keywords : []));

  const unique = [];
  const seen = new Set();
  for (const item of candidates) {
    const val = String(item || '').trim();
    if (!val || val.length < 2) continue;
    const key = val.toLowerCase();
    if (seen.has(key) || GENERIC_TERMS.has(key)) continue;
    seen.add(key);
    unique.push(val);
  }
  return unique.slice(0, 6);
}

export function buildPublicXQuery(service) {
  const terms = collectBrandTerms(service).slice(0, 3);
  const quoted = (terms.length > 0 ? terms : [service.shortName || service.name || 'outage']).map(
    (t) => `"${String(t).replace(/"/g, '')}"`
  );
  return `site:x.com (${quoted.join(' OR ')}) (outage OR "is down" OR down OR disruption OR investigating OR degraded OR "not working" OR issue) when:30d`;
}

export function parsePublicXRss(xml, matchTerms = [], { limit = 6, prefix = 'x-pub' } = {}) {
  const items = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || [];
  const normalizedTerms = matchTerms.map((t) => String(t).trim()).filter((t) => t.length >= 2);
  const seenSnippets = new Set();
  const posts = [];

  for (let i = 0; i < items.length; i++) {
    const block = items[i];
    const src = extractXmlTag(block, 'source');
    if (src && !/^(x|twitter)$/i.test(src)) continue;

    const rawTitle = extractXmlTag(block, 'title');
    if (!rawTitle) continue;
    const text = rawTitle.replace(/\s+-\s+(X|Twitter)\s*$/i, '').trim();
    if (text.length < 24) continue;
    if (/\(@[a-z0-9_]+\)(\s+on X)?$/i.test(text)) continue;
    if (X_NOISE_RE.test(text) || !OUTAGE_SIGNAL_RE.test(text)) continue;

    if (normalizedTerms.length > 0) {
      const lower = text.toLowerCase();
      const matched = normalizedTerms.some((term) => {
        if (term.length <= 4) {
          return new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i').test(text);
        }
        return lower.includes(term.toLowerCase());
      });
      if (!matched) continue;
    }

    const snippetKey = text.toLowerCase().slice(0, 72);
    if (seenSnippets.has(snippetKey)) continue;
    seenSnippets.add(snippetKey);

    const link = extractXmlTag(block, 'link');
    if (!link) continue;
    const pubDate = extractXmlTag(block, 'pubDate');
    const handleMatch = text.match(/@[a-zA-Z0-9_]{2,20}/);

    posts.push({
      id: `${prefix}-${i}-${snippetKey.replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
      source: 'X / Twitter',
      author: handleMatch ? handleMatch[0] : 'Live Post on X',
      text: text.slice(0, 240),
      createdAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
      url: link,
      engagement: 'Live X (Twitter) stream',
    });

    if (posts.length >= limit) break;
  }

  return posts;
}

export async function fetchPublicX({ query, matchTerms = [], limit = 6, prefix = 'x-pub' }) {
  if (!query) return { ok: false, posts: [] };
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Outage365-SocialBot/2.0' },
      signal: AbortSignal.timeout(4800),
    });
    if (!res.ok) return { ok: false, posts: [] };
    const xml = await res.text();
    return {
      ok: true,
      posts: parsePublicXRss(xml, matchTerms, { limit, prefix }),
    };
  } catch {
    return { ok: false, posts: [] };
  }
}

async function fetchHackerNews(query) {
  try {
    const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=6`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return [];
    const data = await res.json();
    const hits = Array.isArray(data?.hits) ? data.hits : [];
    return hits.map((h) => ({
      id: `hn-${h.objectID}`,
      source: 'Hacker News',
      author: h.author || 'hn-user',
      text: h.title || '',
      createdAt: h.created_at,
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      engagement: `${h.points ?? 0} pts · ${h.num_comments ?? 0} comments`,
    }));
  } catch {
    return [];
  }
}

async function fetchMastodonTag(tag) {
  if (!tag) return [];
  try {
    const cleanTag = tag.replace(/[^a-zA-Z0-9_]/g, '');
    const url = `https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(cleanTag)}?limit=6`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const items = await res.json();
    if (!Array.isArray(items)) return [];
    return items
      .map((item) => ({
        id: `masto-${item.id}`,
        source: 'Mastodon',
        author: `@${item.account?.acct || 'user'}`,
        text: stripHtml(item.content).slice(0, 220),
        createdAt: item.created_at,
        url: item.url,
        engagement: `${item.reblogs_count ?? 0} boosts`,
      }))
      .filter((p) => p.text.length > 0);
  } catch {
    return [];
  }
}

async function fetchOptionalX(xQuery) {
  const token = process.env.X_BEARER_TOKEN;
  if (!token || !xQuery) return { connected: false, posts: [] };
  try {
    const url = `https://api.twitter.com/2/tweets/search/recent?query=${encodeURIComponent(`${xQuery} -is:retweet lang:en`)}&max_results=10&tweet.fields=created_at,public_metrics,author_id`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return { connected: true, posts: [] };
    const json = await res.json();
    const posts = (json.data || []).map((t) => ({
      id: `x-${t.id}`,
      source: 'X / Twitter',
      author: `id:${t.author_id}`,
      text: t.text,
      createdAt: t.created_at,
      url: `https://x.com/i/web/status/${t.id}`,
      engagement: `${t.public_metrics?.like_count ?? 0} likes`,
    }));
    return { connected: true, posts };
  } catch {
    return { connected: true, posts: [] };
  }
}

let cachedRedditToken = { token: null, expiresAt: 0 };

async function getRedditOAuthToken() {
  const id = process.env.REDDIT_CLIENT_ID;
  const secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (cachedRedditToken.token && Date.now() < cachedRedditToken.expiresAt) {
    return cachedRedditToken.token;
  }
  const auth = Buffer.from(`${id}:${secret}`).toString('base64');
  const res = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Outage365/1.0',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return null;
  const json = await res.json();
  if (!json.access_token) return null;
  cachedRedditToken = {
    token: json.access_token,
    expiresAt: Date.now() + ((json.expires_in || 3600) - 60) * 1000,
  };
  return cachedRedditToken.token;
}

async function fetchOptionalReddit(service) {
  const token = await getRedditOAuthToken().catch(() => null);
  if (!token) return { connected: false, posts: [] };
  try {
    const q = service.keywords?.[0] || service.name;
    const url = `https://oauth.reddit.com/search.json?q=${encodeURIComponent(`${q} down OR outage`)}&sort=new&t=week&limit=6`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'Outage365/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return { connected: true, posts: [] };
    const json = await res.json();
    const children = json?.data?.children || [];
    const posts = children.map((c) => ({
      id: `reddit-${c.data.id}`,
      source: `r/${c.data.subreddit}`,
      author: `u/${c.data.author}`,
      text: c.data.title,
      createdAt: new Date(c.data.created_utc * 1000).toISOString(),
      url: `https://www.reddit.com${c.data.permalink}`,
      engagement: `${c.data.score ?? 0} votes · ${c.data.num_comments ?? 0} comments`,
    }));
    return { connected: true, posts };
  } catch {
    return { connected: true, posts: [] };
  }
}

export function buildVerificationLinks(service) {
  const xQuery = service.xQuery || `${service.name} (down OR outage)`;
  const redditGlobalQ = `${service.keywords?.[0] || service.name} down OR outage`;
  const subreddits = Array.isArray(service.subreddits) ? service.subreddits : ['sysadmin'];

  return {
    xLiveUrl: `https://x.com/search?q=${encodeURIComponent(xQuery)}&f=live`,
    redditGlobalUrl: `https://www.reddit.com/search/?q=${encodeURIComponent(redditGlobalQ)}&sort=new&t=day`,
    subredditLinks: subreddits.map((sub) => ({
      label: `r/${sub}`,
      url: `https://www.reddit.com/r/${encodeURIComponent(sub)}/new/`,
    })),
  };
}

export function computeSocialVerdict({ serviceStatus, recentSocialCount, communityCount24h }) {
  if (serviceStatus === 'outage' || serviceStatus === 'degraded') {
    return {
      label: 'Confirmed by Official Telemetry',
      tone: serviceStatus === 'outage' ? 'critical' : 'warning',
      detail: 'Official provider status feed reports an active disruption.',
    };
  }
  if (serviceStatus === 'maintenance') {
    return {
      label: 'Planned Update / Rollout Active',
      tone: 'info',
      detail: 'Scheduled maintenance or core rollout is actively underway.',
    };
  }
  if (communityCount24h >= 5 || recentSocialCount >= 3) {
    return {
      label: 'Early Social Chatter Detected',
      tone: 'warning',
      detail: 'Official page is green, but fresh outage discussions are spiking externally.',
    };
  }
  return {
    label: 'No Verified Widespread Outage',
    tone: 'ok',
    detail: 'Official telemetry and public streams show normal behavior; check local DNS or ISP.',
  };
}

const socialCache = new Map();
const SOCIAL_TTL_MS = 90 * 1000;

export async function getSocialPulse(service, communityCount24h = 0) {
  const cached = socialCache.get(service.id);
  const now = Date.now();

  let payload;
  if (cached && now - cached.fetchedAt < SOCIAL_TTL_MS) {
    payload = cached.data;
  } else {
    const brandTerms = collectBrandTerms(service);
    const xPublicQuery = buildPublicXQuery(service);

    const [hnPosts, mastoPosts, xResult, xPublicResult, redditResult] = await Promise.all([
      fetchHackerNews(service.hnQuery || `${service.name} outage`),
      fetchMastodonTag(service.mastodonTag || service.shortName),
      fetchOptionalX(service.xQuery),
      fetchPublicX({
        query: xPublicQuery,
        matchTerms: brandTerms,
        limit: 6,
        prefix: `x-${service.id}`,
      }),
      fetchOptionalReddit(service),
    ]);

    const xPosts = xResult.posts.length > 0 ? xResult.posts : xPublicResult.posts;
    const combined = [...xPosts, ...redditResult.posts, ...hnPosts, ...mastoPosts]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 15);

    const outageRegex = /\b(down|outage|degraded|broken|500|502|503|504|issue|disruption|update|volatility)\b/i;
    const recentCutoff = Date.now() - 48 * 60 * 60 * 1000;
    const recentSocialCount = combined.filter(
      (p) => new Date(p.createdAt).getTime() >= recentCutoff && outageRegex.test(p.text)
    ).length;

    payload = {
      posts: combined,
      recentSocialCount,
      adapters: {
        hackerNews: true,
        mastodon: true,
        xPublic: true,
        xApi: xResult.connected,
        redditApi: redditResult.connected,
      },
      links: buildVerificationLinks(service),
      fetchedAt: new Date().toISOString(),
    };

    socialCache.set(service.id, { fetchedAt: now, data: payload });
  }

  return {
    ...payload,
    communityCount24h,
    verdict: computeSocialVerdict({
      serviceStatus: service.status,
      recentSocialCount: payload.recentSocialCount,
      communityCount24h,
    }),
  };
}
