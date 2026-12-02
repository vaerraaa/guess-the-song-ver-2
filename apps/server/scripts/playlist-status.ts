// Print a playlist's track statuses and its matching job (debugging aid).
//   node --env-file=../web/.env.local scripts/playlist-status.ts <playlist-id>
import { createClient } from '@supabase/supabase-js';

const id = process.argv[2] ?? '';
const db = createClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', process.env.SUPABASE_SECRET_KEY ?? '', {
  auth: { persistSession: false },
});
const { data: jobs } = await db.from('background_jobs').select('status, attempts, processed, playable, needs_review, unavailable, locked_until, last_error').eq('playlist_id', id);
console.log('jobs', jobs);
const { data: tracks } = await db.from('playlist_tracks').select('status, status_reason, swappable, song:songs(title, artist)').eq('playlist_id', id).order('position');
for (const t of (tracks ?? []) as unknown as { status: string; status_reason: string | null; song: { title: string; artist: string } }[]) {
  console.log(t.status.padEnd(13), `${t.song.title} | ${t.song.artist}`, t.status_reason ? `  (${t.status_reason})` : '');
}
