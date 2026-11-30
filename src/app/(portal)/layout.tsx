import React from 'react';
import type { Metadata } from 'next';
import { PublicHeader } from '@/components/portal/PublicHeader';
import { PublicFooter } from '@/components/portal/PublicFooter';
import { resolvePublicBaseUrl } from '@/utils/publicJobFilters';

export const metadata: Metadata = {
  metadataBase: resolvePublicBaseUrl(),
};

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground antialiased overflow-x-clip">
      <PublicHeader />
      <main className="flex-1 w-full">{children}</main>
      <PublicFooter />
    </div>
  );
}
