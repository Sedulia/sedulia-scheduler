// the Direct Post composer lines TikTok requires, copied word for word from
// https://developers.tiktok.com/docs/en/content-sharing-guidelines (read live 2026-11-25, page last
// updated August 4, 2026). Pure functions with no imports, so a test can pin every string.

export const PROMOTIONAL_PROMPT =
  "Your photo/video will be labeled as 'Promotional content'";
export const PAID_PARTNERSHIP_PROMPT =
  "Your photo/video will be labeled as 'Paid partnership'";
export const NOTHING_TICKED_HOVER =
  'You need to indicate if your content promotes yourself, a third party, or both';
export const BRANDED_PRIVATE_HOVER =
  'Branded content visibility cannot be set to private.';
// the first of TikTok's two allowed answers when "Only me" is already chosen: disable Branded content
// and tell the user why
export const BRANDED_DISABLED_NOTICE =
  "Visibility for branded content can't be private";
export const MUSIC_USAGE_URL =
  'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
export const BRANDED_POLICY_URL =
  'https://www.tiktok.com/legal/page/global/bc-policy/en';
export const PROCESSING_NOTICE =
  'After you finish publishing, it may take a few minutes for your content to process and be visible on your TikTok profile.';

type Choice = {
  disclose?: boolean;
  yourBrand?: boolean;
  branded?: boolean;
};

// The prompt under the toggle: Your brand gives Promotional content, Branded content (alone or with
// Your brand) gives Paid partnership. Nothing before a box is ticked.
export const disclosurePrompt = (c: Choice): string | null => {
  if (!c.disclose) return null;
  if (c.branded) return PAID_PARTNERSHIP_PROMPT;
  if (c.yourBrand) return PROMOTIONAL_PROMPT;
  return null;
};

// The consent line in TikTok's order. Toggle off or only Your brand: Music Usage Confirmation alone.
// Branded content (alone or with Your brand): Branded Content Policy and Music Usage Confirmation.
export type ConsentPart = { text: string; href?: string };
export const consentParts = (c: Choice): ConsentPart[] => {
  const branded = !!c.disclose && !!c.branded;
  const head: ConsentPart = { text: "By posting, you agree to TikTok's " };
  const music: ConsentPart = {
    text: 'Music Usage Confirmation',
    href: MUSIC_USAGE_URL,
  };
  if (!branded) {
    return [head, music, { text: '.' }];
  }
  return [
    head,
    { text: 'Branded Content Policy', href: BRANDED_POLICY_URL },
    { text: ' and ' },
    music,
    { text: '.' },
  ];
};

export const consentText = (c: Choice) =>
  consentParts(c)
    .map((p) => p.text)
    .join('');

export const videoTooLongText = (seconds: number, max: number) =>
  `This video is ${Math.ceil(seconds)} seconds long. TikTok allows up to ${max} seconds for this account.`;

export const isVideoTooLong = (
  seconds: number | null | undefined,
  max: number | null | undefined
) =>
  typeof seconds === 'number' &&
  typeof max === 'number' &&
  max > 0 &&
  seconds > max;

// Why Publish must stay disabled right now, or null. Disclosure is only judged for a direct post.
export const publishBlockReason = (c: {
  directPost: boolean;
  disclose?: boolean;
  yourBrand?: boolean;
  branded?: boolean;
  privacy?: string;
  durationSec?: number | null;
  maxDurationSec?: number | null;
}): string | null => {
  if (!c.directPost) return null;
  if (c.disclose && !c.yourBrand && !c.branded) return NOTHING_TICKED_HOVER;
  if (c.disclose && c.branded && c.privacy === 'SELF_ONLY') {
    return BRANDED_PRIVATE_HOVER;
  }
  if (isVideoTooLong(c.durationSec, c.maxDurationSec)) {
    return videoTooLongText(c.durationSec as number, c.maxDurationSec as number);
  }
  return null;
};
