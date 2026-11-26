'use client';

import {
  FC,
  useEffect,
  useMemo,
  useState,
} from 'react';
import useSWR from 'swr';
import {
  PostComment,
  withProvider,
} from '@gitroom/frontend/components/new-launch/providers/high.order.provider';
import { TikTokDto } from '@gitroom/nestjs-libraries/dtos/posts/providers-settings/tiktok.dto';
import { useSettings } from '@gitroom/frontend/components/launches/helpers/use.values';
import { Select } from '@gitroom/react/form/select';
import { Checkbox } from '@gitroom/react/form/checkbox';
import clsx from 'clsx';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useIntegration } from '@gitroom/frontend/components/launches/helpers/use.integration';
import { Input } from '@gitroom/react/form/input';
import { TiktokPreview } from '@gitroom/frontend/components/new-launch/providers/tiktok/tiktok.preview';
import { TikTokMusicSelector } from '@gitroom/frontend/components/new-launch/providers/tiktok/tiktok.music';
import { TikTokLocationSelector } from '@gitroom/frontend/components/new-launch/providers/tiktok/tiktok.location';
import {
  BRANDED_DISABLED_NOTICE,
  BRANDED_PRIVATE_HOVER,
  NOTHING_TICKED_HOVER,
  isVideoTooLong,
  publishBlockReason,
  videoTooLongText,
} from '@gitroom/frontend/components/new-launch/providers/tiktok/tiktok.composer.rules';
import {
  TiktokConsentLine,
  TiktokDisclosurePrompt,
} from '@gitroom/frontend/components/new-launch/providers/tiktok/tiktok.disclosure';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { useCustomProviderFunction } from '@gitroom/frontend/components/launches/helpers/use.custom.provider.function';

// Shape returned by TikTok's creator_info/query endpoint.
interface TikTokCreatorInfo {
  creator_nickname?: string;
  creator_username?: string;
  privacy_level_options?: string[];
  comment_disabled?: boolean;
  duet_disabled?: boolean;
  stitch_disabled?: boolean;
  max_video_post_duration_sec?: number;
}

// TikTok requires the posting page to render from the creator's LIVE options rather than a
// hardcoded list: "your app must invoke the API and use the latest creator information returned to
// display the account's available privacy level options and video/photo interaction settings."
// (Query Creator Info). Not cached across mounts - "latest" is the whole point.
const useTikTokCreatorInfo = () => {
  const customFunc = useCustomProviderFunction();
  const { integration } = useIntegration();

  // The Business API provider (tiktok-business) has no creator_info endpoint, so it is skipped.
  return useSWR<TikTokCreatorInfo>(
    integration?.id && integration.identifier !== 'tiktok-business'
      ? `tiktok-creator-info-${integration.id}`
      : null,
    async () => {
      const info = await customFunc.get('creatorInfo');
      // an error body, or an answer with no options, is a failure to show, never an empty list
      if (!Array.isArray(info?.privacy_level_options)) {
        throw new Error('TikTok did not return the options for this account');
      }
      return info;
    },
    { revalidateOnFocus: false, revalidateIfStale: true }
  );
};

// The length of the video about to be posted, read from the file's own metadata in the browser.
const useVideoDuration = (path?: string) => {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    setSeconds(null);
    if (!path || typeof document === 'undefined') return;
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () =>
      setSeconds(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => setSeconds(null);
    video.src = path;
    return () => {
      video.removeAttribute('src');
      video.load();
    };
  }, [path]);
  return seconds;
};

