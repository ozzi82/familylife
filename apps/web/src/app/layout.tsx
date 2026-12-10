import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AccountBar } from '@/components/AccountBar';
import { TabNav } from '@/components/TabNav';
import './globals.css';

export const metadata: Metadata = {
  title: 'NourishFamily (working name)',
  description: 'Household meal organization. Demo with synthetic data only.',
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2f6f4f',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <p className="demo-banner" role="note" data-testid="demo-banner">
          Demo — synthetic data only. Not for real meal, allergy or health decisions.
        </p>
        <AccountBar />
        <main id="main">{children}</main>
        <TabNav />
      </body>
    </html>
  );
}
