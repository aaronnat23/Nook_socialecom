import type { ComponentProps } from 'react';
import { pictureSizes } from '@/lib/picture';

/** Shelf cards: two across on a phone, four across on a computer. */
const CARD = '(max-width: 700px) 50vw, (max-width: 1100px) 33vw, 340px';

/** An image that downloads the copy closest to the size it is shown at. `sizes` is that size. */
export function Picture({ src, sizes = CARD, ...rest }: ComponentProps<'img'> & { src: string }) {
  const srcSet = pictureSizes(src);
  return <img decoding="async" {...rest} srcSet={srcSet} sizes={srcSet && sizes} src={src} />;
}
