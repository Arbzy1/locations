import type { ReactNode } from 'react';
import { LegalFooter } from '../legal/LegalFooter';
import MarketingHeader from './MarketingHeader';

export default function MarketingLayout({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh w-full min-w-0 bg-bg text-text">
      <MarketingHeader />
      <main className="mx-auto max-w-5xl px-4 pt-10 sm:px-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
        <div className="mt-6 space-y-4 text-sm leading-relaxed text-text-muted">{children}</div>
      </main>
      <div className="mx-auto max-w-5xl px-4 pb-10 sm:px-6">
        <LegalFooter />
      </div>
    </div>
  );
}
