import React, { useEffect, useState } from 'react';
import { useShop } from '../context/ShopContext';
import { readRecentlyViewed, recordRecentlyViewed } from '../lib/recentlyViewed';
import ProductCard from './ProductCard';

/** Remembers the product being viewed and shows the last few others. Hidden until there are some. */
export default function RecentlyViewed({ currentId }) {
  const { products } = useShop();
  const [ids] = useState(readRecentlyViewed);

  useEffect(() => {
    recordRecentlyViewed(currentId);
  }, [currentId]);

  const items = ids
    .filter((id) => id !== currentId)
    .map((id) => products.find((p) => p.id === id))
    .filter(Boolean)
    .slice(0, 4);
  if (!items.length) return null;

  return (
    <section className="pt-8 border-t border-neutral-200" aria-labelledby="recently-viewed">
      <h2 id="recently-viewed" className="text-xl sm:text-2xl font-black text-neutral-900 tracking-tight mb-5">
        Recently viewed
      </h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
        {items.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </section>
  );
}
