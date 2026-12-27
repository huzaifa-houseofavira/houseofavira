'use client';

import { adminFetch } from '@/lib/auth-fetch';
import { useState, useEffect, useMemo } from 'react';
import {
  BarChart3,
  ShoppingBag,
  Users,
  User,
  Phone,
  Mail,
  Loader2,
  CheckCircle2,
  Send,
  X,
  Heart,
  TrendingUp,
  MapPin,
  Search,
  ExternalLink,
  RefreshCw,
  Repeat,
  Percent,
  Package,
} from 'lucide-react';
import { optimizeCloudinaryUrl } from '@/lib/image-optimizer';

const TIME_RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'all', label: 'All Time' },
];

function getCutoffMs(rangeId) {
  if (rangeId === 'all') return 0;
  const now = new Date();
  if (rangeId === 'today') {
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return startOfDay.getTime();
  }
  const days = rangeId === '7d' ? 7 : 30;
  return Date.now() - days * 24 * 60 * 60 * 1000;
}

function formatINR(value) {
  const num = Number(value) || 0;
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function CartAnalytics() {
  const [allUsers, setAllUsers] = useState([]);
  const [abandonedCarts, setAbandonedCarts] = useState([]);
  const [mostWishlisted, setMostWishlisted] = useState([]);
  const [ordersSummary, setOrdersSummary] = useState([]);
  const [topSearches, setTopSearches] = useState([]);
  const [zeroResultSearches, setZeroResultSearches] = useState([]);
  const [totalProducts, setTotalProducts] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [timeRange, setTimeRange] = useState('all');
  const [activeTab, setActiveTab] = useState('sales'); // 'sales', 'wishlist', 'customers', 'carts', 'users'

  const [sendingIds, setSendingIds] = useState(new Set());
  const [sentIds, setSentIds] = useState(new Set());

  // Bulk sending states
  const [isSendingBulk, setIsSendingBulk] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(0);
  const [bulkTotal, setBulkTotal] = useState(0);

  // Promo Modal states
  const [isPromoModalOpen, setIsPromoModalOpen] = useState(false);
  const [promoSubject, setPromoSubject] = useState('');
  const [promoMessage, setPromoMessage] = useState('');

  const fetchAnalytics = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await adminFetch('/api/admin/analytics', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load analytics');
      }
      setAllUsers(data.allUsers || []);
      setAbandonedCarts(data.abandonedCarts || []);
      setMostWishlisted(data.mostWishlisted || []);
      setOrdersSummary(data.ordersSummary || []);
      setTopSearches(data.topSearches || []);
      setZeroResultSearches(data.zeroResultSearches || []);
      setTotalProducts(data.totalProducts || 0);
    } catch (err) {
      console.error('Error fetching analytics data:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  // Compute time-filtered metrics cleanly in memory (no extra Firestore reads on range switch)
  const metrics = useMemo(() => {
    const cutoff = getCutoffMs(timeRange);
    const inRangeOrders = cutoff > 0
      ? ordersSummary.filter((o) => (o.created_ms || 0) >= cutoff)
      : ordersSummary;

    const paidOrders = inRangeOrders.filter((o) => o.isPaid);
    const unpaidOrders = inRangeOrders.filter((o) => !o.isPaid);

    const actualRevenue = paidOrders.reduce((sum, o) => sum + (o.payable_amount || 0), 0);
    const averageOrderValue = paidOrders.length > 0 ? actualRevenue / paidOrders.length : 0;

    const totalCheckouts = paidOrders.length + unpaidOrders.length;
    const checkoutConversionRate =
      totalCheckouts > 0 ? (paidOrders.length / totalCheckouts) * 100 : 0;
    const checkoutAbandonmentRate =
      totalCheckouts > 0 ? (unpaidOrders.length / totalCheckouts) * 100 : 0;

    // Returning vs New customers (among paid orders in range)
    const uniqueBuyers = new Map();
    let returningRevenue = 0;
    let newRevenue = 0;
    let returningOrdersCount = 0;
    let newOrdersCount = 0;

    paidOrders.forEach((o) => {
      if (o.is_returning_buyer) {
        returningRevenue += o.payable_amount || 0;
        returningOrdersCount += 1;
      } else {
        newRevenue += o.payable_amount || 0;
        newOrdersCount += 1;
      }
      if (o.customer_key) {
        uniqueBuyers.set(o.customer_key, (o.customer_total_orders || 1) > 1);
      }
    });

    const returningBuyersCount = Array.from(uniqueBuyers.values()).filter(Boolean).length;
    const newBuyersCount = uniqueBuyers.size - returningBuyersCount;
    const returningShare =
      uniqueBuyers.size > 0 ? (returningBuyersCount / uniqueBuyers.size) * 100 : 0;

    // Sales breakdown by product & category
    const productStats = new Map();
    const categoryStats = new Map();
    const cityStats = new Map();
    const stateStats = new Map();
    const dailyRevenueMap = new Map();

    paidOrders.forEach((o) => {
      if (o.created_at) {
        const dayKey = o.created_at.slice(0, 10);
        const dayEntry = dailyRevenueMap.get(dayKey) || { date: dayKey, revenue: 0, orders: 0 };
        dayEntry.revenue += o.payable_amount || 0;
        dayEntry.orders += 1;
        dailyRevenueMap.set(dayKey, dayEntry);
      }

      if (o.city) {
        const cityKey = o.city.toLowerCase();
        const cEntry = cityStats.get(cityKey) || { name: o.city, orders: 0, revenue: 0 };
        cEntry.orders += 1;
        cEntry.revenue += o.payable_amount || 0;
        cityStats.set(cityKey, cEntry);
      }

      if (o.state) {
        const stateKey = o.state.toLowerCase();
        const sEntry = stateStats.get(stateKey) || { name: o.state, orders: 0, revenue: 0 };
        sEntry.orders += 1;
        sEntry.revenue += o.payable_amount || 0;
        stateStats.set(stateKey, sEntry);
      }

      const seenProductsInOrder = new Set();
      (o.items || []).forEach((item) => {
        const qty = Number(item.quantity) || 1;
        const lineRevenue = (Number(item.price) || 0) * qty;
        const prodKey = item.id || item.name;
        const catKey = item.category || 'Uncategorized';

        const pEntry = productStats.get(prodKey) || {
          id: prodKey,
          name: item.name || 'Item',
          category: catKey,
          image: item.image || null,
          unitsSold: 0,
          revenue: 0,
          ordersCount: 0,
        };
        pEntry.unitsSold += qty;
        pEntry.revenue += lineRevenue;
        if (!seenProductsInOrder.has(prodKey)) {
          pEntry.ordersCount += 1;
          seenProductsInOrder.add(prodKey);
        }
        productStats.set(prodKey, pEntry);

        const cStat = categoryStats.get(catKey) || {
          category: catKey,
          unitsSold: 0,
          revenue: 0,
        };
        cStat.unitsSold += qty;
        cStat.revenue += lineRevenue;
        categoryStats.set(catKey, cStat);
      });
    });

    const topProducts = Array.from(productStats.values()).sort((a, b) => b.revenue - a.revenue);
    const categories = Array.from(categoryStats.values()).sort((a, b) => b.revenue - a.revenue);
    const totalItemsRevenue = categories.reduce((sum, c) => sum + c.revenue, 0);
    const topCities = Array.from(cityStats.values()).sort((a, b) => b.orders - a.orders).slice(0, 10);
    const topStates = Array.from(stateStats.values()).sort((a, b) => b.orders - a.orders).slice(0, 10);
    const dailyTrend = Array.from(dailyRevenueMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    return {
      actualRevenue,
      averageOrderValue,
      paidCount: paidOrders.length,
      unpaidCount: unpaidOrders.length,
      totalCheckouts,
      checkoutConversionRate,
      checkoutAbandonmentRate,
      returningBuyersCount,
      newBuyersCount,
      returningShare,
      returningRevenue,
      newRevenue,
      returningOrdersCount,
      newOrdersCount,
      topProducts,
      categories,
      totalItemsRevenue,
      topCities,
      topStates,
      dailyTrend,
    };
  }, [ordersSummary, timeRange]);

  const handleSendAllReminders = async () => {
    const unsentCarts = abandonedCarts.filter((cart) => !sentIds.has(cart.id)).slice(0, 50);
    if (unsentCarts.length === 0) {
      alert('All active carts have already been sent a reminder in this session!');
      return;
    }

    if (!confirm(`Are you sure you want to send reminder emails to ${unsentCarts.length} users?`)) return;

    setIsSendingBulk(true);
    setBulkTotal(unsentCarts.length);
    setBulkProgress(0);

    for (let i = 0; i < unsentCarts.length; i++) {
      const cart = unsentCarts[i];
      await handleSendReminder(cart);
      setBulkProgress(i + 1);
      if (i < unsentCarts.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    setIsSendingBulk(false);
    alert('Finished sending bulk reminders!');
  };

  const handleSendPromo = async () => {
    if (!promoSubject || !promoMessage) {
      alert('Please fill in both subject and message.');
      return;
    }

    const usersToSend = allUsers.slice(0, 50);
    if (!confirm(`Are you sure you want to send this promotional email to ${usersToSend.length} users?`)) return;

    setIsSendingBulk(true);
    setBulkTotal(usersToSend.length);
    setBulkProgress(0);
    setIsPromoModalOpen(false);

    for (let i = 0; i < usersToSend.length; i++) {
      const user = usersToSend[i];
      try {
        await adminFetch('/api/send-custom-mail', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: user.email,
            name: user.name,
            subject: promoSubject,
            message: promoMessage,
            link: 'https://houseofavira.shop/catalogue',
          }),
        });
      } catch (err) {
        console.error('Error sending promo to', user.email, ':', err);
      }

      setBulkProgress(i + 1);
      if (i < usersToSend.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    setIsSendingBulk(false);
    alert('Finished sending promotional emails!');
    setPromoSubject('');
    setPromoMessage('');
  };

  const handleSendReminder = async (cart) => {
    setSendingIds((prev) => new Set(prev).add(cart.id));

    try {
      const response = await adminFetch('/api/send-reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cart.email,
          name: cart.name,
          itemCount: cart.itemCount,
        }),
      });

      if (response.ok) {
        setSentIds((prev) => new Set(prev).add(cart.id));
      } else {
        console.error('Failed to send email');
      }
    } catch (err) {
      console.error('Error sending email:', err);
    } finally {
      setSendingIds((prev) => {
        const next = new Set(prev);
        next.delete(cart.id);
        return next;
      });
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center py-32">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-black"></div>
      </div>
    );
  }

  const maxDailyRevenue = Math.max(...metrics.dailyTrend.map((d) => d.revenue), 1);

  return (
    <div className="space-y-6 animate-in fade-in duration-500 font-dm-sans">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-4">
          Error loading analytics: {error}
        </div>
      )}

      {/* Top Bar: Time Period Filter + GA4 Link */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-[#d2d2d7]/50">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#86868b] mr-1">
            Period:
          </span>
          {TIME_RANGES.map((range) => (
            <button
              key={range.id}
              onClick={() => setTimeRange(range.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider transition-colors ${
                timeRange === range.id
                  ? 'bg-black text-white'
                  : 'bg-[#F5F5F7] text-[#86868b] hover:text-black'
              }`}
            >
              {range.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={fetchAnalytics}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[#d2d2d7] text-black hover:bg-[#F5F5F7] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <a
            href="https://analytics.google.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider bg-[#0071e3] text-white hover:bg-[#0077ED] transition-colors shadow-sm"
          >
            Open Google Analytics (Traffic, Views &amp; Devices)
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* GA4 Setup Note */}
      <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-blue-950">
        <div>
          <strong className="font-bold">Google Tag Active (GTM-TBM5JB25 → G-NFB8W3LP0R):</strong>{' '}
          Visitors, avg session time, traffic sources (Instagram/Google/Direct), navigation paths, product views, add-to-cart rates &amp; device/demographics stream live to Google Analytics.
        </div>
        <span className="shrink-0 font-semibold text-blue-700">{totalProducts} Active Catalog Products</span>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white p-6 rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-[#d2d2d7]/50 flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-green-50 text-green-600 flex items-center justify-center shrink-0">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-[#86868b] font-bold uppercase tracking-wider mb-1">Actual Revenue</p>
            <h3 className="text-2xl font-bold text-black truncate">{formatINR(metrics.actualRevenue)}</h3>
            <p className="text-xs text-[#86868b] mt-0.5">
              {metrics.paidCount} paid orders • AOV {formatINR(metrics.averageOrderValue)}
            </p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-[#d2d2d7]/50 flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Percent className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-[#86868b] font-bold uppercase tracking-wider mb-1">Checkout Abandonment</p>
            <h3 className="text-2xl font-bold text-black">{metrics.checkoutAbandonmentRate.toFixed(1)}%</h3>
            <p className="text-xs text-[#86868b] mt-0.5">
              {metrics.checkoutConversionRate.toFixed(1)}% paid ({metrics.paidCount}/{metrics.totalCheckouts} checkouts)
            </p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-[#d2d2d7]/50 flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Repeat className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-[#86868b] font-bold uppercase tracking-wider mb-1">Returning Customers</p>
            <h3 className="text-2xl font-bold text-black">{metrics.returningShare.toFixed(1)}%</h3>
            <p className="text-xs text-[#86868b] mt-0.5">
              {metrics.returningBuyersCount} repeat • {metrics.newBuyersCount} new buyers
            </p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-[#d2d2d7]/50 flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-[#86868b] font-bold uppercase tracking-wider mb-1">Users &amp; Active Carts</p>
            <h3 className="text-2xl font-bold text-black">{allUsers.length} users</h3>
            <p className="text-xs text-[#86868b] mt-0.5">
              {abandonedCarts.length} carts waiting • {mostWishlisted.length} wishlisted items
            </p>
          </div>
        </div>
      </div>

      {/* Revenue Over Time Chart */}
      {metrics.dailyTrend.length > 0 && (
        <div className="bg-white p-6 rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-[#d2d2d7]/50">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-black flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0071e3]" />
                Confirmed Revenue Trend (Recent Active Days)
              </h3>
              <p className="text-xs text-[#86868b] mt-0.5">Hover any bar for daily paid revenue and order count</p>
            </div>
          </div>
          <div className="flex items-end gap-2 h-36 pt-4 overflow-x-auto pb-2">
            {metrics.dailyTrend.map((day) => {
              const heightPct = Math.max(8, Math.round((day.revenue / maxDailyRevenue) * 100));
              const shortDate = new Date(day.date).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
              });
              return (
                <div
                  key={day.date}
                  className="flex-1 min-w-[38px] flex flex-col items-center gap-1.5 group h-full justify-end"
                  title={`${shortDate}: ${formatINR(day.revenue)} (${day.orders} orders)`}
                >
                  <span className="text-[10px] font-bold text-black opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                    ₹{Math.round(day.revenue).toLocaleString('en-IN')}
                  </span>
                  <div className="w-full max-w-[34px] bg-[#F5F5F7] rounded-t-md h-24 flex items-end overflow-hidden">
                    <div
                      className="w-full bg-black group-hover:bg-[#0071e3] transition-all rounded-t-md"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-[#86868b] whitespace-nowrap">{shortDate}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="bg-white rounded-2xl shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-[#d2d2d7]/50 overflow-hidden flex flex-col">
        {/* Tabs and Actions */}
        <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center border-b border-[#d2d2d7]/50 bg-gray-50/30 pr-0 lg:pr-4">
          <div className="flex overflow-x-auto hide-scrollbar">
            {[
              { id: 'sales', label: 'Sales & Products' },
              { id: 'wishlist', label: `Most Wishlisted (${mostWishlisted.length})` },
              { id: 'customers', label: 'Customers & Searches' },
              { id: 'carts', label: `Abandoned Carts (${abandonedCarts.length})` },
              { id: 'users', label: `All Users (${allUsers.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-5 py-4 text-sm font-semibold transition-colors border-b-2 whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'border-black text-black'
                    : 'border-transparent text-[#86868b] hover:text-black'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="px-6 pb-4 lg:px-0 lg:pb-0">
            {activeTab === 'carts' && abandonedCarts.length > 0 && (
              <button
                onClick={handleSendAllReminders}
                disabled={isSendingBulk}
                className="inline-flex w-full sm:w-auto justify-center items-center gap-2 px-4 py-2.5 bg-black text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                {isSendingBulk ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {isSendingBulk ? `Sending (${bulkProgress}/${bulkTotal})` : 'Send to All Carts (Max 50)'}
              </button>
            )}

            {activeTab === 'users' && allUsers.length > 0 && (
              <button
                onClick={() => setIsPromoModalOpen(true)}
                disabled={isSendingBulk}
                className="inline-flex w-full sm:w-auto justify-center items-center gap-2 px-4 py-2.5 bg-black text-white text-xs font-bold uppercase tracking-wider rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                {isSendingBulk ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {isSendingBulk ? `Sending (${bulkProgress}/${bulkTotal})` : 'Send Promo to All (Max 50)'}
              </button>
            )}
          </div>
        </div>

        {/* Tab Content */}
        <div className="overflow-x-auto">
          {activeTab === 'sales' && (
            <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Top Selling Products */}
              <div className="lg:col-span-2">
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#86868b] mb-4">
                  Top Selling Products ({metrics.topProducts.length})
                </h4>
                {metrics.topProducts.length === 0 ? (
                  <div className="p-12 text-center bg-[#FAFAFA] rounded-xl border border-[#d2d2d7]/40 text-sm text-[#86868b]">
                    No confirmed product sales in this time period.
                  </div>
                ) : (
                  <div className="border border-[#d2d2d7]/40 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F5F5F7]/70 border-b border-[#d2d2d7]/40 text-[10px] font-bold uppercase tracking-widest text-[#86868b]">
                          <th className="py-3 px-4">Product</th>
                          <th className="py-3 px-4">Category</th>
                          <th className="py-3 px-4 text-right">Units</th>
                          <th className="py-3 px-4 text-right">Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#d2d2d7]/30 text-sm">
                        {metrics.topProducts.slice(0, 20).map((prod) => (
                          <tr key={prod.id} className="hover:bg-[#FAFAFA]">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg bg-[#F5F5F7] overflow-hidden shrink-0 flex items-center justify-center border border-[#d2d2d7]/40">
                                  {prod.image ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={optimizeCloudinaryUrl(prod.image, 120)}
                                      alt={prod.name}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <Package className="w-4 h-4 text-[#86868b]" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="font-semibold text-black truncate max-w-[240px]" title={prod.name}>
                                    {prod.name}
                                  </div>
                                  <div className="text-[11px] text-[#86868b]">{prod.ordersCount} order(s)</div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-[#86868b] capitalize">{prod.category}</td>
                            <td className="py-3 px-4 text-right font-semibold text-black">{prod.unitsSold}</td>
                            <td className="py-3 px-4 text-right font-bold text-black">{formatINR(prod.revenue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Sales by Category */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#86868b] mb-4">
                  Sales by Category
                </h4>
                {metrics.categories.length === 0 ? (
                  <div className="p-12 text-center bg-[#FAFAFA] rounded-xl border border-[#d2d2d7]/40 text-sm text-[#86868b]">
                    No category data for this period.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {metrics.categories.map((cat) => {
                      const pct =
                        metrics.totalItemsRevenue > 0
                          ? (cat.revenue / metrics.totalItemsRevenue) * 100
                          : 0;
                      return (
                        <div key={cat.category} className="p-4 rounded-xl bg-[#FAFAFA] border border-[#d2d2d7]/40">
                          <div className="flex justify-between items-center text-sm mb-1.5">
                            <span className="font-semibold text-black capitalize">{cat.category}</span>
                            <span className="font-bold text-black">{formatINR(cat.revenue)}</span>
                          </div>
                          <div className="w-full h-2 bg-[#e5e5ea] rounded-full overflow-hidden mb-1.5">
                            <div
                              className="h-full bg-black rounded-full"
                              style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-[11px] text-[#86868b]">
                            <span>{cat.unitsSold} units sold</span>
                            <span>{pct.toFixed(1)}% of sales</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'wishlist' && (
            mostWishlisted.length === 0 ? (
              <div className="p-16 flex flex-col items-center justify-center text-center">
                <Heart className="w-12 h-12 text-gray-300 mb-4" />
                <h3 className="text-lg font-semibold text-black mb-1">No Saved Wishlist Items Yet</h3>
                <p className="text-sm text-[#86868b]">Products saved by customers will rank here automatically.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#d2d2d7]/50 text-[10px] font-bold uppercase tracking-widest text-[#86868b] bg-gray-50/50">
                    <th className="px-6 py-4 w-16">Rank</th>
                    <th className="px-6 py-4">Product</th>
                    <th className="px-6 py-4">Category</th>
                    <th className="px-6 py-4 text-right">Price</th>
                    <th className="px-6 py-4 text-right">Total Saves</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#d2d2d7]/30">
                  {mostWishlisted.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-6 py-4 font-bold text-sm text-[#86868b]">#{idx + 1}</td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-lg bg-[#F5F5F7] overflow-hidden shrink-0 flex items-center justify-center border border-[#d2d2d7]/40">
                            {item.image ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={optimizeCloudinaryUrl(item.image, 120)}
                                alt={item.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Package className="w-4 h-4 text-[#86868b]" />
                            )}
                          </div>
                          <span className="font-semibold text-black text-sm">{item.name}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-xs text-[#86868b] capitalize">{item.category}</td>
                      <td className="px-6 py-4 text-right text-sm font-medium text-black">{formatINR(item.price)}</td>
                      <td className="px-6 py-4 text-right">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">
                          <Heart className="w-3.5 h-3.5 fill-rose-600 text-rose-600" />
                          {item.saves}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {activeTab === 'customers' && (
            <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Returning vs New Customers */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#86868b] flex items-center gap-1.5">
                  <Repeat className="w-3.5 h-3.5" /> Returning vs New Buyers
                </h4>
                <div className="p-4 rounded-xl bg-[#FAFAFA] border border-[#d2d2d7]/40 space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-medium text-[#86868b]">Returning Buyer Orders</span>
                    <span className="text-sm font-bold text-black">
                      {metrics.returningOrdersCount} ({formatINR(metrics.returningRevenue)})
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-medium text-[#86868b]">First-Time Buyer Orders</span>
                    <span className="text-sm font-bold text-black">
                      {metrics.newOrdersCount} ({formatINR(metrics.newRevenue)})
                    </span>
                  </div>
                </div>

                <h4 className="text-xs font-bold uppercase tracking-widest text-[#86868b] pt-2 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" /> Top Ordering Cities &amp; States
                </h4>
                <div className="p-4 rounded-xl bg-[#FAFAFA] border border-[#d2d2d7]/40 space-y-2.5">
                  {metrics.topCities.length === 0 ? (
                    <p className="text-xs text-[#86868b]">No location data in this period.</p>
                  ) : (
                    metrics.topCities.map((c) => (
                      <div key={c.name} className="flex justify-between text-xs">
                        <span className="font-semibold text-black capitalize">{c.name}</span>
                        <span className="text-[#86868b]">{c.orders} orders • {formatINR(c.revenue)}</span>
                      </div>
                    ))
                  )}
                  {metrics.topStates.length > 0 && (
                    <div className="pt-2 border-t border-[#d2d2d7]/40 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#86868b]">Top States</div>
                      {metrics.topStates.slice(0, 5).map((s) => (
                        <div key={s.name} className="flex justify-between text-xs">
                          <span className="text-black capitalize">{s.name}</span>
                          <span className="text-[#86868b]">{s.orders} orders</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Top Search Queries */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#86868b] mb-4 flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5" /> Top Customer Searches
                </h4>
                {topSearches.length === 0 ? (
                  <div className="p-8 text-center bg-[#FAFAFA] rounded-xl border border-[#d2d2d7]/40 text-xs text-[#86868b]">
                    No search queries recorded yet.
                  </div>
                ) : (
                  <div className="border border-[#d2d2d7]/40 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#F5F5F7]/70 border-b border-[#d2d2d7]/40 text-[10px] font-bold uppercase tracking-widest text-[#86868b]">
                          <th className="py-2.5 px-4">Query</th>
                          <th className="py-2.5 px-4 text-right">Searches</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#d2d2d7]/30">
                        {topSearches.map((s) => (
                          <tr key={s.query}>
                            <td className="py-2.5 px-4 font-medium text-black">{s.query}</td>
                            <td className="py-2.5 px-4 text-right font-bold text-black">{s.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Zero Result Searches */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#86868b] mb-4">
                  Missed Demand (0-Result Searches)
                </h4>
                {zeroResultSearches.length === 0 ? (
                  <div className="p-8 text-center bg-[#FAFAFA] rounded-xl border border-[#d2d2d7]/40 text-xs text-[#86868b]">
                    No zero-result customer searches recorded.
                  </div>
                ) : (
                  <div className="border border-amber-200 bg-amber-50/40 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-amber-50 border-b border-amber-200 text-[10px] font-bold uppercase tracking-widest text-amber-800">
                          <th className="py-2.5 px-4">Searched Term</th>
                          <th className="py-2.5 px-4 text-right">0-Result Hits</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-200/50">
                        {zeroResultSearches.map((s) => (
                          <tr key={s.query}>
                            <td className="py-2.5 px-4 font-medium text-black">{s.query}</td>
                            <td className="py-2.5 px-4 text-right font-bold text-amber-800">{s.zeroResultCount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'carts' && (
            abandonedCarts.length === 0 ? (
              <div className="p-16 flex flex-col items-center justify-center text-center">
                <ShoppingBag className="w-12 h-12 text-gray-300 mb-4" />
                <h3 className="text-lg font-semibold text-black mb-1">No Active Carts</h3>
                <p className="text-sm text-[#86868b]">Users haven&apos;t left any items in their carts yet.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#d2d2d7]/50 text-[10px] font-bold uppercase tracking-widest text-[#86868b] bg-gray-50/50">
                    <th className="px-6 py-4">Customer Details</th>
                    <th className="px-6 py-4">Cart Contents</th>
                    <th className="px-6 py-4 text-right">Cart Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#d2d2d7]/30">
                  {abandonedCarts.map((cart) => (
                    <tr key={cart.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-6 py-4 align-top">
                        <div className="flex flex-col gap-1">
                          <div className="font-semibold text-black text-sm">{cart.name}</div>
                          <div className="flex items-center gap-1.5 text-xs text-[#86868b]">
                            <Mail className="w-3 h-3" />
                            {cart.email}
                          </div>
                          {cart.phone !== 'No Phone' && (
                            <div className="flex items-center gap-1.5 text-xs text-[#86868b]">
                              <Phone className="w-3 h-3" />
                              {cart.phone}
                            </div>
                          )}
                          {sentIds.has(cart.id) ? (
                            <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-green-600 bg-green-50 text-[10px] font-bold uppercase tracking-widest rounded-md w-fit animate-in zoom-in duration-300">
                              <CheckCircle2 className="w-3 h-3" />
                              Sent Successfully
                            </div>
                          ) : (
                            <button
                              onClick={() => handleSendReminder(cart)}
                              disabled={sendingIds.has(cart.id)}
                              className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-black text-white text-[10px] font-bold uppercase tracking-widest rounded-md hover:bg-gray-800 transition-colors w-fit disabled:opacity-70 disabled:cursor-not-allowed"
                            >
                              {sendingIds.has(cart.id) ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Mail className="w-3 h-3" />
                              )}
                              {sendingIds.has(cart.id) ? 'Sending...' : 'Send Reminder'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 align-top">
                        <div className="text-xs font-semibold text-black mb-2">
                          {cart.itemCount} item{cart.itemCount !== 1 ? 's' : ''}
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {cart.cart.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-2 text-xs">
                              <span className="w-5 h-5 rounded flex items-center justify-center bg-gray-100 text-[10px] font-bold shrink-0">
                                {item.quantity}x
                              </span>
                              <span className="text-gray-700 truncate max-w-[250px]">
                                {item.title} {item.size ? `(${item.size})` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-6 py-4 align-top text-right">
                        <div className="text-sm font-bold text-black bg-gray-100 inline-block px-3 py-1 rounded-full">
                          ₹{Number(cart.total || 0).toFixed(2)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {activeTab === 'users' && (
            allUsers.length === 0 ? (
              <div className="p-16 flex flex-col items-center justify-center text-center">
                <Users className="w-12 h-12 text-gray-300 mb-4" />
                <h3 className="text-lg font-semibold text-black mb-1">No Users Found</h3>
                <p className="text-sm text-[#86868b]">There are no registered users in the database yet.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#d2d2d7]/50 text-[10px] font-bold uppercase tracking-widest text-[#86868b] bg-gray-50/50">
                    <th className="px-6 py-4">User</th>
                    <th className="px-6 py-4">Contact</th>
                    <th className="px-6 py-4">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#d2d2d7]/30">
                  {allUsers.map((user) => (
                    <tr key={user.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 shrink-0">
                            <User className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="font-semibold text-black text-sm">{user.name}</div>
                            <div className="text-[10px] uppercase tracking-widest text-gray-400 mt-0.5">
                              ID: {user.id.substring(0, 8)}...
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-1.5 text-xs text-[#86868b]">
                            <Mail className="w-3.5 h-3.5" />
                            {user.email}
                          </div>
                          {user.phone !== 'No Phone' && (
                            <div className="flex items-center gap-1.5 text-xs text-[#86868b]">
                              <Phone className="w-3.5 h-3.5" />
                              {user.phone}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            user.role === 'admin_owner'
                              ? 'bg-purple-100 text-purple-700'
                              : user.role === 'admin_team'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {user.role.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
        </div>
      </div>

      {/* Promo Email Modal */}
      {isPromoModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          onClick={() => setIsPromoModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-lg overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#d2d2d7]/50 flex justify-between items-center bg-[#FAFAFA]">
              <div>
                <h3 className="text-lg font-semibold text-black">Send Promotional Email</h3>
                <p className="text-sm text-[#86868b]">Will be sent to max 50 registered users.</p>
              </div>
              <button
                onClick={() => setIsPromoModalOpen(false)}
                className="p-2 hover:bg-[#E5E5EA] rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-[#86868b]" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-black mb-1">Subject</label>
                <input
                  type="text"
                  placeholder="e.g. 50% Off Our New Collection!"
                  value={promoSubject}
                  onChange={(e) => setPromoSubject(e.target.value)}
                  className="w-full px-4 py-2 bg-white border border-[#d2d2d7] rounded-lg text-sm text-black placeholder-[#86868b] focus:outline-none focus:ring-2 focus:ring-[#0071e3] focus:border-transparent transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-black mb-1">Message</label>
                <textarea
                  placeholder="Type your beautiful message here. We will format it into a stunning House of Avira email template..."
                  value={promoMessage}
                  onChange={(e) => setPromoMessage(e.target.value)}
                  rows={6}
                  className="w-full px-4 py-2 bg-white border border-[#d2d2d7] rounded-lg text-sm text-black placeholder-[#86868b] focus:outline-none focus:ring-2 focus:ring-[#0071e3] focus:border-transparent transition-all resize-none"
                />
                <p className="text-xs text-[#86868b] mt-2">
                  A &quot;View Catalogue&quot; button linking to your catalogue will be automatically added at the bottom.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-[#FAFAFA] border-t border-[#d2d2d7]/50 flex justify-end gap-3">
              <button
                onClick={() => setIsPromoModalOpen(false)}
                className="px-4 py-2 text-sm font-semibold text-black bg-white border border-[#d2d2d7] rounded-lg hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSendPromo}
                disabled={!promoSubject || !promoMessage}
                className="inline-flex items-center gap-2 px-4 py-2 bg-black text-white text-sm font-semibold rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                Send Email
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
