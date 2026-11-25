/**
 * Rewrites static `.png`, `.jpg`, `.jpeg`, and `.jfif` asset paths to `.webp`.
 * Paths that already end in `.webp` or have no file extension are returned unchanged.
 */

export function imgWebp(src: string): string {
  const base = src.replace(/\.(png|jpg|jpeg|jfif)$/i, '');
  // If the original is already WebP or has no extension, return as-is
  if (src.endsWith('.webp') || !/\.[a-z0-9]+$/i.test(src)) return src;
  return base + '.webp';
}
