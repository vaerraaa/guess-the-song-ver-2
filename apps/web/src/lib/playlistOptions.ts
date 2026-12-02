import 'server-only';
import type { PlaylistOption } from '@/components/GameSettingsForm';
import type { CurrentUser } from '@/lib/auth';
import { listMyPlaylists, listThemePlaylists } from '@/lib/playlists';

/** Playlists a host can pick from: their own, then the built-in themes. */
export async function playlistOptions(user: CurrentUser): Promise<PlaylistOption[]> {
  const [mine, themes] = await Promise.all([listMyPlaylists(user), listThemePlaylists()]);
  return [
    ...mine.map((p) => ({ id: p.id, title: p.title, playableCount: p.playableCount, group: 'yours' as const })),
    ...themes.map((p) => ({ id: p.id, title: p.title, playableCount: p.playableCount, group: 'themes' as const })),
  ];
}
