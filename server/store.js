import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STORE_PATH = path.resolve(__dirname, '..', 'data', 'store.json');

const EMPTY_STORE = {
  customServices: [],
  customMaintenances: [],
  communityReports: {}, // { [serviceId]: number[] (timestamps in ms) }
};

export function createStore(storePath = DEFAULT_STORE_PATH) {
  let writeChain = Promise.resolve();

  async function read() {
    try {
      const raw = await fs.readFile(storePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        customServices: Array.isArray(parsed.customServices) ? parsed.customServices : [],
        customMaintenances: Array.isArray(parsed.customMaintenances) ? parsed.customMaintenances : [],
        communityReports: parsed.communityReports && typeof parsed.communityReports === 'object' ? parsed.communityReports : {},
      };
    } catch {
      return structuredClone(EMPTY_STORE);
    }
  }

  async function mutate(updater) {
    const task = writeChain.then(async () => {
      const data = await read();
      const result = await updater(data);
      await fs.mkdir(path.dirname(storePath), { recursive: true });
      const tmpPath = `${storePath}.${crypto.randomUUID().slice(0, 6)}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
      await fs.rename(tmpPath, storePath);
      return result;
    });
    writeChain = task.catch(() => {});
    return task;
  }

  return {
    read,
    async addCustomService(input) {
      const item = {
        id: `custom-${crypto.randomUUID().slice(0, 8)}`,
        name: String(input.name).trim(),
        shortName: String(input.shortName || input.name).trim().slice(0, 18),
        category: String(input.category || 'Custom'),
        feedUrl: String(input.feedUrl).trim(),
        feedType: String(input.feedType || 'http-probe'),
        statusPageUrl: String(input.statusPageUrl || input.feedUrl).trim(),
        accent: '#38bdf8',
        keywords: [String(input.name).toLowerCase()],
        subreddits: ['sysadmin'],
        xQuery: `${input.name} (down OR outage)`,
        mastodonTag: String(input.name).toLowerCase().replace(/[^a-z0-9]/g, ''),
        hnQuery: `${input.name} outage`,
        baselineSubServices: Array.isArray(input.subServices) && input.subServices.length > 0
          ? input.subServices
          : [{ id: 'endpoint', name: 'Primary Endpoint', group: 'Health Check' }],
        workarounds: input.workarounds || [],
        alternatives: input.alternatives || [],
        createdAt: new Date().toISOString(),
      };
      await mutate((data) => {
        data.customServices.push(item);
      });
      return item;
    },

    async removeCustomService(id) {
      return mutate((data) => {
        const before = data.customServices.length;
        data.customServices = data.customServices.filter((s) => s.id !== id);
        return data.customServices.length !== before;
      });
    },

    async addCustomMaintenance(input) {
      const item = {
        id: `maint-${crypto.randomUUID().slice(0, 8)}`,
        serviceId: String(input.serviceId || 'custom'),
        serviceName: String(input.serviceName || 'Custom Service').trim(),
        title: String(input.title).trim(),
        summary: String(input.summary || '').trim(),
        status: String(input.status || 'scheduled'), // scheduled | in_progress
        scheduledFor: input.scheduledFor || new Date().toISOString(),
        scheduledUntil: input.scheduledUntil || null,
        endpointUrl: input.endpointUrl ? String(input.endpointUrl).trim() : null,
        affectedComponents: Array.isArray(input.affectedComponents)
          ? input.affectedComponents.filter(Boolean)
          : [],
        createdAt: new Date().toISOString(),
        isCustom: true,
      };
      await mutate((data) => {
        data.customMaintenances.unshift(item);
      });
      return item;
    },

    async removeCustomMaintenance(id) {
      return mutate((data) => {
        const before = data.customMaintenances.length;
        data.customMaintenances = data.customMaintenances.filter((m) => m.id !== id);
        return data.customMaintenances.length !== before;
      });
    },

    async recordCommunityReport(serviceId) {
      const now = Date.now();
      const cutoff = now - 24 * 60 * 60 * 1000;
      return mutate((data) => {
        const existing = Array.isArray(data.communityReports[serviceId])
          ? data.communityReports[serviceId].filter((ts) => ts >= cutoff)
          : [];
        existing.push(now);
        data.communityReports[serviceId] = existing;
        return { serviceId, count24h: existing.length, lastReportedAt: new Date(now).toISOString() };
      });
    },

    async getCommunityCounts() {
      const data = await read();
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const counts = {};
      for (const [id, list] of Object.entries(data.communityReports)) {
        if (Array.isArray(list)) {
          counts[id] = list.filter((ts) => ts >= cutoff).length;
        }
      }
      return counts;
    },
  };
}
