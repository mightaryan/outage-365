export interface ExtractedLink {
  label: string;
  url: string;
}

export interface ParsedSummary {
  text: string;
  links: ExtractedLink[];
}

function labelForUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('developers.google.com') && u.pathname.includes('core-updates')) {
      return 'Core Updates Docs';
    }
    if (u.hostname.includes('developers.google.com') && u.pathname.includes('spam')) {
      return 'Spam Policies Docs';
    }
    if (u.hostname.includes('developers.google.com')) {
      return 'Google Search Docs';
    }
    const lastSeg = u.pathname.split('/').filter(Boolean).pop();
    if (lastSeg && lastSeg.length <= 22) {
      return `${u.hostname.replace(/^www\./, '')} / ${lastSeg}`;
    }
    return u.hostname.replace(/^www\./, '');
  } catch {
    return 'Reference Link';
  }
}

/**
 * Strip raw <https://...> angle brackets, Markdown links, and **bold** markers,
 * returning clean prose alongside deduplicated clickable link pills.
 */
export function parseSummary(raw = ''): ParsedSummary {
  const links: ExtractedLink[] = [];
  const seen = new Set<string>();

  const addLink = (url: string, explicitLabel?: string) => {
    const cleanUrl = url.replace(/[.,;)\]]+$/, '');
    if (seen.has(cleanUrl)) return;
    seen.add(cleanUrl);
    links.push({
      label: explicitLabel?.trim() || labelForUrl(cleanUrl),
      url: cleanUrl,
    });
  };

  let text = String(raw || '');

  // 0. HTML anchor links: <a href="...">Label</a>
  text = text.replace(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, url, label) => {
    const cleanLabel = label.replace(/<[^>]+>/g, '').trim();
    addLink(url, cleanLabel || undefined);
    return cleanLabel;
  });

  // 1. Markdown links: [Label](https://...)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, label, url) => {
    addLink(url, label);
    return label;
  });

  // 2. Angle-bracket URLs: <https://...>
  text = text.replace(/<(https?:\/\/[^>\s]+)>/g, (_m, url) => {
    addLink(url);
    return '';
  });

  // 3. Bare URLs
  text = text.replace(/https?:\/\/[^\s)>\]]+/g, (url) => {
    addLink(url);
    return '';
  });

  // 4. Strip remaining HTML tags/entities, Markdown bold markers, and stray spacing
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\*\*([^*]+)\*\*/g, '$1:')
    .replace(/:\s*\n/g, ': ')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text, links };
}

export function extractSeoSignals(title = '', rawText = ''): string[] {
  const combined = `${title} ${rawText}`;
  const tags: string[] = [];

  if (/preannounced|scheduled to be released/i.test(combined)) tags.push('Preannounced');
  else if (/rollout|rolling out/i.test(combined)) tags.push('Rolling Out');

  if (/all locations and languages/i.test(combined)) tags.push('Global · All Languages');
  if (/freshness/i.test(combined)) tags.push('Freshness Signals');
  if (/longer, more complex questions|complex/i.test(combined)) tags.push('Complex Queries');
  if (/spam/i.test(combined)) tags.push('Spam Policy');
  if (/core update/i.test(combined)) tags.push('Core Ranking');
  if (/indexing|crawling/i.test(combined)) tags.push('Crawl / Indexing');

  return tags.slice(0, 4);
}

export function formatDuration(startIso?: string | null, endIso?: string | null): string | null {
  if (!startIso || !endIso) return null;
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (Number.isNaN(ms) || ms <= 0) return null;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 48) return `${Math.max(1, hours)}h window`;
  return `${Math.round(hours / 24)}d rollout`;
}
