import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SignUpForm } from '@/components/AuthForms';
import { SetupNotice } from '@/components/SetupNotice';
import { getCurrentUser, safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';

export const metadata: Metadata = { title: 'Create an account' };

async function Form({ searchParams }: { searchParams: PageProps<'/signup'>['searchParams'] }) {
  const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
  const guest = user?.isGuest ? user : null;
  return (
    <>
      {guest ? (
        <p className="mb-5 rounded-xl bg-violet/10 px-3 py-2.5 text-sm text-violet-soft">
          You’re playing as a guest. Signing up keeps your name and the games you’ve played.
        </p>
      ) : null}
      <SignUpForm next={safeNext(params.next)} guestName={guest?.username.startsWith('guest') ? undefined : guest?.username} />
    </>
  );
}

export default function SignUpPage(props: PageProps<'/signup'>) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold">Create your account</h1>
        <p className="text-haze">Free. Host rooms, build playlists and track your wins.</p>
      </div>
      {isSupabaseConfigured() ? null : <SetupNotice />}
      <div className="panel p-6">
        <Suspense fallback={<div className="h-96" />}>
          <Form searchParams={props.searchParams} />
        </Suspense>
      </div>
    </div>
  );
}
