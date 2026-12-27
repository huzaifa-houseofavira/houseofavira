import { NextResponse } from 'next/server';
import { adminBucket, BUCKET_NAME } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import { validateImageFile } from '@/lib/upload-validation';

export const maxDuration = 60;

export async function POST(req) {
  try {
    const authResult = await requireAdmin(req);
    if (!authResult.ok) return authResult.response;

    const formData = await req.formData();
    const file = formData.get('image');

    const validation = await validateImageFile(file);
    if (!validation.ok) {
      return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
    }

    if (!adminBucket) {
      throw new Error("Firebase Storage bucket is not available");
    }

    const { buffer, ext, contentType } = validation;

    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 10);
    const filename = `products/${timestamp}_${random}.${ext}`;

    const fileRef = adminBucket.file(filename);

    await fileRef.save(buffer, {
      metadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });

    try {
      await fileRef.makePublic();
    } catch (pubErr) {
      const [acls] = await fileRef.acl.get().catch(() => [[]]);
      const isPublic = Array.isArray(acls) && acls.some(a => a.entity === 'allUsers' && a.role === 'READER');
      if (!isPublic) {
        throw new Error(`Failed to make uploaded file public: ${pubErr.message}`);
      }
    }

    const url = `https://storage.googleapis.com/${BUCKET_NAME}/${filename}`;

    return NextResponse.json({ success: true, url });
  } catch (error) {
    console.error("Firebase Storage upload API error:", error);
    const errorMsg = error.message || String(error);
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}
