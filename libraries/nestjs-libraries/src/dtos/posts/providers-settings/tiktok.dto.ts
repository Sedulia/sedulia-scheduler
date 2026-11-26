import {
  IsBoolean, Equals, ValidateIf, IsIn, IsString, MaxLength, IsOptional, IsDefined, IsNumber, Min, Max, ValidateNested,
  Validate, ValidatorConstraint, ValidatorConstraintInterface, ValidationArguments
} from 'class-validator';
import { Type } from 'class-transformer';
import { JSONSchema } from 'class-validator-jsonschema';

// TikTok's Content Sharing Guidelines (https://developers.tiktok.com/docs/en/content-sharing-guidelines):
// with commercial content disclosure on, one of "Your brand" and "Branded content" is required; and
// branded content can never be private. The composer enforces both, the server enforces them too.
@ValidatorConstraint({ name: 'tiktokDisclosureChosen', async: false })
export class TikTokDisclosureChosen implements ValidatorConstraintInterface {
  validate(_: unknown, args: ValidationArguments) {
    const p = args.object as any;
    if (p.disclose !== true || p.content_posting_method === 'UPLOAD') return true;
    return p.brand_organic_toggle === true || p.brand_content_toggle === true;
  }
  defaultMessage() {
    return 'You need to indicate if your content promotes yourself, a third party, or both';
  }
}

@ValidatorConstraint({ name: 'tiktokBrandedNotPrivate', async: false })
export class TikTokBrandedNotPrivate implements ValidatorConstraintInterface {
  validate(_: unknown, args: ValidationArguments) {
    const p = args.object as any;
    if (p.content_posting_method !== 'DIRECT_POST') return true;
    return !(p.brand_content_toggle === true && p.privacy_level === 'SELF_ONLY');
  }
  defaultMessage() {
    return 'Branded content visibility cannot be set to private.';
  }
}

export class TikTokMusic {
  @IsDefined()
  @IsString()
  @JSONSchema({
    description:
      'The commercial music library track id, taken from the "id" returned by the musicSearch function.',
  })
  id: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  artist?: string;

  @IsOptional()
  @IsString()
  image?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  audio_volume?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  video_volume?: number;
}

export class TikTokLocation {
  @IsDefined()
  @IsString()
  @JSONSchema({
    description:
      'The location tag id, taken from the "id" returned by the locationSearch function.',
  })
  id: string;

  @IsDefined()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  address?: string;
}

// TikTok only honors most of these settings on a DIRECT_POST. With
// content_posting_method=UPLOAD the media lands in the user's TikTok inbox as a
// draft, and TikTok's inbox/upload endpoints accept nothing but the title /
// description - every other field below is silently discarded.
// video_made_with_ai / duet / stitch are additionally video-only: TikTok's photo
// post_info has no is_aigc, disable_duet or disable_stitch field.
// music / location are TikTok Business only: the legacy TikTok provider ignores
// them (its Content Posting API has no music_sound_info / location fields).
// Fields stay required here (existing clients depend on it); the constraints are
// documented, not enforced.
export class TikTokDto {
  @ValidateIf((p) => p.title)
  @MaxLength(90)
  @JSONSchema({
    description:
      'Used as the title of the post. The only setting TikTok keeps when content_posting_method=UPLOAD.',
  })
  title: string;

  // Required for a DIRECT_POST, and deliberately NOT defaulted anywhere: TikTok's UX guideline
  // 2(b) says "Users must manually select the privacy status from a dropdown and there should be
  // no default value", so an empty value here must fail rather than silently become PUBLIC.
  // Skipped for UPLOAD, where TikTok ignores it entirely and the composer hides the field - without
  // this ValidateIf, removing the default would break every UPLOAD post.
  @ValidateIf((p) => p.content_posting_method === 'DIRECT_POST')
  @IsIn([
    'PUBLIC_TO_EVERYONE',
    'MUTUAL_FOLLOW_FRIENDS',
    'FOLLOWER_OF_CREATOR',
    'SELF_ONLY',
  ])
  @IsString()
  @JSONSchema({
    description:
      'Required for DIRECT_POST, and has no default: the user must choose it. Ignored by TikTok on UPLOAD.',
  })
  privacy_level:
    | 'PUBLIC_TO_EVERYONE'
    | 'MUTUAL_FOLLOW_FRIENDS'
    | 'FOLLOWER_OF_CREATOR'
    | 'SELF_ONLY';

