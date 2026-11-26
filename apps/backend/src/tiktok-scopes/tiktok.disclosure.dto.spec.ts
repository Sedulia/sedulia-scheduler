import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { TikTokDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/tiktok.dto';

const base = {
  title: 't',
  privacy_level: 'PUBLIC_TO_EVERYONE',
  duet: false,
  stitch: false,
  comment: false,
  autoAddMusic: 'no',
  brand_content_toggle: false,
  brand_organic_toggle: false,
  gate2_consent: true,
  content_posting_method: 'DIRECT_POST',
};
const messages = async (over: Record<string, unknown>) =>
  (await validate(plainToInstance(TikTokDto, { ...base, ...over }))).flatMap((e) =>
    Object.values(e.constraints ?? {})
  );

describe('the server enforces the commercial content rules', () => {
  it('accepts a post with disclosure off', async () => {
    expect(await messages({})).toEqual([]);
    expect(await messages({ disclose: false })).toEqual([]);
  });
  it('refuses disclosure on with nothing ticked', async () => {
    expect(await messages({ disclose: true })).toContain(
      'You need to indicate if your content promotes yourself, a third party, or both'
    );
  });
  it('accepts disclosure on with Your brand or Branded content ticked', async () => {
    expect(await messages({ disclose: true, brand_organic_toggle: true })).toEqual([]);
    expect(await messages({ disclose: true, brand_content_toggle: true })).toEqual([]);
  });
  it('refuses Branded content with Only me, and allows Only me otherwise', async () => {
    expect(
      await messages({ disclose: true, brand_content_toggle: true, privacy_level: 'SELF_ONLY' })
    ).toContain('Branded content visibility cannot be set to private.');
    expect(
      await messages({ disclose: true, brand_organic_toggle: true, privacy_level: 'SELF_ONLY' })
    ).toEqual([]);
  });
  it('does not judge disclosure for an upload to the inbox', async () => {
    expect(await messages({ disclose: true, content_posting_method: 'UPLOAD' })).toEqual([]);
  });
});
