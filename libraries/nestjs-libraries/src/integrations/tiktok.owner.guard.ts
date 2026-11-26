// only the person who connected a TikTok account can send a post to it.
//
// TikTok's support answer: the account owner must have "full
// awareness and control of what is posted", which "includes a content preview, manual selection of
// privacy and interaction settings, applicable commercial content disclosures, and express consent
// before content is sent to TikTok", and TikTok "cannot provide advance approval for staff to
// complete these steps on a customer's behalf". So the rule is: we draft, the client publishes.
//
// Everything here is pure, so the rule is tested without a database. The rule is enforced in three
// places that all use this file: the post routes (PostsService), the publish step of the queue
// (the orchestrator's postSocialBody), and the connect flow that records who the owner is.

export type PostActor = {
  // The signed in person making the request. Absent for an API key, an agent tool, autopost and
  // every other caller with no person behind it: those are never the owner.
  userId?: string | null;
};

export type TikTokOwnerStamp = {
  approvedByUserId: string | null;
  approvedAt: Date | null;
  waitingForUserId: string | null;
};

// The actor for a signed in request. A super admin who is impersonating a user is acting as staff, never
// as that user: the owner identity cannot be borrowed by impersonating them.
export const actorFromUser = (
  user?: { id?: string; impersonating?: boolean } | null
): PostActor => ({
  userId: user?.impersonating ? undefined : user?.id,
});

export const isTikTokProvider = (providerIdentifier?: string | null) =>
  !!providerIdentifier &&
  providerIdentifier.split('-')[0].toLowerCase() === 'tiktok';

// The owner is the user who connected the account. When nobody is recorded (a channel connected
// before this rule existed) there is no owner, so nobody can send until the owner reconnects.
export const isTikTokOwner = (
  actorUserId?: string | null,
  connectedByUserId?: string | null
) => !!actorUserId && !!connectedByUserId && actorUserId === connectedByUserId;

// The choices TikTok requires the account owner to make. A staff draft carries none of them, so the
// owner opens the draft in the composer and makes every one of them, with no value filled in for
// them. The caption (title) and the media stay.
export const TIKTOK_OWNER_CHOICES = [
  'privacy_level',
  'duet',
  'stitch',
  'comment',
  'autoAddMusic',
  'brand_content_toggle',
  'brand_organic_toggle',
  'video_made_with_ai',
  'disclose',
  'music',
  'location',
  'content_posting_method',
  'gate2_consent',
] as const;

export const stripOwnerChoices = <T extends Record<string, any>>(
  settings: T | undefined | null
): T => {
  const copy: Record<string, any> = { ...(settings || {}) };
  for (const key of TIKTOK_OWNER_CHOICES) {
    delete copy[key];
  }
  return copy as T;
};

// A saved set (a reusable post template) is a JSON string that holds settings objects. Anything a set
// holds for a TikTok channel loses the owner's choices on save, so a set can never carry a privacy level
// or a consent into somebody's post. Content that is not JSON is returned unchanged.
export const stripTikTokChoicesFromSet = (content: string): string => {
  let parsed: any;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    return content;
  }
  const walk = (node: any): any => {
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node && typeof node === 'object') {
      const mapped: Record<string, any> = {};
      for (const [key, value] of Object.entries(node)) {
        mapped[key] = walk(value);
      }
      return isTikTokProvider(mapped.__type) ? stripOwnerChoices(mapped) : mapped;
    }
    return node;
  };
  return JSON.stringify(walk(parsed));
};

const PRIVACY_LEVELS = [
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
];

// What the owner must have chosen before anything is sent to TikTok. No value is defaulted here
// or anywhere: a missing one is a refusal. Returns the list of problems, empty when complete.
export const gate2Problems = (settings: Record<string, any> | undefined) => {
  const problems: string[] = [];
  const s = settings || {};
  const method = s.content_posting_method;

  if (method !== 'DIRECT_POST' && method !== 'UPLOAD') {
    problems.push('choose how this post is sent to TikTok');
  }

  if (method === 'DIRECT_POST') {
    if (!PRIVACY_LEVELS.includes(s.privacy_level)) {
      problems.push('choose who can view this video');
    }
    for (const key of ['duet', 'stitch', 'comment']) {
      if (typeof s[key] !== 'boolean') {
        problems.push(`answer the ${key} setting`);
      }
    }
    for (const key of ['brand_content_toggle', 'brand_organic_toggle']) {
      if (typeof s[key] !== 'boolean') {
        problems.push('answer the commercial content disclosure');
        break;
      }
    }
    if (s.brand_content_toggle === true && s.privacy_level === 'SELF_ONLY') {
      // TikTok rejects branded content set to private.
      problems.push('branded content cannot be private');
    }
  }

  if (s.gate2_consent !== true) {
    problems.push('confirm that you reviewed the post and consent to send it');
  }

  return problems;
};

