'use server';

import { adminDb } from '@/lib/firebase-admin';
import { requireAdminToken } from '@/lib/auth-server';
import { revalidatePath } from 'next/cache';

export async function fetchCollections() {
  if (!adminDb) throw new Error("Admin DB not initialized");
  const snapshot = await adminDb.collection('collections').get();
  const docs = snapshot.docs.map(doc => {
    const data = doc.data();
    return JSON.parse(JSON.stringify({
      id: doc.id,
      title: data.title || '',
      slug: data.slug || '',
      description: data.description || '',
      productIds: data.productIds || [],
      createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || null
    }));
  });
  return docs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function fetchCollectionBySlug(slug) {
  if (!adminDb) throw new Error("Admin DB not initialized");
  const snapshot = await adminDb.collection('collections').where('slug', '==', slug).limit(1).get();
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  const data = doc.data();
  return JSON.parse(JSON.stringify({
    id: doc.id,
    title: data.title || '',
    slug: data.slug || '',
    description: data.description || '',
    productIds: data.productIds || [],
    createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
    updatedAt: data.updatedAt?.toDate?.()?.toISOString() || null
  }));
}

export async function fetchProductsByIds(productIds) {
  if (!adminDb) throw new Error("Admin DB not initialized");
  if (!productIds || productIds.length === 0) return [];
  
  const uniqueIds = [...new Set(productIds.filter(Boolean))];
  const refs = uniqueIds.map(id => adminDb.collection('products').doc(id));
  const snapshots = refs.length > 0 ? await adminDb.getAll(...refs) : [];
  
  return snapshots
    .filter(doc => doc.exists)
    .map(doc => {
      const data = doc.data();
      
      // Convert all Timestamp objects to ISO strings to prevent Next.js Server Action serialization errors
      const safeData = {};
      for (const key in data) {
        if (data[key] && typeof data[key].toDate === 'function') {
          safeData[key] = data[key].toDate().toISOString();
        } else {
          safeData[key] = data[key];
        }
      }
      
      return JSON.parse(JSON.stringify({ 
        id: doc.id, 
        ...safeData
      }));
    });
}

export async function createCollection(data, idToken) {
  await requireAdminToken(idToken);
  if (!adminDb) throw new Error("Admin DB not initialized");
  const ref = await adminDb.collection('collections').add({
    ...data,
    createdAt: new Date(),
    updatedAt: new Date()
  });
  revalidatePath('/admin');
  return ref.id;
}

export async function updateCollection(id, data, idToken) {
  await requireAdminToken(idToken);
  if (!adminDb) throw new Error("Admin DB not initialized");
  await adminDb.collection('collections').doc(id).update({
    ...data,
    updatedAt: new Date()
  });
  revalidatePath('/admin');
  return true;
}

export async function deleteCollection(id, idToken) {
  await requireAdminToken(idToken);
  if (!adminDb) throw new Error("Admin DB not initialized");
  await adminDb.collection('collections').doc(id).delete();
  revalidatePath('/admin');
  return true;
}
