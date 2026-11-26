import {
  actorFromUser,
  creatorInfoProblems,
  gate2Problems,
  isTikTokOwner,
  queueMayPublish,
  stripOwnerChoices,
  stripTikTokChoicesFromSet,
  tiktokRule,
} from '@gitroom/nestjs-libraries/integrations/tiktok.owner.guard';

// "We draft, the client publishes." TikTok's support answer of 2026-11-17:
// the account owner needs "a content preview, manual selection of privacy and interaction settings,
// applicable commercial content disclosures, and express consent before content is sent to TikTok",
// and TikTok will not pre approve staff doing those steps for a customer.

const OWNER = 'user-owner';
const STAFF = 'user-staff';

const complete = {
  content_posting_method: 'DIRECT_POST',
  privacy_level: 'SELF_ONLY',
  duet: false,
  stitch: false,
  comment: false,
  brand_content_toggle: false,
  brand_organic_toggle: false,
  gate2_consent: true,
};

const rule = (
  actor: string | undefined,
  type: 'draft' | 'schedule' | 'now' | 'update',
  extra: Record<string, any> = {}
) =>
  tiktokRule({
    providerIdentifier: 'tiktok',
    connectedByUserId: OWNER,
    actor: { userId: actor },
    type,
    ...extra,
  });

describe('who is the owner', () => {
  it('is only the user who connected the channel', () => {
    expect(isTikTokOwner(OWNER, OWNER)).toBe(true);
    expect(isTikTokOwner(STAFF, OWNER)).toBe(false);
  });

  it('is nobody when no one is recorded, so a channel with no owner sends nothing', () => {
    expect(isTikTokOwner(OWNER, null)).toBe(false);
    expect(isTikTokOwner(OWNER, undefined)).toBe(false);
    expect(isTikTokOwner(undefined, undefined)).toBe(false);
    expect(isTikTokOwner(null, OWNER)).toBe(false);
  });
});

describe('the rule for a post', () => {
  it.each(['schedule', 'now'] as const)(
    'refuses staff on %s with the API, not only the button',
    (type) => {
      expect(rule(STAFF, type)).toMatchObject({ rule: 'refuse' });
    }
  );

  it('refuses a call with no person behind it (API key, agent tool, autopost) on schedule and now', () => {
    expect(rule(undefined, 'schedule')).toMatchObject({ rule: 'refuse' });
    expect(rule(undefined, 'now')).toMatchObject({ rule: 'refuse' });
  });

  it('refuses staff changing the settings of a post already in the queue', () => {
    expect(rule(STAFF, 'update', { existingState: 'QUEUE' })).toMatchObject({
      rule: 'refuse',
    });
  });

  it('lets staff save a draft, waiting for the owner, with the owner told once', () => {
    const first = rule(STAFF, 'draft');
    expect(first).toMatchObject({
      rule: 'staff-draft',
      notifyOwner: true,
      stamp: {
        approvedByUserId: null,
        approvedAt: null,
        waitingForUserId: OWNER,
      },
    });
    // the same draft saved again is already waiting: no second notice
    expect(rule(STAFF, 'draft', { alreadyWaiting: true })).toMatchObject({
      rule: 'staff-draft',
      notifyOwner: false,
    });
    // a settings update of a draft is a draft too
    expect(rule(STAFF, 'update', { existingState: 'DRAFT' })).toMatchObject({
      rule: 'staff-draft',
    });
  });

  it('notifies nobody and waits for nobody when the channel has no recorded owner', () => {
    expect(
      rule(STAFF, 'draft', { connectedByUserId: null })
    ).toMatchObject({
      rule: 'staff-draft',
      notifyOwner: false,
      stamp: { waitingForUserId: null },
    });
  });

  it('lets the owner send, and stamps the approval with their id', () => {
    for (const type of ['schedule', 'now'] as const) {
      const r = rule(OWNER, type);
      expect(r).toMatchObject({
        rule: 'owner-send',
        stamp: { approvedByUserId: OWNER, waitingForUserId: null },
      });
      expect((r as any).stamp.approvedAt).toBeInstanceOf(Date);
    }
  });

  it("saves the owner's own draft with no approval, so it still has to go through the composer", () => {
    expect(rule(OWNER, 'draft')).toMatchObject({
      rule: 'owner-draft',
      stamp: { approvedByUserId: null, approvedAt: null },
    });
  });

  it('leaves every other channel alone', () => {
    expect(
      tiktokRule({
        providerIdentifier: 'instagram',
        connectedByUserId: OWNER,
        actor: { userId: STAFF },
        type: 'schedule',
      })
    ).toEqual({ rule: 'none' });
  });

  it('covers the TikTok Business provider too', () => {
    expect(
      tiktokRule({
        providerIdentifier: 'tiktok-business',
        connectedByUserId: OWNER,
        actor: { userId: STAFF },
        type: 'schedule',
      })
    ).toMatchObject({ rule: 'refuse' });
  });
});

