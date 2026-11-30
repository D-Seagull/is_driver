/**
 * Split chat text into plain-text and link segments.
 *
 * The same file lives in is-fleet-frontend, is-driver and is-manager — keep
 * the copies in sync (tests in each project guard this).
 *
 * Recognised: http(s)://…, www.…, bare domains with a common TLD
 * (isfleet.eu/path) and e-mail addresses. Phone numbers are NOT linked.
 * The only hrefs ever produced start with `http://`, `https://` or
 * `mailto:` — never javascript:, data:, intent:, file:.
 */
export type LinkSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; text: string; href: string };

const TLDS =
  'com|net|org|eu|io|app|dev|info|biz|pl|ua|de|uk|lt|lv|ee|ru|by|fr|es|nl|be|cz|sk|ro|hu|ch|no|se|dk|fi|gr|bg|hr|si|us|ca|ai|tv|ly|xyz|online|site|cloud|shop|store|link';

const EMAIL =
  '[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\\.[A-Za-z0-9-]{1,63})*\\.[A-Za-z]{2,24}';
const URL_SCHEME = '(?:[Hh][Tt][Tt][Pp][Ss]?:\\/\\/|[Ww][Ww][Ww]\\.)[^\\s<>"]+';
const BARE =
  '(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)+(?:' +
  TLDS +
  ')(?![A-Za-z0-9-])(?::\\d{1,5})?(?:[/?#][^\\s<>"]*)?';

const CANDIDATE = new RegExp(`(${EMAIL})|(${URL_SCHEME})|(${BARE})`, 'g');
const SAFE_HREF = /^(?:https?:\/\/[^\s/?#]*[A-Za-z0-9][^\s]*|mailto:[^\s]+)$/i;

// Whitespace-delimited tokens longer than this are left as plain text: it
// bounds regex work on pasted junk and no real link is that long.
const MAX_TOKEN = 2048;
const TRAILING = /[.,;:!?'"»«…*_]/;
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

function count(s: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
  return n;
}

/** Drop trailing punctuation; keep a closing bracket only if it is balanced. */
function trimTrailing(s: string): string {
  let end = s.length;
  while (end > 0) {
    const ch = s[end - 1];
    if (TRAILING.test(ch)) {
      end--;
    } else if (PAIRS[ch]) {
      const head = s.slice(0, end);
      if (count(head, ch) > count(head, PAIRS[ch])) end--;
      else break;
    } else break;
  }
  return s.slice(0, end);
}

function linkifyToken(token: string, out: LinkSegment[]): void {
  let last = 0;
  CANDIDATE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CANDIDATE.exec(token)) !== null) {
    const start = m.index;
    const prev = start > 0 ? token[start - 1] : '';
    const isEmail = m[1] !== undefined;
    // A URL / domain must start a "word": not glued to a letter, digit,
    // '@', '.', '-' or '/' before it ("xhttp://", "x.y.com" tail).
    if (!isEmail && prev && /[A-Za-z0-9@./\-_]/.test(prev)) continue;
    const text = isEmail ? m[0] : trimTrailing(m[0]);
    if (!text) continue;
    const href = isEmail
      ? `mailto:${text}`
      : /^https?:\/\//i.test(text)
        ? text
        : `https://${text}`;
    if (!SAFE_HREF.test(href)) continue;
    if (start > last) out.push({ type: 'text', text: token.slice(last, start) });
    out.push({ type: 'link', text, href });
    last = start + text.length;
    CANDIDATE.lastIndex = last;
  }
  if (last < token.length) out.push({ type: 'text', text: token.slice(last) });
}

export function linkify(input: string): LinkSegment[] {
  if (!input) return [];
  const raw: LinkSegment[] = [];
  for (const part of input.split(/(\s+)/)) {
    if (!part) continue;
    if (part.length > MAX_TOKEN || !/[.@:]/.test(part) || /^\s+$/.test(part)) {
      raw.push({ type: 'text', text: part });
    } else {
      linkifyToken(part, raw);
    }
  }
  // Merge adjacent text segments.
  const out: LinkSegment[] = [];
  for (const seg of raw) {
    const prev = out[out.length - 1];
    if (seg.type === 'text' && prev && prev.type === 'text') prev.text += seg.text;
    else out.push(seg);
  }
  return out;
}

export function hasLinks(input: string): boolean {
  return linkify(input).some((s) => s.type === 'link');
}
