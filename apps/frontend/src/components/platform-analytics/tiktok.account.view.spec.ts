import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TiktokAccountView } from './tiktok.account.view';

const account = {
  displayName: 'Test Workspace Account',
  avatarUrl: 'https://example.test/avatar.jpeg',
  username: 'testworkspace',
  bio: 'A test workspace bio.',
  verified: true,
  profileUrl: 'https://www.tiktok.com/@testworkspace?referer=profile',
  followers: 1234,
  following: 56,
  likes: 98765,
  videos: 3,
};
const video = {
  id: '7001',
  coverUrl: 'https://example.test/cover1.jpeg',
  caption: 'First test video',
  createdAt: '2025-11-25T19:46:40.000Z',
  views: 1000,
  likes: 100,
  comments: 10,
  shares: 5,
  link: 'https://www.tiktok.com/@testworkspace/video/7001',
};
const render = (a: any, v: any[] = []) =>
  renderToStaticMarkup(createElement(TiktokAccountView, { account: a, videos: v }));

describe('the account card and video results show every scope field', () => {
  it('shows basic, profile and stats fields on the card', () => {
    const html = render(account);
    expect(html).toContain('Test Workspace Account'); // user.info.basic
    expect(html).toContain('src="https://example.test/avatar.jpeg"');
    expect(html).toContain('@testworkspace'); // user.info.profile
    expect(html).toContain('A test workspace bio.');
    expect(html).toContain('data-field="verified"');
    expect(html).toContain('href="https://www.tiktok.com/@testworkspace?referer=profile"');
    expect(html).toContain('>Open in TikTok</a>');
    expect(html).toContain('1,234'); // user.info.stats
    expect(html).toContain('56');
    expect(html).toContain('98,765');
    for (const label of ['Followers', 'Following', 'Likes', 'Videos']) {
      expect(html).toContain(`>${label}</span>`);
    }
  });

  it('hides the verified badge and the link when TikTok does not send them', () => {
    const html = render({ ...account, verified: false, profileUrl: null });
    expect(html).not.toContain('data-field="verified"');
    expect(html).not.toContain('Open in TikTok');
  });

  it('shows per video cover, caption, date, four counts and link', () => {
    const html = render(account, [video]);
    expect(html).toContain('src="https://example.test/cover1.jpeg"');
    expect(html).toContain('First test video');
    expect(html).toContain('2025-11-25');
    for (const c of ['1,000 views', '100 likes', '10 comments', '5 shares']) {
      expect(html).toContain(c);
    }
    expect(html).toContain('href="https://www.tiktok.com/@testworkspace/video/7001"');
  });

  it('renders nothing without an account', () => {
    expect(render(null)).toBe('');
  });
});
