/**
 * Live Tech Incident News, Engineering Blog & Feature Tracker aggregator.
 * Automatically fetches public RSS and JSON feeds (X/Twitter Outage Wire,
 * Hacker News, Dev.to, Cloudflare Blog, GitHub Changelog, AWS What's New) with 5-minute caching.
 */
import { fetchPublicX } from './social.js';

const NEWS_CACHE_TTL_MS = 5 * 60 * 1000;
let newsCache = { fetchedAt: 0, data: null };

function cleanText(raw = '') {
  return String(raw)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function xmlTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? cleanText(m[1]) : '';
}

function parseRssItems(xml, { source, kind, badge, limit = 8 }) {
  const items = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || [];
  return items.slice(0, limit).map((block, idx) => {
    const title = xmlTag(block, 'title');
    const url = xmlTag(block, 'link');
    const pubDate = xmlTag(block, 'pubDate');
    const summary = xmlTag(block, 'description').slice(0, 220);
    const author = xmlTag(block, 'dc:creator') || source;

    return {
      id: `${source.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${idx}-${title.slice(0, 12)}`,
      title,
      summary: summary || title,
      url,
      source,
      author,
      kind, // 'article' | 'feature'
      badge,
      publishedAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
    };
  }).filter((item) => item.title && item.url);
}

async function fetchTextSafe(url, timeoutMs = 5500) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Outage365-NewsBot/2.0' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchJsonSafe(url, timeoutMs = 5500) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Outage365-NewsBot/2.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchHackerNewsArticles() {
  const queries = ['outage', 'postmortem'];
  const batches = await Promise.allSettled(
    queries.map((q) =>
      fetchJsonSafe(
        `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=6`
      )
    )
  );

  const seen = new Set();
  const list = [];
  for (const b of batches) {
    if (b.status !== 'fulfilled') continue;
    for (const h of b.value?.hits || []) {
      if (!h.title || seen.has(h.objectID)) continue;
      seen.add(h.objectID);
      const isPostmortem = /postmortem|incident|outage|down|bgp|dns/i.test(h.title);
      list.push({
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
  return list;
}

async function fetchDevToArticles() {
  try {
    const items = await fetchJsonSafe('https://dev.to/api/articles?tag=devops&per_page=8');
    if (!Array.isArray(items)) return [];
    return items.map((a) => ({
      id: `devto-${a.id}`,
      title: a.title,
      summary: cleanText(a.description || a.title).slice(0, 220),
      url: a.url,
      source: 'DEV Community',
      author: a.user?.name || a.user?.username || 'dev.to',
      kind: 'article',
      badge: 'Engineering Blog',
      publishedAt: a.published_at || new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function getNewsAndFeatures(services = [], force = false) {
  const now = Date.now();
  let external;

  if (!force && newsCache.data && now - newsCache.fetchedAt < NEWS_CACHE_TTL_MS) {
    external = newsCache.data;
  } else {
    const [hn, devto, xAlerts, cfXml, ghXml, awsXml] = await Promise.allSettled([
      fetchHackerNewsArticles(),
      fetchDevToArticles(),
      fetchPublicX({
        query: 'site:x.com ("outage" OR "is down" OR "degraded" OR "disruption") (AWS OR Cloudflare OR Microsoft OR Google OR OpenAI OR Anthropic OR Meta OR GitHub) when:14d',
        matchTerms: ['AWS', 'Cloudflare', 'Microsoft', 'Azure', 'Google', 'OpenAI', 'ChatGPT', 'Anthropic', 'Claude', 'Meta', 'Instagram', 'WhatsApp', 'GitHub'],
        limit: 7,
        prefix: 'news-x',
      }),
      fetchTextSafe('https://blog.cloudflare.com/rss/'),
      fetchTextSafe('https://github.blog/changelog/feed/'),
      fetchTextSafe('https://aws.amazon.com/about-aws/whats-new/recent/feed/'),
    ]);

    const xArticles = xAlerts.status === 'fulfilled'
      ? (xAlerts.value?.posts || []).map((p) => ({
          id: p.id,
          title: p.text,
          summary: `${p.author} · Live X (Twitter) outage and status monitoring stream.`,
          url: p.url,
          source: 'X / Twitter',
          author: p.author,
          kind: 'article',
          badge: 'X Outage Alert',
          publishedAt: p.createdAt,
        }))
      : [];

    const cfPosts = cfXml.status === 'fulfilled'
      ? parseRssItems(cfXml.value, { source: 'Cloudflare Blog', kind: 'article', badge: 'Infra & Security', limit: 6 })
      : [];

    const ghFeatures = ghXml.status === 'fulfilled'
      ? parseRssItems(ghXml.value, { source: 'GitHub Changelog', kind: 'feature', badge: 'GitHub Release', limit: 8 })
      : [];

    const awsFeatures = awsXml.status === 'fulfilled'
      ? parseRssItems(awsXml.value, { source: 'AWS What’s New', kind: 'feature', badge: 'AWS Launch', limit: 8 })
      : [];

    const articles = [
      ...xArticles,
      ...cfPosts,
      ...(hn.status === 'fulfilled' ? hn.value : []),
      ...(devto.status === 'fulfilled' ? devto.value : []),
    ]
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .slice(0, 28);

    const externalFeatures = [...ghFeatures, ...awsFeatures]
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .slice(0, 20);

    external = { articles, externalFeatures, fetchedAt: new Date().toISOString() };
    newsCache = { fetchedAt: now, data: external };
  }

  // Merge live SEO & active incident notices into Feature/Incident Tracker
  const seoService = services.find((s) => s.id === 'google-search');
  const seoItems = seoService
    ? [...seoService.maintenances, ...seoService.activeIncidents, ...seoService.recentIncidents.slice(0, 3)].map((ev) => ({
        id: `seo-track-${ev.id}`,
        title: ev.title,
        summary: cleanText(ev.summary).slice(0, 220),
        url: 'https://status.search.google.com/',
        source: 'Google Search Status',
        author: 'Google Search',
        kind: 'feature',
        badge: ev.resolvedAt ? 'SEO Completed' : 'SEO Rollout',
        publishedAt: 'startedAt' in ev ? ev.startedAt : ev.scheduledFor,
      }))
    : [];

  const featureTracker = [...seoItems, ...external.externalFeatures].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );

  return {
    articles: external.articles,
    featureTracker,
    fetchedAt: external.fetchedAt,
  };
}
