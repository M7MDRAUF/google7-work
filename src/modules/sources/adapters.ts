import * as cheerio from 'cheerio';
import type { HttpOutcomeClass } from '../../contracts/index.ts';
import { governedFetch, type GovernedFetchResult } from '../http/client.ts';
import { checkRobotsForUrl } from '../http/robots.ts';
import { stripHtmlToSafeText } from './normalize.ts';

export interface RawAdapterPosting {
  nativeId: string | null;
  requisitionId: string | null;
  titleRaw: string;
  companyName: string;
  locationsRaw: string[];
  workplaceRaw?: string | null;
  employmentRaw?: string | null;
  descriptionRaw: string;
  postedAtRaw?: string | null;
  postedAt?: Date | null;
  postedAtSource?: string | null;
  closingAt?: Date | null;
  compensationRaw?: string | null;
  detailUrl: string;
  applyUrl?: string | null;
  isActive?: boolean; // Set false for feeds supporting closed-offline history (W-18)
  rawPayloadSnippet: Record<string, unknown>;
}

export interface AdapterPollResult {
  ok: boolean;
  outcomeClass: HttpOutcomeClass;
  httpStatus: number | null;
  durationMs: number;
  bytesAfterDecompression: number;
  urlRedacted: string;
  retryable: boolean;
  retryAfter: GovernedFetchResult['retryAfter'];
  postings: RawAdapterPosting[];
  supportsClosedOfflineHistory: boolean;
  errorMessage?: string;
}

export interface SourceDescriptor {
  id: string;
  code: string;
  companyName: string;
  rawUrl: string;
  host: string;
  atsFamily: string;
  tenant: string | null;
  endpointTemplate: string | null;
  supportsClosedOfflineHistory: boolean;
  htmlSelectorConfig: unknown;
}

function safeDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'number') {
    const ms = val < 1e12 ? val * 1000 : val;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function parseJsonLdPostings(html: string, baseUrl: string, fallbackCompany: string): RawAdapterPosting[] {
  const $ = cheerio.load(html);
  const out: RawAdapterPosting[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const item of items) {
        if (item?.['@type'] !== 'JobPosting') continue;
        const locs: string[] = [];
        const jLocs = Array.isArray(item.jobLocation) ? item.jobLocation : item.jobLocation ? [item.jobLocation] : [];
        for (const jl of jLocs) {
          const addr = jl?.address;
          if (typeof addr === 'string') locs.push(addr);
          else if (addr) {
            const parts = [addr.addressLocality, addr.addressRegion, addr.addressCountry].filter(Boolean);
            if (parts.length) locs.push(parts.join(', '));
          }
        }
        if (item.jobLocationType === 'TELECOMMUTE') {
          locs.push('Remote, US');
        }
        const urlVal = typeof item.url === 'string' ? new URL(item.url, baseUrl).toString() : baseUrl;
        out.push({
          nativeId: item.identifier?.value ? String(item.identifier.value) : null,
          requisitionId: item.identifier?.value ? String(item.identifier.value) : null,
          titleRaw: String(item.title ?? '').trim(),
          companyName: String(item.hiringOrganization?.name ?? fallbackCompany).trim(),
          locationsRaw: locs.length ? locs : ['Unknown'],
          employmentRaw: Array.isArray(item.employmentType)
            ? item.employmentType.join(', ')
            : item.employmentType
              ? String(item.employmentType)
              : null,
          descriptionRaw: stripHtmlToSafeText(String(item.description ?? '')),
          postedAtRaw: item.datePosted ? String(item.datePosted) : null,
          postedAt: safeDate(item.datePosted),
          postedAtSource: item.datePosted ? 'jsonld.datePosted' : null,
          closingAt: safeDate(item.validThrough),
          detailUrl: urlVal,
          applyUrl: urlVal,
          isActive: true,
          rawPayloadSnippet: { title: item.title, datePosted: item.datePosted, url: urlVal },
        });
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });
  return out.filter((p) => p.titleRaw.length > 0);
}