const TikTokSettings: FC<{
  values?: any;
}> = (props) => {
  const { watch, register, setValue } = useSettings();
  const { value, integration } = useIntegration();
  const t = useT();
  const { data: creatorInfo, error: creatorInfoFailed } = useTikTokCreatorInfo();

  // Music and location come from the Business API (v1.3) - the legacy Content
  // Posting API used by the "tiktok" identifier has no such fields.
  const isBusiness = integration?.identifier === 'tiktok-business';
  // creator_info only exists for the Content Posting API; Business has no live options to wait for.
  const creatorReady = isBusiness || !!creatorInfo;

  const isTitle = useMemo(() => {
    return value?.[0]?.image?.some((p) => (p?.path?.indexOf?.('mp4') ?? -1) === -1);
  }, [value]);

  const hasMedia = (value?.[0]?.image?.length ?? 0) > 0;
  const isVideo = hasMedia && !isTitle;

  // An interaction the creator turned off in TikTok cannot stay switched on from an earlier value.
  useEffect(() => {
    if (!creatorInfo) return;
    if (creatorInfo.comment_disabled) setValue('comment', false);
    if (creatorInfo.duet_disabled) setValue('duet', false);
    if (creatorInfo.stitch_disabled) setValue('stitch', false);
  }, [creatorInfo, setValue]);

  const disclose = watch('disclose');
  const autoAddMusic = watch('autoAddMusic');
  const brand_organic_toggle = watch('brand_organic_toggle');
  const brand_content_toggle = watch('brand_content_toggle');
  const content_posting_method = watch('content_posting_method');
  const isUploadMode = content_posting_method === 'UPLOAD';
  const privacy_level = watch('privacy_level');

  // Commercial content is off by default, and turning it off clears the two boxes so a hidden tick can
  // never label a post.
  useEffect(() => {
    if (!disclose) {
      setValue('brand_organic_toggle', false);
      setValue('brand_content_toggle', false);
    }
  }, [disclose, setValue]);

  const videoPath = useMemo(
    () => value?.[0]?.image?.find((p) => (p?.path?.indexOf?.('mp4') ?? -1) !== -1)?.path,
    [value]
  );
  const videoSeconds = useVideoDuration(isVideo ? videoPath : undefined);
  const maxSeconds = creatorInfo?.max_video_post_duration_sec;
  const tooLong = isVideoTooLong(videoSeconds, maxSeconds);

  // Publish stays disabled, with TikTok's hover text, until the commercial content choice is complete.
  const setPublishBlock = useLaunchStore((state) => state.setPublishBlock);
  const blockReason = publishBlockReason({
    directPost: !isUploadMode,
    disclose: !!disclose,
    yourBrand: !!brand_organic_toggle,
    branded: !!brand_content_toggle,
    privacy: privacy_level,
    durationSec: videoSeconds,
    maxDurationSec: maxSeconds,
  });
  const integrationId = integration?.id;
  useEffect(() => {
    if (!integrationId) return;
    setPublishBlock(integrationId, blockReason);
    return () => setPublishBlock(integrationId, null);
  }, [integrationId, blockReason, setPublishBlock]);

  // TikTok ignores every setting except the title / content when the posting
  // method is UPLOAD, so we hide them rather than pretend they apply. The fields
  // stay mounted and registered: their values must survive the switch, and
  // TikTokDto still requires most of them at save time.
  const directPostOnly = clsx(isUploadMode && 'invisible h-0 overflow-hidden');

  const tiktokRestrictionNotice = useMemo(() => {
    if (!hasMedia || !isVideo) return null;
    if (!isUploadMode) {
      return t(
        'tiktok_restriction_direct_video',
        'TikTok restriction: For direct post with video, your post content is used as the title. A separate title field is not available.'
      );
    }
    return t(
      'tiktok_restriction_upload_video_notitle',
      'TikTok restriction: For upload-only video, TikTok does not accept a title or message. You can add one inside the TikTok app before publishing.'
    );
  }, [hasMedia, isUploadMode, isVideo, t]);

  const privacyLevelLabels: Record<string, string> = {
    PUBLIC_TO_EVERYONE: t('public_to_everyone', 'Public to everyone'),
    MUTUAL_FOLLOW_FRIENDS: t('mutual_follow_friends', 'Mutual follow friends'),
    FOLLOWER_OF_CREATOR: t('follower_of_creator', 'Follower of creator'),
    SELF_ONLY: t('self_only', 'Self only'),
  };

  // Only the levels THIS creator is allowed to use. A private account, for example, is not offered
  // PUBLIC_TO_EVERYONE - offering it anyway produces a privacy_level_option_mismatch at publish.
  const privacyLevel = (
    isBusiness
      ? Object.keys(privacyLevelLabels)
      : creatorInfo?.privacy_level_options ?? []
  ).map((option) => ({
    value: option,
    label: privacyLevelLabels[option] ?? option,
  }));
  const contentPostingMethod = [
    {
      value: 'DIRECT_POST',
      label: t(
        'post_content_directly_to_tiktok',
        'Post content directly to TikTok'
      ),
    },
    {
      value: 'UPLOAD',
      label: t(
        'upload_content_to_tiktok_without_posting',
        'Upload content to TikTok without posting it'
      ),
    },
  ];
  const yesNo = [
    {
      value: 'yes',
      label: t('yes', 'Yes'),
    },
    {
      value: 'no',
      label: t('no', 'No'),
    },
  ];

  // we draft, the client publishes. Only the person who connected this TikTok account can send a
  // post to it, so anyone else sees no privacy, interaction, disclosure or consent controls at all: a
  // draft they save carries the caption and the media and waits for the account owner, who makes every
  // choice. The server enforces the same, this is only what the person sees.
  if (integration && integration.connectedByMe !== true) {
    return (
      <div className="flex flex-col gap-[12px]">
        <div className="bg-tableBorder p-[10px] rounded-[10px] text-[14px] text-balance">
          {t(
            'tiktok_owner_only_notice',
            'Only the person who connected this TikTok account can send posts to it. Save this as a draft: it waits for them, they are told, and they review it, choose the privacy and other settings themselves, and send it.'
          )}
        </div>
        {isTitle && (
          <Input label="Title" {...register('title')} maxLength={89} />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {/*<CheckTikTokValidity picture={props?.values?.[0]?.image?.[0]?.path} />*/}
      {tiktokRestrictionNotice && (
        <div className="bg-tableBorder p-[10px] mb-[18px] rounded-[10px] flex gap-[10px] items-start text-[13px] text-balance">
          <div className="shrink-0 mt-[2px]">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M22.201 17.6335L14.0026 3.39569C13.7977 3.04687 13.5052 2.75764 13.1541 2.55668C12.803 2.35572 12.4055 2.25 12.001 2.25C11.5965 2.25 11.199 2.35572 10.8479 2.55668C10.4968 2.75764 10.2043 3.04687 9.99944 3.39569L1.80101 17.6335C1.60388 17.9709 1.5 18.3546 1.5 18.7454C1.5 19.1361 1.60388 19.5199 1.80101 19.8572C2.00325 20.2082 2.29523 20.499 2.64697 20.6998C2.99871 20.9006 3.39755 21.0043 3.80257 21.0001H20.1994C20.6041 21.0039 21.0026 20.9001 21.354 20.6993C21.7054 20.4985 21.997 20.2079 22.1991 19.8572C22.3965 19.52 22.5007 19.1364 22.5011 18.7456C22.5014 18.3549 22.3978 17.9711 22.201 17.6335ZM11.251 9.75006C11.251 9.55115 11.33 9.36038 11.4707 9.21973C11.6113 9.07908 11.8021 9.00006 12.001 9.00006C12.1999 9.00006 12.3907 9.07908 12.5313 9.21973C12.672 9.36038 12.751 9.55115 12.751 9.75006V13.5001C12.751 13.699 12.672 13.8897 12.5313 14.0304C12.3907 14.171 12.1999 14.2501 12.001 14.2501C11.8021 14.2501 11.6113 14.171 11.4707 14.0304C11.33 13.8897 11.251 13.699 11.251 13.5001V9.75006ZM12.001 18.0001C11.7785 18.0001 11.561 17.9341 11.376 17.8105C11.191 17.6868 11.0468 17.5111 10.9616 17.3056C10.8765 17.1 10.8542 16.8738 10.8976 16.6556C10.941 16.4374 11.0482 16.2369 11.2055 16.0796C11.3628 15.9222 11.5633 15.8151 11.7815 15.7717C11.9998 15.7283 12.226 15.7505 12.4315 15.8357C12.6371 15.9208 12.8128 16.065 12.9364 16.25C13.06 16.4351 13.126 16.6526 13.126 16.8751C13.126 17.1734 13.0075 17.4596 12.7965 17.6706C12.5855 17.8815 12.2994 18.0001 12.001 18.0001Z"
                fill="currentColor"
              />
            </svg>
          </div>
          <div>{tiktokRestrictionNotice}</div>
        </div>
      )}
      {isTitle && <Input label="Title" {...register('title')} maxLength={89} />}
      <div className={directPostOnly}>
        {/*
          NO DEFAULT VALUE. TikTok's UX guideline 2(b) is explicit: "Users must manually select the
          privacy status from a dropdown and there should be no default value." Defaulting this to
          PUBLIC_TO_EVERYONE is the single most-cited reason self-hosted deployments fail the
          Content Posting API audit.
        */}
        <Select
          label={t('label_who_can_see_this_video', 'Who can see this video?')}
          disabled={isUploadMode || !creatorReady}
          {...register('privacy_level')}
        >
          <option value="">{t('select', 'Select')}</option>
          {privacyLevel.map((item) => {
            // Branded content cannot be private: "Only me" is disabled while it is ticked.
            const onlyMeBlocked =
              item.value === 'SELF_ONLY' && !!disclose && !!brand_content_toggle;
            return (
              <option
                key={item.value}
                value={item.value}
                disabled={onlyMeBlocked}
                title={onlyMeBlocked ? BRANDED_PRIVATE_HOVER : undefined}
              >
                {item.label}
              </option>
            );
          })}
        </Select>
        {!isUploadMode && !!disclose && !!brand_content_toggle && (
          <div className="text-[12px] mt-[6px]" data-testid="tiktok-branded-private-note">
            {BRANDED_PRIVATE_HOVER}
          </div>
        )}
        {!isUploadMode && creatorInfo?.creator_nickname && (
          // The creator must be able to see WHICH account they are about to post to.
          <div className="text-[12px] mt-[6px] text-customColor18">
            {t('tiktok_posting_as', 'Posting to')}{' '}
            <span className="font-bold">{creatorInfo.creator_nickname}</span>
            {creatorInfo.creator_username ? ` (@${creatorInfo.creator_username})` : ''}
          </div>
        )}
        {!isUploadMode && !isBusiness && !creatorInfo && !creatorInfoFailed && (
          <div className="text-[12px] mt-[6px]">
            {t('tiktok_loading_creator_info', 'Loading your TikTok posting options...')}
          </div>
        )}
        {!isUploadMode && !isBusiness && creatorInfoFailed && (
          <div className="text-[12px] mt-[6px] text-red-600">
            {t(
              'tiktok_creator_info_failed',
              'Could not load your TikTok posting options. Reconnect the channel and try again.'
            )}
          </div>
        )}
      </div>
      <div className="text-[14px] mt-[10px] mb-[18px] text-balance">
        {t(
          'choose_upload_without_posting_description',
          `Choose upload without posting if you want to review and edit your content within TikTok's app before publishing.
        This gives you access to TikTok's built-in editing tools and lets you make final adjustments before posting. The additional settings are only available when posting directly to TikTok.`
        )}
      </div>
      <Select
        label={t('label_content_posting_method', 'Content posting method')}
        {...register('content_posting_method', {
          value: 'DIRECT_POST',
        })}
      >
        <option value="">{t('select', 'Select')}</option>
        {contentPostingMethod.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </Select>
      {isUploadMode && <div className="-mt-[23px] mb-[23px] text-red-600">After posting you will find a notification inside your Inbox about your post (not content studio)</div>}
      <div className={clsx('flex flex-col', directPostOnly)}>
        <Select
          label={
            isBusiness
              ? t('label_add_random_music', 'Add random music')
              : t('label_auto_add_music', 'Auto add music')
          }
          disabled={isUploadMode}
          {...register('autoAddMusic', {
            value: 'no',
          })}
        >
          <option value="">{t('select', 'Select')}</option>
          {yesNo.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </Select>
        <div className="text-[14px] mt-[10px] mb-[24px] text-balance">
          {isBusiness
            ? t(
                'tiktok_random_music_only_for_photos',
                'This feature is available only for photos, it adds a random trending track from TikTok\'s commercial music library.'
              )
            : t(
                'this_feature_available_only_for_photos',
                'This feature available only for photos, it will add a default music that\n        you can change later.'
              )}
        </div>
        {isBusiness && (
          <div className="flex flex-col gap-[18px] mb-[24px]">
            {/* Random music replaces a manual choice for photos, so the
                selector is hidden (but stays registered) while it's on. */}
            <div
              className={clsx(
                !isVideo &&
                  autoAddMusic === 'yes' &&
                  'invisible h-0 overflow-hidden'
              )}
            >
              <TikTokMusicSelector
                label={t('tiktok_music_label', 'Music')}
                showVolumes={isVideo}
                {...register('music')}
              />
            </div>
            <TikTokLocationSelector
              label={t('tiktok_location_label', 'Location')}
              {...register('location')}
            />
          </div>
        )}
        <hr className="mb-[15px] border-tableBorder" />
        <div className="text-[14px] mb-[10px]">
          {t('tiktok_video_features', 'Video features')}
        </div>
        <div className="flex gap-[40px]">
          {/* Greyed out when the creator has duet disabled: "If the creator_info API reports an
              interaction disabled, your UX must disable and grey out the checkbox." */}
          <Checkbox
            variant="hollow"
            label={t('label_duet', 'Allow Duet')}
            disabled={isUploadMode || !creatorReady || !!creatorInfo?.duet_disabled}
            {...register('duet', {
              value: false,
            })}
          />
          <Checkbox
            label={t('label_stitch', 'Allow Stitch')}
            variant="hollow"
            disabled={isUploadMode || !creatorReady || !!creatorInfo?.stitch_disabled}
            {...register('stitch', {
              value: false,
            })}
          />
          <Checkbox
            label={t('video_made_with_ai', 'Video made with AI')}
            variant="hollow"
            disabled={isUploadMode}
            {...register('video_made_with_ai', {
              value: false,
            })}
          />
        </div>
        <hr className="my-[15px] mb-[25px] border-tableBorder" />
        <div className="flex flex-col gap-[20px]">
          {/* Unchecked by default. Guideline: "Users must manually turn on these interaction
              settings and none should be checked by default." This defaulted to true. */}
          <Checkbox
            label={t('label_comments', 'Allow Comments')}
            variant="hollow"
            disabled={isUploadMode || !creatorReady || !!creatorInfo?.comment_disabled}
            {...register('comment', {
              value: false,
            })}
          />
          <Checkbox
            variant="hollow"
            label={t('label_disclose_video_content', 'Content disclosure setting')}
            disabled={isUploadMode}
            {...register('disclose', {
              value: false,
            })}
          />
          {disclose && (
            <div className="bg-tableBorder p-[10px] mt-[10px] rounded-[10px] flex flex-col gap-[6px]">
              <TiktokDisclosurePrompt
                disclose={!!disclose}
                yourBrand={!!brand_organic_toggle}
                branded={!!brand_content_toggle}
              />
              {!brand_organic_toggle && !brand_content_toggle && (
                <div className="text-[14px]" data-testid="tiktok-nothing-ticked">
                  {NOTHING_TICKED_HOVER}
                </div>
              )}
            </div>
          )}
          <div className="text-[14px] my-[10px] text-balance">
            {t(
              'turn_on_to_disclose_video_promotes',
              'Turn on to disclose that this video promotes goods or services in\n          exchange for something of value. You video could promote yourself, a\n          third party, or both.'
            )}
          </div>
        </div>
        <div className={clsx(!disclose && 'invisible h-0 overflow-hidden', 'mt-[20px]')}>
          <Checkbox
            variant="hollow"
            label={t('label_your_brand', 'Your brand')}
            disabled={isUploadMode}
            {...register('brand_organic_toggle', {
              value: false,
            })}
          />
          <div className="text-balance my-[10px] text-[14px]">
            {t(
              'you_are_promoting_yourself',
              'You are promoting yourself or your own brand.'
            )}
            <br />
            {t(
              'this_video_will_be_classified_brand_organic',
              'This video will be classified as Brand Organic.'
            )}
          </div>
          <Checkbox
            variant="hollow"
            label={t('label_branded_content', 'Branded content')}
            disabled={isUploadMode || privacy_level === 'SELF_ONLY'}
            {...register('brand_content_toggle', {
              value: false,
            })}
          />
          <div className="text-balance my-[10px] text-[14px]">
            {t(
              'you_are_promoting_another_brand',
              'You are promoting another brand or a third party.'
            )}
            <br />
            {t(
              'this_video_will_be_classified_branded_content',
              'This video will be classified as Branded Content.'
            )}
          </div>
          {privacy_level === 'SELF_ONLY' && (
            <div className="text-[13px] mb-[10px]" data-testid="tiktok-branded-disabled-note">
              {BRANDED_DISABLED_NOTICE}
            </div>
          )}
        </div>
        {/*
          The consent declaration is ALWAYS visible for a direct post: not gated behind the branded
          toggles, and not nested inside the (hidden-until-`disclose`) commercial-content block,
          where it was unreachable for a normal post. TikTok's guideline requires the declaration
          above the publish button for every post, and only swaps in the Branded Content Policy when
          Branded Content is selected.
        */}
        <TiktokConsentLine
          disclose={!!disclose}
          yourBrand={!!brand_organic_toggle}
          branded={!!brand_content_toggle}
        />
        {tooLong && (
          <div className="text-[13px] text-red-600 mb-[10px]" data-testid="tiktok-too-long">
            {videoTooLongText(videoSeconds as number, maxSeconds as number)}
          </div>
        )}
      </div>
      {/*
        Express consent, made by the person who connected this TikTok account, on every post. It starts
        unchecked, nothing fills it in, and the server refuses to send without it: TikTok's support asks
        for "express consent before content is sent to TikTok". It sits outside the direct post only
        block on purpose: an upload to the TikTok inbox sends content to TikTok too, so it needs the
        same consent and the box stays visible in that mode.
      */}
      <div className="mt-[10px]">
        <Checkbox
          variant="hollow"
          label={t(
            'tiktok_express_consent',
            'I have reviewed the preview and these settings, and I consent to sending this post to my TikTok account.'
          )}
          {...register('gate2_consent', {
            value: false,
          })}
        />
      </div>
    </div>
  );
};
export default withProvider({
  postComment: PostComment.COMMENT,
  minimumCharacters: [],
  SettingsComponent: TikTokSettings,
  comments: false,
  CustomPreviewComponent: TiktokPreview,
  dto: TikTokDto,
  maximumCharacters: 2000,
});
