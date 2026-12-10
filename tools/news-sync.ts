/**
 * Fetches enabled publisher feeds and writes one small static snapshot per news edition
 * to apps/web/public/data/news/<edition>.json, plus index.json and a health report.
 *
 * - Only providers/feeds that pass the permission filter in packages/news/providers.ts.
 * - Network access goes through tools/safe-network.ts (public addresses only, redirect
 *   and size limits, timeouts). Feeds over 3 MB are rejected before parsing.
 * - Conditional requests (ETag / Last-Modified) and per-provider refresh intervals.
 * - At most two requests per host at a time, bounded overall concurrency, one retry.
 * - A failing feed never affects others: its items from the previous snapshot are
 *   reused (last-known-good, marked stale) until they age out.
 * - An edition is not overwritten if the new build collapses (too few articles).
 *
 * Usage: npm run news:sync [-- --only=gr,world-en] [--dry-run]
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { allowsFraming } from '../packages/news/framing';
import { imageReachable, withoutBlockedImages, type ImageCheck } from '../packages/news/images';
import { maxFeedBytes, parseFeed } from '../packages/news/parser';
import { toArticle } from '../packages/news/normalize';
import { buildEditionSnapshot } from '../packages/news/pipeline';
import { newsEditions, usableFeeds, usableProviders } from '../packages/news/providers';
import type {
  FeedHealth,
  NewsArticle,
  NewsEditionSnapshot,
  NewsFeed,
  NewsProvider,
  ProviderRegistry,
} from '../packages/news/types';
import { safeGet, wait } from './safe-network';

const root = process.cwd();
// The public news repo (antoniadm/worldiptv-news) runs this job with its own layout.
const registryPath = join(root, 'data/sources/news-providers.json');
const outputDir = resolve(root, process.env.NEWS_OUTPUT_DIR ?? 'apps/web/public/data/news');
const stateDir = resolve(root, process.env.NEWS_STATE_DIR ?? 'data/snapshots');
const statePath = join(stateDir, 'news-state.json');
const reportPath = join(stateDir, 'news-report.json');
const userAgent =
  'WorldIPTV-news/1.0 (+https://github.com/antoniadm/worldiptv-news; headline links)';
const concurrency = 16;
const perHost = 2;

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value] as const;
  }),
);
const only = args.get('only')?.split(',');
const dryRun = args.has('dry-run');

interface FeedState {
  etag?: string;
  lastModified?: string;
  lastSuccessAt?: string;
  lastAttemptAt?: string;
}
/** Whether a publisher's pages may be shown inside the website, from its own headers. */
interface FramingState {
  allowed: boolean;
  checkedAt: string;
  url: string;
  reason?: string;
}
type State = {
  version: 1;
  feeds: Record<string, FeedState>;
  framing?: Record<string, FramingState>;
  images?: Record<string, ImageCheck>;
};
const framingRecheckMs = 24 * 60 * 60 * 1000;

/**
 * Reads the response headers of one current article page (first 8 KB only) and records
 * whether X-Frame-Options / CSP frame-ancestors allow the in-site reader. Once a day per
 * publisher; a failed check keeps the previous answer.
 */
async function checkFraming(
  provider: NewsProvider,
  articleUrl: string,
  previous: FramingState | undefined,
  now: number,
): Promise<FramingState | undefined> {
  const checkedAt = new Date(now).toISOString();
  try {
    const response = await safeGet(articleUrl, {
      probe: true,
      includeHttpErrors: true,
      timeoutMs: 12000,
      userAgent,
      headers: { Accept: 'text/html' },
    });
    if (response.status < 200 || response.status >= 300)
      return (
        previous ?? {
          allowed: false,
          checkedAt,
          url: articleUrl,
          reason: `HTTP ${response.status}`,
        }
      );
    if (!response.url.startsWith('https:'))
      return { allowed: false, checkedAt, url: response.url, reason: 'not HTTPS' };
    const header = (name: string) => response.headers?.[name] as string | string[] | undefined;
    const allowed = allowsFraming({
      xFrameOptions: header('x-frame-options'),
      contentSecurityPolicy: header('content-security-policy'),
    });
    return { allowed, checkedAt, url: response.url, reason: allowed ? undefined : 'headers' };
  } catch (error) {
    console.warn(
      `${provider.id}: framing check failed (${error instanceof Error ? error.message : error})`,
    );
    return previous;
  }
}

