/**
 * Whether a publisher lets its pages be shown inside another site, judged only from the
 * publisher's own response headers (X-Frame-Options and CSP frame-ancestors). Browsers
 * enforce these headers, so a page that forbids framing would show blank anyway; the
 * in-site reader is offered only where the publisher's headers allow it.
 */

/** Sites that show publisher pages in the in-site reader. */
export const readerOrigins = ['https://world-iptv.lovable.app'];

function matchesSource(source: string, origin: URL): boolean {
  const value = source.trim().toLowerCase();
  if (!value) return false;
  if (value === '*') return true;
  if (/^[a-z][a-z0-9+.-]*:$/.test(value)) return value === origin.protocol;
  if (value.startsWith("'")) return false; // 'self', 'none' and other keywords
  const match = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?/.exec(value);
  if (!match) return false;
  const [, scheme, wildcard, host, port] = match;
  if (scheme && `${scheme}:` !== origin.protocol) return false;
  if (!scheme && origin.protocol !== 'https:') return false;
  if (port && port !== '*' && port !== (origin.port || '443')) return false;
  return wildcard ? origin.hostname.endsWith(`.${host}`) : origin.hostname === host;
}

export function allowsFraming(
  headers: { xFrameOptions?: string | string[]; contentSecurityPolicy?: string | string[] },
  origins: string[] = readerOrigins,
): boolean {
  const list = (value?: string | string[]) =>
    (Array.isArray(value) ? value : value ? [value] : []).flatMap((item) => item.split(','));
  // X-Frame-Options: DENY and SAMEORIGIN block other sites; ALLOW-FROM is not supported
  // by current browsers, so it is treated as blocking too.
  if (
    list(headers.xFrameOptions).some((token) =>
      /^(deny|sameorigin|allow-from)/.test(token.trim().toLowerCase()),
    )
  )
    return false;
  // Every policy with frame-ancestors must allow each of our origins.
  for (const policy of list(headers.contentSecurityPolicy)) {
    const directive = policy
      .split(';')
      .map((part) => part.trim())
      .find((part) => /^frame-ancestors\b/i.test(part));
    if (!directive) continue;
    const sources = directive.split(/\s+/).slice(1);
    for (const origin of origins) {
      const url = new URL(origin);
      if (!sources.some((source) => matchesSource(source, url))) return false;
    }
  }
  return true;
}
