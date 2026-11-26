// what each TikTok scope shows. user.info.basic (avatar, display name),
// user.info.profile (username, bio, verified, profile link), user.info.stats
// (followers, following, likes, video count), video.list (the ids) and
// video.query (cover, caption, date, counts, link). Read only, Display API.
export type TiktokAccount = {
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

export type TiktokVideoResult = {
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

type FetchFn = (url: string, init?: any) => Promise<{ json(): Promise<any> }>;

export const USER_INFO_FIELDS = [
  'open_id',
  'avatar_url',
  'display_name',
  'bio_description',
  'profile_deep_link',
  'is_verified',
  'username',
  'follower_count',
  'following_count',
  'likes_count',
  'video_count',
].join(',');

export const VIDEO_QUERY_FIELDS = [
  'id',
  'cover_image_url',
  'title',
  'video_description',
  'create_time',
  'share_url',
  'view_count',
  'like_count',
  'comment_count',
  'share_count',
].join(',');

const API = 'https://open.tiktokapis.com/v2';

// only an absolute https address ever becomes a link
export const safeHttps = (value: unknown): string | null => {
  if (typeof value !== 'string') {
    return null;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
};

const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const headers = (accessToken: string) => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${accessToken}`,
});

export async function fetchTiktokAccount(
  accessToken: string,
  fetchFn: FetchFn = fetch as any
): Promise<TiktokAccount | null> {
  const body = await (
    await fetchFn(`${API}/user/info/?fields=${USER_INFO_FIELDS}`, {
      method: 'GET',
      headers: headers(accessToken),
    })
  ).json();
  const user = body?.data?.user;
  if (!user) {
    return null;
  }
  return {
    displayName: String(user.display_name ?? ''),
    avatarUrl: safeHttps(user.avatar_url) ?? '',
    username: String(user.username ?? ''),
    bio: String(user.bio_description ?? ''),
    verified: user.is_verified === true,
    profileUrl: safeHttps(user.profile_deep_link),
    followers: num(user.follower_count),
    following: num(user.following_count),
    likes: num(user.likes_count),
    videos: num(user.video_count),
  };
}

export async function fetchTiktokVideos(
  accessToken: string,
  fetchFn: FetchFn = fetch as any,
  maxCount = 20
): Promise<TiktokVideoResult[]> {
  const list = await (
    await fetchFn(`${API}/video/list/?fields=id`, {
      method: 'POST',
      headers: headers(accessToken),
      body: JSON.stringify({ max_count: maxCount }),
    })
  ).json();
  const ids: string[] = (list?.data?.videos ?? [])
    .map((v: { id: string }) => String(v.id))
    .slice(0, maxCount);
  if (!ids.length) {
    return [];
  }
  const query = await (
    await fetchFn(`${API}/video/query/?fields=${VIDEO_QUERY_FIELDS}`, {
      method: 'POST',
      headers: headers(accessToken),
      body: JSON.stringify({ filters: { video_ids: ids } }),
    })
  ).json();
  const byId = new Map<string, any>(
    (query?.data?.videos ?? []).map((v: any) => [String(v.id), v])
  );
  // keep video.list's order (newest first)
  return ids
    .filter((id) => byId.has(id))
    .map((id) => {
      const v = byId.get(id);
      const share = safeHttps(v.share_url);
      return {
        id,
        coverUrl: safeHttps(v.cover_image_url),
        caption: String(v.title || v.video_description || ''),
        createdAt:
          typeof v.create_time === 'number'
            ? new Date(v.create_time * 1000).toISOString()
            : null,
        views: num(v.view_count) ?? 0,
        likes: num(v.like_count) ?? 0,
        comments: num(v.comment_count) ?? 0,
        shares: num(v.share_count) ?? 0,
        // share_url carries tracking params (the client key among them)
        link: share ? share.split('?')[0] : null,
      };
    });
}

// a stored token is used only when it has one and has not expired
export const tiktokTokenUsable = (
  token: string | null | undefined,
  expiration: Date | string | null | undefined,
  now: number = Date.now()
): boolean =>
  !!token && (!expiration || new Date(expiration).getTime() > now);