function parseStructuredHtmlPostings(
  html: string,
  baseUrl: string,
  companyName: string,
  selectorConfig: Record<string, string> | null
): RawAdapterPosting[] {
  // Prefer embedded JobPosting JSON-LD if present
  const jsonLd = parseJsonLdPostings(html, baseUrl, companyName);
  if (jsonLd.length > 0) return jsonLd;

  if (!selectorConfig?.cardSelector) return [];
  const $ = cheerio.load(html);
  const results: RawAdapterPosting[] = [];
  $(selectorConfig.cardSelector)
    .slice(0, 60)
    .each((_, el) => {
      const $el = $(el);
      const title = (
        selectorConfig.titleSelector ? $el.find(selectorConfig.titleSelector).first().text() : $el.text()
      )
        .replace(/\s+/g, ' ')
        .trim();
      const locText = selectorConfig.locationSelector
        ? $el.find(selectorConfig.locationSelector).first().text().replace(/\s+/g, ' ').trim()
        : '';
      const href = selectorConfig.linkSelector
        ? $el.find(selectorConfig.linkSelector).first().attr('href') || $el.attr('href')
        : $el.find('a').first().attr('href') || $el.attr('href');
      if (!title || title.length < 3 || !href) return;
      let resolvedUrl = baseUrl;
      try {
        resolvedUrl = new URL(href, baseUrl).toString();
      } catch {
        return;
      }
      results.push({
        nativeId: null,
        requisitionId: null,
        titleRaw: title,
        companyName,
        locationsRaw: locText ? [locText] : ['Seattle, WA'],
        descriptionRaw: `${title} at ${companyName}${locText ? ` (${locText})` : ''}`,
        detailUrl: resolvedUrl,
        applyUrl: resolvedUrl,
        isActive: true,
        rawPayloadSnippet: { title, locText, resolvedUrl },
      });
    });

  return results;
}

