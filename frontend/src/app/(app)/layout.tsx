import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { BusinessSettingsProvider } from '@/components/business/business-settings-provider';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AppGroupLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <BusinessSettingsProvider>{children}</BusinessSettingsProvider>;
}
