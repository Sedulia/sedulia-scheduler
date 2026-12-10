// A read never disconnects a channel: when the token refresh behind an analytics read fails, the read
// writes nothing to the channel and mails no one. If the stored expiry is past, the read goes on with the
// stored token, and returns numbers only if the network still accepts it. A publish keeps flagging the channel.
// The services, the repository and the Instagram and Facebook refresh are the real ones; the network
// calls, the database and the notification are stand-ins.

jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
jest.mock('nestjs-temporal-core', () => ({
  TemporalService: class {},
  Activity: () => (c: any) => c,
  ActivityMethod: () => () => undefined,
}));
jest.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({
  ioRedis: { get: jest.fn(async (): Promise<any> => null), set: jest.fn() },
}));
// the media service reaches into the backend app for one error class
jest.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({
  MediaService: class {},
}));
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (x: string) => x, addHook: () => undefined },
}));

import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { FakePrisma } from '@gitroom/nestjs-libraries/database/prisma/retention/test-support/fake.prisma';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';
import { RefreshToken } from '@gitroom/nestjs-libraries/integrations/social.abstract';
import { FacebookProvider } from '@gitroom/nestjs-libraries/integrations/social/facebook.provider';
import { InstagramProvider } from '@gitroom/nestjs-libraries/integrations/social/instagram.provider';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { PostActivity } from '../../../../apps/orchestrator/src/activities/post.activity';

const PAST = new Date('2020-01-01T00:00:00Z');
const FUTURE = new Date('2999-01-01T00:00:00Z');
const NUMBERS = [{ label: 'Views', data: [{ total: '7', date: '2026-01-01' }] }];

const rejected = () => {
  throw new RefreshToken('stand-in', '{}', '{}' as any);
};

const make = (
  name: 'instagram' | 'facebook',
  options: { expires?: Date; overrides?: Record<string, any> } = {}
) => {
  const prisma = new FakePrisma({
    organization: [{ id: 'org-1', deletedAt: null }],
    integration: [
      {
        id: 'c1',
        organizationId: 'org-1',
        internalId: 'c1-internal',
        rootInternalId: 'c1-internal',
        name: 'Name c1',
        providerIdentifier: name,
        type: 'social',
        token: 'stored-token',
        refreshToken: 'stored-refresh',
        tokenExpiration: options.expires ?? PAST,
        refreshNeeded: false,
        inBetweenSteps: false,
        deletedAt: null,
      },
    ],
  } as any);
  const wrap = () => ({ model: prisma }) as any;
  const repository = new IntegrationRepository(wrap(), wrap(), wrap(), wrap(), wrap(), wrap());
  const row = () => ({ ...prisma.data.integration.find((r) => r.id === 'c1')! }) as any;

  const calls = {
    analytics: jest.fn(async () => NUMBERS),
    postAnalytics: jest.fn(async () => NUMBERS),
    missing: jest.fn(async () => [{ id: 'm1', url: 'u' }]),
    post: jest.fn(async () => [{ id: 'p1', postId: 'n1', releaseURL: 'u', status: 'completed' }]),
  };
  // the real provider keeps its real refreshToken unless a case replaces it
  const provider: any = Object.assign(
    name === 'instagram' ? new InstagramProvider() : new FacebookProvider(),
    { ...calls, resolveReleaseId: async (): Promise<any> => undefined },
    options.overrides
  );
  const refreshes = jest.spyOn(provider, 'refreshToken');
  const manager = { getSocialIntegration: () => provider } as any;
  const mail = jest.fn(async (..._args: any[]): Promise<void> => undefined);

  const integrationService: any = Object.assign(Object.create(IntegrationService.prototype), {
    _integrationRepository: repository,
    _integrationManager: manager,
    _notificationService: { inAppNotification: mail },
  });
  const refreshService = new RefreshIntegrationService(
    manager,
    integrationService,
    {} as any,
    repository
  );
  integrationService._refreshIntegrationService = refreshService;

  // 'missing' is the state in which the app asks the network for the post's content
  const release = { id: 'r1' };
  const post = () => ({
    id: 'p1',
    releaseId: release.id,
    releaseURL: 'https://network.example.test/r1',
    content: 'hello',
    image: '[]',
    settings: '{}',
    integration: row(),
  });
  const postsService: any = Object.assign(Object.create(PostsService.prototype), {
    _postRepository: { getPostById: async () => post() },
    _integrationManager: manager,
    _integrationService: integrationService,
    _refreshIntegrationService: refreshService,
    resolveRelease: async () => ({ releaseId: 'r1', releaseURL: 'u' }),
  });

  const activity: any = new (PostActivity as any)(
    {
      updateTags: async (_org: string, posts: any[]) => posts,
      updateMedia: async (): Promise<any[]> => [],
    },
    {},
    manager,
    integrationService,
    refreshService,
    {},
    { client: { getRawClient: () => ({ workflow: { start: async (): Promise<any> => undefined } }) } },
    {}
  );

  return { prisma, row, calls, mail, postsService, integrationService, refreshService, activity, post, release, refreshes };
};

