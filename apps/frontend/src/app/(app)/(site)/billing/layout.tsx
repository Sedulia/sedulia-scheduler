import { redirect } from 'next/navigation';
import { ReactNode } from 'react';

export const dynamic = 'force-dynamic';

// With billing off there is nothing to show here, and a plain member's requests for it are refused.
export default async function Layout({ children }: { children: ReactNode }) {
  if (!process.env.STRIPE_PUBLISHABLE_KEY) {
    redirect('/launches');
  }
  return <>{children}</>;
}
