// Try the matcher on a few hard real cases against the live iTunes catalogue (debugging aid).
//   node scripts/try-match.ts
import { parseList, parseYoutubeVideo } from '@gts/core';
import { searchItunes } from '../src/audio.ts';
import { RateLimiter, findBestMatch } from '../src/matcher.ts';

const limiter = new RateLimiter(15);
const search = async (term: string, sf: string) => {
  await limiter.take();
  return searchItunes(term, sf);
};
const cases = [
  ...parseList('Dua Lipa - Levitating\nKesariya - Arijit Singh\nTum Hi Ho by Arijit Singh\nBohemian Rhapsody - Queen\nDespacito - Luis Fonsi feat. Daddy Yankee').rows,
  parseYoutubeVideo('Ed Sheeran - Shape of You (Official Music Video)', 'Ed Sheeran')!,
  parseYoutubeVideo('Apna Bana Le', 'Sachin-Jigar - Topic')!,
  parseYoutubeVideo('Calm Down (Official Video)', 'Rema')!,
];
for (const c of cases) {
  const out = await findBestMatch({ title: c.title, artist: c.artist, swappable: Boolean(c.swappable) }, ['US', 'IN'], search);
  console.log(`${out.verdict.padEnd(8)} ${out.score.toFixed(2)} ${out.swapped ? 'swapped ' : ''}| ${c.title} / ${c.artist}  →  ${out.candidate ? `${out.candidate.title} / ${out.candidate.artist} [${out.candidate.storefront}]` : '—'}`);
}
