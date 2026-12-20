import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { CATEGORIES, SERVICE_CATALOG } from '../server/catalog.js';
import {
  decodeTextBuffer,
  parseAppleStatus,
  parseAwsHealth,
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
} from '../server/parsers.js';
import { validatePublicUrl } from '../server/probe.js';
import { computeSocialVerdict, parsePublicXRss } from '../server/social.js';
import { createStore } from '../server/store.js';
import { createApp } from '../server/index.js';

test('catalog includes 230+ verified B2B tech service providers, MAANG, and AI/LLM labs', () => {
  assert.ok(SERVICE_CATALOG.length >= 230, `Expected >= 230, got ${SERVICE_CATALOG.length}`);
  assert.ok(CATEGORIES.includes('AI & LLMs'));
  assert.ok(CATEGORIES.includes('Developer & Data'));
  assert.ok(CATEGORIES.includes('Cybersecurity & IT'));
  assert.ok(CATEGORIES.includes('Payments & Infra'));
  assert.ok(!CATEGORIES.includes('Retail & Consumer'));
  assert.ok(!CATEGORIES.includes('Healthcare & Industrial'));
  const ids = SERVICE_CATALOG.map((s) => s.id);
  const idSet = new Set(ids);
  assert.equal(idSet.size, ids.length, 'Catalog service IDs must be unique');
  for (const required of [
    'microsoft-azure', 'microsoft-azure-devops', 'microsoft-identity', 'xbox', 'apple', 'aws',
    'google-search', 'google-cloud', 'google-workspace', 'firebase', 'meta', 'cloudflare', 'github',
    'gitlab', 'openai', 'anthropic', 'gemini', 'deepseek', 'xai-grok', 'perplexity', 'huggingface',
    'together', 'fireworks', 'cerebras', 'openrouter', 'replicate', 'stability', 'midjourney', 'suno',
    'cursor', 'replit', 'modal', 'baseten', 'wandb', 'fal', 'deepgram', 'assemblyai', 'ai21',
    'cohere', 'groq', 'mistral', 'runway', 'elevenlabs', 'pinecone',
    'nvidia', 'adobe', 'linkedin', 'okta', 'auth0', 'paypal', 'steam', 'riot-games',
    'ibm', 'oracle', 'cisco', 'salesforce', 'intel', 'amd', 'sap', 'workday', 'servicenow',
    'snyk', 'jfrog', 'buildkite', 'temporal', 'doppler', 'tailscale', 'cockroachlabs',
    'databricks', 'datadog', 'splunk', 'dynatrace', 'pagerduty', 'crowdstrike', 'paloalto', 'zscaler',
    'fastly', 'algolia', 'redis', 'neon', 'railway', 'backblaze', 'zendesk', 'intercom',
    'segment', 'zapier', 'mixpanel', 'braze', 'avalara', 'chargebee', 'recurly', 'adyen',
    'visa', 'mastercard', 'fiserv', 'fis', 'stripe', 'figma', 'notion', 'zoom', 'youtube', 'netflix', 'spotify',
  ]) {
    assert.ok(idSet.has(required), `Missing required B2B tech provider: ${required}`);
  }
});

test('parseStatuspageV2 extracts sub-services, incidents, and scheduled maintenances', () => {
  const payload = {
    status: { indicator: 'minor', description: 'Minor Service Outage' },
    components: [
      { id: 'grp1', name: 'Core', group: true },
      { id: 'c1', name: 'Git Operations', status: 'operational', group_id: 'grp1' },
      { id: 'c2', name: 'Actions', status: 'partial_outage', group_id: 'grp1' },
    ],
    incidents: [
      {
        id: 'inc1',
        name: 'Actions Runner Queue Delays',
        status: 'investigating',
        impact: 'minor',
        started_at: '2026-12-19T10:00:00Z',
        incident_updates: [{ body: 'Investigating runner delays.' }],
      },
    ],
    scheduled_maintenances: [
      {
        id: 'm1',
        name: 'Database Upgrade',
        status: 'scheduled',
        scheduled_for: '2026-12-20T02:00:00Z',
        components: [{ name: 'Actions' }],
        incident_updates: [{ body: 'Planned window.' }],
      },
    ],
  };

  const parsed = parseStatuspageV2(payload);
  assert.equal(parsed.status, 'degraded');
  assert.equal(parsed.subServices.length, 2);
  assert.equal(parsed.subServices[1].group, 'Core');
  assert.equal(parsed.subServices[1].status, 'degraded');
  assert.equal(parsed.activeIncidents.length, 1);
  assert.equal(parsed.activeIncidents[0].updates.length, 1);
  assert.equal(parsed.maintenances.length, 1);
});

