#!/usr/bin/env node
/**
 * Downloads the snapshots and feed state currently published on GitHub Pages into
 * <dir>, so each run keeps last-known-good stories for feeds that fail and sends
 * conditional requests (ETag / Last-Modified) instead of refetching unchanged feeds.
 * A missing site (the very first run) is not an error.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const site = 'https://antoniadm.github.io/worldiptv-news/';
const dir = process.argv[2] ?? 'site';

async function get(path) {
  const response = await fetch(new URL(path, site), { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}
async function save(path, value) {
  await mkdir(join(dir, path, '..'), { recursive: true });
  await writeFile(join(dir, path), `${JSON.stringify(value)}\n`);
}

let index;
try {
  index = await get('data/news/index.json');
} catch (error) {
  console.log(`No published snapshots yet (${error.message}); starting fresh.`);
  process.exit(0);
}
await save('data/news/index.json', index);
for (const { id } of index.editions ?? []) {
  if (!/^[a-z]{2,5}(?:-[a-z]{2,5})?$/.test(id)) continue;
  try {
    await save(`data/news/${id}.json`, await get(`data/news/${id}.json`));
  } catch (error) {
    console.log(`Skipping ${id}: ${error.message}`);
  }
}
for (const name of ['news-state.json', 'news-report.json']) {
  try {
    await save(`state/${name}`, await get(`state/${name}`));
  } catch (error) {
    console.log(`Skipping ${name}: ${error.message}`);
  }
}
try {
  // The TV guide (see guide-sync.ts): kept as published until the next refresh.
  await save('data/epg.json', await get('data/epg.json'));
} catch (error) {
  console.log(`Skipping the TV guide: ${error.message}`);
}
console.log(`Restored ${index.editions?.length ?? 0} editions.`);
