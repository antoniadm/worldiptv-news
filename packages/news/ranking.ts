import { cosine, tokens, type Story } from './clustering';
import type { ArticleCategory, NewsArticle, StoryCluster } from './types';

const hour = 60 * 60 * 1000;

function vector(article: NewsArticle) {
  const map = new Map<string, number>();
  for (const token of tokens(`${article.title} ${article.description ?? ''}`))
    map.set(token, (map.get(token) ?? 0) + 1);
  return map;
}

/**
 * Counts independent sources in a story. Reports from one publisher count once, and
 * near-identical copies from different publishers (agency copy reprinted verbatim)
 * collapse into a single source, so syndication cannot inflate a story's importance.
 */
export function independentSources(articles: NewsArticle[], copyThreshold = 0.85): number {
  const families: { providers: Set<string>; vectors: Map<string, number>[] }[] = [];
  for (const article of articles) {
    const current = vector(article);
    const family = families.find(
      (candidate) =>
        candidate.providers.has(article.providerId) ||
        candidate.vectors.some((other) => cosine(current, other) >= copyThreshold),
    );
    if (family) {
      family.providers.add(article.providerId);
      family.vectors.push(current);
    } else families.push({ providers: new Set([article.providerId]), vectors: [current] });
  }
  return families.length;
}

/** The report that represents the story: has an image, then earliest, then longest headline. */
function lead(articles: NewsArticle[]): NewsArticle {
  return [...articles].sort(
    (a, b) =>
      Number(!!b.image) - Number(!!a.image) ||
      Date.parse(a.publishedAt) - Date.parse(b.publishedAt) ||
      b.title.length - a.title.length,
  )[0];
}

/**
 * Score = freshness × coverage. Freshness halves every 6 hours from the latest report;
 * coverage grows with the logarithm of independent sources (not raw article count).
 * A photo adds a small bonus because the layout leads with one.
 */
export function storyScore(story: Story, now = Date.now()): number {
  const sources = independentSources(story.articles);
  const latest = Math.max(...story.articles.map((article) => Date.parse(article.publishedAt)));
  const freshness = Math.pow(0.5, Math.max(0, now - latest) / (6 * hour));
  const coverage = 1 + Math.log2(sources);
  const photo = story.articles.some((article) => article.image) ? 1.1 : 1;
  return Math.round(freshness * coverage * photo * 1000) / 1000;
}

export function toCluster(story: Story, now = Date.now()): StoryCluster {
  const first = lead(story.articles);
  const rest = story.articles
    .filter((article) => article !== first)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const categories = new Map<ArticleCategory, number>();
  for (const article of story.articles)
    for (const category of article.categories)
      categories.set(category, (categories.get(category) ?? 0) + 1);
  const times = story.articles.map((article) => Date.parse(article.publishedAt));
  const updates = story.articles.map((article) =>
    Date.parse(article.updatedAt ?? article.publishedAt),
  );
  return {
    id: story.id,
    articleIds: [first, ...rest].map((article) => article.id),
    leadId: first.id,
    providerIds: [...new Set(story.articles.map((article) => article.providerId))],
    independentSources: independentSources(story.articles),
    firstPublishedAt: new Date(Math.min(...times)).toISOString(),
    lastUpdatedAt: new Date(Math.max(...updates)).toISOString(),
    categories: [...categories].sort((a, b) => b[1] - a[1]).map(([category]) => category),
    language: first.language,
    score: storyScore(story, now),
    sharedTerms: story.sharedTerms,
  };
}

/**
 * Orders stories for "Top stories": by score, while no single publisher may lead more
 * than `maxLeadsPerPublisher` of the first `window` stories (diversity guard).
 */
export function rankStories(
  clusters: StoryCluster[],
  articles: Map<string, NewsArticle>,
  maxLeadsPerPublisher = 2,
  window = 12,
): StoryCluster[] {
  const sorted = [...clusters].sort((a, b) => b.score - a.score);
  const ranked: StoryCluster[] = [];
  const deferred: StoryCluster[] = [];
  const leads = new Map<string, number>();
  for (const cluster of sorted) {
    const provider = articles.get(cluster.leadId)?.providerId ?? '';
    const count = leads.get(provider) ?? 0;
    if (ranked.length < window && count >= maxLeadsPerPublisher) {
      deferred.push(cluster);
      continue;
    }
    leads.set(provider, count + 1);
    ranked.push(cluster);
  }
  const head = ranked.slice(0, window);
  const tail = [...ranked.slice(window), ...deferred].sort((a, b) => b.score - a.score);
  return [...head, ...tail];
}
