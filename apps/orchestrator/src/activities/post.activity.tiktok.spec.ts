// The queue is the last place a post can reach TikTok from, whatever route put it there (the dashboard, the
// API, an agent, autopost, a workflow started before this rule existed). These tests run the real publish
// step with fake collaborators and prove it sends nothing to TikTok unless the person who connected the
// channel approved what is stored.

jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (x: string) => x, addHook: () => undefined },
}));
jest.mock('sharp', () => ({ __esModule: true, default: () => ({}) }));
jest.mock('@sentry/nestjs', () => ({ metrics: { count: () => undefined } }));
jest.mock('@temporalio/activity', () => ({
  Context: { current: () => ({ heartbeat: () => undefined }) },
  ApplicationFailure: class extends Error {
    static create(o: any) {
      return new this(o?.message);
    }
    static retryable(m: string) {
      return new this(m);
    }
    static nonRetryable(m: string) {
      return new this(m);
    }
  },
}));
jest.mock('nestjs-temporal-core', () => ({
  Activity: () => (c: any) => c,
  ActivityMethod: () => () => undefined,
  TemporalService: class {},
}));
jest.mock('@temporalio/common', () => ({
  TypedSearchAttributes: class {},
  ApplicationFailure: class extends Error {
    constructor(message: string) {
      super(message);
    }
  },
  defineSearchAttributeKey: () => ({}),
  SearchAttributeType: { TEXT: 'TEXT', KEYWORD: 'KEYWORD' },
}));
jest.mock('@gitroom/nestjs-libraries/temporal/temporal.search.attribute', () => ({ organizationId: {}, postId: {} }));
for (const path of [
  '@gitroom/nestjs-libraries/database/prisma/posts/posts.service',
  '@gitroom/nestjs-libraries/database/prisma/notifications/notification.service',
  '@gitroom/nestjs-libraries/integrations/integration.manager',
  '@gitroom/nestjs-libraries/integrations/refresh.integration.service',
  '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service',
  '@gitroom/nestjs-libraries/database/prisma/webhooks/webhooks.service',
  '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service',
]) {
  jest.mock(path, () => new Proxy({}, { get: (_t, name) => (name === '__esModule' ? true : class {}) }));
}

import { PostActivity } from '@gitroom/orchestrator/activities/post.activity';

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

const make = (opts: { root?: any; connectedBy?: string | null; provider?: string }) => {
  const send = jest.fn(async () => [{ id: 'p1', postId: 'tt1', releaseURL: 'u', status: 'completed' }]);
  const provider = {
    editor: 'normal',
    post: send,
    postPending: send,
  };
  const integration: any = {
    id: 'ch1',
    organizationId: 'org',
    internalId: 'int',
    token: 'tok',
    providerIdentifier: opts.provider ?? 'tiktok',
  };
  const post: any = {
    id: 'p1',
    content: 'hello',
    image: '[]',
    settings: JSON.stringify(choices),
  };
  const activity: any = new (PostActivity as any)(
    {
      getPostById: async () => opts.root,
      updateTags: async (_org: string, posts: any[]) => posts,
      updateMedia: async (): Promise<any[]> => [],
    },
    {},
    { getSocialIntegration: () => provider },
    {
      getIntegrationById: async (): Promise<any> => ({
        ...integration,
        connectedByUserId: opts.connectedBy === undefined ? OWNER : opts.connectedBy,
      }),
    },
    {},
    {},
    { client: { getRawClient: () => ({ workflow: { start: async (): Promise<any> => undefined } }) } },
    {}
  );
  return { activity, send, integration, post };
};

const approved = (by: string | null) => ({
  id: 'p1',
  approvedByUserId: by,
  approvedAt: by ? new Date() : null,
  settings: JSON.stringify(choices),
});

describe('the queue and TikTok', () => {
  it('sends a post the connecting user approved', async () => {
    const { activity, send, integration, post } = make({ root: approved(OWNER) });
    await activity.postSocialBody(integration, [post], false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a post with no approval (staff draft turned scheduled, API, agent)', approved(null), OWNER],
    ['a post approved by someone other than the connecting user', approved(STAFF), OWNER],
    ['a channel with no recorded owner', approved(OWNER), null],
  ])('sends nothing for %s', async (_name, root, connectedBy) => {
    const { activity, send, integration, post } = make({ root, connectedBy });
    await expect(activity.postSocialBody(integration, [post], false)).rejects.toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing when the stored choices are incomplete, even with an approval', async () => {
    const root = { ...approved(OWNER), settings: JSON.stringify({ ...choices, privacy_level: undefined }) };
    const { activity, send, integration, post } = make({ root });
    await expect(activity.postSocialBody(integration, [post], false)).rejects.toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing for a repeating post, which would reuse one approval forever', async () => {
    const { activity, send, integration, post } = make({
      root: { ...approved(OWNER), intervalInDays: 7 },
    });
    await expect(activity.postSocialBody(integration, [post], false)).rejects.toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it('does not interfere with any other channel', async () => {
    const { activity, send, integration, post } = make({
      provider: 'instagram',
      root: approved(null),
      connectedBy: null,
    });
    await activity.postSocialBody(integration, [post], false);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
