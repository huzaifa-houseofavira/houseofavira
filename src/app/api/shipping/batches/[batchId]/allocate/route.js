import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/auth-server';
import {
  BATCH_STATUS,
  SHIPPING_PAYMENT_STATUS,
  roundCurrency,
} from '@/lib/shipping-constants';

// ── POST /api/shipping/batches/[batchId]/allocate — Calculate shipping allocation ──
export async function POST(request, { params }) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    if (!adminDb) {
      return NextResponse.json(
        { error: 'Firebase Admin not initialized' },
        { status: 500 }
      );
    }

    const { batchId } = await params;

    // 1. Fetch batch and validate
    const batchRef = adminDb.collection('shipment_batches').doc(batchId);
    const batchDoc = await batchRef.get();

    if (!batchDoc.exists) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }

    const batchData = batchDoc.data();

    if (
      !batchData.final_total_shipment_cost ||
      batchData.final_total_shipment_cost <= 0
    ) {
      return NextResponse.json(
        {
          error:
            'Final total shipment cost must be set and greater than 0 before allocation.',
        },
        { status: 400 }
      );
    }

    const finalCost = roundCurrency(parseFloat(batchData.final_total_shipment_cost));

    // 2. Collect ALL orders in this batch (union of batch.order_ids and orders.where('batch_id', '==', batchId))
    const byFieldSnap = await adminDb
      .collection('orders')
      .where('batch_id', '==', batchId)
      .get();

    const ordersById = new Map();
    for (const d of byFieldSnap.docs) {
      ordersById.set(d.id, { id: d.id, ...d.data() });
    }

    for (const oid of batchData.order_ids || []) {
      if (!ordersById.has(oid)) {
        const ordDoc = await adminDb.collection('orders').doc(oid).get();
        if (ordDoc.exists && (!ordDoc.data().batch_id || ordDoc.data().batch_id === batchId)) {
          ordersById.set(ordDoc.id, { id: ordDoc.id, ...ordDoc.data() });
        }
      }
    }

    const orders = [...ordersById.values()];
    if (orders.length === 0) {
      return NextResponse.json(
        { error: 'No orders in this batch to allocate.' },
        { status: 400 }
      );
    }

    // Validate each order has weight
    for (const order of orders) {
      const weight = parseFloat(order.estimated_order_weight);
      if (!weight || weight <= 0) {
        return NextResponse.json(
          {
            error: `Order ${order.id} has no valid weight (estimated_order_weight: ${order.estimated_order_weight}). All orders must have weight > 0.`,
          },
          { status: 400 }
        );
      }
    }

    // 3. Calculate batch total weight
    const batchEstimatedTotalWeight = orders.reduce((sum, order) => {
      return sum + parseFloat(order.estimated_order_weight);
    }, 0);

    // 4. Calculate allocation for each order + exact penny remainder adjustment
    const allocations = orders.map((order) => {
      const orderWeight = parseFloat(order.estimated_order_weight);
      const weightSharePercent = (orderWeight / batchEstimatedTotalWeight) * 100;
      const allocatedShippingAmount = (orderWeight / batchEstimatedTotalWeight) * finalCost;
      const roundedShippingAmount = roundCurrency(allocatedShippingAmount);

      return {
        order_id: order.id,
        batch_id: batchId,
        customer_id: order.customer_id || null,
        customer_name: order.customer_name || order.shipping_name || null,
        customer_email: order.customer_email || order.email || null,
        order_weight: orderWeight,
        weight_share_percent: roundCurrency(weightSharePercent),
        allocated_shipping_amount: allocatedShippingAmount,
        rounded_shipping_amount: roundedShippingAmount,
        batch_total_weight: batchEstimatedTotalWeight,
        batch_total_cost: finalCost,
      };
    });

    // Eliminate cumulative rounding drift (e.g. ₹45,979.98 vs ₹45,980.00) on the heaviest order
    const roundedSum = roundCurrency(
      allocations.reduce((sum, a) => sum + a.rounded_shipping_amount, 0)
    );
    const pennyDiff = roundCurrency(finalCost - roundedSum);
    if (pennyDiff !== 0 && allocations.length > 0) {
      let heaviestIdx = 0;
      for (let i = 1; i < allocations.length; i++) {
        if (allocations[i].order_weight > allocations[heaviestIdx].order_weight) {
          heaviestIdx = i;
        }
      }
      allocations[heaviestIdx].rounded_shipping_amount = roundCurrency(
        allocations[heaviestIdx].rounded_shipping_amount + pennyDiff
      );
    }

    const now = new Date().toISOString();
    const writeBatch = adminDb.batch();

    // 5. Delete existing allocations for this batch (for recalculation)
    const existingAllocations = await adminDb
      .collection('batch_allocations')
      .where('batch_id', '==', batchId)
      .get();

    for (const allocDoc of existingAllocations.docs) {
      writeBatch.delete(allocDoc.ref);
    }

    // Create new allocation documents
    const allocationResults = [];
    for (const allocation of allocations) {
      const allocRef = adminDb.collection('batch_allocations').doc();
      const allocData = {
        ...allocation,
        created_at: now,
        updated_at: now,
      };
      writeBatch.set(allocRef, allocData);
      allocationResults.push({ id: allocRef.id, ...allocData });
    }

    // 6. Update each order with shipping amount (preserving PAID status if already paid)
    for (const allocation of allocations) {
      const order = ordersById.get(allocation.order_id);
      const orderRef = adminDb.collection('orders').doc(allocation.order_id);
      const orderUpdate = {
        batch_id: batchId,
        shipping_due_amount: allocation.rounded_shipping_amount,
        shipping_amount_due: allocation.rounded_shipping_amount,
        updated_at: now,
      };
      if (order?.shipping_payment_status !== SHIPPING_PAYMENT_STATUS.PAID) {
        orderUpdate.shipping_payment_status = SHIPPING_PAYMENT_STATUS.NOT_PAID;
      }
      writeBatch.update(orderRef, orderUpdate);
    }

    // 7. Keep batch order_ids, totals, and status cleanly synchronized
    const syncedOrderIds = orders.map((o) => o.id);
    const uniqueCustomers = new Set(
      orders.map((o) => o.customer_id || o.customer_email).filter(Boolean)
    );
    writeBatch.update(batchRef, {
      status: BATCH_STATUS.COST_ALLOCATED,
      order_ids: syncedOrderIds,
      total_orders_count: syncedOrderIds.length,
      total_customers_count: uniqueCustomers.size,
      estimated_total_weight: roundCurrency(batchEstimatedTotalWeight),
      allocations_stale: false,
      allocation_generated_at: now,
      updated_at: now,
    });

    await writeBatch.commit();

    return NextResponse.json({
      success: true,
      batch_id: batchId,
      final_total_shipment_cost: finalCost,
      allocated_total_sum: roundCurrency(
        allocations.reduce((s, a) => s + a.rounded_shipping_amount, 0)
      ),
      batch_estimated_total_weight: roundCurrency(batchEstimatedTotalWeight),
      total_orders_allocated: allocations.length,
      allocations: allocationResults,
    });
  } catch (error) {
    console.error('Error allocating shipping costs:', error);
    return NextResponse.json(
      { error: 'Failed to allocate shipping costs' },
      { status: 500 }
    );
  }
}
