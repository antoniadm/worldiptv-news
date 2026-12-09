import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';

/** Conservative public-address allowlist. IPv6 must be globally routable unicast. */
export function isPublicAddress(address: string): boolean {
  const value = address.toLowerCase().replace(/^\[|\]$/g, '');
  if (isIP(value) === 4) {
    const [a, b, c] = value.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  return (
    isIP(value) === 6 &&
    /^[23][0-9a-f]{3}:/.test(value) &&
    !/^(?:2001:db8:|2001:0:|2002:)/.test(value)
  );
}

export interface NetworkResponse {
  status: number;
  body: Buffer;
  contentType: string;
  url: string;
  headers?: http.IncomingHttpHeaders;
}
export interface NetworkOptions {
  timeoutMs?: number;
  maxBytes?: number;
  probe?: boolean;
  redirects?: number;
  /** Return non-2xx HTTP responses so callers can distinguish reachability from access. */
  includeHttpErrors?: boolean;
  /** Extra request headers (e.g. conditional If-None-Match). Host and encoding stay fixed. */
  headers?: Record<string, string>;
  userAgent?: string;
}

export async function safeGet(
  input: string,
  options: NetworkOptions = {},
): Promise<NetworkResponse> {
  const maxBytes = options.maxBytes ?? 25 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 15000;
  const depth = options.redirects ?? 0;
  if (depth > 5) throw new Error('Too many redirects');
  const url = new URL(input);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Only credential-free HTTP(S) URLs are allowed');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.localhost'))
    throw new Error('Local hostnames are blocked');
  let dnsTimer: ReturnType<typeof setTimeout> | undefined;
  const addresses = await Promise.race([
    lookup(hostname, { all: true }),
    new Promise<never>((_resolve, reject) => {
      dnsTimer = setTimeout(() => reject(new Error('DNS lookup timed out')), timeoutMs);
    }),
  ]).finally(() => clearTimeout(dnsTimer));
  if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address)))
    throw new Error('Private, loopback, reserved or non-public address blocked');
  // Pin a checked IPv4 address where available; DNS is not consulted again for this request.
  const address = addresses.find((a) => a.family === 4) ?? addresses[0];
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (error?: Error, result?: NetworkResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result!);
    };
    const transport = url.protocol === 'https:' ? https : http;
    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: address.address,
        family: address.family,
        servername: hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'GET',
        headers: {
          Host: url.host,
          'User-Agent': options.userAgent ?? 'WorldIPTV/0.1 (local catalog importer)',
          Accept: '*/*',
          ...options.headers,
          'Accept-Encoding': 'identity',
          ...(options.probe ? { Range: 'bytes=0-8191' } : {}),
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.destroy();
          safeGet(new URL(res.headers.location, url).href, {
            ...options,
            redirects: depth + 1,
          }).then((result) => done(undefined, result), done);
          return;
        }
        if ((status < 200 || status >= 300) && !options.includeHttpErrors) {
          res.destroy();
          done(
            new Error(
              `HTTP ${status}${status === 401 ? ' authentication required' : status === 403 ? ' access denied; possibly geo/authorization restricted' : ''}`,
            ),
          );
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const finish = () =>
          done(undefined, {
            status,
            body: Buffer.concat(chunks),
            contentType: String(res.headers['content-type'] ?? ''),
            url: url.href,
            headers: res.headers,
          });
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes && !options.probe) {
            res.destroy();
            done(new Error(`Response exceeded ${maxBytes} byte limit`));
            return;
          }
          chunks.push(
            options.probe
              ? chunk.subarray(0, Math.max(0, maxBytes - (total - chunk.length)))
              : chunk,
          );
          if (options.probe && total >= Math.min(4096, maxBytes)) {
            finish();
            res.destroy();
          }
        });
        res.on('end', finish);
        res.on('error', (error) => done(error));
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      done(new Error(`Network timeout after ${timeoutMs} ms`));
    }, timeoutMs);
    req.on('error', (error) => done(error));
    req.end();
  });
}

export async function getJSON<T>(url: string): Promise<T> {
  const response = await safeGet(url);
  return JSON.parse(response.body.toString('utf8')) as T;
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function retry<T>(task: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      last = error;
      if (attempt + 1 < attempts) await wait(500 * 2 ** attempt);
    }
  }
  throw last;
}
