import type { Metadata } from 'next';
import { JoinCodeForm } from '@/components/CodeInput';
import { PageHeader } from '@/components/PageHeader';
import { Equalizer } from '@/components/ui/Equalizer';

export const metadata: Metadata = { title: 'Join a game' };

export default function JoinPage() {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader eyebrow="Play with friends" title="Join a game" description="Enter the 5-letter code from your host, or paste their invite link." />
      <div className="card space-y-6 p-6 sm:p-8">
        <JoinCodeForm autoFocus />
      </div>
      <Equalizer mode="wave" bars={36} height="3rem" barWidth="0.28rem" gap="0.3rem" className="mt-8 justify-center opacity-60" />
    </div>
  );
}
