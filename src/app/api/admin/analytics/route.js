import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import { PRODUCT_PAYMENT_STATUS } from '@/lib/shipping-constants';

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

export async function GET(request) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    if (!adminDb) {
      return NextResponse.json(
        { success: false, message: 'Database not connected.' },
        { status: 500 }
      );
    }

    const [usersSnap, ordersSnap, productsSnap, searchSnap] = await Promise.all([
      adminDb.collection('users').get(),
      adminDb.collection('orders').get(),
      adminDb.collection('products').get(),
      adminDb.collection('search_analytics').orderBy('timestamp', 'desc').limit(2000).get().catch(() => ({ docs: [] })),
    ]);

    // 1. Product lookup map for category, image, and slug enrichment
    const productsById = new Map();
    const productsByName = new Map();
    productsSnap.docs.forEach((doc) => {
      const p = doc.data();
      const entry = {
        id: doc.id,
        name: p.name || p.title || 'Unnamed Product',
        category: p.category || 'Uncategorized',
        subcategory: p.subcategory || null,
        price: Number(p.price) || 0,
        image: p.imageUrl || (Array.isArray(p.images) ? p.images[0] : null) || null,
        slug: p.slug || doc.id,
      };
      productsById.set(doc.id, entry);
      if (entry.name) {
        productsByName.set(entry.name.toLowerCase().trim(), entry);
      }
    });

    // 2. Users, active abandoned carts, and wishlists
    const allUsers = [];
    const abandonedCarts = [];
    const wishlistMap = new Map();

    usersSnap.docs.forEach((doc) => {
      const userData = doc.data();
      const userObj = {
        id: doc.id,
        email: userData.email || 'No Email',
        name: userData.name || 'Unknown User',
        phone: userData.phone ? `${userData.countryCode || ''} ${userData.phone}`.trim() : 'No Phone',
        role: userData.role || 'customer',
      };
      allUsers.push(userObj);

      if (Array.isArray(userData.cart) && userData.cart.length > 0) {
        const cartTotal = userData.cart.reduce(
          (total, item) => total + (Number(item?.price) || 0) * (Number(item?.quantity) || 1),
          0
        );
        abandonedCarts.push({
          ...userObj,
          cart: userData.cart,
          total: cartTotal,
          itemCount: userData.cart.reduce((count, item) => count + (Number(item?.quantity) || 1), 0),
        });
      }

      if (Array.isArray(userData.wishlist) && userData.wishlist.length > 0) {
        const seenForUser = new Set();
        userData.wishlist.forEach((wItem) => {
          if (!wItem || typeof wItem !== 'object') return;
          const matchedProd =
            productsById.get(wItem.id) ||
            productsByName.get(String(wItem.name || wItem.title || '').toLowerCase().trim());
          const key = matchedProd?.id || wItem.id || wItem.slug || wItem.name || wItem.title;
          if (!key || seenForUser.has(key)) return;
          seenForUser.add(key);

          const existing = wishlistMap.get(key) || {
            id: key,
            name: matchedProd?.name || wItem.name || wItem.title || 'Product',
            category: matchedProd?.category || wItem.category || 'Uncategorized',
            price: matchedProd?.price ?? (Number(wItem.price) || 0),
            image:
              matchedProd?.image ||
              wItem.imageUrl ||
              wItem.image ||
              (Array.isArray(wItem.images) ? wItem.images[0] : null) ||
              null,
            slug: matchedProd?.slug || wItem.slug || key,
            saves: 0,
          };
          existing.saves += 1;
          wishlistMap.set(key, existing);
        });
      }
    });

    abandonedCarts.sort((a, b) => b.total - a.total);
    const mostWishlisted = Array.from(wishlistMap.values()).sort((a, b) => b.saves - a.saves);

    // 3. Orders processing & first-purchase timestamp per customer
    const customerOrderCounts = new Map();
    const customerFirstPaidAt = new Map();

    const parsedOrders = ordersSnap.docs.map((doc) => {
      const d = doc.data();
      const createdAt = normalizeTimestamp(d.created_at || d.createdAt);
      const createdMs = toMillis(createdAt);
      const isPaid = d.product_payment_status === PRODUCT_PAYMENT_STATUS.CONFIRMED;
      const customerKey = String(
        d.customer_email || d.customer_id || d.customer_phone || doc.id
      )
        .toLowerCase()
        .trim();

      if (isPaid && customerKey) {
        customerOrderCounts.set(customerKey, (customerOrderCounts.get(customerKey) || 0) + 1);
        const prevFirst = customerFirstPaidAt.get(customerKey);
        if (!prevFirst || createdMs < prevFirst) {
          customerFirstPaidAt.set(customerKey, createdMs);
        }
      }

      const resolvedItems = Array.isArray(d.items)
        ? d.items.map((item) => {
            const rawName = item.name || item.title || 'Unknown Item';
            const prod =
              productsById.get(item.id) ||
              productsByName.get(String(rawName).toLowerCase().trim());
            return {
              id: prod?.id || item.id || rawName,
              name: prod?.name || rawName,
              category: prod?.category || item.category || 'Uncategorized',
              image:
                prod?.image ||
                item.image ||
                item.imageUrl ||
                null,
              quantity: Number(item.quantity || item.qty) || 1,
              price: Number(item.price) || 0,
            };
          })
        : [];

      const city = String(d.shipping_address?.city || d.customer_city || '').trim();
      const state = String(d.shipping_address?.state || d.customer_state || '').trim();

      return {
        id: doc.id,
        isPaid,
        order_status: d.order_status || 'PLACED',
        created_at: createdAt,
        created_ms: createdMs,
        payable_amount: Number(d.payable_amount ?? d.total_amount) || 0,
        customer_key: customerKey,
        city,
        state,
        items: resolvedItems,
      };
    });

    const ordersSummary = parsedOrders.map((o) => ({
      ...o,
      is_returning_buyer:
        o.isPaid &&
        ((customerOrderCounts.get(o.customer_key) || 0) > 1 &&
          o.created_ms > (customerFirstPaidAt.get(o.customer_key) || 0)),
      customer_total_orders: customerOrderCounts.get(o.customer_key) || 0,
    }));

    // 4. Search analytics aggregation
    const searchMap = new Map();
    (searchSnap.docs || []).forEach((doc) => {
      const s = doc.data();
      const q = String(s.query || '').toLowerCase().trim();
      if (!q) return;
      const entry = searchMap.get(q) || {
        query: q,
        count: 0,
        zeroResultCount: 0,
        lastResultsCount: 0,
      };
      entry.count += 1;
      const resCount = Number(s.resultsCount) || 0;
      if (resCount === 0) entry.zeroResultCount += 1;
      entry.lastResultsCount = resCount;
      searchMap.set(q, entry);
    });

    const topSearches = Array.from(searchMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 25);

    const zeroResultSearches = Array.from(searchMap.values())
      .filter((x) => x.zeroResultCount > 0)
      .sort((a, b) => b.zeroResultCount - a.zeroResultCount)
      .slice(0, 15);

    return NextResponse.json(
      {
        success: true,
        allUsers,
        abandonedCarts,
        mostWishlisted,
        ordersSummary,
        topSearches,
        zeroResultSearches,
        totalProducts: productsSnap.size,
      },
      { headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
    );
  } catch (error) {
    console.error('Error building admin analytics:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to load analytics.' },
      { status: 500 }
    );
  }
}
