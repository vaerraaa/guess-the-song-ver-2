import type { Metadata } from 'next';
import { JoinCodeForm } from '@/components/CodeInput';
import { PageHeader } from '@/components/PageHeader';

export const metadata: Metadata = { title: 'Join a game' };

export default function JoinPage() {
  return (
    <div className="max-w-xl">
      <PageHeader title="Join a game" description="Enter the 5-letter code from your host, or paste their invite link." />
      <div className="panel p-6 sm:p-8">
        <JoinCodeForm autoFocus />
      </div>
    </div>
  );
}
