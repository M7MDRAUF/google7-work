import type { Metadata } from 'next';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { Providers } from '../components/providers';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-dm-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ZadLoop — Greater Seattle Early-Career Job Discovery',
  description:
    'Deterministic, zero-LLM 2-hour job discovery platform for Greater Seattle & Puget Sound early-career software engineering roles.',
  openGraph: {
    title: 'ZadLoop — Greater Seattle Early-Career Job Discovery',
    description:
      'Deterministic, zero-LLM 2-hour job discovery platform for Greater Seattle & Puget Sound early-career software engineering roles.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ZadLoop — Greater Seattle Early-Career Job Discovery',
    description:
      'Deterministic, zero-LLM 2-hour job discovery platform for Greater Seattle & Puget Sound early-career software engineering roles.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${jakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-[#0B1120] dark:text-slate-100"
        suppressHydrationWarning
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
