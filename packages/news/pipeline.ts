import { clusterArticles } from './clustering';
import { deduplicate } from './deduplicate';
import { maxArticleAgeMs } from './normalize';
import { rankStories, toCluster } from './ranking';
import type { FeedHealth, NewsArticle, NewsEditionSnapshot, NewsProvider } from './types';

export const maxArticlesPerEdition = 500;
export const maxReportsPerStory = 12;

/**
 * Builds one edition's snapshot: drop expired items, deduplicate, group into stories,
 * score and rank them with the publisher-diversity guard, then keep a bounded set of
 * articles (everything referenced by the top stories plus the newest remainder).
 */
export function buildEditionSnapshot(
  edition: string,
  articles: NewsArticle[],
  providers: NewsProvider[],
  health: FeedHealth[],
  now = Date.now(),
): NewsEditionSnapshot {
  const fresh = deduplicate(
    articles.filter((article) => now - Date.parse(article.publishedAt) <= maxArticleAgeMs),
  );
  const stories = clusterArticles(fresh);
  const byId = new Map(fresh.map((article) => [article.id, article]));
  const clusters = rankStories(
    stories.map((story) => toCluster(story, now)),
    byId,
  );
  const clusterOf = new Map<string, string>();
  for (const cluster of clusters)
    for (const id of cluster.articleIds) clusterOf.set(id, cluster.id);

  // Each story keeps its lead and its most recent reports (enough for Full Coverage);
  // the rest of the budget goes to the newest standalone headlines.
  const keep = new Set<string>();
  for (const cluster of clusters.slice(0, 60))
    for (const id of cluster.articleIds.slice(0, maxReportsPerStory)) keep.add(id);
  for (const article of [...fresh].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  )) {
    if (keep.size >= maxArticlesPerEdition) break;
    keep.add(article.id);
  }
  const kept = fresh
    .filter((article) => keep.has(article.id))
    .map((article) => ({ ...article, clusterId: clusterOf.get(article.id) }))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const keptIds = new Set(kept.map((article) => article.id));
  const keptClusters = clusters
    .map((cluster) => ({
      ...cluster,
      articleIds: cluster.articleIds.filter((id) => keptIds.has(id)),
      /** Total reports found, including ones not carried in the snapshot. */
      totalReports: cluster.articleIds.length,
    }))
    .filter((cluster) => cluster.articleIds.includes(cluster.leadId));
  const used = new Set(kept.map((article) => article.providerId));
  return {
    version: 1,
    edition,
    generatedAt: new Date(now).toISOString(),
    articles: kept,
    clusters: keptClusters,
    providers: providers
      .filter((provider) => used.has(provider.id))
      .map(({ id, name, nameLocal, homepage, type, region }) => ({
        id,
        name: nameLocal ?? name,
        homepage,
        type,
        region,
      })),
    health: health.filter((item) => providers.some((provider) => provider.id === item.providerId)),
  };
}
