import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { CATEGORIES } from './catalog.js';
import { createStore } from './store.js';
import { createStatusService } from './statusService.js';
import { discoverCompanyStatus, probeEndpoint, validatePublicUrl } from './probe.js';
import { getSocialPulse } from './social.js';
import { getNewsAndFeatures } from './news.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

function createRateLimiter(maxRequests, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const list = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }
    list.push(now);
    hits.set(key, list);
    next();
  };
}

export function createApp({ store = createStore(), statusService } = {}) {
  const serviceMgr = statusService || createStatusService(store);
  const app = express();

  const probeLimiter = createRateLimiter(30, 60_000);
  const reportLimiter = createRateLimiter(20, 60_000);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'outage-365', version: '2.0.0', timestamp: new Date().toISOString() });
  });

  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event, payload) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    };

    serviceMgr
      .getAll(false)
      .then((snapshot) => sendEvent('snapshot', snapshot))
      .catch(() => {});

    const unsubscribe = typeof serviceMgr.subscribe === 'function'
      ? serviceMgr.subscribe((snapshot) => sendEvent('snapshot', snapshot))
      : () => {};

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': keepalive\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.get('/api/services', async (req, res) => {
    try {
      const force = req.query.force === '1' || req.query.force === 'true';
      const data = await serviceMgr.getAll(force);
      res.json({
        categories: CATEGORIES,
        ...data,
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to load service statuses.' });
    }
  });

  app.get('/api/services/:id', async (req, res) => {
    try {
      const svc = await serviceMgr.getById(req.params.id);
      if (!svc) return res.status(404).json({ error: 'Service not found.' });
      res.json(svc);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to fetch service detail.' });
    }
  });

  app.post('/api/services/:id/report', reportLimiter, async (req, res) => {
    try {
      const svc = await serviceMgr.getById(req.params.id);
      if (!svc) return res.status(404).json({ error: 'Service not found.' });
      const report = await store.recordCommunityReport(req.params.id);
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/social/:id', async (req, res) => {
    try {
      const svc = await serviceMgr.getById(req.params.id);
      if (!svc) return res.status(404).json({ error: 'Service not found.' });
      const counts = await store.getCommunityCounts();
      const pulse = await getSocialPulse(svc, counts[svc.id] || 0);
      res.json(pulse);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to fetch social pulse.' });
    }
  });

  app.get('/api/news', async (_req, res) => {
    try {
      const data = await serviceMgr.getAll(false);
      const news = await getNewsAndFeatures(data.services || []);
      res.json(news);
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to fetch news and feature tracker.' });
    }
  });

  app.get('/api/maintenance', async (_req, res) => {
    try {
      const data = await serviceMgr.getAll(false);
      const items = [];
      for (const svc of data.services) {
        for (const m of svc.maintenances || []) {
          items.push({
            ...m,
            serviceId: m.serviceId || svc.id,
            serviceName: m.serviceName || svc.name,
            category: svc.category,
          });
        }
      }
      for (const m of data.customMaintenances || []) {
        if (m.serviceId === 'custom') {
          items.push({ ...m, category: 'Custom' });
        }
      }
      items.sort((a, b) => new Date(b.scheduledFor || b.createdAt || 0) - new Date(a.scheduledFor || a.createdAt || 0));
      res.json({ items });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/maintenance', async (req, res) => {
    try {
      const { serviceId, serviceName, title, summary, status, scheduledFor, scheduledUntil, endpointUrl, affectedComponents } = req.body || {};
      if (!title || String(title).trim().length < 3) {
        return res.status(400).json({ error: 'Maintenance title (at least 3 chars) is required.' });
      }
      if (endpointUrl) {
        await validatePublicUrl(endpointUrl);
      }
      const created = await store.addCustomMaintenance({
        serviceId: serviceId || 'custom',
        serviceName: serviceName || 'Platform Update',
        title,
        summary,
        status: status === 'in_progress' ? 'in_progress' : 'scheduled',
        scheduledFor,
        scheduledUntil,
        endpointUrl,
        affectedComponents,
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/maintenance/:id', async (req, res) => {
    const removed = await store.removeCustomMaintenance(req.params.id);
    if (!removed) return res.status(404).json({ error: 'Maintenance notice not found.' });
    res.json({ ok: true });
  });

  app.post('/api/probe', probeLimiter, async (req, res) => {
    try {
      const { url } = req.body || {};
      if (!url) return res.status(400).json({ error: 'Endpoint URL is required.' });
      const result = await probeEndpoint(String(url).trim());
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Endpoint probe failed.' });
    }
  });

  app.post('/api/discover', probeLimiter, async (req, res) => {
    try {
      const { query } = req.body || {};
      if (!query || String(query).trim().length < 2) {
        return res.status(400).json({ error: 'Company name or domain (min 2 chars) is required.' });
      }
      const result = await discoverCompanyStatus(String(query).trim());
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message || 'Company discovery failed.' });
    }
  });

  app.post('/api/custom-services', async (req, res) => {
    try {
      const { name, feedUrl, statusPageUrl, category, feedType } = req.body || {};
      if (!name || String(name).trim().length < 2) {
        return res.status(400).json({ error: 'Service name is required.' });
      }
      if (!feedUrl) {
        return res.status(400).json({ error: 'Endpoint URL is required.' });
      }
      await validatePublicUrl(feedUrl);
      if (statusPageUrl) await validatePublicUrl(statusPageUrl);

      const created = await store.addCustomService({
        name,
        feedUrl,
        statusPageUrl: statusPageUrl || feedUrl,
        category: category || 'Custom',
        feedType: feedType || 'http-probe',
      });
      serviceMgr.invalidateCache();
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/custom-services/:id', async (req, res) => {
    const removed = await store.removeCustomService(req.params.id);
    if (!removed) return res.status(404).json({ error: 'Custom service not found.' });
    serviceMgr.invalidateCache();
    res.json({ ok: true });
  });

  app.use('/api/{*splat}', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((err, _req, res, _next) => {
    const status = err?.status || 500;
    res.status(status).json({ error: err?.message || 'Internal server error.' });
  });

  if (fs.existsSync(DIST_DIR)) {
    app.use(
      express.static(DIST_DIR, {
        maxAge: '1y',
        immutable: true,
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html') || filePath.endsWith('.json')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  return { app, serviceMgr };
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  const port = Number(process.env.PORT) || 3365;
  const host = process.env.HOST || '0.0.0.0';
  const { app, serviceMgr } = createApp();
  const server = app.listen(port, host, () => {
    console.log(`Outage 365 v2 API listening on http://127.0.0.1:${port} (bound ${host})`);
    serviceMgr.startAutoSync(45_000);
  });
  server.on('error', (err) => {
    console.error(`Failed to bind Outage 365 API on ${host}:${port}:`, err.message);
    process.exit(1);
  });

  const shutdown = () => {
    serviceMgr.stopAutoSync();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
