import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';

function normalizeTimestamp(val) {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val?.toDate === 'function') return val.toDate().toISOString();
  if (typeof val?._seconds === 'number') return new Date(val._seconds * 1000).toISOString();
  return String(val);
}

function toMillis(val) {
  if (!val) return 0;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?._seconds === 'number') return val._seconds * 1000;
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export async function GET() {
  try {
    if (!adminDb) {
      return NextResponse.json(
        { success: false, message: 'Database not connected.' },
        { status: 500 }
      );
    }

    // Fetch all orders without Firestore limit(100) or orderBy so older orders
    // or records missing created_at are never excluded from admin search.
    const snapshot = await adminDb.collection('orders').get();

    const orders = snapshot.docs
      .map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          ...data,
          created_at: normalizeTimestamp(data.created_at || data.createdAt),
          updated_at: normalizeTimestamp(data.updated_at || data.updatedAt),
        };
      })
      .sort((a, b) => toMillis(b.created_at) - toMillis(a.created_at));

    return NextResponse.json(
      { success: true, orders },
      { headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
    );
  } catch (error) {
    console.error('Error fetching admin orders:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to fetch orders.' },
      { status: 500 }
    );
  }
}
