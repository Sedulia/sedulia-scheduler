import { FC } from 'react';
import {
  consentParts,
  disclosurePrompt,
  PROCESSING_NOTICE,
} from './tiktok.composer.rules';

// The prompt under the commercial content toggle.
export const TiktokDisclosurePrompt: FC<{
  disclose?: boolean;
  yourBrand?: boolean;
  branded?: boolean;
}> = (c) => {
  const prompt = disclosurePrompt(c);
  if (!prompt) return null;
  return (
    <div data-testid="tiktok-disclosure-prompt" className="text-[14px]">
      {prompt}
    </div>
  );
};

// The consent line above the publish button and the processing notice under it.
export const TiktokConsentLine: FC<{
  disclose?: boolean;
  yourBrand?: boolean;
  branded?: boolean;
}> = (c) => (
  <div className="my-[10px] text-[14px] text-balance">
    <div data-testid="tiktok-consent-line">
      {consentParts(c).map((p, i) =>
        p.href ? (
          <a
            key={i}
            target="_blank"
            rel="noopener noreferrer"
            className="text-btnPrimary hover:underline"
            href={p.href}
          >
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </div>
    <div data-testid="tiktok-processing-notice" className="mt-[6px] text-[13px]">
      {PROCESSING_NOTICE}
    </div>
  </div>
);
