/** Widths made by scripts/build-images.py, and those the API offers for uploads. */
const SAMPLE = [400, 700, 1000];
const ROOM = [480, 800, 1120];
const UPLOAD = [480, 960];

/**
 * The same picture in several widths, so a phone does not download and unpack one made for a big screen.
 * Pictures without smaller copies are returned as they are.
 */
export function pictureSizes(src: string): string | undefined {
  const sample = /^\/images\/(seed_(?:hero|product)_\d+)\.jpg$/.exec(src);
  if (sample) return SAMPLE.map((w) => `/images/sized/${sample[1]}-${w}.webp ${w}w`).join(', ');
  const room = /^\/images\/rooms\/([a-z]+)\.webp$/.exec(src);
  if (room)
    return [...ROOM.map((w) => `/images/sized/${room[1]}-${w}.webp ${w}w`), `${src} 1280w`].join(
      ', ',
    );
  const upload = /^\/media\/([a-f0-9-]{36})\.webp$/.exec(src);
  if (upload)
    return [...UPLOAD.map((w) => `/media/${upload[1]}-${w}.webp ${w}w`), `${src} 2400w`].join(', ');
  return undefined;
}
