'use client';

import { FC } from 'react';

// one place where each TikTok scope is visibly used.
export type TiktokAccountData = {
  displayName: string;
  avatarUrl: string;
  username: string;
  bio: string;
  verified: boolean;
  profileUrl: string | null;
  followers: number | null;
  following: number | null;
  likes: number | null;
  videos: number | null;
};

export type TiktokVideoData = {
  id: string;
  coverUrl: string | null;
  caption: string;
  createdAt: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  link: string | null;
};

const fmt = (n: number | null) => (n === null ? '-' : n.toLocaleString('en-US'));
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

const Stat: FC<{ label: string; value: number | null }> = ({ label, value }) => (
  <div className="flex flex-col" data-stat={label}>
    <span className="text-[18px] font-[600]">{fmt(value)}</span>
    <span className="text-[12px] opacity-70">{label}</span>
  </div>
);

export const TiktokAccountView: FC<{
  account: TiktokAccountData | null;
  videos: TiktokVideoData[];
}> = ({ account, videos }) => {
  if (!account) {
    return null;
  }
  return (
    <div className="flex flex-col gap-[16px]" data-testid="tiktok-account">
      <div
        className="flex gap-[16px] mobile:flex-col rounded-[12px] border border-newTableBorder bg-newTableHeader p-[16px]"
        data-testid="tiktok-account-card"
      >
        {account.avatarUrl ? (
          <img
            src={account.avatarUrl}
            alt=""
            width={72}
            height={72}
            className="h-[72px] w-[72px] shrink-0 rounded-full object-cover"
          />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-[8px]">
          <div className="flex flex-wrap items-center gap-[8px]">
            <span className="text-[20px] font-[600]" data-field="display-name">
              {account.displayName}
            </span>
            {account.verified ? (
              <span
                data-field="verified"
                title="Verified"
                className="rounded-full bg-btnPrimary px-[8px] py-[2px] text-[11px] text-white"
              >
                Verified
              </span>
            ) : null}
          </div>
          {account.username ? (
            <span className="text-[14px] opacity-70" data-field="username">
              @{account.username}
            </span>
          ) : null}
          {account.bio ? (
            <p className="whitespace-pre-line text-[14px]" data-field="bio">
              {account.bio}
            </p>
          ) : null}
          {account.profileUrl ? (
            <a
              href={account.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[14px] underline"
              data-field="open-in-tiktok"
            >
              Open in TikTok
            </a>
          ) : null}
          <div className="flex flex-wrap gap-[24px] pt-[4px]">
            <Stat label="Followers" value={account.followers} />
            <Stat label="Following" value={account.following} />
            <Stat label="Likes" value={account.likes} />
            <Stat label="Videos" value={account.videos} />
          </div>
        </div>
      </div>
      {videos.length > 0 ? (
        <div data-testid="tiktok-videos" className="flex flex-col gap-[8px]">
          <h3 className="text-[16px] font-[600]">Video results</h3>
          <div className="grid grid-cols-3 gap-[12px] mobile:grid-cols-1 tablet:grid-cols-2">
            {videos.map((v) => (
              <div
                key={v.id}
                data-video={v.id}
                className="flex gap-[12px] rounded-[12px] border border-newTableBorder bg-newTableHeader p-[12px]"
              >
                {v.coverUrl ? (
                  <img
                    src={v.coverUrl}
                    alt=""
                    width={56}
                    height={96}
                    className="h-[96px] w-[56px] shrink-0 rounded-[6px] object-cover"
                  />
                ) : null}
                <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
                  <span className="line-clamp-2 text-[14px]" data-field="caption">
                    {v.caption}
                  </span>
                  <span className="text-[12px] opacity-70" data-field="date">
                    {day(v.createdAt)}
                  </span>
                  <span className="text-[13px]" data-field="counts">
                    <span data-count="views">{fmt(v.views)} views</span>
                    {' · '}
                    <span data-count="likes">{fmt(v.likes)} likes</span>
                    {' · '}
                    <span data-count="comments">{fmt(v.comments)} comments</span>
                    {' · '}
                    <span data-count="shares">{fmt(v.shares)} shares</span>
                  </span>
                  {v.link ? (
                    <a
                      href={v.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[13px] underline"
                      data-field="link"
                    >
                      Open video
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};
