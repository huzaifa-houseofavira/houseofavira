'use server';

import { adminBucket, adminDb, BUCKET_NAME } from '@/lib/firebase-admin';
import { isAdminClaims, requireAdminToken, requireUserToken } from '@/lib/auth-server';
import { validateImageFile } from '@/lib/upload-validation';

function extractStoragePath(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return null;

  try {
    const parsed = new URL(imageUrl);

    // GCS public URL format: https://storage.googleapis.com/<bucket>/<objectPath>
    if (parsed.hostname === 'storage.googleapis.com') {
      const prefix = `/${BUCKET_NAME}/`;
      if (parsed.pathname.startsWith(prefix)) {
        const rel = decodeURIComponent(parsed.pathname.slice(prefix.length)).replace(/^\/+/, '');
        if (rel && !rel.includes('..')) return rel;
      }
    }

    // Legacy Firebase Storage token URL format: .../o/<encodedPath>?alt=media
    if (parsed.hostname === 'firebasestorage.googleapis.com') {
      const match = parsed.pathname.match(/\/o\/(.+)$/);
      if (match && match[1]) {
        const decoded = decodeURIComponent(match[1]).replace(/^\/+/, '');
        if (decoded && !decoded.includes('..')) return decoded;
      }
    }
  } catch {
    return null;
  }

  return null;
}

async function saveValidatedImage(file, folder) {
  const validation = await validateImageFile(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  if (!adminBucket) {
    throw new Error('Firebase Storage bucket is not available');
  }

  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 10);
  const filename = `${folder}/${timestamp}_${random}.${validation.ext}`;

  const fileRef = adminBucket.file(filename);
  await fileRef.save(validation.buffer, {
    metadata: {
      contentType: validation.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });

  try {
    await fileRef.makePublic();
  } catch (pubErr) {
    const [acls] = await fileRef.acl.get().catch(() => [[]]);
    const isPublic = Array.isArray(acls) && acls.some((a) => a.entity === 'allUsers' && a.role === 'READER');
    if (!isPublic) {
      throw new Error(`Failed to make uploaded file public: ${pubErr.message}`);
    }
  }

  return `https://storage.googleapis.com/${BUCKET_NAME}/${filename}`;
}

/**
 * Upload a single product/banner image to Firebase Storage (Admin only).
 */
export async function uploadSingleImage(formData, idToken) {
  try {
    const token = idToken || formData?.get?.('idToken');
    await requireAdminToken(token);

    const file = formData.get('image');
    const url = await saveValidatedImage(file, 'products');
    return { success: true, url };
  } catch (error) {
    console.error('Firebase Storage upload error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Upload multiple images to Firebase Storage sequentially (Admin only).
 * @deprecated Prefer uploadSingleImage for new code.
 */
export async function uploadImagesToCloudinary(formData, idToken) {
  try {
    const token = idToken || formData?.get?.('idToken');
    await requireAdminToken(token);

    const files = formData.getAll('images');
    if (!files || files.length === 0) {
      throw new Error('No images provided');
    }

    const urls = [];
    for (const file of files) {
      const url = await saveValidatedImage(file, 'products');
      urls.push(url);
    }

    return { success: true, urls };
  } catch (error) {
    console.error('Firebase Storage upload error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Delete a product/banner image from Firebase Storage (Admin only).
 */
export async function deleteImageFromCloudinary(imageUrl, idToken) {
  try {
    await requireAdminToken(idToken);
    if (!imageUrl) return { success: true };

    const filePath = extractStoragePath(imageUrl);
    if (filePath && adminBucket) {
      try {
        await adminBucket.file(filePath).delete();
      } catch {
        // Ignore if file already removed
      }
    }

    return { success: true };
  } catch (error) {
    console.error('Delete error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Upload product review photos to Firebase Storage (Authenticated user only, max 5 files).
 */
export async function uploadReviewImagesToCloudinary(formData, idToken) {
  try {
    const token = idToken || formData?.get?.('idToken');
    await requireUserToken(token);

    const files = formData.getAll('images');
    if (!files || files.length === 0) {
      return { success: true, urls: [] };
    }

    if (files.length > 5) {
      throw new Error('Maximum 5 review images allowed per upload.');
    }

    const urls = [];
    for (const file of files) {
      const url = await saveValidatedImage(file, 'reviews');
      urls.push(url);
    }

    return { success: true, urls };
  } catch (error) {
    console.error('Firebase Storage review upload error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Deletes a review and all of its stored images cleanly via Admin SDK,
 * enforcing review ownership (or admin privileges).
 */
export async function deleteReviewWithImages(reviewId, idToken) {
  try {
    const user = await requireUserToken(idToken);
    if (!adminDb) {
      throw new Error('Database not connected');
    }
    if (!reviewId || typeof reviewId !== 'string') {
      throw new Error('Invalid review ID');
    }

    const reviewRef = adminDb.collection('reviews').doc(reviewId);
    const reviewSnap = await reviewRef.get();
    if (!reviewSnap.exists) {
      return { success: true };
    }

    const reviewData = reviewSnap.data();
    const isOwner = reviewData.userId && reviewData.userId === user.uid;
    if (!isOwner && !isAdminClaims(user)) {
      throw new Error('Forbidden: You cannot delete another user review');
    }

    if (Array.isArray(reviewData.imageUrls) && adminBucket) {
      for (const url of reviewData.imageUrls) {
        const filePath = extractStoragePath(url);
        if (filePath) {
          try {
            await adminBucket.file(filePath).delete();
          } catch {
            // File may already be missing; continue deleting review record
          }
        }
      }
    }

    await reviewRef.delete();
    return { success: true };
  } catch (error) {
    console.error('Delete review error:', error);
    return { success: false, error: error.message };
  }
}
