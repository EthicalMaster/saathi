export const MAX_PAGINATION_PAGES = 50;

/**
 * Parse RFC 8288 Link header and return the URL marked rel="next", if present.
 */
export function parseLinkNextUrl(linkHeader: string | null): string | undefined {
  if (!linkHeader) return undefined;
  const parts = linkHeader.split(',');
  for (const part of parts) {
    const match = part.match(/<([^>]+)>\s*;[^,]*\brel\s*=\s*"?next"?/i);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return undefined;
}

export interface GenericPageMeta {
  has_more?: boolean;
  hasMore?: boolean;
  last_id?: string;
  lastId?: string;
  next_page_token?: string;
  nextPageToken?: string;
  next_cursor?: string;
  nextCursor?: string;
  next?: string | null;
  total?: number;
}

export interface NextPageDecision {
  url: string;
  tokenKey: string;
}

/**
 * Determine the next page URL from common OpenAI/OpenRouter/REST pagination shapes.
 * Returns undefined when pagination is exhausted.
 */
export function resolveNextPage(params: {
  baseUrl: string;
  currentUrl: string;
  meta: GenericPageMeta;
  linkHeader: string | null;
  pageItemCount: number;
  accumulatedCount: number;
  limitParam?: number;
  offsetParam?: number;
}): NextPageDecision | undefined {
  const { baseUrl, currentUrl, meta, linkHeader, pageItemCount, accumulatedCount, limitParam, offsetParam } =
    params;

  // 1. Explicit Link: <url>; rel="next" header
  const linkNext = parseLinkNextUrl(linkHeader);
  if (linkNext) {
    const resolved = new URL(linkNext, currentUrl).toString();
    return { url: resolved, tokenKey: `link:${resolved}` };
  }

  // 2. Explicit `next` URL field in JSON body
  if (typeof meta.next === 'string' && meta.next.trim().length > 0) {
    const resolved = new URL(meta.next.trim(), currentUrl).toString();
    return { url: resolved, tokenKey: `next:${resolved}` };
  }

  // 3. Explicit page/cursor token
  const token =
    meta.nextPageToken || meta.next_page_token || meta.nextCursor || meta.next_cursor;
  if (typeof token === 'string' && token.trim().length > 0) {
    const url = new URL(baseUrl);
    if (meta.nextPageToken) url.searchParams.set('pageToken', token);
    else if (meta.next_page_token) url.searchParams.set('page_token', token);
    else url.searchParams.set('cursor', token);
    if (limitParam !== undefined) url.searchParams.set('limit', String(limitParam));
    return { url: url.toString(), tokenKey: `token:${token}` };
  }

  // 4. OpenAI-style `has_more` + `last_id`
  const hasMore = meta.has_more === true || meta.hasMore === true;
  const lastId = meta.last_id || meta.lastId;
  if (hasMore && typeof lastId === 'string' && lastId.trim().length > 0) {
    const url = new URL(baseUrl);
    url.searchParams.set('after', lastId);
    if (limitParam !== undefined) url.searchParams.set('limit', String(limitParam));
    return { url: url.toString(), tokenKey: `after:${lastId}` };
  }

  // 5. Offset/limit pagination (e.g. OpenRouter GET /models?limit=1000&offset=0)
  if (limitParam !== undefined && offsetParam !== undefined && pageItemCount > 0) {
    const knownTotalMore = typeof meta.total === 'number' && accumulatedCount < meta.total;
    const fullPage = pageItemCount >= limitParam;
    if (hasMore || knownTotalMore || fullPage) {
      const nextOffset = offsetParam + pageItemCount;
      const url = new URL(baseUrl);
      url.searchParams.set('limit', String(limitParam));
      url.searchParams.set('offset', String(nextOffset));
      return { url: url.toString(), tokenKey: `offset:${nextOffset}` };
    }
  }

  return undefined;
}