// The live creator_info answer is the only source of what an account may choose. The composer
// renders from it; the server checks the same, so a hand made request cannot pick a privacy level
// the account is not offered or switch on an interaction the creator turned off in TikTok.
export const creatorInfoProblems = (
  settings: Record<string, any> | undefined,
  creatorInfo:
    | {
        privacy_level_options?: string[];
        comment_disabled?: boolean;
        duet_disabled?: boolean;
        stitch_disabled?: boolean;
      }
    | undefined
) => {
  const problems: string[] = [];
  const s = settings || {};
  if (s.content_posting_method !== 'DIRECT_POST') {
    return problems;
  }
  if (!creatorInfo) {
    return ['TikTok did not return the options for this account'];
  }
  if (!(creatorInfo.privacy_level_options || []).includes(s.privacy_level)) {
    problems.push('that privacy level is not offered for this account');
  }
  if (creatorInfo.comment_disabled && s.comment === true) {
    problems.push('comments are turned off for this account in TikTok');
  }
  if (creatorInfo.duet_disabled && s.duet === true) {
    problems.push('duet is turned off for this account in TikTok');
  }
  if (creatorInfo.stitch_disabled && s.stitch === true) {
    problems.push('stitch is turned off for this account in TikTok');
  }
  return problems;
};

export type TikTokRuleInput = {
  providerIdentifier?: string | null;
  connectedByUserId?: string | null;
  actor: PostActor;
  // the route's type: draft, schedule, now or update
  type: 'draft' | 'schedule' | 'now' | 'update';
  // for 'update', the stored state of the post being changed
  existingState?: string | null;
  // whether this post was already marked waiting for the owner (so the notice goes once)
  alreadyWaiting?: boolean;
};

// One flat shape, not a union: the repo compiles without strictNullChecks, where a union on a boolean
// or a string literal does not narrow.
export type TikTokRuleResult = {
  rule: 'none' | 'refuse' | 'owner-send' | 'owner-draft' | 'staff-draft';
  reason?: string;
  stamp?: TikTokOwnerStamp;
  notifyOwner?: boolean;
};

export const NOT_THE_OWNER =
  'Only the person who connected this TikTok account can send posts to it. ' +
  'You can save a draft, and it will wait for them to review it and send it.';

// The one decision. Fail closed: anything that is not clearly the owner is staff.
export const tiktokRule = (input: TikTokRuleInput): TikTokRuleResult => {
  if (!isTikTokProvider(input.providerIdentifier)) {
    return { rule: 'none' };
  }
  const owner = isTikTokOwner(input.actor?.userId, input.connectedByUserId);
  const draftLike =
    input.type === 'draft' ||
    (input.type === 'update' && input.existingState === 'DRAFT');

  if (owner) {
    if (draftLike) {
      return {
        rule: 'owner-draft',
        stamp: {
          approvedByUserId: null,
          approvedAt: null,
          waitingForUserId: null,
        },
      };
    }
    return {
      rule: 'owner-send',
      stamp: {
        approvedByUserId: input.actor.userId as string,
        approvedAt: new Date(),
        waitingForUserId: null,
      },
    };
  }

  if (draftLike) {
    return {
      rule: 'staff-draft',
      stamp: {
        approvedByUserId: null,
        approvedAt: null,
        waitingForUserId: input.connectedByUserId || null,
      },
      notifyOwner: !!input.connectedByUserId && !input.alreadyWaiting,
    };
  }

  return { rule: 'refuse', reason: NOT_THE_OWNER };
};

// The last check, in the queue, right before the post would go to TikTok. It does not trust how
// the post got there: the owner's stamp must be on the post and must be the connecting user's.
export const queueMayPublish = (
  providerIdentifier: string | null | undefined,
  connectedByUserId: string | null | undefined,
  root:
    | {
        approvedByUserId?: string | null;
        approvedAt?: Date | string | null;
        settings?: string | null;
        intervalInDays?: number | null;
      }
    | undefined
): { ok: boolean; reason?: string } => {
  if (!isTikTokProvider(providerIdentifier)) {
    return { ok: true };
  }
  if (!connectedByUserId) {
    return {
      ok: false,
      reason:
        'No owner is recorded for this TikTok account. The person who owns the account must reconnect it.',
    };
  }
  if (
    !root ||
    root.approvedByUserId !== connectedByUserId ||
    !root.approvedAt
  ) {
    return {
      ok: false,
      reason:
        'The TikTok account owner has not approved this post. They must open it in the composer, make the choices and send it.',
    };
  }
  // One approval covers one post. A repeating post would send again and again on a single approval.
  if (root.intervalInDays) {
    return {
      ok: false,
      reason:
        'Repeating posts are not available for TikTok: each post needs the owner to make the choices and give consent.',
    };
  }
  let settings: Record<string, any> = {};
  try {
    settings = JSON.parse(root.settings || '{}');
  } catch (err) {
    return { ok: false, reason: 'The post settings could not be read.' };
  }
  const problems = gate2Problems(settings);
  if (problems.length) {
    return {
      ok: false,
      reason: `The owner's choices are incomplete: ${problems.join(', ')}.`,
    };
  }
  return { ok: true };
};
