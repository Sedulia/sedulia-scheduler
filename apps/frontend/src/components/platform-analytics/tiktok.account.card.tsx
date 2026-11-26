'use client';

import { FC } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import {
  TiktokAccountData,
  TiktokAccountView,
  TiktokVideoData,
} from '@gitroom/frontend/components/platform-analytics/tiktok.account.view';

export const TiktokAccountCard: FC<{ integrationId: string }> = ({
  integrationId,
}) => {
  const fetch = useFetch();
  const { data } = useSWR(
    `tiktok-account-${integrationId}`,
    async () =>
      (await fetch(`/analytics/tiktok/${integrationId}`)).json() as Promise<{
        account: TiktokAccountData | null;
        videos: TiktokVideoData[];
        pending?: boolean;
      }>,
    {
      revalidateOnFocus: false,
      // the analytics request refreshes an expired token; ask again until then
      refreshInterval: (d) => (d?.pending ? 4000 : 0),
    }
  );
  return <TiktokAccountView account={data?.account ?? null} videos={data?.videos ?? []} />;
};