describe('a staff draft carries none of the owner choices', () => {
  it('removes privacy, interactions, disclosure, consent and the method, and keeps the caption', () => {
    const stripped = stripOwnerChoices({
      __type: 'tiktok',
      title: 'caption',
      ...complete,
      autoAddMusic: 'yes',
      disclose: true,
      video_made_with_ai: true,
      music: { id: 'm' },
      location: { id: 'l', name: 'n' },
    });
    expect(stripped).toEqual({ __type: 'tiktok', title: 'caption' });
  });
});

describe('what the owner must choose', () => {
  it('accepts a complete set of choices', () => {
    expect(gate2Problems(complete)).toEqual([]);
  });

  it('has no privacy default: an empty or missing privacy level is a problem', () => {
    expect(gate2Problems({ ...complete, privacy_level: undefined })).not.toEqual(
      []
    );
    expect(gate2Problems({ ...complete, privacy_level: '' })).not.toEqual([]);
    expect(
      gate2Problems({ ...complete, privacy_level: 'PUBLIC' })
    ).not.toEqual([]);
    const { privacy_level, ...without } = complete;
    expect(gate2Problems(without).join(' ')).toMatch(/who can view/);
  });

  it('needs express consent on every post, DIRECT_POST and UPLOAD alike', () => {
    expect(
      gate2Problems({ ...complete, gate2_consent: false }).join(' ')
    ).toMatch(/consent/);
    const { gate2_consent, ...noConsent } = complete;
    expect(gate2Problems(noConsent).join(' ')).toMatch(/consent/);
    expect(
      gate2Problems({ content_posting_method: 'UPLOAD' }).join(' ')
    ).toMatch(/consent/);
    expect(
      gate2Problems({ content_posting_method: 'UPLOAD', gate2_consent: true })
    ).toEqual([]);
  });

  it('needs the interactions answered, never assumed', () => {
    for (const key of ['duet', 'stitch', 'comment']) {
      expect(
        gate2Problems({ ...complete, [key]: undefined }).join(' ')
      ).toMatch(new RegExp(key));
    }
  });

  it('needs the commercial content disclosure answered and refuses private branded content', () => {
    expect(
      gate2Problems({ ...complete, brand_content_toggle: undefined }).join(' ')
    ).toMatch(/commercial/);
    expect(
      gate2Problems({
        ...complete,
        brand_content_toggle: true,
        privacy_level: 'SELF_ONLY',
      }).join(' ')
    ).toMatch(/branded content cannot be private/);
  });

  it('needs the sending method chosen', () => {
    expect(
      gate2Problems({ ...complete, content_posting_method: undefined }).join(
        ' '
      )
    ).toMatch(/how this post is sent/);
  });
});

describe("the account's live options", () => {
  const info = {
    privacy_level_options: ['SELF_ONLY', 'FOLLOWER_OF_CREATOR'],
    comment_disabled: true,
    duet_disabled: false,
    stitch_disabled: false,
  };

  it('refuses a privacy level the account is not offered', () => {
    expect(
      creatorInfoProblems({ ...complete, privacy_level: 'PUBLIC_TO_EVERYONE' }, info)
        .join(' ')
    ).toMatch(/not offered/);
  });

  it('refuses switching on an interaction the creator turned off in TikTok', () => {
    expect(
      creatorInfoProblems({ ...complete, comment: true }, info).join(' ')
    ).toMatch(/comments are turned off/);
    expect(creatorInfoProblems({ ...complete, comment: false }, info)).toEqual(
      []
    );
  });

  it('refuses when TikTok returned nothing for the account', () => {
    expect(creatorInfoProblems(complete, undefined)).not.toEqual([]);
  });

  it('does not apply to an UPLOAD, which TikTok sends to the inbox with no settings', () => {
    expect(
      creatorInfoProblems({ content_posting_method: 'UPLOAD' }, undefined)
    ).toEqual([]);
  });
});

