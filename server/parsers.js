/**
 * Feed parsers converting diverse official status APIs (JSON, RSS/XML, UTF-16)
 * into Outage 365's unified telemetry schema.
 */

export const STATUS_RANK = {
  unknown: 0,
  operational: 1,
  maintenance: 2,
  degraded: 3,
  outage: 4,
};

export function worstStatus(statuses) {
  let worst = 'operational';
  for (const s of statuses) {
    if ((STATUS_RANK[s] ?? 0) > (STATUS_RANK[worst] ?? 0)) {
      worst = s;
    }
  }
  return worst;
}

export function mapStatuspageComponentStatus(raw) {
  switch (raw) {
    case 'operational':
      return 'operational';
    case 'under_maintenance':
      return 'maintenance';
    case 'degraded_performance':
    case 'partial_outage':
      return 'degraded';
    case 'major_outage':
      return 'outage';
    default:
      return 'unknown';
  }
}

export function mapStatuspageIndicator(indicator) {
  switch (indicator) {
    case 'none':
      return 'operational';
    case 'maintenance':
      return 'maintenance';
    case 'minor':
      return 'degraded';
    case 'major':
    case 'critical':
      return 'outage';
    default:
      return 'operational';
  }
}

export function decodeXmlEntities(str = '') {
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractXmlTag(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeXmlEntities(match[1]) : '';
}

/**
 * Parse Atlassian Statuspage v2 /api/v2/summary.json
 */
export function parseStatuspageV2(json, baselineSubServices = []) {
  const components = Array.isArray(json?.components) ? json.components : [];
  const groupNames = new Map();
  for (const c of components) {
    if (c.group) groupNames.set(c.id, c.name);
  }

  const leafComponents = components.filter((c) => !c.group);
  const liveSubs = leafComponents.map((c) => ({
    id: c.id || c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: c.name,
    group: (c.group_id && groupNames.get(c.group_id)) || 'Core Services',
    status: mapStatuspageComponentStatus(c.status),
    updatedAt: c.updated_at || null,
  }));

  const pageStatusRaw = String(json?.page?.status || '').toUpperCase();
  const pageFallback = pageStatusRaw === 'HASISSUES'
    ? 'degraded'
    : pageStatusRaw === 'UNDERMAINTENANCE'
      ? 'maintenance'
      : 'operational';
  const indicatorStatus = json?.status?.indicator
    ? mapStatuspageIndicator(json.status.indicator)
    : pageFallback;
  let subServices = liveSubs;
  if (liveSubs.length === 0) {
    subServices = baselineSubServices.map((s) => ({
      ...s,
      status: indicatorStatus,
      updatedAt: null,
    }));
  } else if (liveSubs.length < 4 && baselineSubServices.length > liveSubs.length) {
    const seen = new Set(liveSubs.map((s) => s.name.toLowerCase()));
    const extra = baselineSubServices
      .filter((b) => !seen.has(b.name.toLowerCase()))
      .map((b) => ({ ...b, status: indicatorStatus, updatedAt: null }));
    subServices = [...liveSubs, ...extra];
  }

  const rawIncidents = Array.isArray(json?.incidents) ? json.incidents : [];
  const activeIncidents = [];
  const recentIncidents = [];

  for (const inc of rawIncidents) {
    const rawUpdates = Array.isArray(inc.incident_updates) ? inc.incident_updates : [];
    const updates = rawUpdates
      .slice(0, 8)
      .filter((u) => u?.body)
      .map((u, idx) => ({
        id: u.id || `${inc.id}-u${idx}`,
        status: u.status || inc.status || 'update',
        body: u.body,
        createdAt: u.display_at || u.created_at || u.updated_at || inc.started_at || inc.created_at,
      }));
    const latestUpdate = rawUpdates[0] || null;
    const formatted = {
      id: inc.id,
      title: inc.name,
      status: inc.status,
      impact: inc.impact || 'minor',
      startedAt: inc.started_at || inc.created_at,
      resolvedAt: inc.resolved_at || null,
      summary: latestUpdate?.body || inc.name,
      url: inc.shortlink || null,
      updates,
    };
    if (inc.status !== 'resolved' && inc.status !== 'postmortem') {
      activeIncidents.push(formatted);
    } else if (recentIncidents.length < 4) {
      recentIncidents.push(formatted);
    }
  }

  const rawMaint = Array.isArray(json?.scheduled_maintenances) ? json.scheduled_maintenances : [];
  const maintenances = rawMaint
    .filter((m) => m.status !== 'completed')
    .map((m) => {
      const rawUpdates = Array.isArray(m.incident_updates) ? m.incident_updates : [];
      const latestUpdate = rawUpdates[0] || null;
      const updates = rawUpdates
        .slice(0, 6)
        .filter((u) => u?.body)
        .map((u, idx) => ({
          id: u.id || `${m.id}-u${idx}`,
          status: u.status || m.status || 'scheduled',
          body: u.body,
          createdAt: u.display_at || u.created_at || u.updated_at || m.scheduled_for || m.started_at,
        }));
      return {
        id: m.id,
        title: m.name,
        status: m.status,
        impact: m.impact || 'maintenance',
        scheduledFor: m.scheduled_for || m.started_at,
        scheduledUntil: m.scheduled_until || null,
        summary: latestUpdate?.body || m.name,
        url: m.shortlink || null,
        affectedComponents: (m.components || []).map((c) => c.name),
        updates,
      };
    });

  const activeMaint = maintenances.some((m) => m.status === 'in_progress') ? 'maintenance' : 'operational';
  const overall = worstStatus([
    indicatorStatus,
    worstStatus(subServices.map((s) => s.status)),
    activeIncidents.length > 0 ? 'degraded' : 'operational',
    activeMaint,
  ]);

  return {
    status: overall,
    statusLabel: json?.status?.description || undefined,
    subServices,
    activeIncidents,
    recentIncidents,
    maintenances,
  };
}

function mapGoogleImpact(impact, isSeoFeed = false) {
  if (impact === 'SERVICE_OUTAGE') return 'outage';
  if (impact === 'SERVICE_DISRUPTION') return 'degraded';
  if (impact === 'SERVICE_INFORMATION') return isSeoFeed ? 'maintenance' : 'degraded';
  return 'degraded';
}

/**
 * Parse Google incidents.json (Search/SEO, Cloud, Workspace) + optional products.json catalog
 */
export function parseGoogleIncidents(
  incidents,
  baselineSubServices = [],
  { isSeoFeed = false, products = [] } = {}
) {
  const list = Array.isArray(incidents) ? [...incidents] : [];
  list.sort((a, b) => new Date(b.begin || b.created).getTime() - new Date(a.begin || a.created).getTime());

  const activeIncidents = [];
  const recentIncidents = [];
  const maintenances = [];
  const affectedStatuses = new Map();

  for (const inc of list) {
    const isActive = !inc.end;
    const rawUpdates = Array.isArray(inc.updates) ? inc.updates : [];
    const updates = [...rawUpdates]
      .reverse()
      .slice(0, 8)
      .filter((u) => u?.text)
      .map((u, idx) => ({
        id: `${inc.id}-u${idx}`,
        status: u.status || (isActive ? 'update' : 'resolved'),
        body: u.text,
        createdAt: u.when || u.created || u.modified || inc.begin || inc.created,
      }));
    const latestUpdate = rawUpdates.length > 0 ? rawUpdates[rawUpdates.length - 1] : null;
    const mappedLevel = mapGoogleImpact(inc.status_impact, isSeoFeed);
    const affectedNames = (inc.affected_products || []).map((p) => p.title).filter(Boolean);
    const summaryText = latestUpdate?.text || inc.external_desc || 'Service update';

    if (isActive) {
      if (inc.status_impact === 'SERVICE_INFORMATION' && (isSeoFeed || /update|maintenance|rollout/i.test(inc.external_desc || ''))) {
        maintenances.push({
          id: inc.id,
          title: inc.external_desc || 'Planned Update',
          status: 'in_progress',
          impact: 'maintenance',
          scheduledFor: inc.begin || inc.created,
          scheduledUntil: null,
          summary: summaryText,
          affectedComponents: affectedNames,
          updates,
        });
      } else {
        activeIncidents.push({
          id: inc.id,
          title: inc.external_desc || 'Active Service Event',
          status: latestUpdate?.status || 'investigating',
          impact: mappedLevel,
          startedAt: inc.begin || inc.created,
          resolvedAt: null,
          summary: summaryText,
          affectedComponents: affectedNames,
          updates,
        });
      }

      for (const name of affectedNames) {
        affectedStatuses.set(name.toLowerCase(), mappedLevel);
      }
    } else if (recentIncidents.length < 5) {
      recentIncidents.push({
        id: inc.id,
        title: inc.external_desc || 'Resolved Event',
        status: 'resolved',
        impact: inc.status_impact || 'resolved',
        startedAt: inc.begin || inc.created,
        resolvedAt: inc.end,
        summary: summaryText,
        affectedComponents: affectedNames,
      });
    }
  }

  // Build full product list from official products.json + curated baseline
  const combinedBase = [];
  const seenNames = new Set();

  for (const p of Array.isArray(products) ? products : []) {
    const title = String(p.current_title || p.title || '').trim();
    if (!title || seenNames.has(title.toLowerCase())) continue;
    seenNames.add(title.toLowerCase());
    combinedBase.push({
      id: p.id || title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: title,
      group: isSeoFeed ? 'Search Pipeline' : 'Official Catalog',
    });
  }

  for (const sub of baselineSubServices) {
    const key = sub.name.toLowerCase();
    const already = [...seenNames].some((n) => n === key || n.includes(key) || key.includes(n));
    if (!already) {
      seenNames.add(key);
      combinedBase.push(sub);
    }
  }

  const subServices = combinedBase.map((sub) => {
    let matched = 'operational';
    const subLower = sub.name.toLowerCase();
    for (const [prodName, level] of affectedStatuses.entries()) {
      if (subLower === prodName || subLower.includes(prodName) || prodName.includes(subLower)) {
        matched = worstStatus([matched, level]);
      }
    }
    return { ...sub, status: matched, updatedAt: null };
  });

  for (const [prodName, level] of affectedStatuses.entries()) {
    const already = subServices.some((s) => s.name.toLowerCase().includes(prodName));
    if (!already) {
      subServices.unshift({
        id: prodName.replace(/[^a-z0-9]+/g, '-'),
        name: prodName.replace(/\b\w/g, (c) => c.toUpperCase()),
        group: 'Active Impact',
        status: level,
        updatedAt: null,
      });
    }
  }

  const overall = worstStatus([
    ...subServices.map((s) => s.status),
    ...activeIncidents.map((i) => i.impact),
    maintenances.length > 0 ? 'maintenance' : 'operational',
  ]);

  return {
    status: overall,
    subServices,
    activeIncidents,
    recentIncidents,
    maintenances,
  };
}

/**
 * Decode UTF-16BE / UTF-16LE / UTF-8 buffer safely (used for AWS currentevents).
 */
export function decodeTextBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

/**
 * Parse AWS Health public currentevents JSON
 */
export function parseAwsHealth(events, baselineSubServices = []) {
  const list = Array.isArray(events) ? events : [];
  const activeIncidents = [];
  const subServices = baselineSubServices.map((s) => ({ ...s, status: 'operational', updatedAt: null }));

  for (const ev of list) {
    const lastLog = Array.isArray(ev.event_log) && ev.event_log.length > 0
      ? ev.event_log[ev.event_log.length - 1]
      : null;
    const regionLabel = ev.region_name || 'Global';
    const serviceLabel = ev.service_name || ev.service || 'AWS Service';
    const statusCode = String(ev.status ?? '1');
    const level = statusCode === '3' ? 'outage' : 'degraded';

    activeIncidents.push({
      id: ev.arn || `${ev.service}-${ev.date}`,
      title: `${serviceLabel} — ${regionLabel} (${ev.summary || 'Disruption'})`,
      status: 'ongoing',
      impact: level,
      startedAt: ev.date ? new Date(Number(ev.date) * 1000).toISOString() : new Date().toISOString(),
      resolvedAt: null,
      summary: lastLog?.message || ev.summary || 'Ongoing regional disruption reported by AWS Health.',
      affectedComponents: [regionLabel, serviceLabel],
    });

    subServices.unshift({
      id: `aws-${(ev.service || regionLabel).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: `${serviceLabel} (${regionLabel})`,
      group: 'Regional Impact',
      status: level,
      updatedAt: lastLog?.timestamp ? new Date(Number(lastLog.timestamp) * 1000).toISOString() : null,
    });
  }

  const overall = activeIncidents.length >= 4
    ? 'outage'
    : activeIncidents.length > 0
      ? 'degraded'
      : 'operational';

  return {
    status: overall,
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}

/**
 * Parse Meta metastatus.com/data/orgs.json
 */
export function parseMetaOrgs(orgs) {
  const list = Array.isArray(orgs) ? orgs : [];
  const subServices = [];
  const activeIncidents = [];

  for (const org of list) {
    const services = Array.isArray(org.services) ? org.services : [];
    for (const svc of services) {
      const rawStatus = String(svc.status || 'No known issues');
      const healthy = /no known issues|operational|normal/i.test(rawStatus);
      const level = healthy
        ? 'operational'
        : /major|outage|down|disruption/i.test(rawStatus)
          ? 'outage'
          : 'degraded';

      subServices.push({
        id: `${org.id}-${svc.id}`,
        name: `${org.name} · ${svc.name}`,
        group: org.name,
        status: level,
        updatedAt: svc.time || null,
      });

      if (!healthy) {
        activeIncidents.push({
          id: `meta-${org.id}-${svc.id}`,
          title: `${org.name}: ${svc.name}`,
          status: rawStatus,
          impact: level,
          startedAt: svc.time || new Date().toISOString(),
          resolvedAt: null,
          summary: `Meta reports "${rawStatus}" on ${org.name} (${svc.name}).`,
        });
      }
    }
  }

  return {
    status: worstStatus(subServices.map((s) => s.status)),
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}

function mapBetterStackState(raw) {
  switch (String(raw || '').toLowerCase()) {
    case 'operational':
      return 'operational';
    case 'maintenance':
      return 'maintenance';
    case 'degraded':
      return 'degraded';
    case 'downtime':
      return 'outage';
    default:
      return 'operational';
  }
}

/**
 * Parse BetterStack /index.json status pages (Hugging Face, Together AI, Modal)
 */
export function parseBetterStack(json, baselineSubServices = []) {
  const included = Array.isArray(json?.included) ? json.included : [];
  const sectionNames = new Map();

  for (const item of included) {
    if (item.type === 'status_page_section') {
      sectionNames.set(String(item.id), item.attributes?.name || 'Core Services');
    }
  }

  const resources = included.filter((item) => item.type === 'status_page_resource');
  const subServices = resources.length > 0
    ? resources.map((r) => ({
        id: String(r.id),
        name: r.attributes?.public_name || 'Service',
        group: sectionNames.get(String(r.attributes?.status_page_section_id)) || 'Core Services',
        status: mapBetterStackState(r.attributes?.status),
        updatedAt: null,
      }))
    : baselineSubServices.map((s) => ({ ...s, status: 'operational', updatedAt: null }));

  const activeIncidents = [];
  const recentIncidents = [];
  for (const item of included) {
    if (item.type !== 'status_report') continue;
    const attr = item.attributes || {};
    const isResolved = attr.aggregate_state === 'resolved' || Boolean(attr.ends_at);
    const formatted = {
      id: String(item.id),
      title: attr.title || 'Service Event',
      status: attr.aggregate_state || 'investigating',
      impact: mapBetterStackState(attr.aggregate_state),
      startedAt: attr.starts_at || new Date().toISOString(),
      resolvedAt: attr.ends_at || null,
      summary: attr.title || 'Status event reported on BetterStack.',
    };
    if (!isResolved) {
      activeIncidents.push(formatted);
    } else if (recentIncidents.length < 4) {
      recentIncidents.push(formatted);
    }
  }

  const overall = worstStatus([
    mapBetterStackState(json?.data?.attributes?.aggregate_state),
    ...subServices.map((s) => s.status),
  ]);

  return {
    status: overall,
    subServices,
    activeIncidents,
    recentIncidents,
    maintenances: [],
  };
}

/**
 * Parse Stripe status.stripe.com/current + baseline product surfaces
 */
export function parseStripeStatus(json, baselineSubServices = []) {
  const statuses = json?.statuses || {};
  const labelMap = {
    api: 'Stripe API',
    webhooks: 'Webhooks',
    dashboard: 'Dashboard',
    stripejs: 'Stripe.js',
    checkout: 'Checkout',
    supportsite: 'Support Site',
  };

  const liveSubs = Object.entries(statuses).map(([key, val]) => {
    const s = val === 'up' ? 'operational' : val === 'degraded' ? 'degraded' : 'outage';
    return {
      id: key,
      name: labelMap[key] || key,
      group: 'Core Telemetry',
      status: s,
      updatedAt: null,
    };
  });

  const seen = new Set(liveSubs.map((s) => s.name.toLowerCase()));
  const extraSubs = baselineSubServices
    .filter((b) => !seen.has(b.name.toLowerCase()))
    .map((b) => ({ ...b, status: 'operational', updatedAt: null }));
  const subServices = [...liveSubs, ...extraSubs];

  const overall = json?.largestatus === 'up'
    ? worstStatus(liveSubs.map((s) => s.status))
    : json?.largestatus === 'degraded'
      ? 'degraded'
      : 'outage';

  const activeIncidents = overall !== 'operational'
    ? [{
        id: 'stripe-current',
        title: json?.message || 'Stripe Service Degradation',
        status: overall,
        impact: overall,
        startedAt: new Date().toISOString(),
        resolvedAt: null,
        summary: json?.message || 'Issue reported on Stripe status.',
      }]
    : [];

  return {
    status: overall,
    statusLabel: json?.message,
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}

/**
 * Parse Slack status.slack.com/api/v2.0.0/current
 */
export function parseSlackStatus(json, baselineSubServices = []) {
  const active = Array.isArray(json?.active_incidents) ? json.active_incidents : [];
  const activeIncidents = active.map((inc) => ({
    id: String(inc.id || inc.title),
    title: inc.title || 'Slack Incident',
    status: inc.status || 'active',
    impact: inc.type === 'outage' ? 'outage' : 'degraded',
    startedAt: inc.date_created || json?.date_updated || new Date().toISOString(),
    resolvedAt: null,
    summary: inc.notes?.[0]?.body || inc.title || 'Active Slack incident.',
    affectedComponents: inc.services || [],
  }));

  const affectedSet = new Set(
    activeIncidents.flatMap((i) => (i.affectedComponents || []).map((x) => x.toLowerCase()))
  );

  const subServices = baselineSubServices.map((sub) => {
    const hit = [...affectedSet].some((name) => sub.name.toLowerCase().includes(name) || name.includes(sub.name.toLowerCase()));
    return {
      ...sub,
      status: hit ? 'degraded' : json?.status === 'ok' ? 'operational' : 'degraded',
      updatedAt: json?.date_updated || null,
    };
  });

  const overall = json?.status === 'ok' && activeIncidents.length === 0
    ? 'operational'
    : worstStatus(activeIncidents.map((i) => i.impact));

  return {
    status: overall,
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}

function mapAzureDevOpsHealth(raw) {
  switch (String(raw || '').toLowerCase()) {
    case 'healthy':
      return 'operational';
    case 'degraded':
    case 'advisory':
      return 'degraded';
    case 'unhealthy':
      return 'outage';
    default:
      return 'operational';
  }
}

/**
 * Parse Microsoft Azure DevOps health JSON
 */
export function parseAzureDevOps(json) {
  const services = Array.isArray(json?.services) ? json.services : [];
  const subServices = [];
  const activeIncidents = [];

  for (const svc of services) {
    const geos = Array.isArray(svc.geographies) ? svc.geographies : [];
    for (const geo of geos) {
      const level = mapAzureDevOpsHealth(geo.health);
      subServices.push({
        id: `${svc.id}-${geo.id}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        name: `${svc.id} (${geo.name || geo.id})`,
        group: svc.id,
        status: level,
        updatedAt: json?.lastUpdated || null,
      });
      if (level !== 'operational') {
        activeIncidents.push({
          id: `azdo-${svc.id}-${geo.id}`,
          title: `Azure DevOps ${svc.id} degraded in ${geo.name || geo.id}`,
          status: geo.health,
          impact: level,
          startedAt: json?.lastUpdated || new Date().toISOString(),
          resolvedAt: null,
          summary: json?.status?.message || `${svc.id} health is ${geo.health} in ${geo.name || geo.id}.`,
        });
      }
    }
  }

  const overall = worstStatus([
    mapAzureDevOpsHealth(json?.status?.health),
    ...subServices.map((s) => s.status),
  ]);

  return {
    status: overall,
    statusLabel: json?.status?.message,
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}

/**
 * Parse Microsoft Azure public RSS feed
 */
export function parseAzureRss(xml, baselineSubServices = []) {
  const itemMatches = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || [];
  const activeIncidents = itemMatches.map((block, idx) => {
    const title = extractXmlTag(block, 'title') || `Azure Event #${idx + 1}`;
    const description = extractXmlTag(block, 'description') || title;
    const pubDate = extractXmlTag(block, 'pubDate');
    const link = extractXmlTag(block, 'link');
    const isOutage = /outage|unavailable|critical|down/i.test(`${title} ${description}`);
    return {
      id: `azure-rss-${idx}-${title.slice(0, 16)}`,
      title,
      status: 'active',
      impact: isOutage ? 'outage' : 'degraded',
      startedAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
      resolvedAt: null,
      summary: description,
      url: link || null,
    };
  });

  const subServices = baselineSubServices.map((sub) => {
    const matched = activeIncidents.find((inc) =>
      `${inc.title} ${inc.summary}`.toLowerCase().includes(sub.name.toLowerCase().split(' ')[0])
    );
    return {
      ...sub,
      status: matched ? matched.impact : 'operational',
      updatedAt: null,
    };
  });

  return {
    status: activeIncidents.length >= 2 ? 'outage' : activeIncidents.length > 0 ? 'degraded' : 'operational',
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}

function mapXboxState(state) {
  const s = String(state || 'None');
  if (!s || s === 'None') return 'operational';
  if (/major|outage|down/i.test(s)) return 'outage';
  return 'degraded';
}

/**
 * Parse Microsoft Xbox Live JSON or XML status feed (Categories + Scenarios)
 */
export function parseXboxXml(raw, baselineSubServices = []) {
  const trimmed = String(raw || '').trim();
  const subServices = [];
  const activeIncidents = [];

  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed);
      const groups = [
        ...(Array.isArray(json.CoreServices) ? json.CoreServices : []),
        ...(Array.isArray(json.Titles) ? json.Titles : []),
      ];
      for (const cat of groups) {
        const catName = cat.Name || 'Xbox Live';
        const scenarios = Array.isArray(cat.Scenarios) ? cat.Scenarios : [];
        if (scenarios.length === 0) {
          const level = mapXboxState(cat.Status?.Name);
          subServices.push({
            id: `xbox-cat-${cat.Id || catName}`,
            name: catName,
            group: 'Xbox Live',
            status: level,
            updatedAt: null,
          });
        } else {
          for (const sc of scenarios) {
            const stateName = sc.Status?.Name || cat.Status?.Name || 'None';
            const level = mapXboxState(stateName);
            subServices.push({
              id: `xbox-sc-${sc.Id || sc.Name}`,
              name: sc.Name || catName,
              group: catName,
              status: level,
              updatedAt: null,
            });
            if (level !== 'operational') {
              activeIncidents.push({
                id: `xbox-inc-${sc.Id || sc.Name}`,
                title: `Xbox ${catName}: ${sc.Name} (${stateName})`,
                status: stateName,
                impact: level,
                startedAt: new Date().toISOString(),
                resolvedAt: null,
                summary: sc.Description || `Xbox Live reports "${stateName}" for ${sc.Name}.`,
              });
            }
          }
        }
      }
    } catch {
      // Fall through to XML parser if malformed JSON
    }
  }

  if (subServices.length === 0) {
    const categories = trimmed.match(/<Category>[\s\S]*?<\/Category>/gi) || [];
    for (const cat of categories) {
      const name = extractXmlTag(cat, 'Name') || 'Xbox Service';
      const state = extractXmlTag(cat, 'State') || extractXmlTag(cat.match(/<Status>[\s\S]*?<\/Status>/i)?.[0] || '', 'Name') || 'None';
      const level = mapXboxState(state);

      subServices.push({
        id: `xbox-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name,
        group: 'Xbox Live',
        status: level,
        updatedAt: null,
      });

      if (level !== 'operational') {
        activeIncidents.push({
          id: `xbox-inc-${name}`,
          title: `Xbox Live: ${name} (${state})`,
          status: state,
          impact: level,
          startedAt: new Date().toISOString(),
          resolvedAt: null,
          summary: `Xbox Live reports "${state}" for ${name}.`,
        });
      }
    }
  }

  const finalSubs = subServices.length > 0
    ? subServices
    : baselineSubServices.map((s) => ({ ...s, status: 'operational', updatedAt: null }));

  return {
    status: worstStatus(finalSubs.map((s) => s.status)),
    subServices: finalSubs,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}

/**
 * Parse Apple System Status JSON (78+ services)
 */
export function parseAppleStatus(json) {
  const list = Array.isArray(json?.services) ? json.services : [];
  const subServices = [];
  const activeIncidents = [];
  const maintenances = [];

  for (const svc of list) {
    const events = Array.isArray(svc.events) ? svc.events : [];
    const activeEvents = events.filter((e) => !/resolved|completed/i.test(String(e.eventStatus || '')));
    let level = 'operational';

    for (const ev of activeEvents) {
      const type = String(ev.statusType || ev.eventStatus || '');
      if (/outage/i.test(type)) level = worstStatus([level, 'outage']);
      else if (/maintenance/i.test(type)) level = worstStatus([level, 'maintenance']);
      else level = worstStatus([level, 'degraded']);

      const item = {
        id: `apple-${svc.serviceName}-${ev.messageId || ev.startDate || activeIncidents.length}`,
        title: `${svc.serviceName}: ${ev.statusType || 'Issue'}`,
        status: ev.eventStatus || 'ongoing',
        impact: level,
        startedAt: ev.startDate || new Date().toISOString(),
        resolvedAt: null,
        summary: ev.message || `${svc.serviceName} status update from Apple.`,
      };
      if (level === 'maintenance') {
        maintenances.push({
          ...item,
          scheduledFor: item.startedAt,
          scheduledUntil: ev.endDate || null,
          affectedComponents: [svc.serviceName],
        });
      } else {
        activeIncidents.push(item);
      }
    }

    subServices.push({
      id: `apple-${String(svc.serviceName).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: svc.serviceName,
      group: 'Apple Ecosystem',
      status: level,
      updatedAt: null,
    });
  }

  return {
    status: worstStatus(subServices.map((s) => s.status)),
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances,
  };
}

function mapStatusIoCode(code) {
  const n = Number(code);
  if (n === 100) return 'operational';
  if (n === 200) return 'maintenance';
  if (n === 300 || n === 400) return 'degraded';
  if (n >= 500) return 'outage';
  return 'operational';
}

/**
 * Parse Status.io v1 JSON (used by GitLab)
 */
export function parseGitLabStatusIo(json) {
  const result = json?.result || {};
  const components = Array.isArray(result.status) ? result.status : [];
  const subServices = components.map((c) => ({
    id: String(c.id || c.name),
    name: c.name,
    group: 'GitLab Platform',
    status: mapStatusIoCode(c.status_code),
    updatedAt: c.updated || null,
  }));

  const activeIncidents = (Array.isArray(result.incidents) ? result.incidents : []).map((inc) => ({
    id: String(inc._id || inc.name),
    title: inc.name || 'GitLab Incident',
    status: 'ongoing',
    impact: mapStatusIoCode(inc.status_code),
    startedAt: inc.datetime_open || new Date().toISOString(),
    resolvedAt: null,
    summary: inc.messages?.[0]?.details || inc.name || 'Active GitLab incident.',
    updates: (Array.isArray(inc.messages) ? inc.messages : []).slice(0, 6).map((m, idx) => ({
      id: `gl-${idx}`,
      status: m.state ? String(m.state) : 'update',
      body: m.details || inc.name,
      createdAt: m.datetime || inc.datetime_open || new Date().toISOString(),
    })),
  }));

  const maintenances = (Array.isArray(result.maintenance?.active) ? result.maintenance.active : []).map((m) => ({
    id: String(m._id || m.name),
    title: m.name || 'Scheduled Maintenance',
    status: 'in_progress',
    scheduledFor: m.datetime_open || new Date().toISOString(),
    scheduledUntil: m.datetime_planned_end || null,
    summary: m.messages?.[0]?.details || m.name || 'Scheduled GitLab maintenance.',
    affectedComponents: [],
  }));

  return {
    status: worstStatus([
      mapStatusIoCode(result.status_overall?.status_code),
      ...subServices.map((s) => s.status),
    ]),
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances,
  };
}

/**
 * Parse Heroku v4 current-status JSON
 */
export function parseHerokuStatus(json) {
  const systems = Array.isArray(json?.status) ? json.status : [];
  const subServices = systems.map((s) => ({
    id: `heroku-${String(s.system).toLowerCase()}`,
    name: `Heroku ${s.system}`,
    group: 'Platform',
    status: s.status === 'green' ? 'operational' : s.status === 'yellow' ? 'degraded' : 'outage',
    updatedAt: null,
  }));

  const activeIncidents = (Array.isArray(json?.incidents) ? json.incidents : []).map((inc) => ({
    id: String(inc.id || inc.title),
    title: inc.title || 'Heroku Incident',
    status: inc.state || 'open',
    impact: 'degraded',
    startedAt: inc.created_at || new Date().toISOString(),
    resolvedAt: null,
    summary: inc.updates?.[0]?.contents || inc.title || 'Active Heroku issue.',
    url: inc.full_url || null,
    updates: (Array.isArray(inc.updates) ? inc.updates : []).slice(0, 6).map((u, idx) => ({
      id: String(u.id || idx),
      status: u.update_type || inc.state || 'update',
      body: u.contents || inc.title,
      createdAt: u.updated_at || u.created_at || inc.created_at || new Date().toISOString(),
    })),
  }));

  const maintenances = (Array.isArray(json?.scheduled) ? json.scheduled : []).map((m) => ({
    id: String(m.id || m.title),
    title: m.title || 'Scheduled Heroku Maintenance',
    status: 'scheduled',
    scheduledFor: m.created_at || new Date().toISOString(),
    scheduledUntil: null,
    summary: m.updates?.[0]?.contents || m.title || 'Planned Heroku maintenance.',
    affectedComponents: [],
  }));

  return {
    status: worstStatus(subServices.map((s) => s.status)),
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances,
  };
}

/**
 * Parse PlayStation Network SCEA JSON + baseline platform endpoints
 */
export function parsePlayStationStatus(json, baselineSubServices = []) {
  const countries = Array.isArray(json?.countries) ? json.countries : [];
  const us = countries.find((c) => c.countryCode === 'US') || countries[0] || {};
  const services = Array.isArray(us.services) ? us.services : [];

  const liveSubs = services.map((s) => {
    const active = Array.isArray(s.status) && s.status.length > 0;
    return {
      id: s.serviceId || s.serviceName,
      name: s.serviceName,
      group: 'PlayStation Network',
      status: active ? 'degraded' : 'operational',
      updatedAt: null,
    };
  });

  const seen = new Set(liveSubs.map((s) => s.name.toLowerCase()));
  const extra = baselineSubServices
    .filter((b) => !seen.has(b.name.toLowerCase()))
    .map((b) => ({ ...b, status: 'operational', updatedAt: null }));
  const subServices = [...liveSubs, ...extra];

  const activeIncidents = services
    .filter((s) => Array.isArray(s.status) && s.status.length > 0)
    .map((s) => ({
      id: `psn-${s.serviceId}`,
      title: `PlayStation ${s.serviceName} Disruption`,
      status: 'active',
      impact: 'degraded',
      startedAt: new Date().toISOString(),
      resolvedAt: null,
      summary: `${s.serviceName} is experiencing service issues on PlayStation Network.`,
    }));

  return {
    status: worstStatus(subServices.map((s) => s.status)),
    subServices,
    activeIncidents,
    recentIncidents: [],
    maintenances: [],
  };
}