test('parsePublicXRss extracts X / Twitter outage alerts while filtering bare profiles and stock chatter', () => {
  const sampleXml = `
    <rss><channel>
      <item>
        <title>We're investigating an outage preventing users from signing in to Microsoft 365 @MSFT365Status - X</title>
        <link>https://news.google.com/rss/articles/test1</link>
        <pubDate>Thu, 17 Dec 2026 08:58:22 GMT</pubDate>
        <source url="https://x.com">X</source>
      </item>
      <item>
        <title>Microsoft 365 Status (@MSFT365Status) - X</title>
        <link>https://news.google.com/rss/articles/profile</link>
        <pubDate>Mon, 13 May 2024 07:44:23 GMT</pubDate>
        <source url="https://x.com">X</source>
      </item>
      <item>
        <title>Microsoft shares down 3% amid market rally today - X</title>
        <link>https://news.google.com/rss/articles/stock</link>
        <pubDate>Thu, 17 Dec 2026 09:00:00 GMT</pubDate>
        <source url="https://x.com">X</source>
      </item>
    </channel></rss>
  `;
  const parsed = parsePublicXRss(sampleXml, ['Microsoft'], { limit: 5 });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source, 'X / Twitter');
  assert.equal(parsed[0].author, '@MSFT365Status');
});

test('parseBetterStack extracts resources, sections, and active status reports', () => {
  const payload = {
    data: { attributes: { aggregate_state: 'degraded' } },
    included: [
      { id: 'sec1', type: 'status_page_section', attributes: { name: 'Inference Endpoints' } },
      {
        id: 'res1',
        type: 'status_page_resource',
        attributes: {
          public_name: 'Model Hub API',
          status_page_section_id: 'sec1',
          status: 'operational',
        },
      },
      {
        id: 'res2',
        type: 'status_page_resource',
        attributes: {
          public_name: 'Serverless GPU Spaces',
          status_page_section_id: 'sec1',
          status: 'degraded',
        },
      },
      {
        id: 'rep1',
        type: 'status_report',
        attributes: {
          title: 'Elevated GPU Scheduling Latency',
          aggregate_state: 'degraded',
          starts_at: '2026-12-20T01:00:00Z',
          ends_at: null,
        },
      },
    ],
  };

  const parsed = parseBetterStack(payload);
  assert.equal(parsed.status, 'degraded');
  assert.equal(parsed.subServices.length, 2);
  assert.equal(parsed.subServices[1].group, 'Inference Endpoints');
  assert.equal(parsed.subServices[1].status, 'degraded');
  assert.equal(parsed.activeIncidents.length, 1);
});

