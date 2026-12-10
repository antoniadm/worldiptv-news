/**
 * Whether a publisher's feed photos load for the app. The website and the TV load them
 * straight from the publisher, without a referrer; some publishers refuse that
 * (hotlink protection) and answer with an error or an HTML page. The news job tries one
 * current photo per publisher the same way, and a publisher whose photos do not load
 * gets text tiles instead of photos that would fail on every screen.
 */
import type { NewsArticle } from './types';

export interface ImageCheck {
  reachable: boolean;
  checkedAt: string;
  url: string;
  reason?: string;
}

/** A photo loads when the publisher answers 2xx with an image, not a page or an error. */
export function imageReachable(response: { status: number; contentType: string }): {
  reachable: boolean;
  reason?: string;
} {
  if (response.status < 200 || response.status >= 300)
    return { reachable: false, reason: `HTTP ${response.status}` };
  const type = response.contentType.split(';')[0]!.trim().toLowerCase();
  if (!type.startsWith('image/') || type === 'image/svg+xml')
    return { reachable: false, reason: `not a photo (${type || 'no type'})` };
  return { reachable: true };
}

/** Drops the photos of publishers whose photos were found not to load. */
export function withoutBlockedImages<T extends Pick<NewsArticle, 'providerId' | 'image'>>(
  articles: T[],
  checks: Record<string, ImageCheck | undefined>,
): T[] {
  return articles.map((article) =>
    article.image && checks[article.providerId]?.reachable === false
      ? { ...article, image: undefined }
      : article,
  );
}
