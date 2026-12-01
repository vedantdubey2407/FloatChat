import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import './globals.css';
import NavHeader from '@/components/NavHeader';

export const metadata: Metadata = {
  title: {
    default: 'FloatChat | Marine Intelligence Platform',
    template: '%s | FloatChat',
  },
  description:
    'AI-powered ocean intelligence: live sea conditions on a 3D globe, AI route planning, historical hurricane replay, threat simulation and marine species analytics.',
};

export const viewport: Viewport = {
  themeColor: '#020617',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${GeistSans.variable} ${GeistMono.variable} antialiased bg-slate-950 text-white min-h-screen`}>
        <NavHeader />
        <main className="relative">{children}</main>
      </body>
    </html>
  );
}
