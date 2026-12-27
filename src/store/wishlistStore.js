import { create } from 'zustand';
import { auth, db } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { trackAddToWishlist } from '@/lib/analytics';

function toCompactWishlistItem(product) {
  if (!product || !product.id) return null;
  const primaryImg = product.imageUrl || (Array.isArray(product.images) ? product.images[0] : null) || null;
  return {
    id: product.id,
    slug: product.slug || product.id,
    name: product.name || product.title || 'Product',
    title: product.title || product.name || 'Product',
    price: Number(product.price) || 0,
    ...(product.compareAtPrice ? { compareAtPrice: Number(product.compareAtPrice) } : {}),
    imageUrl: primaryImg,
    images: Array.isArray(product.images) && product.images.length > 0 ? [product.images[0]] : (primaryImg ? [primaryImg] : []),
    category: product.category || '',
    badge: product.badge || '',
    inStock: product.inStock !== false,
    swatches: Array.isArray(product.swatches) ? product.swatches.slice(0, 5) : [],
  };
}

export const useWishlistStore = create((set, get) => ({
  wishlist: [],
  loading: true,
  unsubscribe: null,

  initialize: () => {
    return onAuthStateChanged(auth, (user) => {
      // Clean up previous listener if it exists
      const { unsubscribe } = get();
      if (unsubscribe) {
        unsubscribe();
        set({ unsubscribe: null });
      }

      if (user) {
        // Set up real-time listener for the user's wishlist
        const userRef = doc(db, 'users', user.uid);
        const unsub = onSnapshot(userRef, (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            set({ 
              wishlist: Array.isArray(data.wishlist) ? data.wishlist : [],
              loading: false
            });
          } else {
            set({ wishlist: [], loading: false });
          }
        }, (error) => {
          console.error("Error listening to wishlist:", error);
          set({ loading: false });
        });
        
        set({ unsubscribe: unsub });
      } else {
        // User logged out
        set({ wishlist: [], loading: false });
      }
    });
  },

  toggleWishlist: async (product) => {
    const user = auth.currentUser;
    if (!user) {
      // Return false if user needs to login
      return false; 
    }

    if (!product?.id) return false;

    const { wishlist } = get();
    // Match by product ID (never fragile full-object equality)
    const isWishlisted = wishlist.some(item => item.id === product.id);
    
    let nextWishlist;
    if (isWishlisted) {
      nextWishlist = wishlist.filter(item => item.id !== product.id);
    } else {
      const compactItem = toCompactWishlistItem(product);
      if (!compactItem) return false;
      nextWishlist = [...wishlist, compactItem];
      trackAddToWishlist(product);
    }

    // Optimistic UI update
    set({ wishlist: nextWishlist });

    // Persist by replacing normalized array via setDoc(..., { merge: true })
    try {
      const userRef = doc(db, 'users', user.uid);
      await setDoc(userRef, { wishlist: nextWishlist }, { merge: true });
    } catch (error) {
      console.error("Error updating wishlist:", error);
    }
    return true;
  }
}));
