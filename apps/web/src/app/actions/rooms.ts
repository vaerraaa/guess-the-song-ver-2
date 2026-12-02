'use server';
import { parseRoomCode } from '@gts/core';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import type { FormState } from '@/lib/forms';
import { allow } from '@/lib/rateLimit';
import { RoomError, createRoom, joinRoom, kickPlayer, leaveRoom, setReady, updateRoom } from '@/lib/rooms';

function settingsFrom(formData: FormData) {
  return {
    mode: formData.get('mode'),
    answerFormat: formData.get('answerFormat'),
    rounds: formData.get('rounds'),
    snippetSec: formData.get('snippetSec'),
    roundSec: formData.get('roundSec'),
    speedBonus: formData.get('speedBonus') === 'on',
    streaks: formData.get('streaks') === 'on',
  };
}

function failure(err: unknown, values?: Record<string, string>): FormState {
  if (err instanceof RoomError) return { error: err.message, values };
  console.error(err);
  return { error: 'Something went wrong. Try again.', values };
}

export async function createRoomAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect('/start?next=/play');
  if (!allow(`room:create:${user.id}`, 10, 10 * 60_000)) return { error: 'You’re creating rooms too quickly. Wait a minute and try again.' };
  let code: string;
  try {
    code = await createRoom(user, { playlistId: String(formData.get('playlistId') ?? ''), settings: settingsFrom(formData) });
  } catch (err) {
    return failure(err);
  }
  redirect(`/room/${code}`);
}

export async function joinRoomAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const rawCode = String(formData.get('code') ?? '');
  const values = { code: rawCode, displayName: String(formData.get('displayName') ?? '') };
  const code = parseRoomCode(rawCode);
  if (!code) return { fieldErrors: { code: 'Room codes are 5 letters.' }, values };
  const user = await getCurrentUser();
  if (!user) redirect(`/join/${code}`);
  if (!allow(`room:join:${user.id}`, 20, 5 * 60_000)) return { error: 'Too many join attempts. Wait a minute and try again.', values };
  try {
    await joinRoom(user, code, values.displayName);
  } catch (err) {
    return failure(err, values);
  }
  redirect(`/room/${code}`);
}

export async function updateRoomAction(code: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect(`/join/${code}`);
  try {
    await updateRoom(user, code, { playlistId: String(formData.get('playlistId') ?? ''), settings: settingsFrom(formData) });
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/room/${code}`);
  return { message: 'Game updated. Players need to ready up again.' };
}

/** Small lobby actions: leave, kick, ready. Each re-checks permissions on the server. */
export async function lobbyAction(code: string, formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect(`/join/${code}`);
  const intent = String(formData.get('intent') ?? '');
  try {
    if (intent === 'leave') {
      await leaveRoom(user, code);
    } else if (intent === 'kick') {
      await kickPlayer(user, code, String(formData.get('playerId') ?? ''));
    } else if (intent === 'ready' || intent === 'unready') {
      await setReady(user, code, intent === 'ready');
    }
  } catch (err) {
    if (!(err instanceof RoomError)) console.error(err);
  }
  if (intent === 'leave') redirect('/dashboard');
  revalidatePath(`/room/${code}`);
}

/** Leave the room from the game screen (a plain form, so it works without the lobby's intents). */
export async function leaveRoomAction(code: string): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect('/dashboard');
  try {
    await leaveRoom(user, code);
  } catch (err) {
    if (!(err instanceof RoomError)) console.error(err);
  }
  redirect('/dashboard');
}
