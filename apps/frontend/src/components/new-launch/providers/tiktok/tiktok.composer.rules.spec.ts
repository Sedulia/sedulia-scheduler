import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BRANDED_PRIVATE_HOVER,
  NOTHING_TICKED_HOVER,
  PAID_PARTNERSHIP_PROMPT,
  PROCESSING_NOTICE,
  PROMOTIONAL_PROMPT,
  consentText,
  disclosurePrompt,
  isVideoTooLong,
  publishBlockReason,
  videoTooLongText,
} from './tiktok.composer.rules';
import {
  TiktokConsentLine,
  TiktokDisclosurePrompt,
} from './tiktok.disclosure';

// every string below is TikTok's, from the Content Sharing Guidelines read live 2026-11-25
const MUSIC = "By posting, you agree to TikTok's Music Usage Confirmation.";
const BRANDED =
  "By posting, you agree to TikTok's Branded Content Policy and Music Usage Confirmation.";

describe('the composer states render TikTok exact strings', () => {
  const direct = { directPost: true };

  it('toggle off: no prompt, music consent line, publish allowed', () => {
    expect(disclosurePrompt({ disclose: false })).toBeNull();
    expect(consentText({ disclose: false })).toBe(MUSIC);
    expect(publishBlockReason({ ...direct, disclose: false })).toBeNull();
  });

  it('toggle on, nothing ticked: publish blocked with the hover text, no prompt', () => {
    expect(disclosurePrompt({ disclose: true })).toBeNull();
    expect(publishBlockReason({ ...direct, disclose: true })).toBe(NOTHING_TICKED_HOVER);
    expect(NOTHING_TICKED_HOVER).toBe(
      'You need to indicate if your content promotes yourself, a third party, or both'
    );
  });

  it("Your brand: 'Promotional content', music consent line, publish allowed", () => {
    const c = { disclose: true, yourBrand: true };
    expect(disclosurePrompt(c)).toBe("Your photo/video will be labeled as 'Promotional content'");
    expect(PROMOTIONAL_PROMPT).toBe(disclosurePrompt(c));
    expect(consentText(c)).toBe(MUSIC);
    expect(publishBlockReason({ ...direct, ...c })).toBeNull();
  });

  it("Branded content: 'Paid partnership', branded consent line, publish allowed with a public choice", () => {
    const c = { disclose: true, branded: true };
    expect(disclosurePrompt(c)).toBe("Your photo/video will be labeled as 'Paid partnership'");
    expect(consentText(c)).toBe(BRANDED);
    expect(publishBlockReason({ ...direct, ...c, privacy: 'PUBLIC_TO_EVERYONE' })).toBeNull();
  });

  it("both: 'Paid partnership' and the branded consent line", () => {
    const c = { disclose: true, yourBrand: true, branded: true };
    expect(disclosurePrompt(c)).toBe(PAID_PARTNERSHIP_PROMPT);
    expect(consentText(c)).toBe(BRANDED);
  });

  it('Only me with branded content: publish blocked with the private hover text', () => {
    const c = { ...direct, disclose: true, branded: true, privacy: 'SELF_ONLY' };
    expect(publishBlockReason(c)).toBe(BRANDED_PRIVATE_HOVER);
    expect(BRANDED_PRIVATE_HOVER).toBe('Branded content visibility cannot be set to private.');
    // Only me stays allowed for a post that is not branded
    expect(publishBlockReason({ ...c, branded: false, yourBrand: true })).toBeNull();
  });

  it('an upload to the inbox is never blocked by disclosure', () => {
    expect(publishBlockReason({ directPost: false, disclose: true })).toBeNull();
  });

  it('links the two policies to TikTok and puts them in TikTok order', () => {
    const html = renderToStaticMarkup(
      createElement(TiktokConsentLine, { disclose: true, branded: true })
    );
    const policy = html.indexOf('Branded Content Policy');
    const music = html.indexOf('Music Usage Confirmation');
    expect(policy).toBeGreaterThan(-1);
    expect(policy).toBeLessThan(music);
    expect(html).toContain('href="https://www.tiktok.com/legal/page/global/bc-policy/en"');
    expect(html).toContain('href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"');
    const off = renderToStaticMarkup(createElement(TiktokConsentLine, { disclose: false }));
    expect(off).not.toContain('Branded Content Policy');
  });

  it('always shows the processing notice with the consent line', () => {
    const html = renderToStaticMarkup(createElement(TiktokConsentLine, {}));
    expect(html).toContain('may take a few minutes');
    expect(html).toContain(PROCESSING_NOTICE);
  });

  it('renders the prompt only once a box is ticked', () => {
    expect(renderToStaticMarkup(createElement(TiktokDisclosurePrompt, { disclose: true }))).toBe('');
    expect(
      renderToStaticMarkup(createElement(TiktokDisclosurePrompt, { disclose: true, yourBrand: true }))
    ).toContain("labeled as &#x27;Promotional content&#x27;");
  });
});

describe('the length check from creator_info', () => {
  it('refuses a video over max_video_post_duration_sec', () => {
    expect(isVideoTooLong(61, 60)).toBe(true);
    expect(isVideoTooLong(60, 60)).toBe(false);
    expect(isVideoTooLong(null, 60)).toBe(false);
    expect(isVideoTooLong(30, undefined)).toBe(false);
    const reason = publishBlockReason({ directPost: true, durationSec: 90.2, maxDurationSec: 60 });
    expect(reason).toBe(videoTooLongText(90.2, 60));
    expect(reason).toContain('91 seconds');
  });
  it('does not block an upload to the inbox on length', () => {
    expect(publishBlockReason({ directPost: false, durationSec: 900, maxDurationSec: 60 })).toBeNull();
  });
});
