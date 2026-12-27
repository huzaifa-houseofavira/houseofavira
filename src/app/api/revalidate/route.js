import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth-server';

export async function POST(request) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    const { path } = await request.json();
    if (typeof path === 'string' && path.startsWith('/') && !path.includes('..')) {
      revalidatePath(path);
      return NextResponse.json({ revalidated: true, now: Date.now() });
    }
    return NextResponse.json({ revalidated: false, message: 'Missing or invalid path to revalidate' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ revalidated: false, message: 'Error revalidating' }, { status: 500 });
  }
}
