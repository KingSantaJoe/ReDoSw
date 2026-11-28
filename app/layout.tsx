import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import 'leaflet/dist/leaflet.css';
import { BottomNav } from '@/components/BottomNav';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'ReDoSw — Campus Plastic Recycling Rewards',
  description:
    'Verify PET plastic bottle drop-offs at FUOYE smart bins and earn instant airtime and data rewards.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-dvh flex flex-col bg-zinc-950 text-zinc-100 selection:bg-emerald-500/30">
        <div className="flex-1">{children}</div>
        <BottomNav />
      </body>
    </html>
  );
}
