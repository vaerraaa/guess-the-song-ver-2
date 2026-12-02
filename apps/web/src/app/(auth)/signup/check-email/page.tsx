import { MailCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';

export const metadata: Metadata = { title: 'Check your email' };

async function Address({ searchParams }: { searchParams: PageProps<'/signup/check-email'>['searchParams'] }) {
  const { email } = await searchParams;
  return typeof email === 'string' && email ? <strong className="text-paper">{email}</strong> : <>your inbox</>;
}

export default function CheckEmailPage(props: PageProps<'/signup/check-email'>) {
  return (
    <div className="panel space-y-4 p-6 text-center">
      <MailCheck aria-hidden className="mx-auto size-10 text-amber" />
      <h1 className="text-2xl font-extrabold">Check your email</h1>
      <p className="text-haze">
        We sent a confirmation link to{' '}
        <Suspense fallback={<>your inbox</>}>
          <Address searchParams={props.searchParams} />
        </Suspense>
        . Open it on this device to finish signing up.
      </p>
      <p className="text-sm text-dim">No email after a few minutes? Check spam, or try signing up again.</p>
      <Link href="/login" className="btn btn-secondary">
        Back to sign in
      </Link>
    </div>
  );
}