type Harness = ReturnType<typeof make>;

const READS: [string, (h: Harness) => Promise<any>][] = [
  ['checkPostAnalytics', (h) => h.postsService.checkPostAnalytics('org-1', 'p1', 7)],
  [
    'getMissingContent',
    (h) => {
      h.release.id = 'missing';
      return h.postsService.getMissingContent('org-1', 'p1');
    },
  ],
  ['the account analytics', (h) => h.integrationService.checkAnalytics({ id: 'org-1' }, 'c1', '7')],
];

const networkCalls = (h: Harness) =>
  [h.calls.analytics, h.calls.postAnalytics, h.calls.missing].flatMap((c) => c.mock.calls as any[]);

// what the publish workflow does when the network refuses the stored token
const publishRefresh = (h: Harness) => h.activity.refreshTokenWithCause(h.row(), 'the network said no');

beforeEach(() => {
  jest.mocked(ioRedis.set).mockClear();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  delete process.env.STRIPE_SECRET_KEY;
});

afterEach(() => jest.restoreAllMocks());

describe.each(['instagram', 'facebook'] as const)('a read on an %s channel', (name) => {
  it.each(READS)('past its stored expiry, %s reads with the stored token and writes nothing', async (_, read) => {
    const h = make(name);
    const before = h.row();

    expect((await read(h)).length).toBe(1);

    expect(networkCalls(h)).toHaveLength(1);
    expect(networkCalls(h)[0][1]).toBe('stored-token');
    expect(h.refreshes).toHaveBeenCalledTimes(1);
    expect(h.row()).toEqual(before);
    expect(h.mail).not.toHaveBeenCalled();
  });

  it.each(READS)('past its expiry with the stored token refused, %s returns nothing after two tries', async (_, read) => {
    const refuse = jest.fn(rejected);
    const h = make(name, { overrides: { analytics: refuse, postAnalytics: refuse, missing: refuse } });
    const before = h.row();

    expect(await read(h)).toEqual([]);

    expect(refuse).toHaveBeenCalledTimes(1);
    expect(h.refreshes).toHaveBeenCalledTimes(2);
    expect(h.row()).toEqual(before);
    expect(h.mail).not.toHaveBeenCalled();
    expect(ioRedis.set).not.toHaveBeenCalled();
  });

  it.each(
    READS.flatMap(([readName, read]) =>
      [
        ['no stored token', { token: '' }],
        ['a flag for reconnect', { refreshNeeded: true }],
        ['a deletion', { deletedAt: new Date() }],
      ].map(([state, columns]) => [state as string, readName, columns, read] as const)
    )
  )('with %s, %s makes no network read', async (_, __, columns, read) => {
    const h = make(name);
    Object.assign(h.prisma.data.integration[0], columns);
    const before = h.row();

    expect(await read(h)).toEqual([]);

    expect(networkCalls(h)).toHaveLength(0);
    expect(h.row()).toEqual(before);
    expect(h.mail).not.toHaveBeenCalled();
  });

  it.each(READS)('whose token the network refuses, %s writes nothing and mails no one', async (_, read) => {
    const h = make(name, {
      expires: FUTURE,
      overrides: { analytics: rejected, postAnalytics: rejected, missing: rejected },
    });
    const before = h.row();

    expect(await read(h)).toEqual([]);

    expect(h.row()).toEqual(before);
    expect(h.mail).not.toHaveBeenCalled();
  });

  it('resolving a post link whose token the network refuses writes nothing and mails no one', async () => {
    const h = make(name);
    h.postsService.resolveRelease = rejected;
    const before = h.row();

    expect(await h.postsService.getReleaseURL('org-1', 'p1')).toEqual({
      releaseURL: 'https://network.example.test/r1',
      reconnect: true,
    });

    expect(h.row()).toEqual(before);
    expect(h.mail).not.toHaveBeenCalled();
  });

  it('leaves the next publish exactly as it would have been without the read', async () => {
    const untouched = make(name);
    const read = make(name);
    for (const [, run] of READS) {
      await run(read);
    }

    for (const h of [untouched, read]) {
      // the publish workflow stops on this flag before it sends
      expect(h.row().refreshNeeded).toBe(false);
      await h.activity.postSocial(h.row(), [h.post()]);
      expect(h.calls.post).toHaveBeenCalledWith('c1-internal', 'stored-token', expect.anything(), expect.anything());
      expect(await publishRefresh(h)).toBe(false);
    }

    expect(read.row()).toEqual(untouched.row());
    expect(read.mail.mock.calls).toEqual(untouched.mail.mock.calls);
  });

  it('a publish whose refresh fails still flags the channel, empties its tokens and mails', async () => {
    const h = make(name);

    expect(await publishRefresh(h)).toBe(false);

    expect(h.row()).toMatchObject({ refreshNeeded: true, token: '', refreshToken: '' });
    expect(h.mail).toHaveBeenCalledTimes(1);
  });
});

