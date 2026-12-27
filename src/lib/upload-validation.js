/**
 * Strict binary magic-byte + size validation for uploaded raster images.
 * Explicitly blocks active web formats like SVG/HTML/JS from public buckets.
 */

export const MAX_IMAGE_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
]);

/**
 * Detects actual image format from file magic bytes (never trusts filename alone).
 */
export function detectImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }

  // GIF: GIF87a / GIF89a
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return { ext: 'gif', contentType: 'image/gif' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }

  // ISO BMFF containers (AVIF / HEIC)
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis') {
      return { ext: 'avif', contentType: 'image/avif' };
    }
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx' || brand === 'mif1') {
      return { ext: 'heic', contentType: 'image/heic' };
    }
  }

  return null;
}

/**
 * Validates a File/Blob from FormData and returns safe upload metadata + buffer.
 */
export async function validateImageFile(file, { maxBytes = MAX_IMAGE_UPLOAD_BYTES } = {}) {
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
    return { ok: false, error: 'No valid image file provided.' };
  }

  if (typeof file.size === 'number' && file.size > maxBytes) {
    return {
      ok: false,
      error: `Image exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))}MB.`,
    };
  }

  const declaredMime = String(file.type || '').trim().toLowerCase();
  if (declaredMime && !ALLOWED_MIME_TYPES.has(declaredMime)) {
    return {
      ok: false,
      error: `Unsupported image type (${declaredMime}). Allowed: JPG, PNG, WEBP, GIF, AVIF.`,
    };
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length === 0) {
    return { ok: false, error: 'Empty image buffer.' };
  }

  if (buffer.length > maxBytes) {
    return {
      ok: false,
      error: `Image exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))}MB.`,
    };
  }

  const detected = detectImageFormat(buffer);
  if (!detected) {
    return {
      ok: false,
      error: 'Invalid or corrupted image file. Only JPG, PNG, WEBP, GIF, and AVIF images are allowed.',
    };
  }

  return {
    ok: true,
    buffer,
    ext: detected.ext,
    contentType: detected.contentType,
  };
}
