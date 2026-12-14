import * as cheerio from "cheerio";
import { lookup } from "dns/promises";
import { isIP } from "net";

/* =========================================================
   CONFIGURATION
========================================================= */

const MAX_HTML_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;
const CRAWL_DEADLINE_MS = 90_000;

export const DEFAULT_MAX_PAGES = 20;
export const DEFAULT_MAX_DEPTH = 10;
export const MAX_ALLOWED_CRAWL_PAGES = 10_000;

const MAX_SITEMAPS = 100;
const MAX_SITEMAP_URLS = 50_000;

const CRAWLER_USER_AGENT =
  "Mozilla/5.0 (compatible; SEO-Auditor/1.0; +https://example.com/bot)";

/* =========================================================
   TYPES
========================================================= */

export type RedirectHop = {
  url: string;
  statusCode: number;
  responseTimeMs: number;
};

export type CrawledPage = {
  url: string;
  finalUrl: string;
  statusCode: number;
  contentType: string;
  html: string;
  responseTimeMs: number;
  redirectCount: number;
  redirectChain: RedirectHop[];
  depth: number;
};

export type CrawlResult = {
  pages: CrawledPage[];
  robotsTxt: string | null;
  sitemapUrls: string[];
};

type QueueItem = {
  url: string;
  depth: number;
};

/* =========================================================
   URL NORMALIZATION
========================================================= */

const TRACKING_PARAMETERS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid",
  "dclid",
  "fbclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "_ga",
]);

export function normalizeUrl(input: string): string {
  try {
    const url = new URL(input.trim());
    url.hash = "";

    const entries = Array.from(url.searchParams.entries());
    url.search = "";

    const retained = entries
      .filter(([key]) => !TRACKING_PARAMETERS.has(key.toLowerCase()))
      .sort(([keyA, valueA], [keyB, valueB]) => {
        const keyCompare = keyA.localeCompare(keyB);
        if (keyCompare !== 0) return keyCompare;
        return valueA.localeCompare(valueB);
      });

    for (const [key, value] of retained) {
      url.searchParams.append(key, value);
    }

    if (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.pathname !== "/" &&
      url.pathname.endsWith("/")
    ) {
      url.pathname = url.pathname.replace(/\/+$/, "");
    }

    return url.toString();
  } catch {
    return input.trim();
  }
}

export function getCrawlIdentity(input: string): string {
  return normalizeUrl(input);
}

export function shouldCollapseQueryUrl(_input: string): boolean {
  return false;
}

/* =========================================================
   NETWORK SECURITY
========================================================= */

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split(".").map(Number);

  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }

  const [a, b] = parts;

  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 0) return true;

  return false;
}

function isPrivateIpAddress(address: string): boolean {
  const clean = address.toLowerCase().replace(/^\[|\]$/g, "");
  const version = isIP(clean);

  if (version === 4) {
    return isPrivateIpv4(clean);
  }

  if (version === 6) {
    return (
      clean === "::1" ||
      clean === "::" ||
      clean.startsWith("fc") ||
      clean.startsWith("fd") ||
      clean.startsWith("fe80:") ||
      clean.startsWith("::ffff:127.") ||
      clean.startsWith("::ffff:10.") ||
      clean.startsWith("::ffff:192.168.") ||
      clean.startsWith("::ffff:169.254.") ||
      clean.startsWith("::ffff:0.")
    );
  }

  return false;
}

function isUnsafeHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.$/, "");

  if (
    normalized === "localhost" ||
    normalized === "localhost.localdomain" ||
    normalized === "::1" ||
    normalized.endsWith(".local") ||
    normalized === "127.0.0.1" ||
    normalized === "0.0.0.0"
  ) {
    return true;
  }

  return isPrivateIpAddress(normalized);
}

