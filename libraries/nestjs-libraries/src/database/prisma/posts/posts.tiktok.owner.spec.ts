import { ForbiddenException, BadRequestException } from '@nestjs/common';

// PostsService pulls in the whole server side tree. The ESM only and native pieces that the rule
// never reaches are stubbed so the real PostsService methods run against fake collaborators.
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (x: string) => x, addHook: () => undefined },
}));
jest.mock('sharp', () => ({ __esModule: true, default: () => ({}) }));
jest.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  IntegrationManager: class {},
}));
jest.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({
  RefreshIntegrationService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({
  IntegrationService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({
  MediaService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({
  ShortLinkService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/openai/openai.service', () => ({
  OpenaiService: class {},
}));
jest.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({
  NotificationService: class {},
}));
jest.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
jest.mock('@sentry/nestjs', () => ({ metrics: { count: () => undefined } }));

import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';

// The server side of "we draft, the client publishes": the routes of PostsService refuse anyone but
// the user who connected a TikTok channel, whatever the interface shows.

const OWNER = 'user-owner';
const STAFF = 'user-staff';

const choices = {
  content_posting_method: 'DIRECT_POST',
  privacy_level: 'SELF_ONLY',
  duet: false,
  stitch: false,
  comment: false,
  brand_content_toggle: false,
  brand_organic_toggle: false,
  gate2_consent: true,
};

const make = (opts: { providerIdentifier?: string; connectedBy?: string | null } = {}) => {
  const created: any[] = [];
  const notices: any[] = [];
  const stored: Record<string, any> = {};
  const integration = {
    id: 'ch1',
    name: 'Brand on TikTok',
    token: 'tok',
    providerIdentifier: opts.providerIdentifier ?? 'tiktok',
    connectedByUserId: opts.connectedBy === undefined ? OWNER : opts.connectedBy,
  };
  const creatorInfo = jest.fn(async () => ({
    privacy_level_options: ['SELF_ONLY', 'FOLLOWER_OF_CREATOR'],
    comment_disabled: false,
    duet_disabled: false,
    stitch_disabled: false,
  }));
  const repo: any = {
    getPostById: jest.fn(async (id: string) => stored[id] ?? null),
    createOrUpdatePost: jest.fn(async (...args: any[]) => {
      created.push(args);
      return { posts: [{ id: 'p1', state: args[0] === 'draft' ? 'DRAFT' : 'QUEUE' }] };
    }),
    changeState: jest.fn(),
    changeDate: jest.fn(async () => 'date'),
  };
  const manager: any = {
    getSocialIntegration: () => ({ stripLinks: () => false, creatorInfo }),
  };
  const integrations: any = { getIntegrationById: async () => integration };
  const notify: any = {
    notifyOneUser: jest.fn(async (...a: any[]) => {
      notices.push(a);
    }),
  };
  const svc: any = new PostsService(
    repo,
    manager,
    integrations,
    {} as any,
    {} as any,
    {} as any,
    { client: { getRawClient: () => undefined } } as any,
    {} as any,
    notify
  );
  svc.startWorkflow = jest.fn(async () => undefined);
  svc.detachStaleAnchors = jest.fn(async () => undefined);
  return { svc, repo, created, notices, stored, creatorInfo, integration };
};

const body = (type: string, settings: Record<string, any> = choices) =>
  ({
    type,
    date: '2026-12-01T10:00:00',
    shortLink: false,
    tags: [],
    posts: [
      {
        integration: { id: 'ch1' },
        group: 'g',
        settings: { __type: 'tiktok', title: 'caption', ...settings },
        value: [{ id: '', content: 'hello', image: [] }],
      },
    ],
  } as any);

describe('createPost on a TikTok channel', () => {
  it.each(['schedule', 'now'])('refuses staff on %s with a 403 and writes nothing', async (type) => {
    const { svc, repo } = make();
    await expect(svc.createPost('org', body(type), 'WEB', false, { userId: STAFF })).rejects.toBeInstanceOf(
      ForbiddenException
    );
    expect(repo.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('refuses a caller with no person behind it (API key, agent, autopost)', async () => {
    const { svc, repo } = make();
    await expect(svc.createPost('org', body('schedule'), 'API')).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('does not save the other channels of the same request when one of them is refused', async () => {
    const { svc, repo } = make();
    const two = body('schedule');
    two.posts.unshift({
      integration: { id: 'ch1' },
      group: 'g0',
      settings: { __type: 'tiktok', title: 'x', ...choices },
      value: [{ id: '', content: 'first', image: [] }],
    });
    await expect(svc.createPost('org', two, 'WEB', false, { userId: STAFF })).rejects.toBeInstanceOf(
      ForbiddenException
    );
    expect(repo.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('saves a staff draft as waiting for the owner, with no owner choices, and tells the owner once', async () => {
    const { svc, created, notices } = make();
    await svc.createPost('org', body('draft'), 'WEB', false, { userId: STAFF });
    const [type, , , post, , , , , , stamp] = created[0];
    expect(type).toBe('draft');
    expect(post.settings).toEqual({ __type: 'tiktok', title: 'caption' });
    expect(stamp).toMatchObject({
      approvedByUserId: null,
      approvedAt: null,
      waitingForUserId: OWNER,
    });
    expect(notices).toHaveLength(1);
    expect(notices[0][1]).toBe(OWNER);
  });

  it('does not tell the owner again when the staff member saves the same draft again', async () => {
    const { svc, notices, stored } = make();
    stored['p1'] = { id: 'p1', state: 'DRAFT', waitingForUserId: OWNER };
    const again = body('draft');
    again.posts[0].value[0].id = 'p1';
    await svc.createPost('org', again, 'WEB', false, { userId: STAFF });
    expect(notices).toHaveLength(0);
  });

  it('lets the owner schedule with every choice made, stamping their approval', async () => {
    const { svc, created, creatorInfo } = make();
    await svc.createPost('org', body('schedule'), 'WEB', false, { userId: OWNER });
    expect(creatorInfo).toHaveBeenCalled();
    const stamp = created[0][9];
    expect(stamp.approvedByUserId).toBe(OWNER);
    expect(stamp.approvedAt).toBeInstanceOf(Date);
    expect(stamp.waitingForUserId).toBeNull();
  });

  it('refuses the owner when a choice is missing: no privacy default', async () => {
    const { svc, repo } = make();
    const { privacy_level, ...rest } = choices;
    await expect(
      svc.createPost('org', body('schedule', rest), 'WEB', false, { userId: OWNER })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('refuses the owner when consent is not given', async () => {
    const { svc, repo } = make();
    await expect(
      svc.createPost('org', body('schedule', { ...choices, gate2_consent: false }), 'WEB', false, {
        userId: OWNER,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('refuses a privacy level the account is not offered by TikTok', async () => {
    const { svc, repo } = make();
    await expect(
      svc.createPost('org', body('schedule', { ...choices, privacy_level: 'PUBLIC_TO_EVERYONE' }), 'WEB', false, {
        userId: OWNER,
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('refuses the owner a repeating TikTok post', async () => {
    const { svc, repo } = make();
    const repeating = body('schedule');
    repeating.inter = 7;
    await expect(
      svc.createPost('org', repeating, 'WEB', false, { userId: OWNER })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createOrUpdatePost).not.toHaveBeenCalled();
  });

  it('saves the owner draft with no approval stamp', async () => {
    const { svc, created } = make();
    await svc.createPost('org', body('draft'), 'WEB', false, { userId: OWNER });
    expect(created[0][9]).toMatchObject({ approvedByUserId: null, approvedAt: null });
  });

  it('refuses everyone when the channel has no recorded owner', async () => {
    const { svc } = make({ connectedBy: null });
    await expect(svc.createPost('org', body('schedule'), 'WEB', false, { userId: OWNER })).rejects.toBeInstanceOf(
      ForbiddenException
    );
  });

  it('leaves other channels alone, whoever asks', async () => {
    const { svc, created } = make({ providerIdentifier: 'instagram' });
    await svc.createPost('org', body('schedule', {}), 'WEB', false, { userId: STAFF });
    expect(created[0][9]).toBeUndefined();
  });
});

describe('the shortcuts that move a post without the composer', () => {
  const post = (extra: Record<string, any> = {}) => ({
    id: 'p1',
    state: 'DRAFT',
    approvedByUserId: null,
    approvedAt: null,
    integration: { providerIdentifier: 'tiktok', connectedByUserId: OWNER },
    ...extra,
  });

  it('refuses staff turning a draft into a scheduled post', async () => {
    const { svc, stored } = make();
    stored['p1'] = post();
    await expect(svc.changePostStatus('org', 'p1', 'schedule', { userId: STAFF })).rejects.toBeInstanceOf(
      ForbiddenException
    );
  });

  it('refuses even the owner when the post carries no approval from the composer', async () => {
    const { svc, stored } = make();
    stored['p1'] = post();
    await expect(svc.changePostStatus('org', 'p1', 'schedule', { userId: OWNER })).rejects.toBeInstanceOf(
      ForbiddenException
    );
  });

  it('lets the owner requeue a post they approved', async () => {
    const { svc, stored, repo } = make();
    stored['p1'] = post({ approvedByUserId: OWNER, approvedAt: new Date() });
    await svc.changePostStatus('org', 'p1', 'schedule', { userId: OWNER });
    expect(repo.changeState).toHaveBeenCalledWith('p1', 'QUEUE');
  });

  it('always lets anyone pull a post back to draft', async () => {
    const { svc, stored, repo } = make();
    stored['p1'] = post({ state: 'QUEUE' });
    await svc.changePostStatus('org', 'p1', 'draft', { userId: STAFF });
    expect(repo.changeState).toHaveBeenCalledWith('p1', 'DRAFT');
  });

  it('refuses staff rescheduling a queued TikTok post, with or without requeue', async () => {
    const { svc, stored } = make();
    stored['p1'] = post({ state: 'QUEUE', approvedByUserId: OWNER, approvedAt: new Date() });
    await expect(svc.changeDate('org', 'p1', '2026-12-02T10:00:00', 'schedule', true, { userId: STAFF })).rejects.toBeInstanceOf(
      ForbiddenException
    );
    await expect(svc.changeDate('org', 'p1', '2026-12-02T10:00:00', 'update', false, { userId: STAFF })).rejects.toBeInstanceOf(
      ForbiddenException
    );
  });

  it('lets staff move the date of a draft, which sends nothing', async () => {
    const { svc, stored, repo } = make();
    stored['p1'] = post();
    await svc.changeDate('org', 'p1', '2026-12-02T10:00:00', 'update', false, { userId: STAFF });
    expect(repo.changeDate).toHaveBeenCalled();
  });

  it('refuses a draft turned into a scheduled post by a date change without the approval', async () => {
    const { svc, stored } = make();
    stored['p1'] = post();
    await expect(svc.changeDate('org', 'p1', '2026-12-02T10:00:00', 'schedule', false, { userId: OWNER })).rejects.toBeInstanceOf(
      ForbiddenException
    );
  });
});
