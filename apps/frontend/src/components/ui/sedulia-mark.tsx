import React from 'react';

// The Sedulia "S." mark, the vendored brand files in public (at the root, because the sign-in redirect lets only root files through) (copied byte for byte, never redrawn or recoloured).
// The light file shows under the light theme and the dark file under the dark class. Under about 24 px the small
// drawing is used, whose dot is larger so it still reads. Clear space is one dot diameter on every side:
// the dot is 19.8% of the mark's width in the full drawing and 29.6% in the small one (2 x r x scale of the 1000 unit file).
export const MARK_SMALL_BELOW = 24;

// The dot diameter as a share of the mark's size, measured from the vendored files.
export const DOT_SHARE = 0.198;
export const DOT_SHARE_SMALL = 0.296;

export const markClearSpace = (size: number) =>
  Math.round(size * (size < MARK_SMALL_BELOW ? DOT_SHARE_SMALL : DOT_SHARE));

export const markFiles = (size: number) => {
  const kind = size < MARK_SMALL_BELOW ? 'mark-small' : 'mark';
  return {
    light: `/sedulia-${kind}-light.svg`,
    dark: `/sedulia-${kind}-dark.svg`,
  };
};

// alt is the name when the mark stands alone; beside the written name it is empty so a reader hears the name once.
export const SeduliaMark = ({
  size = 28,
  alt = 'Sedulia Social',
}: {
  size?: number;
  alt?: string;
}) => {
  const files = markFiles(size);
  const space = markClearSpace(size);
  return (
    <span
      data-testid="sedulia-mark"
      className="inline-flex shrink-0"
      style={{ width: size, height: size, margin: space }}
    >
      <img
        data-testid="sedulia-mark-light"
        src={files.light}
        alt={alt}
        width={size}
        height={size}
        className="block dark:hidden"
      />
      <img
        data-testid="sedulia-mark-dark"
        src={files.dark}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        className="hidden dark:block"
      />
    </span>
  );
};
