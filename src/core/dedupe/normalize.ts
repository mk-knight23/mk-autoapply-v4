/**
 * Normalisation primitives shared by deduplication, answer matching and the
 * eligibility gate. These mirror V2's proven behaviour (core/common/answers.py
 * `normalize`, and the `sha1(title|company)` dedupe key) so imported history
 * dedupes against newly discovered jobs.
 */

/** Lowercase, strip punctuation, collapse whitespace. Matches V2 exactly. */
export function normalizeText(input: string): string {
  return (input ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Question normalisation for the answer bank. Trailing `*` and `:` are stripped. */
export function normalizeQuestion(input: string): string {
  return normalizeText(input);
}

const LEGAL_SUFFIXES = [
  'inc', 'incorporated', 'llc', 'l l c', 'ltd', 'limited', 'corp', 'corporation',
  'co', 'company', 'gmbh', 'ag', 'sa', 'sas', 'bv', 'nv', 'pty', 'plc', 'ab', 'as',
  'oy', 'srl', 'spa', 'kk', 'pte', 'private', 'holdings', 'group', 'technologies',
  'technology', 'labs', 'lab', 'ventures',
];

/** Company name normalisation: the same employer must collapse to one key. */
export function normalizeCompany(input: string): string {
  let s = normalizeText(input);
  // Strip a single trailing legal suffix, then trailing punctuation artifacts.
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of LEGAL_SUFFIXES) {
      if (s === suffix) break;
      if (s.endsWith(` ${suffix}`)) {
        s = s.slice(0, -(suffix.length + 1)).trim();
        changed = true;
        break;
      }
    }
  }
  return s;
}

/**
 * Title normalisation. Seniority words are intentionally KEPT: "Senior
 * Engineer" and "Engineer" at the same company are different jobs.
 * Parenthetical gender markers — (m/f/d), (f/m/x), (m/w/d) — are removed
 * entirely so the same role normalises identically across regions.
 */
export function normalizeTitle(input: string): string {
  const withoutGenderMarker = (input ?? '').replace(
    /\s*[([{]\s*(?:[fmdxwm]\s*[/|]\s*){1,3}[fmdxwm]\s*[)\]}]/gi,
    ' ',
  );
  return normalizeText(withoutGenderMarker)
    .replace(/\b(f m|f\/m|m f|m\/f)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'utm_id', 'gclid', 'fbclid', 'msclkid', 'ref', 'referrer', 'src', 'source',
  'gh_src', 'lever-source', 'lever-origin', 'trk', 'trackingid', 'original',
  'sid', 'sessionid', 'searchid', 'lk', 'tk', 'from', 'scrollto',
]);

/**
 * Canonical application URL: scheme+host lowercased, tracking params and
 * fragments removed, trailing slash normalised. Two listings that differ only
 * by campaign parameters must dedupe to one.
 */
export function canonicalUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return rawUrl.trim().toLowerCase();
  }
  url.hash = '';
  const kept: [string, string][] = [];
  for (const [k, v] of url.searchParams.entries()) {
    if (!TRACKING_PARAMS.has(k.toLowerCase())) kept.push([k, v]);
  }
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  url.search = '';
  for (const [k, v] of kept) url.searchParams.append(k, v);
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  let out = url.toString();
  if (out.endsWith('/') && url.pathname !== '/') out = out.slice(0, -1);
  return out;
}

/**
 * Deterministic 64-bit FNV-1a, returned as 16 hex chars.
 *
 * Chosen over SHA-1 because it is synchronous in every runtime (workers, content
 * scripts, Node tests) with no crypto import. It is used only as an index key;
 * dedupe decisions always cross-check the normalised company+title pair, so a
 * collision degrades to no-op rather than a false duplicate.
 */
export function fnv1a64(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  const bytes = new TextEncoder().encode(input);
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

/** Job fingerprint: stable identity across URL variants and re-scrapes. */
export function jobFingerprint(company: string, title: string): string {
  return fnv1a64(`${normalizeCompany(company)}|${normalizeTitle(title)}`);
}

/** Extract a platform job id from a URL using a platform-supplied pattern. */
export function extractIdFromUrl(url: string, pattern: RegExp): string | null {
  const m = pattern.exec(url ?? '');
  return m?.[1] ? m[1] : null;
}
