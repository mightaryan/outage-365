import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from '../server/catalog.js';
import { createStore } from '../server/store.js';
import { createStatusService } from '../server/statusService.js';
import { getNewsAndFeatures } from '../server/news.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SNAPSHOT_DIR = path.join(DIST_DIR, 'snapshot');

async function main() {
  const emptyStorePath = path.join(os.tmpdir(), `outage365-snapshot-${process.pid}.json`);
  const store = createStore(emptyStorePath);
  const statusService = createStatusService(store);

  const snapshot = await statusService.getAll(true);
  const news = await getNewsAndFeatures(snapshot.services || [], true);

  await fs.mkdir(SNAPSHOT_DIR, { recursive: true });
  await fs.writeFile(
    path.join(SNAPSHOT_DIR, 'services.json'),
    JSON.stringify({ categories: CATEGORIES, ...snapshot }),
    'utf8'
  );
  await fs.writeFile(
    path.join(SNAPSHOT_DIR, 'news.json'),
    JSON.stringify(news),
    'utf8'
  );
  await fs.writeFile(
    path.join(SNAPSHOT_DIR, 'health.json'),
    JSON.stringify(
      {
        ok: true,
        service: 'outage-365',
        mode: 'static-snapshot',
        version: '2.0.0',
        timestamp: new Date().toISOString(),
        totalServices: snapshot.summary.totalServices,
        totalSubServices: snapshot.summary.totalSubServices,
        degraded: snapshot.summary.degraded,
        outage: snapshot.summary.outage,
      },
      null,
      2
    ),
    'utf8'
  );
  await fs.writeFile(path.join(DIST_DIR, '.nojekyll'), '', 'utf8');

  console.log(
    `Generated static snapshot: ${snapshot.summary.totalServices} services, ` +
      `${news.articles.length} articles, ${news.featureTracker.length} feature updates`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Failed to generate Outage 365 static snapshot:', err);
  process.exit(1);
});
