import { fold, stableId } from './normalize';
import type { NewsArticle } from './types';

/**
 * Explainable story grouping without any external model.
 *
 * Each article becomes a TF-IDF vector over folded, prefix-stemmed tokens (title
 * weighted twice). Articles join a story when, within a time window and in the same
 * language, their cosine similarity to the story's centroid passes a threshold AND
 * they share at least one "anchor" term with it (a named entity, number or rare token).
 * The anchor requirement stops unrelated reports from merging on common words alone,
 * and comparing against the centroid (not any single member) stops chaining.
 */

export interface ClusterOptions {
  /** Maximum distance between an article and the story's newest report. */
  windowMs?: number;
  threshold?: number;
  /** Above this similarity no anchor is needed (near-identical headlines). */
  strongThreshold?: number;
}

const stopwords = new Set(
  // English
  (
    'a an and are as at be been but by for from has have he her his how i in into is it its ' +
    'more new news no not of on or our over says said she so than that the their them they ' +
    'this to up was we were what when where which who why will with would after before about ' +
    'amid against as could live update latest video watch photos breaking first two one ' +
    // Greek (folded)
    'ο η το οι τα του τησ των τον την στο στη στον στην στα στουσ στισ και να με σε για απο ' +
    'ειναι θα που ποιο ποια τι πωσ οτι ενα μια ενασ μετα πριν κατα προσ χωρισ ωσ αλλα ' +
    'δεν μη ηδη τωρα σημερα αυριο χθεσ νεο νεα νεοσ βιντεο φωτο live δειτε τα πρωτα ' +
    // French, Italian and Spanish (folded)
    'le la les de des du un une et en au aux pour par sur dans avec est sont ce cette qui que ' +
    'ne pas plus il elle ils on son sa ses leur nous vous apres selon entre direct ' +
    'lo gli il di del della dei delle da dal dalla con su per tra fra uno che non piu come ' +
    'al alla nel nella sono ha anche dopo oggi ' +
    'el los las del con por para que es son al se su sus mas como sobre tras ante hoy ultima hora'
  ).split(/\s+/),
);

const tokenPattern = /[\p{L}\p{N}]+/gu;

/** Prefix stemming (6 letters) is crude but effective for inflected Greek and for English. */
const stem = (token: string) => (/^\d+$/.test(token) ? token : token.slice(0, 6));

/** Dates ("10/12/2026", "10/12") name a day, not an event: two reports of the same day are not one story. */
const datePattern = /(?<![\p{N}.,])\d{1,2}(?:([/.-])\d{1,2}\1\d{2,4}|\/\d{1,2})(?![\p{N}])/gu;
const withoutDates = (text: string) => text.replace(datePattern, ' ');

export function tokens(text: string): string[] {
  return (fold(withoutDates(text)).match(tokenPattern) ?? [])
    .filter((token) => token.length > 1 && !stopwords.has(token))
    .map(stem);
}

/** Capitalised words not at the start of the headline, and numbers: cheap entity proxies. */
export function anchors(title: string): Set<string> {
  const words = withoutDates(title).match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? [];
  const found = new Set<string>();
  words.forEach((word, index) => {
    const isNumber = /^\d{2,}/.test(word);
    const isName = index > 0 && /^\p{Lu}/u.test(word) && word.length > 2;
    const isAcronym = /^\p{Lu}{2,}$/u.test(word);
    if (isNumber || isName || isAcronym) {
      const [token] = tokens(word);
      if (token) found.add(token);
    }
  });
  return found;
}

type Vector = Map<string, number>;

function norm(vector: Vector) {
  let sum = 0;
  for (const value of vector.values()) sum += value * value;
  return Math.sqrt(sum);
}

export function cosine(a: Vector, b: Vector): number {
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [key, value] of small) dot += value * (large.get(key) ?? 0);
  const denominator = norm(a) * norm(b);
  return denominator ? dot / denominator : 0;
}

export interface Story {
  id: string;
  articles: NewsArticle[];
  sharedTerms: string[];
}

export function clusterArticles(articles: NewsArticle[], options: ClusterOptions = {}): Story[] {
  const windowMs = options.windowMs ?? 36 * 60 * 60 * 1000;
  const threshold = options.threshold ?? 0.2;
  const strong = options.strongThreshold ?? 0.55;
  const sorted = [...articles].sort(
    (a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt),
  );

  // Document frequencies for IDF.
  const documents = sorted.map((article) => {
    const title = tokens(article.title);
    const body = tokens(article.description ?? '');
    return { article, title, body, anchors: anchors(article.title) };
  });
  const df = new Map<string, number>();
  for (const doc of documents)
    for (const token of new Set([...doc.title, ...doc.body]))
      df.set(token, (df.get(token) ?? 0) + 1);
  const total = documents.length;
  const idf = (token: string) => Math.log((total + 1) / ((df.get(token) ?? 0) + 1)) + 1;
  // Rare tokens (in ≤ 3% of articles, at most 8) also count as anchors.
  const rare = (token: string) => (df.get(token) ?? 0) <= Math.max(2, Math.min(8, total * 0.03));

  interface Group {
    articles: NewsArticle[];
    centroid: Vector;
    anchors: Map<string, number>;
    newest: number;
    language: string;
  }
  const groups: Group[] = [];

  for (const doc of documents) {
    const vector: Vector = new Map();
    for (const token of doc.title) vector.set(token, (vector.get(token) ?? 0) + 2 * idf(token));
    for (const token of doc.body) vector.set(token, (vector.get(token) ?? 0) + idf(token));
    const docAnchors = new Set([...doc.anchors, ...doc.title.filter(rare)]);
    const time = Date.parse(doc.article.publishedAt);

    let best: Group | undefined;
    let bestScore = 0;
    for (const group of groups) {
      if (group.language !== doc.article.language || time - group.newest > windowMs) continue;
      const score = cosine(vector, group.centroid);
      if (score <= bestScore) continue;
      // An anchor of either side must appear in the other: the article names an entity
      // the story is about, or mentions one the story's reports named.
      const shared =
        [...docAnchors].some((token) => group.centroid.has(token)) ||
        doc.title.some((token) => group.anchors.has(token));
      if (score >= strong || (score >= threshold && shared)) {
        best = group;
        bestScore = score;
      }
    }
    if (best) {
      best.articles.push(doc.article);
      for (const [key, value] of vector)
        best.centroid.set(key, (best.centroid.get(key) ?? 0) + value);
      for (const token of docAnchors) best.anchors.set(token, (best.anchors.get(token) ?? 0) + 1);
      best.newest = Math.max(best.newest, time);
    } else {
      groups.push({
        articles: [doc.article],
        centroid: new Map(vector),
        anchors: new Map([...docAnchors].map((token) => [token, 1])),
        newest: time,
        language: doc.article.language,
      });
    }
  }

  return groups.map((group) => {
    const sharedTerms =
      group.articles.length > 1
        ? [...group.anchors]
            .filter(([, count]) => count > 1)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([token]) => token)
        : [];
    // A story keeps its id while its earliest report is unchanged.
    return { id: `story-${stableId(group.articles[0].id)}`, articles: group.articles, sharedTerms };
  });
}