export async function pollSourceAdapter(
  source: SourceDescriptor,
  signal?: AbortSignal
): Promise<AdapterPollResult> {
  const endpoint = source.endpointTemplate || source.rawUrl;

  // Respect robots.txt for HTML / public employer endpoints (DEC-ACCESS-01 / W-09 / W-10)
  if (['html_structured', 'google', 'meta', 'apple', 'amazon', 'jsonld'].includes(source.atsFamily)) {
    const robots = await checkRobotsForUrl(endpoint);
    if (robots.state === 'disallowed') {
      return {
        ok: false,
        outcomeClass: 'ROBOTS_DISALLOWED',
        httpStatus: 200,
        durationMs: 0,
        bytesAfterDecompression: 0,
        urlRedacted: endpoint,
        retryable: false,
        retryAfter: { raw: null, kind: 'absent', delayMs: null },
        postings: [],
        supportsClosedOfflineHistory: source.supportsClosedOfflineHistory,
        errorMessage: `Blocked by robots.txt (${robots.matchedRule ?? 'Disallow'})`,
      };
    }
  }

  // Workday CXS uses safe read-POST allow-list
  if (source.atsFamily === 'workday') {
    const res = await governedFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: 'Software' }),
      expectJson: true,
      signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        outcomeClass: res.outcomeClass,
        httpStatus: res.status,
        durationMs: res.durationMs,
        bytesAfterDecompression: res.bytesAfterDecompression,
        urlRedacted: res.urlRedacted,
        retryable: res.retryable,
        retryAfter: res.retryAfter,
        postings: [],
        supportsClosedOfflineHistory: false,
        errorMessage: res.errorMessage,
      };
    }
    const data = JSON.parse(res.bodyText) as { jobPostings?: Array<Record<string, unknown>> };
    const originHost = new URL(endpoint).origin;
    const postings: RawAdapterPosting[] = (data.jobPostings ?? []).slice(0, 100).map((jp) => {
      const extPath = String(jp.externalPath ?? '');
      const detailUrl = extPath ? `${originHost}${extPath}` : endpoint;
      const reqId = Array.isArray(jp.bulletFields) && jp.bulletFields[0] ? String(jp.bulletFields[0]) : null;
      return {
        nativeId: reqId || extPath || null,
        requisitionId: reqId,
        titleRaw: String(jp.title ?? '').trim(),
        companyName: source.companyName,
        locationsRaw: jp.locationsText ? [String(jp.locationsText)] : ['Unknown'],
        descriptionRaw: `${String(jp.title ?? '')} (${String(jp.locationsText ?? '')})`,
        postedAtRaw: jp.postedOn ? String(jp.postedOn) : null,
        postedAt: null,
        postedAtSource: jp.postedOn ? 'workday.postedOn' : null,
        detailUrl,
        applyUrl: detailUrl,
        isActive: true,
        rawPayloadSnippet: jp,
      };
    });
    return {
      ok: true,
      outcomeClass: postings.length === 0 ? 'LEGITIMATE_ZERO' : 'SUCCESS',
      httpStatus: res.status,
      durationMs: res.durationMs,
      bytesAfterDecompression: res.bytesAfterDecompression,
      urlRedacted: res.urlRedacted,
      retryable: false,
      retryAfter: res.retryAfter,
      postings: postings.filter((p) => p.titleRaw.length > 0),
      supportsClosedOfflineHistory: false,
    };
  }

  // USAJOBS requires API key header
  const extraHeaders: Record<string, string> = {};
  if (source.atsFamily === 'usajobs') {
    if (!process.env.USAJOBS_API_KEY || !process.env.USAJOBS_USER_AGENT_EMAIL) {
      return {
        ok: false,
        outcomeClass: 'LOGIN_REQUIRED',
        httpStatus: null,
        durationMs: 0,
        bytesAfterDecompression: 0,
        urlRedacted: endpoint,
        retryable: false,
        retryAfter: { raw: null, kind: 'absent', delayMs: null },
        postings: [],
        supportsClosedOfflineHistory: false,
        errorMessage: 'Missing USAJOBS_API_KEY or USAJOBS_USER_AGENT_EMAIL',
      };
    }
    extraHeaders['Authorization-Key'] = process.env.USAJOBS_API_KEY;
    extraHeaders['User-Agent'] = process.env.USAJOBS_USER_AGENT_EMAIL;
  }

  const expectJson = [
    'greenhouse',
    'lever',
    'ashby',
    'smartrecruiters',
    'oracle',
    'eightfold',
    'amazon',
    'simplify',
    'usajobs',
  ].includes(source.atsFamily);

  const res = await governedFetch(endpoint, {
    method: 'GET',
    headers: extraHeaders,
    expectJson,
    signal,
  });

  if (!res.ok) {
    return {
      ok: false,
      outcomeClass: res.outcomeClass,
      httpStatus: res.status,
      durationMs: res.durationMs,
      bytesAfterDecompression: res.bytesAfterDecompression,
      urlRedacted: res.urlRedacted,
      retryable: res.retryable,
      retryAfter: res.retryAfter,
      postings: [],
      supportsClosedOfflineHistory: source.supportsClosedOfflineHistory,
      errorMessage: res.errorMessage,
    };
  }

  try {
    let postings: RawAdapterPosting[] = [];

    if (source.atsFamily === 'greenhouse') {
      const json = JSON.parse(res.bodyText) as { jobs?: Array<Record<string, unknown>> };
      postings = (json.jobs ?? []).slice(0, 200).map((j) => {
        const locObj = j.location as { name?: string } | undefined;
        return {
          nativeId: j.id != null ? String(j.id) : null,
          requisitionId: j.requisition_id ? String(j.requisition_id) : null,
          titleRaw: String(j.title ?? '').trim(),
          companyName: source.companyName,
          locationsRaw: locObj?.name ? [locObj.name] : ['Unknown'],
          descriptionRaw: stripHtmlToSafeText(String(j.content ?? '')),
          postedAtRaw: j.first_published ? String(j.first_published) : j.updated_at ? String(j.updated_at) : null,
          postedAt: safeDate(j.first_published),
          postedAtSource: j.first_published ? 'greenhouse.first_published' : null,
          detailUrl: String(j.absolute_url ?? endpoint),
          applyUrl: String(j.absolute_url ?? endpoint),
          isActive: true,
          rawPayloadSnippet: { id: j.id, title: j.title, location: locObj?.name },
        };
      });
    } else if (source.atsFamily === 'lever') {
      const arr = JSON.parse(res.bodyText) as Array<Record<string, unknown>>;
      postings = (Array.isArray(arr) ? arr : []).slice(0, 200).map((j) => {
        const cats = (j.categories ?? {}) as Record<string, string>;
        const locs = [cats.location, ...(Array.isArray(cats.allLocations) ? cats.allLocations : [])].filter(
          (v): v is string => typeof v === 'string' && v.trim().length > 0
        );
        return {
          nativeId: j.id ? String(j.id) : null,
          requisitionId: null,
          titleRaw: String(j.text ?? '').trim(),
          companyName: source.companyName,
          locationsRaw: locs.length ? Array.from(new Set(locs)) : ['Unknown'],
          workplaceRaw: j.workplaceType ? String(j.workplaceType) : null,
          employmentRaw: cats.commitment ?? null,
          descriptionRaw: stripHtmlToSafeText(String(j.descriptionPlain ?? j.description ?? '')),
          postedAtRaw: j.createdAt ? String(j.createdAt) : null,
          postedAt: safeDate(j.createdAt),
          postedAtSource: j.createdAt ? 'lever.createdAt' : null,
          detailUrl: String(j.hostedUrl ?? endpoint),
          applyUrl: String(j.applyUrl ?? j.hostedUrl ?? endpoint),
          isActive: true,
          rawPayloadSnippet: { id: j.id, text: j.text, location: cats.location },
        };
      });
    } else if (source.atsFamily === 'ashby') {
      const json = JSON.parse(res.bodyText) as { jobs?: Array<Record<string, unknown>> };
      postings = (json.jobs ?? []).slice(0, 200).map((j) => {
        const locs: string[] = [];
        if (j.location) locs.push(String(j.location));
        if (Array.isArray(j.secondaryLocations)) {
          for (const sl of j.secondaryLocations as Array<{ location?: string }>) {
            if (sl?.location) locs.push(sl.location);
          }
        }
        return {
          nativeId: j.id ? String(j.id) : null,
          requisitionId: null,
          titleRaw: String(j.title ?? '').trim(),
          companyName: source.companyName,
          locationsRaw: locs.length ? locs : ['Unknown'],
          workplaceRaw: j.workplaceType ? String(j.workplaceType) : j.isRemote ? 'Remote' : null,
          employmentRaw: j.employmentType ? String(j.employmentType) : null,
          descriptionRaw: stripHtmlToSafeText(String(j.descriptionPlain ?? j.descriptionHtml ?? '')),
          postedAtRaw: j.publishedAt ? String(j.publishedAt) : null,
          postedAt: safeDate(j.publishedAt),
          postedAtSource: j.publishedAt ? 'ashby.publishedAt' : null,
          detailUrl: String(j.jobUrl ?? endpoint),
          applyUrl: String(j.applyUrl ?? j.jobUrl ?? endpoint),
          isActive: true,
          rawPayloadSnippet: { id: j.id, title: j.title, location: j.location },
        };
      });
    } else if (source.atsFamily === 'smartrecruiters') {
      const json = JSON.parse(res.bodyText) as { content?: Array<Record<string, unknown>> };
      postings = (json.content ?? []).slice(0, 150).map((j) => {
        const loc = (j.location ?? {}) as Record<string, unknown>;
        const locStr = [loc.city, loc.region, loc.country].filter(Boolean).join(', ');
        const detailUrl = `https://jobs.smartrecruiters.com/${source.tenant ?? 'Company'}/${String(j.id ?? '')}`;
        return {
          nativeId: j.id ? String(j.id) : null,
          requisitionId: j.refNumber ? String(j.refNumber) : null,
          titleRaw: String(j.name ?? '').trim(),
          companyName: source.companyName,
          locationsRaw: locStr ? [locStr] : ['Unknown'],
          workplaceRaw: loc.remote ? 'Remote' : null,
          descriptionRaw: `${String(j.name ?? '')} — ${locStr}`,
          postedAtRaw: j.releasedDate ? String(j.releasedDate) : null,
          postedAt: safeDate(j.releasedDate),
          postedAtSource: j.releasedDate ? 'smartrecruiters.releasedDate' : null,
          detailUrl,
          applyUrl: detailUrl,
          isActive: true,
          rawPayloadSnippet: { id: j.id, name: j.name, locStr },
        };
      });
    } else if (source.atsFamily === 'amazon') {
      const json = JSON.parse(res.bodyText) as { jobs?: Array<Record<string, unknown>> };
      postings = (json.jobs ?? []).slice(0, 100).map((j) => {
        const path = String(j.job_path ?? '');
        const detailUrl = path ? `https://www.amazon.jobs${path}` : 'https://www.amazon.jobs/';
        return {
          nativeId: j.id_icims ? String(j.id_icims) : j.id ? String(j.id) : null,
          requisitionId: j.id_icims ? String(j.id_icims) : null,
          titleRaw: String(j.title ?? '').trim(),
          companyName: 'Amazon',
          locationsRaw: [
            String(j.normalized_location || j.location || 'Seattle, WA'),
          ],
          descriptionRaw: stripHtmlToSafeText(
            `${String(j.description ?? '')} ${String(j.basic_qualifications ?? '')} ${String(j.preferred_qualifications ?? '')}`
          ),
          postedAtRaw: j.posted_date ? String(j.posted_date) : null,
          postedAt: safeDate(j.posted_date),
          postedAtSource: j.posted_date ? 'amazon.posted_date' : null,
          detailUrl,
          applyUrl: detailUrl,
          isActive: true,
          rawPayloadSnippet: { id: j.id_icims, title: j.title, location: j.normalized_location },
        };
      });
    } else if (source.atsFamily === 'simplify') {
      const arr = JSON.parse(res.bodyText) as Array<Record<string, unknown>>;
      // SimplifyJobs preserves active=false rows (supportsClosedOfflineHistory = true)
      postings = (Array.isArray(arr) ? arr : [])
        .filter((j) => {
          const locs = Array.isArray(j.locations) ? j.locations.join(' ') : String(j.location ?? '');
          return /seattle|bellevue|redmond|kirkland|tacoma|everett|washington|\bwa\b|remote/i.test(locs);
        })
        .slice(0, 150)
        .map((j) => {
          const locs = Array.isArray(j.locations)
            ? (j.locations as string[])
            : j.location
              ? [String(j.location)]
              : ['Unknown'];
          return {
            nativeId: j.id ? String(j.id) : null,
            requisitionId: null,
            titleRaw: String(j.title ?? '').trim(),
            companyName: String(j.company_name ?? source.companyName).trim(),
            locationsRaw: locs,
            descriptionRaw: `${String(j.title ?? '')} at ${String(j.company_name ?? '')} (${locs.join('; ')})`,
            postedAtRaw: j.date_posted ? String(j.date_posted) : null,
            postedAt: safeDate(j.date_posted),
            postedAtSource: j.date_posted ? 'simplify.date_posted' : null,
            detailUrl: String(j.url ?? endpoint),
            applyUrl: String(j.url ?? endpoint),
            isActive: j.active !== false,
            rawPayloadSnippet: { id: j.id, company: j.company_name, active: j.active },
          };
        });
    } else if (source.atsFamily === 'eightfold') {
      const json = JSON.parse(res.bodyText) as {
        operationResult?: { result?: { jobs?: Array<Record<string, unknown>> } };
      };
      const items = json?.operationResult?.result?.jobs ?? [];
      postings = items.slice(0, 100).map((j) => {
        const props = (j.properties ?? {}) as Record<string, unknown>;
        const locs = Array.isArray(props.locations)
          ? (props.locations as string[])
          : props.primaryLocation
            ? [String(props.primaryLocation)]
            : ['Redmond, WA'];
        const jobId = String(j.jobId ?? '');
        const detailUrl = `https://jobs.careers.microsoft.com/global/en/job/${jobId}`;
        return {
          nativeId: jobId || null,
          requisitionId: jobId || null,
          titleRaw: String(j.title ?? '').trim(),
          companyName: source.companyName,
          locationsRaw: locs,
          workplaceRaw: props.workSiteFlexibility ? String(props.workSiteFlexibility) : null,
          descriptionRaw: stripHtmlToSafeText(String(props.description ?? j.title ?? '')),
          postedAtRaw: j.postingDate ? String(j.postingDate) : null,
          postedAt: safeDate(j.postingDate),
          postedAtSource: j.postingDate ? 'microsoft.postingDate' : null,
          detailUrl,
          applyUrl: detailUrl,
          isActive: true,
          rawPayloadSnippet: { jobId, title: j.title, locs },
        };
      });
    } else if (source.atsFamily === 'oracle') {
      const json = JSON.parse(res.bodyText) as {
        items?: Array<{ requisitionList?: Array<Record<string, unknown>> }>;
      };
      const list = json?.items?.[0]?.requisitionList ?? [];
      postings = list.slice(0, 100).map((r) => {
        const reqId = String(r.Id ?? '');
        const detailUrl = `https://careers.oracle.com/jobs/#en/sites/jobsearch/job/${reqId}`;
        return {
          nativeId: reqId || null,
          requisitionId: reqId || null,
          titleRaw: String(r.Title ?? '').trim(),
          companyName: source.companyName,
          locationsRaw: [String(r.PrimaryLocation ?? 'Seattle, WA')],
          descriptionRaw: stripHtmlToSafeText(String(r.ShortDescriptionStr ?? r.Title ?? '')),
          postedAtRaw: r.PostedDate ? String(r.PostedDate) : null,
          postedAt: safeDate(r.PostedDate),
          postedAtSource: r.PostedDate ? 'oracle.PostedDate' : null,
          detailUrl,
          applyUrl: detailUrl,
          isActive: true,
          rawPayloadSnippet: { Id: reqId, Title: r.Title, PrimaryLocation: r.PrimaryLocation },
        };
      });
    } else {
      // Google, Meta, Apple, JSON-LD, Generic Structured HTML (W-09)
      const selectorCfg =
        source.htmlSelectorConfig && typeof source.htmlSelectorConfig === 'object'
          ? (source.htmlSelectorConfig as Record<string, string>)
          : null;
      postings = parseStructuredHtmlPostings(
        res.bodyText,
        res.finalUrl,
        source.companyName,
        selectorCfg
      );
    }

    return {
      ok: true,
      outcomeClass: postings.length === 0 ? 'LEGITIMATE_ZERO' : 'SUCCESS',
      httpStatus: res.status,
      durationMs: res.durationMs,
      bytesAfterDecompression: res.bytesAfterDecompression,
      urlRedacted: res.urlRedacted,
      retryable: false,
      retryAfter: res.retryAfter,
      postings: postings.filter((p) => p.titleRaw.length > 0 && p.detailUrl.startsWith('http')),
      supportsClosedOfflineHistory: source.supportsClosedOfflineHistory,
    };
  } catch (error: unknown) {
    return {
      ok: false,
      outcomeClass: 'PARSER_DRIFT',
      httpStatus: res.status,
      durationMs: res.durationMs,
      bytesAfterDecompression: res.bytesAfterDecompression,
      urlRedacted: res.urlRedacted,
      retryable: false,
      retryAfter: res.retryAfter,
      postings: [],
      supportsClosedOfflineHistory: source.supportsClosedOfflineHistory,
      errorMessage: error instanceof Error ? error.message : 'Parser error',
    };
  }
}
