'use client';

import { SeduliaMark } from '../ui/sedulia-mark';

// The product logo in the sidebar and on the pages that show it alone: the Sedulia S. mark.
export const Logo = () => {
  return (
    <div className="mt-[4px]">
      <SeduliaMark size={44} />
    </div>
  );
};