test('parseGoogleIncidents classifies active SEO core update as maintenance and ended incident as resolved', () => {
  const incidents = [
    {
      id: 'seo-1',
      begin: '2026-12-16T18:00:00Z',
      external_desc: 'January 2027 core update',
      status_impact: 'SERVICE_INFORMATION',
      affected_products: [{ title: 'Ranking' }],
      updates: [{ text: 'Preannounced core update.' }],
    },
    {
      id: 'seo-2',
      begin: '2026-12-08T08:00:00Z',
      end: '2026-12-09T12:00:00Z',
      external_desc: 'December 2026 spam update',
      status_impact: 'SERVICE_INFORMATION',
      affected_products: [{ title: 'Ranking' }],
      updates: [{ text: 'Completed.' }],
    },
  ];

  const parsed = parseGoogleIncidents(
    incidents,
    [{ id: 'ranking', name: 'Ranking & Core Updates', group: 'Search Quality' }],
    { isSeoFeed: true, products: [{ id: 'crawl', title: 'Crawling' }, { id: 'idx', title: 'Indexing' }] }
  );
  assert.equal(parsed.status, 'maintenance');
  assert.equal(parsed.maintenances.length, 1);
  assert.equal(parsed.recentIncidents.length, 1);
  assert.ok(parsed.subServices.length >= 3);
  assert.equal(parsed.subServices.find((s) => s.id === 'ranking').status, 'maintenance');
});

test('decodeTextBuffer decodes UTF-16BE with BOM and parseAwsHealth maps active regional events', () => {
  const sample = JSON.stringify([
    {
      date: '1772369485',
      arn: 'arn:aws:health:me-central-1::event/1',
      region_name: 'UAE',
      status: '3',
      service: 'ec2',
      service_name: 'Amazon EC2',
      summary: 'Region Availability',
      event_log: [{ message: 'Localized power issue.', timestamp: 1772369500 }],
    },
  ]);

  const beBytes = new Uint8Array(2 + sample.length * 2);
  beBytes[0] = 0xfe;
  beBytes[1] = 0xff;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    beBytes[2 + i * 2] = (code >> 8) & 0xff;
    beBytes[2 + i * 2 + 1] = code & 0xff;
  }

  const decoded = decodeTextBuffer(beBytes.buffer);
  const events = JSON.parse(decoded);
  const parsed = parseAwsHealth(events, [{ id: 's3', name: 'Amazon S3', group: 'Storage' }]);
  assert.equal(parsed.status, 'degraded');
  assert.equal(parsed.activeIncidents.length, 1);
  assert.equal(parsed.subServices[0].status, 'outage');
});

test('Microsoft Azure RSS, Azure DevOps, and Xbox XML parsers detect healthy and degraded states', () => {
  const azDev = parseAzureDevOps({
    status: { health: 'degraded', message: 'Pipeline lag in EU' },
    services: [
      {
        id: 'Pipelines',
        geographies: [
          { id: 'US', name: 'United States', health: 'healthy' },
          { id: 'EU', name: 'Europe', health: 'degraded' },
        ],
      },
    ],
  });
  assert.equal(azDev.status, 'degraded');
  assert.equal(azDev.activeIncidents.length, 1);

  const azRss = parseAzureRss(
    '<rss><channel><item><title>Azure Storage East US disruption</title><description>Latency on Storage blobs</description></item></channel></rss>',
    [{ id: 'storage', name: 'Azure Storage & Blob', group: 'Storage' }]
  );
  assert.equal(azRss.status, 'degraded');
  assert.equal(azRss.subServices[0].status, 'degraded');

  const xbox = parseXboxXml(
    '<ServiceStatus><CoreServices><Category><Name>Account &amp; profile</Name><Status><Name>None</Name></Status></Category><Category><Name>Multiplayer</Name><Status><Name>Limited</Name></Status></Category></CoreServices></ServiceStatus>'
  );
  assert.equal(xbox.status, 'degraded');
  assert.equal(xbox.subServices.length, 2);

  const xboxJson = parseXboxXml(JSON.stringify({
    CoreServices: [
      {
        Id: 23,
        Name: 'Account & profile',
        Status: { Name: 'None' },
        Scenarios: [
          { Id: 1, Name: 'Sign-in', Status: { Name: 'None' } },
          { Id: 2, Name: 'Cloud gaming', Status: { Name: 'Limited' } },
        ],
      },
    ],
  }));
  assert.equal(xboxJson.status, 'degraded');
  assert.equal(xboxJson.subServices.length, 2);
  assert.equal(xboxJson.subServices[1].group, 'Account & profile');
});