describe('a read whose refresh', () => {
  const fresh = async () => ({ accessToken: 'new-token', refreshToken: 'new-refresh', expiresIn: 3600 });

  it.each(READS)('succeeds stores the new tokens and %s reads with them', async (_, read) => {
    const h = make('instagram', { overrides: { refreshToken: fresh } });

    expect((await read(h)).length).toBe(1);

    expect(h.row()).toMatchObject({ token: 'new-token', refreshToken: 'new-refresh', refreshNeeded: false });
    expect(h.row().tokenExpiration.getTime()).toBeGreaterThan(Date.now());
    const used = [h.calls.analytics, h.calls.postAnalytics, h.calls.missing].flatMap((c) => c.mock.calls);
    expect(used).toHaveLength(1);
    expect((used[0] as any[])[1]).toBe('new-token');
    expect(h.mail).not.toHaveBeenCalled();
  });

  it.each(READS)('throws: %s reads with the stored token and writes nothing', async (_, read) => {
    const h = make('instagram', {
      overrides: {
        refreshToken: async () => {
          throw new Error('network down');
        },
      },
    });
    const before = h.row();

    expect((await read(h)).length).toBe(1);

    expect(networkCalls(h)[0][1]).toBe('stored-token');
    expect(h.row()).toEqual(before);
    expect(h.mail).not.toHaveBeenCalled();
  });

  it.each([
    [
      'throws',
      async (): Promise<any> => {
        throw new Error('page lookup failed');
      },
    ],
    ['answers no token', async (): Promise<any> => ({ accessToken: '' })],
  ])('works but the page token step after it %s: nothing is written', async (_, reConnect) => {
    const h = make('instagram', { overrides: { refreshToken: fresh, reConnect } });
    h.prisma.data.integration[0].rootInternalId = 'root';
    const before = h.row();

    for (const [, read] of READS) {
      expect((await read(h)).length).toBe(1);
    }

    expect(networkCalls(h).map((c) => c[1])).toEqual(['stored-token', 'stored-token', 'stored-token']);
    expect(h.row()).toEqual(before);
    expect(h.mail).not.toHaveBeenCalled();
  });
});

describe('a read whose refresh works while the network keeps refusing the token', () => {
  it.each(READS)('%s refreshes once more and stops', async (_, read) => {
    const refreshToken = jest.fn(async () => ({ accessToken: 'new-token', refreshToken: 'new-refresh', expiresIn: 3600 }));
    let asked = 0;
    const refuse = () => {
      // bounded so that an unguarded retry fails the case instead of hanging it
      if (++asked > 5) {
        return [] as any[];
      }
      return rejected();
    };
    const h = make('instagram', {
      expires: FUTURE,
      overrides: { refreshToken, analytics: refuse, postAnalytics: refuse, missing: refuse },
    });

    expect(await read(h)).toEqual([]);

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(asked).toBe(2);
  });
});
