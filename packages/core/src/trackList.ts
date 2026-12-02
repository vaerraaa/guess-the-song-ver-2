// Parse a pasted song list into tracks. Accepts "Title - Artist", "Artist - Title",
// "Title by Artist", tab-separated exports and numbered or bulleted lists.
import { TEXT_LIMITS, cleanText } from './types.ts';

const SEPARATORS = [' - ', ' – ', ' — ', '\t', ' by '];
/** Same safety ceiling as MAX_IMPORT_TRACKS in importing.ts. */
export const MAX_PASTED_TRACKS = 10_000;

export interface ParsedLine {
  line: string;
  title: string;
  artist: string;
  /** "A - B" is ambiguous: it may be "Artist - Title". Matching tries both readings. */
  swappable: boolean;
}

export function parseTrackList(text: string, limit = MAX_PASTED_TRACKS): ParsedLine[] {
  const items: ParsedLine[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*(\d+[.)]\s*|[-*•]\s+)/, '').trim();
    if (!line) continue;
    const sep = SEPARATORS.find((s) => line.includes(s));
    if (sep) {
      const [a = '', ...rest] = line.split(sep);
      items.push({
        line,
        title: cleanText(a, TEXT_LIMITS.title),
        artist: cleanText(rest.join(sep), TEXT_LIMITS.artist),
        swappable: sep !== ' by ',
      });
    } else {
      items.push({ line, title: cleanText(line, TEXT_LIMITS.title), artist: '', swappable: false });
    }
    if (items.length >= limit) break;
  }
  return items;
}
