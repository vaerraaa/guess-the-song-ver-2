import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SignInForm } from '@/components/AuthForms';
import { SetupNotice } from '@/components/SetupNotice';
import { safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';

export const metadata: Metadata = { title: 'Sign in' };

async function Form({ searchParams }: { searchParams: PageProps<'/login'>['searchParams'] }) {
  const params = await searchParams;
  const linkFailed = params.error === 'link';
  return (
    <>
      {linkFailed ? (
        <p role="alert" className="mb-5 rounded-xl bg-coral/10 px-3 py-2.5 text-sm text-coral">
          That sign-in link has expired or was already used. Sign in with your password instead.
        </p>
      ) : null}
      <SignInForm next={safeNext(params.next)} />
    </>
  );
}

export default function LoginPage(props: PageProps<'/login'>) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold">Welcome back</h1>
        <p className="text-haze">Sign in to host games and manage your playlists.</p>
      </div>
      {isSupabaseConfigured() ? null : <SetupNotice />}
      <div className="panel p-6">
        <Suspense fallback={<div className="h-64" />}>
          <Form searchParams={props.searchParams} />
        </Suspense>
      </div>
    </div>
  );
}
