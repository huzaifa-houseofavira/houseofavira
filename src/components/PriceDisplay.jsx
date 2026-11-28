'use client';

import { useEffect, useState } from 'react';

function parseSafePrice(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export default function PriceDisplay({ basePrice, className }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const safePrice = parseSafePrice(basePrice);

  // To prevent hydration errors, return the base INR price before mount.
  if (!mounted) {
    return <span className={className}>₹{safePrice.toFixed(2)}</span>;
  }

  let formattedPrice;
  try {
    formattedPrice = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
    }).format(safePrice);
  } catch (e) {
    formattedPrice = `₹${safePrice.toFixed(2)}`;
  }

  return <span className={className}>{formattedPrice}</span>;
}