test('Apple, GitLab Status.io, Heroku, PlayStation, Meta, Stripe, and Slack parsers map sub-services cleanly', () => {
  const apple = parseAppleStatus({
    services: [
      { serviceName: 'App Store', events: [] },
      { serviceName: 'iCloud Mail', events: [{ statusType: 'Outage', eventStatus: 'ongoing', message: 'Mail outage' }] },
    ],
  });
  assert.equal(apple.status, 'outage');
  assert.equal(apple.activeIncidents.length, 1);

  const gl = parseGitLabStatusIo({
    result: {
      status_overall: { status_code: 300 },
      status: [{ id: '1', name: 'Git SSH', status_code: 300 }],
      incidents: [],
      maintenance: { active: [] },
    },
  });
  assert.equal(gl.status, 'degraded');

  const heroku = parseHerokuStatus({
    status: [{ system: 'Apps', status: 'green' }, { system: 'Data', status: 'yellow' }],
    incidents: [],
    scheduled: [],
  });
  assert.equal(heroku.status, 'degraded');

  const psn = parsePlayStationStatus({
    countries: [{ countryCode: 'US', services: [{ serviceId: 'store', serviceName: 'PlayStation Store', status: [] }] }],
  });
  assert.equal(psn.status, 'operational');

  const meta = parseMetaOrgs([
    {
      id: 'ads-manager',
      name: 'Facebook Ads Manager',
      services: [
        { id: 1, name: 'Ads Delivery', status: 'No known issues' },
        { id: 2, name: 'Ads Reporting', status: 'Major disruption' },
      ],
    },
  ]);
  assert.equal(meta.status, 'outage');

  const stripe = parseStripeStatus({
    statuses: { api: 'up', webhooks: 'degraded' },
    largestatus: 'degraded',
    message: 'Webhook latency',
  });
  assert.equal(stripe.status, 'degraded');

  const slack = parseSlackStatus({ status: 'ok', active_incidents: [] }, [
    { id: 'messaging', name: 'Messaging', group: 'Core' },
  ]);
  assert.equal(slack.status, 'operational');
});

test('validatePublicUrl rejects localhost and private/metadata IPs', async () => {
  await assert.rejects(() => validatePublicUrl('http://127.0.0.1:8080/health'));
  await assert.rejects(() => validatePublicUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => validatePublicUrl('http://localhost:3001/api/health'));
  await assert.rejects(() => validatePublicUrl('ftp://example.com'));
  const valid = await validatePublicUrl('https://1.1.1.1/dns-query');
  assert.equal(valid.hostname, '1.1.1.1');
});

test('computeSocialVerdict accurately classifies official vs social spike states', () => {
  assert.equal(
    computeSocialVerdict({ serviceStatus: 'outage', recentSocialCount: 0, communityCount24h: 0 }).tone,
    'critical'
  );
  assert.equal(
    computeSocialVerdict({ serviceStatus: 'operational', recentSocialCount: 4, communityCount24h: 0 }).tone,
    'warning'
  );
  assert.equal(
    computeSocialVerdict({ serviceStatus: 'operational', recentSocialCount: 0, communityCount24h: 0 }).tone,
    'ok'
  );
});

