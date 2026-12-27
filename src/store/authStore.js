import { create } from 'zustand';
import { auth, db } from '@/lib/firebase';
import { onAuthStateChanged, signOut as firebaseSignOut, updateProfile } from 'firebase/auth';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { isAllowedAdminEmail } from '@/lib/admin-config';

export const useAuthStore = create((set, get) => ({
  user: null,
  role: null, // 'customer', 'admin_owner', 'admin_team'
  loading: true,
  
  initialize: () => {
    return onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        const computedRole = isAllowedAdminEmail(firebaseUser.email) ? 'admin_owner' : 'customer';
        // Fetch user document from Firestore for profile details (role always derived deterministically)
        try {
          const userDocRef = doc(db, 'users', firebaseUser.uid);
          const userDocSnap = await getDoc(userDocRef);
          
          if (userDocSnap.exists()) {
            const userData = userDocSnap.data();
            set({ 
              user: { uid: firebaseUser.uid, email: firebaseUser.email, ...userData }, 
              role: computedRole,
              loading: false 
            });
          } else {
            set({ 
              user: { 
                uid: firebaseUser.uid, 
                email: firebaseUser.email,
                name: firebaseUser.displayName || '',
              }, 
              role: computedRole,
              loading: false 
            });
          }
        } catch (error) {
          console.error("Error fetching user data:", error);
          set({ user: firebaseUser, role: computedRole, loading: false });
        }
      } else {
        set({ user: null, role: null, loading: false });
      }
    });
  },
  
  signOut: async () => {
    try {
      await firebaseSignOut(auth);
      set({ user: null, role: null });
    } catch (error) {
      console.error("Error signing out:", error);
    }
  },

  updateUser: async (updates) => {
    try {
      const { user } = get();
      if (!user) return;

      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, updates);

      if (updates.name && auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: updates.name });
      }

      set({ user: { ...user, ...updates } });
    } catch (error) {
      console.error("Error updating user:", error);
      throw error;
    }
  }
}));
