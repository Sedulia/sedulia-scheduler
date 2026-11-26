import {
  fetchTiktokAccount,
  fetchTiktokVideos,
  tiktokTokenUsable,
  USER_INFO_FIELDS,
  VIDEO_QUERY_FIELDS,
} from '@gitroom/nestjs-libraries/integrations/tiktok.account';
import fixture from './tiktok.display.api.json';

const respond = (calls: { url: string; init: any }[]) => async (url: string, init?: any) => {
  calls.push({ url, init });
  const body = url.includes('/user/info/')
    ? fixture.userInfo
    : url.includes('/video/list/')
    ? fixture.videoList
    : fixture.videoQuery;
  return { json: async () => body };
};

describe('every scope shows on the account card and the video results', () => {
  it('asks for each scope field and returns the card from the recorded fixture', async () => {
    const calls: any[] = [];
    const card = await fetchTiktokAccount('tok', respond(calls) as any);
    for (const field of [
      'avatar_url', 'display_name', // user.info.basic
      'username', 'bio_description', 'is_verified', 'profile_deep_link', // user.info.profile
      'follower_count', 'following_count', 'likes_count', 'video_count', // user.info.stats
    ]) {
      expect(USER_INFO_FIELDS.split(',')).toContain(field);
    }
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok');
    expect(card).toEqual({
      displayName: 'Test Workspace Account',
      avatarUrl: 'https://example.test/avatar.jpeg',
      username: 'testworkspace',
      bio: 'A test workspace bio for the scope audit.',
      verified: true,
      profileUrl: 'https://www.tiktok.com/@testworkspace?referer=profile',
      followers: 1234,
      following: 56,
      likes: 98765,
      videos: 3,
    });
  });

  it('returns null when TikTok sends no user, and never links a non https address', async () => {
    expect(await fetchTiktokAccount('t', (async () => ({ json: async () => ({ data: {} }) })) as any)).toBeNull();
    const bad = {
      data: { user: { ...fixture.userInfo.data.user, profile_deep_link: 'javascript:alert(1)', is_verified: undefined } },
    };
    const card = await fetchTiktokAccount('t', (async () => ({ json: async () => bad })) as any);
    expect(card?.profileUrl).toBeNull();
    expect(card?.verified).toBe(false);
  });

  it('lists with video.list, details with video.query, in list order, with every number', async () => {
    const calls: any[] = [];
    const videos = await fetchTiktokVideos('tok', respond(calls) as any);
    expect(calls.map((c) => c.url.split('?')[0].split('/v2')[1])).toEqual(['/video/list/', '/video/query/']);
    for (const field of ['cover_image_url', 'create_time', 'share_url', 'view_count', 'like_count', 'comment_count', 'share_count']) {
      expect(VIDEO_QUERY_FIELDS.split(',')).toContain(field);
    }
    expect(JSON.parse(calls[1].init.body)).toEqual({ filters: { video_ids: ['7001', '7002', '7003'] } });
    expect(videos.map((v) => v.id)).toEqual(['7001', '7002', '7003']);
    expect(videos[0]).toEqual({
      id: '7001',
      coverUrl: 'https://example.test/cover1.jpeg',
      caption: 'First test video',
      createdAt: '2025-11-25T19:46:40.000Z',
      views: 1000, likes: 100, comments: 10, shares: 5,
      link: 'https://www.tiktok.com/@testworkspace/video/7001',
    });
    // tracking params stripped, unsafe cover and plain http link dropped
    expect(videos[2].coverUrl).toBeNull();
    expect(videos[2].link).toBeNull();
  });

  it('returns nothing, and makes no video.query call, when there are no videos', async () => {
    const calls: any[] = [];
    const none = async (url: string, init?: any) => {
      calls.push(url);
      return { json: async () => ({ data: { videos: [] } }) };
    };
    expect(await fetchTiktokVideos('t', none as any)).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});

describe('the card route never refreshes a token', () => {
  const now = Date.parse('2026-11-25T12:00:00Z');
  it('uses a live token, and refuses an expired or empty one', () => {
    expect(tiktokTokenUsable('t', '2026-11-25T13:00:00Z', now)).toBe(true);
    expect(tiktokTokenUsable('t', null, now)).toBe(true);
    expect(tiktokTokenUsable('t', '2026-11-25T11:00:00Z', now)).toBe(false);
    expect(tiktokTokenUsable('', '2026-11-25T13:00:00Z', now)).toBe(false);
    expect(tiktokTokenUsable(null, null, now)).toBe(false);
  });
});