test('API routes support services, maintenance CRUD, community reporting, and probe validation', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'outage365-test-'));
  const store = createStore(path.join(tmpDir, 'store.json'));

  const mockStatusService = {
    invalidateCache() {},
    warmCache() {},
    startAutoSync() {},
    stopAutoSync() {},
    subscribe() {
      return () => {};
    },
    async getAll() {
      const storeData = await store.read();
      const counts = await store.getCommunityCounts();
      return {
        summary: {
          totalServices: 1,
          operational: 1,
          degraded: 0,
          outage: 0,
          maintenance: 0,
          unknown: 0,
          totalSubServices: 1,
          activeIncidents: 0,
          plannedUpdates: storeData.customMaintenances.length,
          lastUpdatedAt: new Date().toISOString(),
        },
        services: [
          {
            id: 'github',
            name: 'GitHub',
            shortName: 'GitHub',
            category: 'Developer & Data',
            accent: '#7c3aed',
            status: 'operational',
            latencyMs: 42,
            sourceState: 'live-api',
            httpStatus: 200,
            checkedAt: new Date().toISOString(),
            subServices: [{ id: 'git', name: 'Git Operations', group: 'Core', status: 'operational', updatedAt: null }],
            subServiceCounts: { total: 1, healthy: 1, issues: 0 },
            activeIncidents: [],
            recentIncidents: [],
            maintenances: storeData.customMaintenances,
            workarounds: [],
            alternatives: [],
            verificationLinks: { xLiveUrl: 'https://x.com', redditGlobalUrl: 'https://reddit.com', subredditLinks: [] },
            communityReports24h: counts.github || 0,
          },
        ],
        customMaintenances: storeData.customMaintenances,
      };
    },
    async getById(id) {
      const all = await this.getAll();
      return all.services.find((s) => s.id === id) || null;
    },
  };

  const { app } = createApp({ store, statusService: mockStatusService });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.service, 'outage-365');

    const svcs = await (await fetch(`${baseUrl}/api/services`)).json();
    assert.equal(svcs.services.length, 1);

    const rep = await (await fetch(`${baseUrl}/api/services/github/report`, { method: 'POST' })).json();
    assert.equal(rep.count24h, 1);

    const created = await (
      await fetch(`${baseUrl}/api/maintenance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: 'github',
          serviceName: 'GitHub',
          title: 'Planned Runner Upgrade',
          summary: '15 min queue pause',
          status: 'scheduled',
        }),
      })
    ).json();
    assert.ok(created.id.startsWith('maint-'));

    const maintList = await (await fetch(`${baseUrl}/api/maintenance`)).json();
    assert.equal(maintList.items.length, 1);

    const delRes = await fetch(`${baseUrl}/api/maintenance/${created.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);

    const newsRes = await fetch(`${baseUrl}/api/news`);
    assert.equal(newsRes.status, 200);
    const newsJson = await newsRes.json();
    assert.ok(Array.isArray(newsJson.articles));
    assert.ok(Array.isArray(newsJson.featureTracker));

    const probeBad = await fetch(`${baseUrl}/api/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:3001/api/health' }),
    });
    assert.equal(probeBad.status, 400);

    const discoverBad = await fetch(`${baseUrl}/api/discover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'a' }),
    });
    assert.equal(discoverBad.status, 400);

    const apiMissing = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(apiMissing.status, 404);
    const apiMissingJson = await apiMissing.json();
    assert.equal(apiMissingJson.error, 'API route not found.');

    // Verify SSE /api/stream emits initial snapshot event cleanly
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/stream`, { signal: sseController.signal });
    assert.equal(sseRes.status, 200);
    assert.ok(sseRes.headers.get('content-type')?.includes('text/event-stream'));
    const reader = sseRes.body.getReader();
    const { value } = await reader.read();
    const chunk = new TextDecoder().decode(value);
    assert.ok(chunk.includes('event: snapshot'));
    sseController.abort();
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Vite static base and server port avoid localhost IPv4/IPv6 3001 split', async () => {
  const viteCfg = await fs.readFile(path.resolve('vite.config.ts'), 'utf8');
  assert.match(viteCfg, /base:\s*['"]\.\/['"]/);
  assert.match(viteCfg, /127\.0\.0\.1/);
  assert.match(viteCfg, /3365/);

  const serverEntry = await fs.readFile(path.resolve('server/index.js'), 'utf8');
  assert.match(serverEntry, /3365/);
  assert.match(serverEntry, /app\.listen\(port,\s*host/);
});