  @IsBoolean()
  @JSONSchema({
    description:
      'Video posts only, and only when content_posting_method=DIRECT_POST. TikTok has no duet setting for photo posts.',
  })
  duet: boolean;

  @IsBoolean()
  @JSONSchema({
    description:
      'Video posts only, and only when content_posting_method=DIRECT_POST. TikTok has no stitch setting for photo posts.',
  })
  stitch: boolean;

  @IsBoolean()
  @JSONSchema({
    description:
      'Applied only when content_posting_method=DIRECT_POST. Ignored by TikTok on UPLOAD.',
  })
  comment: boolean;

  @IsIn(['yes', 'no'])
  @JSONSchema({
    description:
      'Photo posts only, and only when content_posting_method=DIRECT_POST. Ignored by TikTok on UPLOAD. ' +
      'On TikTok Business, "yes" attaches a random commercial music library track and overrides the music setting; ' +
      'on legacy TikTok, "yes" lets TikTok auto-add its recommended music.',
  })
  autoAddMusic: 'yes' | 'no';

  @IsBoolean()
  @Validate(TikTokBrandedNotPrivate)
  @JSONSchema({
    description:
      'Applied only when content_posting_method=DIRECT_POST. Ignored by TikTok on UPLOAD. Branded content cannot be combined with privacy_level SELF_ONLY.',
  })
  brand_content_toggle: boolean;

  // Content Disclosure Setting, off by default. When true, at least one of brand_organic_toggle
  // (Your brand, labeled 'Promotional content') and brand_content_toggle (Branded content, labeled
  // 'Paid partnership') must be true.
  @IsBoolean()
  @IsOptional()
  @Validate(TikTokDisclosureChosen)
  @JSONSchema({
    description:
      "Content disclosure setting, off by default. When true, brand_organic_toggle or brand_content_toggle must be true.",
  })
  disclose?: boolean;

  @IsBoolean()
  @IsOptional()
  @JSONSchema({
    description:
      'Labels the post as AI generated. Video posts only, and only when content_posting_method=DIRECT_POST. TikTok has no AI-generated label for photo posts, and discards it on UPLOAD.',
  })
  video_made_with_ai: boolean;

  @IsBoolean()
  @JSONSchema({
    description:
      'Applied only when content_posting_method=DIRECT_POST. Ignored by TikTok on UPLOAD.',
  })
  brand_organic_toggle: boolean;

  @Type(() => TikTokMusic)
  @ValidateNested()
  @IsOptional()
  @JSONSchema({
    description:
      'TikTok Business only, and only when content_posting_method=DIRECT_POST. Attaches a commercial music library track to the post (use the musicSearch function to find one). audio_volume / video_volume apply to video posts only. For photos, ignored when autoAddMusic is "yes" (a random track is attached instead).',
  })
  music?: TikTokMusic;

  @Type(() => TikTokLocation)
  @ValidateNested()
  @IsOptional()
  @JSONSchema({
    description:
      'TikTok Business only, and only when content_posting_method=DIRECT_POST. Tags the post with a location (use the locationSearch function to find one).',
  })
  location?: TikTokLocation;

  // Express consent from the account owner, on every post sent to TikTok (DIRECT_POST and UPLOAD alike).
  // Never defaulted. Only the person who connected the channel can send a post, and the server stamps
  // who gave this consent; an agent, an API key or a teammate cannot supply it for them.
  @Equals(true, {
    message:
      'The account owner must confirm they reviewed the post and consent to send it to TikTok',
  })
  @JSONSchema({
    description:
      'Express consent of the TikTok account owner, true only when that person ticked it themselves in the composer. Required to send; has no default.',
  })
  gate2_consent: boolean;

  @IsIn(['DIRECT_POST', 'UPLOAD'])
  @IsString()
  @JSONSchema({
    description:
      'Required. Use "DIRECT_POST" to actually publish the post to TikTok. ' +
      '"UPLOAD" does NOT publish: it only sends the media to the user\'s TikTok app inbox, ' +
      'where they must manually finish and publish it within 24 hours or it is discarded, ' +
      'and it makes TikTok ignore every other setting here. ' +
      'Only use "UPLOAD" when the user explicitly asks to review or edit the post inside the TikTok app before publishing.',
  })
  content_posting_method: 'DIRECT_POST' | 'UPLOAD';
}