/** Tries one current photo the way the app loads it: no referrer, first 4 KB only. */
async function checkImage(
  provider: NewsProvider,
  imageUrl: string,
  previous: ImageCheck | undefined,
  now: number,
): Promise<ImageCheck | undefined> {
  const checkedAt = new Date(now).toISOString();
  try {
    const response = await safeGet(imageUrl, {
      probe: true,
      includeHttpErrors: true,
      timeoutMs: 12000,
      userAgent,
      headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8' },
    });
    return { ...imageReachable(response), checkedAt, url: imageUrl };
  } catch (error) {
    // A network failure says nothing about the publisher's policy: keep what was known.
    console.warn(
      `${provider.id}: photo check failed (${error instanceof Error ? error.message : error})`,
    );
    return previous;
  }
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(path: string, value: unknown) {
  if (dryRun) return;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value)}\n`);
}

/** Decodes by HTTP charset, then XML declaration, then UTF-8 (handles windows-1253 etc). */
function decode(body: Buffer, contentType: string): string {
  const declared =
    /charset=([\w-]+)/i.exec(contentType)?.[1] ??
    /<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(body.subarray(0, 200).toString('latin1'))?.[1];
  try {
    return new TextDecoder(declared?.toLowerCase() ?? 'utf-8').decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

interface FeedResult {
  provider: NewsProvider;
  feed: NewsFeed;
  articles: NewsArticle[];
  health: FeedHealth;
}

async function fetchFeed(
  provider: NewsProvider,
  feed: NewsFeed,
  state: FeedState,
  previous: NewsArticle[],
  now: number,
): Promise<FeedResult> {
  const checkedAt = new Date(now).toISOString();
  const reuse = (stale: boolean, error?: string, status?: number): FeedResult => ({
    provider,
    feed,
    articles: previous,
    health: {
      providerId: provider.id,
      url: feed.url,
      ok: !error,
      status,
      items: previous.length,
      checkedAt,
      lastSuccessAt: state.lastSuccessAt,
      error,
      stale: stale || undefined,
    },
  });
  const due =
    !state.lastAttemptAt ||
    now - Date.parse(state.lastAttemptAt) >= provider.refreshMinutes * 60_000 - 60_000;
  if (!due && previous.length) return reuse(false);

  state.lastAttemptAt = checkedAt;
  const headers: Record<string, string> = {
    Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8',
  };
  if (state.etag) headers['If-None-Match'] = state.etag;
  if (state.lastModified) headers['If-Modified-Since'] = state.lastModified;

  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await safeGet(feed.url, {
        headers,
        userAgent,
        timeoutMs: 12000,
        maxBytes: maxFeedBytes,
        includeHttpErrors: true,
      });
      if (response.status === 304) {
        state.lastSuccessAt = checkedAt;
        return reuse(false, undefined, 304);
      }
      if (response.status < 200 || response.status >= 300) {
        lastError = `HTTP ${response.status}`;
        if (response.status >= 400 && response.status < 500 && response.status !== 429) break;
        await wait(1500);
        continue;
      }
      const { items, language } = parseFeed(decode(response.body, response.contentType));
      const articles = items
        .map((item) => toArticle(item, provider, feed, now, language))
        .filter((article): article is NewsArticle => !!article);
      state.etag = String(response.headers?.etag ?? '') || undefined;
      state.lastModified = String(response.headers?.['last-modified'] ?? '') || undefined;
      state.lastSuccessAt = checkedAt;
      return {
        provider,
        feed,
        articles,
        health: {
          providerId: provider.id,
          url: feed.url,
          ok: true,
          status: response.status,
          items: articles.length,
          checkedAt,
          lastSuccessAt: checkedAt,
        },
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (/size limit|Invalid XML|Not an RSS|entity/i.test(lastError)) break;
      await wait(1500);
    }
  }
  return reuse(true, lastError || 'Unknown error');
}

/** Runs tasks with a global concurrency limit and at most two in flight per host. */
async function runPolitely<T>(tasks: { host: string; run: () => Promise<T> }[]): Promise<T[]> {
  const results: T[] = [];
  const busy = new Map<string, number>();
  const queue = [...tasks];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (queue.length) {
        const index = queue.findIndex((task) => (busy.get(task.host) ?? 0) < perHost);
        if (index < 0) {
          await wait(100);
          continue;
        }
        const [task] = queue.splice(index, 1);
        busy.set(task.host, (busy.get(task.host) ?? 0) + 1);
        try {
          results.push(await task.run());
        } finally {
          busy.set(task.host, (busy.get(task.host) ?? 1) - 1);
        }
      }
    }),
  );
  return results;
}

async function main() {
  const now = Date.now();
  const registry = await readJson<ProviderRegistry | null>(registryPath, null);
  if (!registry) throw new Error(`Missing ${registryPath}`);
  const state = await readJson<State>(statePath, { version: 1, feeds: {} });
  const editions = newsEditions.filter((edition) => !only || only.includes(edition.id));

  const previousByEdition = new Map<string, NewsEditionSnapshot>();
  for (const edition of editions) {
    const snapshot = await readJson<NewsEditionSnapshot | null>(
      join(outputDir, `${edition.id}.json`),
      null,
    );
    if (snapshot?.version === 1) previousByEdition.set(edition.id, snapshot);
  }
  const previousByFeed = new Map<string, NewsArticle[]>();
  for (const snapshot of previousByEdition.values())
    for (const article of snapshot.articles) {
      const list = previousByFeed.get(article.feedUrl) ?? [];
      if (!list.some((item) => item.id === article.id)) list.push(article);
      previousByFeed.set(article.feedUrl, list);
    }

  const providers = usableProviders(registry).filter((provider) =>
    provider.editions.some((id) => editions.some((edition) => edition.id === id)),
  );
  const tasks = providers.flatMap((provider) =>
    usableFeeds(provider).map((feed) => ({
      host: new URL(feed.url).hostname,
      run: () =>
        fetchFeed(
          provider,
          feed,
          (state.feeds[feed.url] ??= {}),
          previousByFeed.get(feed.url) ?? [],
          now,
        ),
    })),
  );
  console.log(`Fetching ${tasks.length} feeds from ${providers.length} providers…`);
  const results = await runPolitely(tasks);

  // In-site reader permission: one current article per publisher, re-checked daily.
  const framing = (state.framing ??= {});
  const framingTasks = providers.flatMap((provider) => {
    const known = framing[provider.id];
    if (known && now - Date.parse(known.checkedAt) < framingRecheckMs) return [];
    const article = results
      .filter((result) => result.provider.id === provider.id)
      .flatMap((result) => result.articles)
      .filter((item) => item.url.startsWith('https:'))
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0];
    if (!article) return [];
    return [
      {
        host: new URL(article.url).hostname,
        run: async () => {
          const checked = await checkFraming(provider, article.url, known, now);
          if (checked) framing[provider.id] = checked;
        },
      },
    ];
  });
  if (framingTasks.length) {
    await runPolitely(framingTasks);
    console.log(`Checked in-site reader permission for ${framingTasks.length} publishers.`);
  }

  // Photo loading: one current photo per publisher, re-checked daily.
  const images = (state.images ??= {});
  const imageTasks = providers.flatMap((provider) => {
    const known = images[provider.id];
    if (known && now - Date.parse(known.checkedAt) < framingRecheckMs) return [];
    const image = results
      .filter((result) => result.provider.id === provider.id)
      .flatMap((result) => result.articles)
      .filter((item) => item.image?.url.startsWith('https:'))
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0]?.image;
    if (!image) return [];
    return [
      {
        host: new URL(image.url).hostname,
        run: async () => {
          const checked = await checkImage(provider, image.url, known, now);
          if (checked) images[provider.id] = checked;
        },
      },
    ];
  });
  if (imageTasks.length) {
    await runPolitely(imageTasks);
    const blocked = Object.entries(images).filter(([, check]) => !check.reachable);
    console.log(
      `Checked photo loading for ${imageTasks.length} publishers; ${blocked.length} refuse it${blocked.length ? ` (${blocked.map(([id]) => id).join(', ')})` : ''}.`,
    );
  }

  const index: { id: string; generatedAt: string; articles: number; stories: number }[] = [];
  for (const edition of editions) {
    const inEdition = results.filter((result) => result.provider.editions.includes(edition.id));
    const snapshot = buildEditionSnapshot(
      edition.id,
      inEdition.flatMap((result) => result.articles),
      [...new Set(inEdition.map((result) => result.provider))],
      inEdition.map((result) => result.health),
      now,
    );
    snapshot.providers = snapshot.providers.map((provider) =>
      framing[provider.id]?.allowed ? { ...provider, embeddable: true } : provider,
    );
    snapshot.articles = withoutBlockedImages(snapshot.articles, images);
    const previous = previousByEdition.get(edition.id);
    const collapsed =
      previous &&
      previous.articles.length >= 20 &&
      snapshot.articles.length < previous.articles.length * 0.25;
    if (collapsed) {
      console.warn(
        `${edition.id}: only ${snapshot.articles.length} articles (was ${previous.articles.length}); keeping previous snapshot`,
      );
      index.push({
        id: edition.id,
        generatedAt: previous.generatedAt,
        articles: previous.articles.length,
        stories: previous.clusters.length,
      });
      continue;
    }
    if (!snapshot.articles.length) {
      console.warn(`${edition.id}: no articles; not written`);
      continue;
    }
    await writeJson(join(outputDir, `${edition.id}.json`), snapshot);
    index.push({
      id: edition.id,
      generatedAt: snapshot.generatedAt,
      articles: snapshot.articles.length,
      stories: snapshot.clusters.filter((cluster) => cluster.articleIds.length > 1).length,
    });
    console.log(
      `${edition.id}: ${snapshot.articles.length} articles, ${snapshot.clusters.length} stories from ${snapshot.providers.length} publishers`,
    );
  }

  const health = results.map((result) => result.health);
  await writeJson(join(outputDir, 'index.json'), {
    version: 1,
    generatedAt: new Date(now).toISOString(),
    editions: index,
  });
  await writeJson(statePath, state);
  await writeJson(reportPath, {
    generatedAt: new Date(now).toISOString(),
    feeds: health.length,
    ok: health.filter((item) => item.ok).length,
    stale: health.filter((item) => item.stale).length,
    failing: health
      .filter((item) => !item.ok)
      .map(({ providerId, url, error, lastSuccessAt }) => ({
        providerId,
        url,
        error,
        lastSuccessAt,
      })),
  });
  const failed = health.filter((item) => !item.ok).length;
  console.log(`Done: ${health.length - failed} feeds ok, ${failed} failing (isolated).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
