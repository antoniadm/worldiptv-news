import { canonicalUrl, fold } from './normalize';
import type { NewsArticle } from './types';

const titleKey = (article: NewsArticle) =>
  `${article.providerId}|${fold(article.title)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()}`;

/** Higher is better: an image, a description and a later update win ties. */
const quality = (article: NewsArticle) =>
  (article.image ? 4 : 0) +
  (article.description ? 2 : 0) +
  Date.parse(article.updatedAt ?? article.publishedAt) / 1e13;

/**
 * Removes duplicate articles: the same canonical URL (from any feed of any publisher,
 * e.g. an item listed in both "latest" and "politics" feeds), or the same headline
 * from the same publisher under different URLs. Categories of the duplicates are merged.
 */
export function deduplicate(articles: NewsArticle[]): NewsArticle[] {
  const byKey = new Map<string, NewsArticle>();
  const alias = new Map<string, string>();
  for (const article of articles) {
    const keys = [canonicalUrl(article.url) ?? article.url, titleKey(article)];
    const existingKey = keys.map((key) => alias.get(key)).find(Boolean);
    if (!existingKey) {
      byKey.set(keys[0], article);
      for (const key of keys) alias.set(key, keys[0]);
      continue;
    }
    const existing = byKey.get(existingKey)!;
    const winner = quality(article) > quality(existing) ? article : existing;
    byKey.set(existingKey, {
      ...winner,
      id: existing.id,
      categories: [...new Set([...existing.categories, ...article.categories])],
    });
    for (const key of keys) alias.set(key, existingKey);
  }
  return [...byKey.values()];
}