describe('the queue, the last check before TikTok', () => {
  const approved = {
    approvedByUserId: OWNER,
    approvedAt: new Date(),
    settings: JSON.stringify(complete),
  };

  it('sends a post the owner approved with every choice made', () => {
    expect(queueMayPublish('tiktok', OWNER, approved)).toEqual({ ok: true });
  });

  it('refuses a post with no approval, however it got into the queue', () => {
    expect(
      queueMayPublish('tiktok', OWNER, { ...approved, approvedByUserId: null })
    ).toMatchObject({ ok: false });
    expect(
      queueMayPublish('tiktok', OWNER, { ...approved, approvedAt: null })
    ).toMatchObject({ ok: false });
    expect(queueMayPublish('tiktok', OWNER, undefined)).toMatchObject({
      ok: false,
    });
  });

  it('refuses a post approved by someone other than the connecting user', () => {
    expect(
      queueMayPublish('tiktok', OWNER, { ...approved, approvedByUserId: STAFF })
    ).toMatchObject({ ok: false });
  });

  it('refuses a channel with no recorded owner', () => {
    expect(queueMayPublish('tiktok', null, approved)).toMatchObject({
      ok: false,
    });
  });

  it('refuses an approved post whose stored choices are incomplete', () => {
    const { privacy_level, ...rest } = complete;
    expect(
      queueMayPublish('tiktok', OWNER, {
        ...approved,
        settings: JSON.stringify(rest),
      })
    ).toMatchObject({ ok: false });
    expect(
      queueMayPublish('tiktok', OWNER, {
        ...approved,
        settings: JSON.stringify({ ...complete, gate2_consent: false }),
      })
    ).toMatchObject({ ok: false });
    expect(
      queueMayPublish('tiktok', OWNER, { ...approved, settings: '{not json' })
    ).toMatchObject({ ok: false });
  });

  it('does not touch any other provider', () => {
    expect(queueMayPublish('instagram', null, undefined)).toEqual({ ok: true });
  });
});

describe('impersonation', () => {
  it('is staff, never the user being impersonated', () => {
    expect(actorFromUser({ id: OWNER })).toEqual({ userId: OWNER });
    expect(actorFromUser({ id: OWNER, impersonating: true })).toEqual({
      userId: undefined,
    });
    expect(actorFromUser(undefined)).toEqual({ userId: undefined });
    expect(
      tiktokRule({
        providerIdentifier: 'tiktok',
        connectedByUserId: OWNER,
        actor: actorFromUser({ id: OWNER, impersonating: true }),
        type: 'schedule',
      })
    ).toMatchObject({ rule: 'refuse' });
  });
});

describe('a saved set never carries the owner choices', () => {
  it('strips them from TikTok settings wherever they sit and leaves other channels alone', () => {
    const set = JSON.stringify({
      posts: [
        { settings: { __type: 'tiktok', title: 't', ...complete } },
        { settings: { __type: 'instagram', post_type: 'post' } },
      ],
    });
    const out = JSON.parse(stripTikTokChoicesFromSet(set));
    expect(out.posts[0].settings).toEqual({ __type: 'tiktok', title: 't' });
    expect(out.posts[1].settings).toEqual({
      __type: 'instagram',
      post_type: 'post',
    });
    expect(stripTikTokChoicesFromSet('not json')).toBe('not json');
  });
});

describe('a repeating post', () => {
  it('is refused by the queue, so one approval cannot send again and again', () => {
    expect(
      queueMayPublish('tiktok', OWNER, {
        approvedByUserId: OWNER,
        approvedAt: new Date(),
        settings: JSON.stringify(complete),
        intervalInDays: 7,
      })
    ).toMatchObject({ ok: false });
  });
});
