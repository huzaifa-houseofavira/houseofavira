import { create } from 'zustand';
import { auth, db } from '@/lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot, setDoc, collection, getDocs, query, where } from 'firebase/firestore';
import { trackAddToCart } from '@/lib/analytics';

const parsePrice = (val) => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const parsed = Number(val.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

const normalizeCartItem = (item) => {
  if (!item || typeof item !== 'object') return null;
  const qty = Number(item.quantity);
  return {
    ...item,
    id: item.id || item.cartItemId || 'unknown',
    cartItemId: item.cartItemId || `${item.id || 'item'}-${item.size || ''}-${item.color || ''}`,
    title: typeof item.title === 'string' ? item.title : String(item.title || item.name || 'Item'),
    price: parsePrice(item.price),
    quantity: Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 1,
    image: typeof item.image === 'string' ? item.image : null,
    availableSizes: Array.isArray(item.availableSizes) ? item.availableSizes : [],
  };
};

function computeCouponDiscount(coupon, subtotal) {
  if (!coupon || subtotal <= 0) return { discount: 0, valid: false };
  const minOrderValue = parsePrice(coupon.minOrderValue);
  const discountVal = parsePrice(coupon.discountValue ?? coupon.discount);
  if (minOrderValue > 0 && subtotal < minOrderValue) {
    return { discount: 0, valid: false, minOrderValue };
  }
  const discountType = coupon.discountType || coupon.type;
  let discount = discountType === 'percentage' ? subtotal * (discountVal / 100) : discountVal;
  discount = Number.isFinite(discount) ? Math.min(subtotal, Math.max(0, Math.round(discount * 100) / 100)) : 0;
  return { discount, valid: true };
}

const normalizeCart = (rawCart) => {
  if (!Array.isArray(rawCart)) return [];
  return rawCart.map(normalizeCartItem).filter(Boolean);
};

export const useCartStore = create((set, get) => ({
  cart: [],
  isOpen: false,
  loading: true,
  unsubscribe: null,
  appliedCoupon: null,
  discountAmount: 0,

  // UI Actions
  openCart: () => set({ isOpen: true }),
  closeCart: () => set({ isOpen: false }),
  toggleCart: () => set((state) => ({ isOpen: !state.isOpen })),

  initialize: () => {
    return onAuthStateChanged(auth, (user) => {
      // Clean up previous listener if it exists
      const { unsubscribe } = get();
      if (unsubscribe) {
        unsubscribe();
        set({ unsubscribe: null });
      }

      if (user) {
        // Set up real-time listener for the user's cart
        const userRef = doc(db, 'users', user.uid);
        const unsub = onSnapshot(userRef, (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            set({ 
              cart: normalizeCart(data.cart),
              loading: false
            });
            get().recalculateCoupon();
          } else {
            set({ cart: [], loading: false });
            get().recalculateCoupon();
          }
        }, (error) => {
          console.error("Error listening to cart:", error);
          set({ loading: false });
        });
        
        set({ unsubscribe: unsub });
      } else {
        // User logged out
        set({ cart: [], loading: false });
      }
    });
  },

  addToCart: async (product) => {
    const user = auth.currentUser;
    if (!user) {
      return false; 
    }

    const { cart } = get();
    const cartItemId = `${product.id}-${product.size || ''}-${product.color || ''}`;
    const existingItemIndex = cart.findIndex(item => (item.cartItemId || item.id) === cartItemId);
    
    let newCart = [...cart];
    
    if (existingItemIndex >= 0) {
      // Update quantity
      newCart[existingItemIndex] = {
        ...newCart[existingItemIndex],
        price: parsePrice(newCart[existingItemIndex].price),
        quantity: (Number(newCart[existingItemIndex].quantity) || 1) + 1
      };
    } else {
      // Add new item
      newCart.push({
        cartItemId,
        id: product.id,
        title: String(product.title || product.name || 'Item'),
        category: product.category || null,
        price: parsePrice(product.price),
        image: typeof (product.image || product.images?.[0]) === 'string' ? (product.image || product.images?.[0]) : null,
        size: product.size || null,
        color: product.color || null,
        quantity: Number(product.quantity) > 0 ? Math.floor(Number(product.quantity)) : 1,
        availableSizes: Array.isArray(product.availableSizes) ? product.availableSizes : []
      });
    }

    // Optimistic UI update
    set({ cart: newCart, isOpen: true }); // Open cart when item is added
    get().recalculateCoupon();

    trackAddToCart({
      id: product.id,
      name: product.title || product.name,
      category: product.category,
      price: parsePrice(product.price),
      color: product.color,
      size: product.size,
      quantity: Number(product.quantity) > 0 ? Math.floor(Number(product.quantity)) : 1,
    });

    // Persist to Firestore (never overwrite existing profile name with 'Unknown User')
    try {
      const userRef = doc(db, 'users', user.uid);
      const userUpdate = { cart: newCart };
      if (user.email) userUpdate.email = user.email;
      if (user.displayName) userUpdate.name = user.displayName;
      await setDoc(userRef, userUpdate, { merge: true });
    } catch (error) {
      console.error("Error updating cart:", error);
    }
    return true; // Success
  },

  updateQuantity: async (cartItemId, delta) => {
    const user = auth.currentUser;
    if (!user) return false;

    const { cart } = get();
    const existingItemIndex = cart.findIndex(item => (item.cartItemId || item.id) === cartItemId);
    
    if (existingItemIndex < 0) return false;

    let newCart = [...cart];
    const newQuantity = newCart[existingItemIndex].quantity + delta;

    if (newQuantity <= 0) {
      newCart.splice(existingItemIndex, 1);
    } else {
      newCart[existingItemIndex] = {
        ...newCart[existingItemIndex],
        quantity: newQuantity
      };
    }

    set({ cart: newCart });
    get().recalculateCoupon();

    try {
      const userRef = doc(db, 'users', user.uid);
      await setDoc(userRef, { cart: newCart }, { merge: true });
    } catch (error) {
      console.error("Error updating cart quantity:", error);
    }
    return true;
  },

  updateItemSize: async (oldCartItemId, newSize) => {
    const user = auth.currentUser;
    if (!user) return false;

    const { cart } = get();
    const existingItemIndex = cart.findIndex(item => (item.cartItemId || item.id) === oldCartItemId);
    
    if (existingItemIndex < 0) return false;

    let newCart = [...cart];
    const item = newCart[existingItemIndex];
    const newCartItemId = `${item.id}-${newSize}-${item.color || ''}`;

    // Check if new size already exists
    const duplicateIndex = newCart.findIndex(i => (i.cartItemId || i.id) === newCartItemId && i !== item);

    if (duplicateIndex >= 0) {
      // Merge quantities and remove old item
      newCart[duplicateIndex].quantity += item.quantity;
      newCart.splice(existingItemIndex, 1);
    } else {
      // Update size and cartItemId
      newCart[existingItemIndex] = {
        ...item,
        size: newSize,
        cartItemId: newCartItemId
      };
    }

    set({ cart: newCart });
    get().recalculateCoupon();

    try {
      const userRef = doc(db, 'users', user.uid);
      await setDoc(userRef, { cart: newCart }, { merge: true });
    } catch (error) {
      console.error("Error updating cart size:", error);
    }
    return true;
  },

  removeFromCart: async (cartItemId) => {
    const user = auth.currentUser;
    if (!user) return false;

    const { cart } = get();
    const newCart = cart.filter(item => (item.cartItemId || item.id) !== cartItemId);

    set({ cart: newCart });
    get().recalculateCoupon();

    try {
      const userRef = doc(db, 'users', user.uid);
      await setDoc(userRef, { cart: newCart }, { merge: true });
    } catch (error) {
      console.error("Error removing from cart:", error);
    }
    return true;
  },

  clearCart: async () => {
    const user = auth.currentUser;
    if (!user) return false;

    set({ cart: [] });
    get().recalculateCoupon();

    try {
      const userRef = doc(db, 'users', user.uid);
      await setDoc(userRef, { cart: [] }, { merge: true });
    } catch (error) {
      console.error("Error clearing cart:", error);
    }
    return true;
  },

  recalculateCoupon: () => {
    const { cart, appliedCoupon } = get();
    if (!appliedCoupon) return;

    const subtotal = cart.reduce((total, item) => total + (parsePrice(item?.price) * (Number(item?.quantity) || 1)), 0);
    const { discount, valid } = computeCouponDiscount(appliedCoupon, subtotal);
    if (!valid) {
      set({ appliedCoupon: null, discountAmount: 0 });
      return;
    }

    set({ discountAmount: discount });
  },

  applyCoupon: async (code) => {
    try {
      const normalized = String(code || '').trim().toUpperCase();
      if (!normalized) {
        return { success: false, message: 'Please enter a coupon code.' };
      }

      const q = query(collection(db, 'coupons'), where('code', '==', normalized), where('isActive', '==', true));
      const snapshot = await getDocs(q);
      
      if (snapshot.empty) {
        return { success: false, message: 'Invalid or inactive coupon code.' };
      }

      const coupon = { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
      const { cart } = get();
      const subtotal = cart.reduce((total, item) => total + (parsePrice(item?.price) * (Number(item?.quantity) || 1)), 0);
      const { discount, valid, minOrderValue } = computeCouponDiscount(coupon, subtotal);
      
      if (!valid) {
        return { success: false, message: `Minimum order value of ₹${minOrderValue} required.` };
      }

      set({ appliedCoupon: coupon, discountAmount: discount });
      return { success: true, message: 'Coupon applied successfully!' };
    } catch (error) {
      console.error("Error applying coupon:", error);
      return { success: false, message: 'An error occurred while applying the coupon.' };
    }
  },

  removeCoupon: () => set({ appliedCoupon: null, discountAmount: 0 })
}));
