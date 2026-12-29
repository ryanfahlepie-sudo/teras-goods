import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
// The chat's stylesheet comes first, so the store's colours in globals.css win.
import '@tensorpass/aiconnect-react/styles.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Teras Goods, a sample store',
  description: 'A sample store with an AI chat whose prices come from the server.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