function assertSafeUrl(input: string): URL {
  let url: URL;

  try {
    url = new URL(input);
  } catch {
    throw new Error(`Invalid URL: ${input}`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Unsupported protocol: ${url.protocol}`);
  }

  if (isUnsafeHostname(url.hostname)) {
    throw new Error(`Blocked unsafe hostname: ${url.hostname}`);
  }

  return url;
}

async function assertSafeResolvedUrl(input: string): Promise<URL> {
  const url = assertSafeUrl(input);
  const cleanHost = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (isPrivateIpAddress(cleanHost)) {
    throw new Error(`Blocked private IP target: ${url.hostname}`);
  }

  try {
    const records = await lookup(cleanHost, { all: true });
    if (!records.length) {
      throw new Error(`Unable to resolve hostname: ${url.hostname}`);
    }

    if (records.some((record) => isPrivateIpAddress(record.address))) {
      throw new Error(
        `Blocked hostname resolving to restricted address: ${url.hostname}`
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Blocked ")) {
      throw error;
    }
    throw new Error(`DNS resolution failed for hostname: ${url.hostname}`);
  }

  return url;
}

/* =========================================================
   DOMAIN & LIMIT HELPERS
========================================================= */

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

function isSameDomain(urlA: string, urlB: string): boolean {
  try {
    const hostA = normalizeHostname(new URL(urlA).hostname);
    const hostB = normalizeHostname(new URL(urlB).hostname);
    return hostA === hostB;
  } catch {
    return false;
  }
}

function normalizeMaxPages(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_PAGES;
  const normalized = Math.floor(value);
  if (normalized <= 0) return 1;
  return Math.min(normalized, MAX_ALLOWED_CRAWL_PAGES);
}

function normalizeMaxDepth(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_DEPTH;
  const normalized = Math.floor(value);
  if (normalized < 0) return 0;
  return normalized;
}

/* =========================================================
   FETCH HELPERS
========================================================= */

function buildHeaders(accept: string): HeadersInit {
  return {
    "User-Agent": CRAWLER_USER_AGENT,
    Accept: accept,
    "Accept-Language": "en-US,en;q=0.9",
    "Upgrade-Insecure-Requests": "1",
  };
}

function getContentType(response: Response): string {
  return response.headers.get("content-type") || "";
}

function isHtmlContentType(contentType: string): boolean {
  const normalized = contentType.toLowerCase();
  return (
    normalized.includes("text/html") ||
    normalized.includes("application/xhtml+xml")
  );
}

async function readResponseBody(
  response: Response,
  maxBytes: number
): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(`Response exceeded the ${maxBytes} byte limit.`);
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8").decode(combined);
}

function createRequestController(): {
  controller: AbortController;
  timeout: ReturnType<typeof setTimeout>;
} {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  return { controller, timeout };
}

function isRedirectStatus(status: number): boolean {
  return (
    status === 301 ||
    status === 302 ||
    status === 303 ||
    status === 307 ||
    status === 308
  );
}

/* =========================================================
   PAGE FETCHING
========================================================= */

export async function fetchPage(inputUrl: string): Promise<CrawledPage> {
  const originalUrl = normalizeUrl(inputUrl);
  const originalUrlObject = await assertSafeResolvedUrl(originalUrl);
  const originalHostname = normalizeHostname(originalUrlObject.hostname);

  let currentUrl = originalUrl;
  const redirectChain: RedirectHop[] = [];
  const visitedRedirectUrls = new Set<string>();
  const totalStartedAt = Date.now();

  for (
    let redirectDepth = 0;
    redirectDepth <= MAX_REDIRECTS;
    redirectDepth++
  ) {
    const normalizedCurrentUrl = normalizeUrl(currentUrl);
    const currentUrlObject = await assertSafeResolvedUrl(normalizedCurrentUrl);
    const currentHostname = normalizeHostname(currentUrlObject.hostname);

    if (currentHostname !== originalHostname) {
      throw new Error(
        `Redirect moved outside the crawl domain: ${normalizedCurrentUrl}`
      );
    }

    const crawlIdentity = getCrawlIdentity(normalizedCurrentUrl);
    if (visitedRedirectUrls.has(crawlIdentity)) {
      throw new Error(`Redirect loop detected at ${normalizedCurrentUrl}`);
    }
    visitedRedirectUrls.add(crawlIdentity);

    const hopStartedAt = Date.now();
    const { controller, timeout } = createRequestController();

    let response: Response;
    try {
      response = await fetch(normalizedCurrentUrl, {
        method: "GET",
        headers: buildHeaders(
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        ),
        redirect: "manual",
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (error) {
      if (
        (error instanceof DOMException || error instanceof Error) &&
        error.name === "AbortError"
      ) {
        throw new Error(
          `Request timed out after ${REQUEST_TIMEOUT_MS}ms: ${normalizedCurrentUrl}`
        );
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    const hopResponseTimeMs = Date.now() - hopStartedAt;
    redirectChain.push({
      url: normalizedCurrentUrl,
      statusCode: response.status,
      responseTimeMs: hopResponseTimeMs,
    });

    if (isRedirectStatus(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        return {
          url: originalUrl,
          finalUrl: normalizedCurrentUrl,
          statusCode: response.status,
          contentType: getContentType(response),
          html: "",
          responseTimeMs: Date.now() - totalStartedAt,
          redirectCount: Math.max(0, redirectChain.length - 1),
          redirectChain,
          depth: 0,
        };
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(location, normalizedCurrentUrl);
      } catch {
        throw new Error(
          `Invalid redirect location from ${normalizedCurrentUrl}: ${location}`
        );
      }

      await assertSafeResolvedUrl(nextUrl.toString());

      const nextHostname = normalizeHostname(nextUrl.hostname);
      if (nextHostname !== originalHostname) {
        throw new Error(
          `Redirect target is outside the crawl domain: ${nextUrl.toString()}`
        );
      }

      if (redirectDepth >= MAX_REDIRECTS) {
        throw new Error(
          `Maximum redirect limit of ${MAX_REDIRECTS} exceeded for ${originalUrl}`
        );
      }

      currentUrl = normalizeUrl(nextUrl.toString());
      continue;
    }

    const finalUrl = normalizedCurrentUrl;
    const contentType = getContentType(response);

    if (!isHtmlContentType(contentType)) {
      return {
        url: originalUrl,
        finalUrl,
        statusCode: response.status,
        contentType,
        html: "",
        responseTimeMs: Date.now() - totalStartedAt,
        redirectCount: Math.max(0, redirectChain.length - 1),
        redirectChain,
        depth: 0,
      };
    }

    const html = await readResponseBody(response, MAX_HTML_BYTES);

    return {
      url: originalUrl,
      finalUrl,
      statusCode: response.status,
      contentType,
      html,
      responseTimeMs: Date.now() - totalStartedAt,
      redirectCount: Math.max(0, redirectChain.length - 1),
      redirectChain,
      depth: 0,
    };
  }

  throw new Error(`Unable to resolve ${originalUrl}`);
}

/* =========================================================
   ROBOTS.TXT & SITEMAPS
========================================================= */

type RobotsRule = {
  pattern: string;
  allow: boolean;
};

type RobotsGroup = {
  userAgents: string[];
  rules: RobotsRule[];
};

function parseRobotsTxt(robotsTxt: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let currentGroup: RobotsGroup | null = null;

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) continue;

    const separator = line.indexOf(":");
    if (separator === -1) continue;

    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (field === "user-agent") {
      const userAgent = value.toLowerCase();
      if (!currentGroup || currentGroup.rules.length > 0) {
        currentGroup = { userAgents: [], rules: [] };
        groups.push(currentGroup);
      }
      currentGroup.userAgents.push(userAgent);
      continue;
    }

    if (field === "allow" || field === "disallow") {
      if (!currentGroup) continue;
      if (!value && field === "disallow") continue;
      currentGroup.rules.push({ pattern: value, allow: field === "allow" });
    }
  }

  return groups;
}

function robotsPatternMatches(pathname: string, pattern: string): boolean {
  if (!pattern) return false;

  let escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  escaped = escaped.replace(/\*/g, ".*");

  if (pattern.endsWith("$")) {
    escaped = escaped.slice(0, -2) + "$";
  }

  try {
    return new RegExp(`^${escaped}`, "i").test(pathname);
  } catch {
    return pathname.startsWith(pattern);
  }
}

export function isAllowedByRobots(
  url: string,
  robotsTxt: string | null
): boolean {
  if (!robotsTxt) return true;

  const groups = parseRobotsTxt(robotsTxt);
  if (!groups.length) return true;

  const crawlerAgent = CRAWLER_USER_AGENT.toLowerCase();
  const applicableGroups = groups.filter(
    (group) =>
      group.userAgents.includes("*") ||
      group.userAgents.some(
        (agent) => agent && crawlerAgent.includes(agent)
      )
  );

  if (!applicableGroups.length) return true;

  let pathname = "/";
  try {
    pathname = new URL(url).pathname;
  } catch {
    return true;
  }

  const rules = applicableGroups.flatMap((group) => group.rules);
  let matchedRule: RobotsRule | null = null;

  for (const rule of rules) {
    if (robotsPatternMatches(pathname, rule.pattern)) {
      if (
        !matchedRule ||
        rule.pattern.length > matchedRule.pattern.length ||
        (rule.pattern.length === matchedRule.pattern.length &&
          rule.allow &&
          !matchedRule.allow)
      ) {
        matchedRule = rule;
      }
    }
  }

  return matchedRule ? matchedRule.allow : true;
}

async function fetchRobotsTxt(baseUrl: string): Promise<string | null> {
  try {
    const base = await assertSafeResolvedUrl(baseUrl);
    const originalHostname = normalizeHostname(base.hostname);
    const robotsUrl = new URL(base.toString());
    robotsUrl.pathname = "/robots.txt";
    robotsUrl.search = "";
    robotsUrl.hash = "";

    let currentUrl = normalizeUrl(robotsUrl.toString());
    const visited = new Set<string>();

    for (
      let redirectDepth = 0;
      redirectDepth <= MAX_REDIRECTS;
      redirectDepth++
    ) {
      const normalized = normalizeUrl(currentUrl);
      const parsed = await assertSafeResolvedUrl(normalized);

      if (normalizeHostname(parsed.hostname) !== originalHostname) {
        return null;
      }
      if (visited.has(normalized)) return null;
      visited.add(normalized);

      const { controller, timeout } = createRequestController();
      let response: Response;
      try {
        response = await fetch(normalized, {
          method: "GET",
          headers: buildHeaders("text/plain,*/*;q=0.8"),
          redirect: "manual",
          signal: controller.signal,
          cache: "no-store",
        });
      } catch {
        return null;
      } finally {
        clearTimeout(timeout);
      }

      if (isRedirectStatus(response.status)) {
        const location = response.headers.get("location");
        if (!location) return null;

        let nextUrl: URL;
        try {
          nextUrl = new URL(location, normalized);
          await assertSafeResolvedUrl(nextUrl.toString());
        } catch {
          return null;
        }

        if (normalizeHostname(nextUrl.hostname) !== originalHostname) {
          return null;
        }
        if (redirectDepth >= MAX_REDIRECTS) return null;

        currentUrl = normalizeUrl(nextUrl.toString());
        continue;
      }

      if (!response.ok) return null;
      return await readResponseBody(response, MAX_TEXT_BYTES);
    }

    return null;
  } catch {
    return null;
  }
}

function extractSitemapLocations(robotsTxt: string | null): string[] {
  if (!robotsTxt) return [];

  return robotsTxt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^sitemap\s*:/i.test(line))
    .map((line) => line.replace(/^sitemap\s*:/i, "").trim())
    .filter(Boolean);
}

async function fetchSitemap(sitemapUrl: string): Promise<{
  urls: string[];
  childSitemaps: string[];
}> {
  try {
    const originalUrl = normalizeUrl(sitemapUrl);
    const original = await assertSafeResolvedUrl(originalUrl);
    const originalHostname = normalizeHostname(original.hostname);

    let currentUrl = originalUrl;
    const visited = new Set<string>();

    for (
      let redirectDepth = 0;
      redirectDepth <= MAX_REDIRECTS;
      redirectDepth++
    ) {
      const normalized = normalizeUrl(currentUrl);
      const parsed = await assertSafeResolvedUrl(normalized);

      if (normalizeHostname(parsed.hostname) !== originalHostname) {
        return { urls: [], childSitemaps: [] };
      }
      if (visited.has(normalized)) {
        return { urls: [], childSitemaps: [] };
      }
      visited.add(normalized);

      const { controller, timeout } = createRequestController();
      let response: Response;
      try {
        response = await fetch(normalized, {
          method: "GET",
          headers: buildHeaders("application/xml,text/xml;q=0.9,*/*;q=0.8"),
          redirect: "manual",
          signal: controller.signal,
          cache: "no-store",
        });
      } catch {
        return { urls: [], childSitemaps: [] };
      } finally {
        clearTimeout(timeout);
      }

      if (isRedirectStatus(response.status)) {
        const location = response.headers.get("location");
        if (!location) return { urls: [], childSitemaps: [] };

        let nextUrl: URL;
        try {
          nextUrl = new URL(location, normalized);
          await assertSafeResolvedUrl(nextUrl.toString());
        } catch {
          return { urls: [], childSitemaps: [] };
        }

        if (normalizeHostname(nextUrl.hostname) !== originalHostname) {
          return { urls: [], childSitemaps: [] };
        }
        if (redirectDepth >= MAX_REDIRECTS) {
          return { urls: [], childSitemaps: [] };
        }

        currentUrl = normalizeUrl(nextUrl.toString());
        continue;
      }

      if (!response.ok) return { urls: [], childSitemaps: [] };

      const text = await readResponseBody(response, MAX_TEXT_BYTES);
      const $ = cheerio.load(text, { xmlMode: true });

      const urls: string[] = [];
      const childSitemaps: string[] = [];

      $("url loc").each((_, element) => {
        const value = $(element).text().trim();
        if (value) urls.push(value);
      });

      $("sitemap loc").each((_, element) => {
        const value = $(element).text().trim();
        if (value) childSitemaps.push(value);
      });

      return { urls, childSitemaps };
    }

    return { urls: [], childSitemaps: [] };
  } catch {
    return { urls: [], childSitemaps: [] };
  }
}

async function discoverSitemaps(
  baseUrl: string,
  robotsTxt: string | null,
  maxPageCandidates: number
): Promise<{
  sitemapUrls: string[];
  discoveredPageUrls: string[];
}> {
  const candidateLimit = Math.min(
    MAX_SITEMAP_URLS,
    Math.max(1, Math.floor(maxPageCandidates))
  );

  const discoveredSitemapUrls = new Set<string>();
  const discoveredPageUrls = new Set<string>();
  const queue: string[] = [];
  const queuedSitemaps = new Set<string>();

  function enqueueSitemap(sitemapUrl: string) {
    try {
      const normalized = normalizeUrl(sitemapUrl);
      assertSafeUrl(normalized);
      if (!isSameDomain(normalized, baseUrl)) return;
      if (queuedSitemaps.has(normalized) || discoveredSitemapUrls.has(normalized)) {
        return;
      }
      if (discoveredSitemapUrls.size + queue.length >= MAX_SITEMAPS) {
        return;
      }
      queuedSitemaps.add(normalized);
      queue.push(normalized);
    } catch {
      // ignore invalid sitemap URL
    }
  }

  for (const loc of extractSitemapLocations(robotsTxt)) {
    enqueueSitemap(loc);
  }

  const defaultSitemap = new URL("/sitemap.xml", assertSafeUrl(baseUrl)).toString();
  enqueueSitemap(defaultSitemap);

  while (queue.length > 0 && discoveredPageUrls.size < candidateLimit) {
    const nextSitemap = queue.shift()!;
    queuedSitemaps.delete(nextSitemap);

    if (discoveredSitemapUrls.size >= MAX_SITEMAPS) break;
    discoveredSitemapUrls.add(nextSitemap);

    const { urls, childSitemaps } = await fetchSitemap(nextSitemap);

    for (const child of childSitemaps) {
      enqueueSitemap(child);
    }

    for (const pageUrl of urls) {
      if (discoveredPageUrls.size >= candidateLimit) break;
      try {
        const normalizedPage = normalizeUrl(pageUrl);
        assertSafeUrl(normalizedPage);
        if (isSameDomain(normalizedPage, baseUrl)) {
          discoveredPageUrls.add(normalizedPage);
        }
      } catch {
        // ignore invalid page URL
      }
    }
  }

  return {
    sitemapUrls: Array.from(discoveredSitemapUrls),
    discoveredPageUrls: Array.from(discoveredPageUrls),
  };
}

/* =========================================================
   LINK EXTRACTION & CRAWL LOOP
========================================================= */

function extractInternalLinks(html: string, basePageUrl: string): string[] {
  if (!html) return [];

  const $ = cheerio.load(html);
  const links: string[] = [];

  $("a[href]").each((_, el) => {
    const href = $(el).attr("href")?.trim();
    if (!href) return;
    if (
      href.startsWith("#") ||
      href.startsWith("mailto:") ||
      href.startsWith("tel:") ||
      href.startsWith("javascript:")
    ) {
      return;
    }

    try {
      const resolved = new URL(href, basePageUrl).toString();
      const normalized = normalizeUrl(resolved);
      assertSafeUrl(normalized);
      if (isSameDomain(normalized, basePageUrl)) {
        links.push(normalized);
      }
    } catch {
      // ignore malformed href
    }
  });

  return links;
}

export async function crawlWebsite(
  startUrl: string,
  options?: {
    maxPages?: number;
    maxDepth?: number;
  }
): Promise<CrawlResult> {
  const normalizedStart = normalizeUrl(startUrl);
  await assertSafeResolvedUrl(normalizedStart);

  const maxPages = normalizeMaxPages(
    options?.maxPages ?? DEFAULT_MAX_PAGES
  );
  const maxDepth = normalizeMaxDepth(
    options?.maxDepth ?? DEFAULT_MAX_DEPTH
  );

  const crawlStartedAt = Date.now();
  const robotsTxt = await fetchRobotsTxt(normalizedStart);
  const { sitemapUrls, discoveredPageUrls } = await discoverSitemaps(
    normalizedStart,
    robotsTxt,
    maxPages * 3
  );

  const visited = new Set<string>();
  const queued = new Set<string>();
  const queue: QueueItem[] = [];
  const pages: CrawledPage[] = [];

  function enqueue(url: string, depth: number) {
    if (depth > maxDepth) return;
    const normalized = normalizeUrl(url);
    const identity = getCrawlIdentity(normalized);
    if (visited.has(identity) || queued.has(identity)) return;
    if (!isSameDomain(normalized, normalizedStart)) return;
    if (!isAllowedByRobots(normalized, robotsTxt)) return;

    queued.add(identity);
    queue.push({ url: normalized, depth });
  }

  enqueue(normalizedStart, 0);

  for (const sitemapPage of discoveredPageUrls) {
    if (queue.length >= maxPages * 3) break;
    enqueue(sitemapPage, 1);
  }

  while (queue.length > 0 && pages.length < maxPages) {
    if (Date.now() - crawlStartedAt >= CRAWL_DEADLINE_MS) {
      break;
    }

    const item = queue.shift()!;
    const identity = getCrawlIdentity(item.url);
    queued.delete(identity);

    if (visited.has(identity)) continue;
    visited.add(identity);

    try {
      const crawled = await fetchPage(item.url);
      crawled.depth = item.depth;
      pages.push(crawled);

      if (crawled.html && item.depth < maxDepth) {
        const discoveredLinks = extractInternalLinks(
          crawled.html,
          crawled.finalUrl || item.url
        );
        for (const link of discoveredLinks) {
          enqueue(link, item.depth + 1);
        }
      }
    } catch {
      // Skip unreachable/blocked URLs during crawl loop
    }
  }

  return {
    pages,
    robotsTxt,
    sitemapUrls,
  };
}