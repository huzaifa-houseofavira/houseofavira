'use client';

import { useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, EyeOff, Check } from 'lucide-react';
import { auth, googleProvider, db } from '@/lib/firebase';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';

function GoogleGlyph({ className = 'w-[18px] h-[18px]' }) {
  return (
    <svg
      className={`${className} shrink-0`}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

function LiquidGlassButton({
  variant = 'obsidian',
  type = 'button',
  onClick,
  disabled = false,
  loading = false,
  children,
  className = '',
}) {
  const btnRef = useRef(null);
  const [spot, setSpot] = useState({ x: 50, y: 50, active: false });

  const handleMouseMove = (e) => {
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSpot({
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
      active: true,
    });
  };

  const isObsidian = variant === 'obsidian';

  return (
    <motion.button
      ref={btnRef}
      type={type}
      onClick={onClick}
      disabled={disabled}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setSpot((s) => ({ ...s, active: false }))}
      whileHover={disabled ? undefined : { y: -2, scale: 1.01 }}
      whileTap={disabled ? undefined : { scale: 0.975 }}
      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
      className={`group relative isolate overflow-hidden w-full h-[54px] rounded-full cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center transition-all duration-300 ${
        isObsidian
          ? 'bg-gradient-to-b from-[#2C1F23]/92 via-[#1A1316]/95 to-[#0D090B]/95 text-white border border-white/25 ring-1 ring-black/20 backdrop-blur-2xl backdrop-saturate-150 shadow-[0_18px_38px_-10px_rgba(24,2,8,0.48),0_4px_12px_-2px_rgba(0,0,0,0.22),inset_0_1.5px_1px_rgba(255,255,255,0.34),inset_0_-3px_8px_rgba(138,0,26,0.32)] hover:shadow-[0_22px_44px_-10px_rgba(138,0,26,0.45),0_6px_16px_rgba(0,0,0,0.25),inset_0_1.5px_1.5px_rgba(255,255,255,0.45),inset_0_-3px_10px_rgba(138,0,26,0.42)]'
          : 'bg-white/85 hover:bg-white/95 text-[#141112] border border-white/95 ring-1 ring-white/40 backdrop-blur-2xl backdrop-saturate-150 shadow-[0_16px_34px_-10px_rgba(24,2,8,0.24),0_2px_8px_rgba(0,0,0,0.06),inset_0_2px_1px_rgba(255,255,255,1),inset_0_-2px_6px_rgba(138,0,26,0.09)] hover:shadow-[0_20px_40px_-10px_rgba(24,2,8,0.3),inset_0_2px_1.5px_rgba(255,255,255,1),inset_0_-2px_8px_rgba(138,0,26,0.14)]'
      } ${className}`}
    >
      {/* Top optical liquid glass meniscus highlight */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-[4px] top-[2px] h-[46%] rounded-full ${
          isObsidian
            ? 'bg-gradient-to-b from-white/28 via-white/8 to-transparent'
            : 'bg-gradient-to-b from-white/95 via-white/35 to-transparent'
        }`}
      />

      {/* Interactive cursor-tracking specular refraction glow */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          background: isObsidian
            ? `radial-gradient(160px circle at ${spot.x}% ${spot.y}%, rgba(255,216,224,0.34), transparent 65%)`
            : `radial-gradient(160px circle at ${spot.x}% ${spot.y}%, rgba(138,0,26,0.12), transparent 65%)`,
        }}
      />

      {/* Diagonal mirror sheen sweep on hover */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -inset-y-4 -left-1/3 w-1/3 rotate-12 -translate-x-full group-hover:translate-x-[420%] transition-transform duration-1000 ease-out ${
          isObsidian
            ? 'bg-gradient-to-r from-transparent via-white/26 to-transparent'
            : 'bg-gradient-to-r from-transparent via-white/90 to-transparent'
        }`}
      />

      {/* Continuous liquid shimmer wave while loading */}
      {loading && (
        <motion.span
          aria-hidden="true"
          initial={{ x: '-120%' }}
          animate={{ x: '220%' }}
          transition={{ repeat: Infinity, duration: 1.35, ease: 'easeInOut' }}
          className={`pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 ${
            isObsidian
              ? 'bg-gradient-to-r from-transparent via-white/20 to-transparent'
              : 'bg-gradient-to-r from-transparent via-[#8A001A]/10 to-transparent'
          }`}
        />
      )}

      {/* Subtle bottom rim dispersion line */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-7 bottom-[1.5px] h-[1px] ${
          isObsidian
            ? 'bg-gradient-to-r from-transparent via-[#FF9EB0]/45 to-transparent'
            : 'bg-gradient-to-r from-transparent via-white to-transparent'
        }`}
      />

      <span className="relative z-10 flex items-center justify-center w-full px-6">
        {children}
      </span>
    </motion.button>
  );
}

const formStagger = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.06,
      delayChildren: 0.08,
    },
  },
};

const fieldFade = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] },
  },
};

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);

  // States for new Google users missing profile details
  const [showGoogleExtraForm, setShowGoogleExtraForm] = useState(false);
  const [googleUser, setGoogleUser] = useState(null);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');

  // Cursor-tracking surface reflection across the frosted liquid glass card
  const cardRef = useRef(null);
  const [cardSpot, setCardSpot] = useState({ x: 50, y: 20, active: false });

  const router = useRouter();

  const handleCardMouseMove = (e) => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    setCardSpot({
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
      active: true,
    });
  };

  const applySelectedPersistence = async () => {
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
    } catch {
      // Strict mobile WebViews may disallow runtime persistence changes cleanly
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setResetEmailSent(false);
    setLoading(true);
    try {
      await applySelectedPersistence();
      await signInWithEmailAndPassword(auth, email, password);
      router.push('/account');
    } catch {
      setError('Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!email) {
      setError('Please enter your email address first.');
      return;
    }
    setLoading(true);
    setError('');
    setResetEmailSent(false);
    try {
      await sendPasswordResetEmail(auth, email);
      setResetEmailSent(true);
    } catch (err) {
      setError(err.message || 'Failed to send reset email.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setLoading(true);
    try {
      await applySelectedPersistence();
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;

      const userDocRef = doc(db, 'users', user.uid);
      const userDocSnap = await getDoc(userDocRef);

      if (!userDocSnap.exists()) {
        setGoogleUser(user);
        setName(user.displayName || '');
        setShowGoogleExtraForm(true);
      } else {
        router.push('/account');
      }
    } catch (err) {
      console.error(
        'Google Sign-in error:',
        JSON.stringify({
          code: err.code,
          message: err.message,
          customData: err.customData,
          email: err.customData?.email,
        })
      );

      const code = err.code || '';
      const serverMsg = err.customData?._tokenResponse?.error?.message || '';

      setError(
        `Google Login failed [${code}]: ${err.message}` +
          (serverMsg ? ` | Server: ${serverMsg}` : '')
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleExtraSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const userDocRef = doc(db, 'users', googleUser.uid);
      let role = 'customer';
      const allowedAdminEmails = [
        'huzaifatabish9145@gmail.com',
        'houseofavira@gmail.com',
        'orders.houseofavira@gmail.com',
      ];
      if (allowedAdminEmails.includes(googleUser.email.toLowerCase())) {
        role = 'admin_owner';
      }

      await setDoc(userDocRef, {
        uid: googleUser.uid,
        name: name || googleUser.displayName || '',
        email: googleUser.email,
        role,
        phone: `+91 ${phone}`,
        instagramHandle: '',
        profilePicUrl: googleUser.photoURL || '',
        createdAt: serverTimestamp(),
      });

      router.push('/account');
    } catch (err) {
      console.error(err);
      setError('Failed to save profile details.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="relative flex-1 flex flex-col justify-between sm:justify-center min-h-[calc(100svh-84px)] overflow-hidden bg-[#B39595] px-7 pt-12 pb-10 sm:px-6 sm:py-14"
      style={{ fontFamily: 'var(--font-dm-sans), "DM Sans", sans-serif' }}
    >
      {/* Living Liquid Ambient Backdrop (No photo bg — Apple frosted dusty-crimson + stone mesh) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              'radial-gradient(115% 78% at 16% 22%, rgba(206, 140, 145, 0.92) 0%, rgba(188, 138, 142, 0.48) 48%, transparent 78%)',
              'radial-gradient(95% 85% at 94% 14%, rgba(216, 202, 202, 0.78) 0%, rgba(186, 168, 169, 0.35) 55%, transparent 82%)',
              'radial-gradient(120% 82% at 62% 92%, rgba(124, 102, 106, 0.92) 0%, rgba(154, 136, 138, 0.45) 55%, transparent 86%)',
            ].join(', '),
          }}
        />

        {/* Slow drifting organic glass light orbs */}
        <motion.div
          animate={{
            x: [0, 34, -18, 0],
            y: [0, -28, 22, 0],
            scale: [1, 1.08, 0.96, 1],
          }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -top-24 -left-20 w-[420px] h-[420px] rounded-full bg-[#8A001A]/28 blur-[90px]"
        />
        <motion.div
          animate={{
            x: [0, -28, 20, 0],
            y: [0, 26, -16, 0],
            scale: [1, 0.95, 1.06, 1],
          }}
          transition={{ duration: 19, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute top-[18%] -right-24 w-[400px] h-[400px] rounded-full bg-[#E5C9C7]/50 blur-[95px]"
        />
        <motion.div
          animate={{
            x: [0, 22, -26, 0],
            y: [0, -20, 24, 0],
            scale: [1, 1.05, 0.97, 1],
          }}
          transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -bottom-28 right-[12%] w-[440px] h-[440px] rounded-full bg-[#8A001A]/22 blur-[100px]"
        />
      </div>

      {/* Full-bleed frosted glass diffusion veil */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 backdrop-blur-[64px] backdrop-saturate-150 bg-white/[0.04]"
      />

      {/* Unified Apple Liquid-Glass Container (edge-to-edge on small mobile, floating frosted lens on tablet & desktop) */}
      <motion.div
        ref={cardRef}
        onMouseMove={handleCardMouseMove}
        onMouseLeave={() => setCardSpot((s) => ({ ...s, active: false }))}
        initial={{ opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 flex-1 sm:flex-initial w-full max-w-[380px] sm:max-w-[445px] mx-auto sm:my-auto flex flex-col justify-between sm:rounded-[38px] sm:bg-white/[0.11] sm:backdrop-blur-[42px] sm:backdrop-saturate-[165%] sm:border sm:border-white/35 sm:shadow-[0_32px_90px_-18px_rgba(40,4,12,0.34),0_8px_24px_rgba(0,0,0,0.08),inset_0_1.5px_1.5px_rgba(255,255,255,0.52),inset_0_-2px_12px_rgba(138,0,26,0.12)] sm:px-10 sm:py-11 sm:overflow-hidden"
      >
        {/* Top optical glass edge highlight & inner surface glaze (tablet/desktop lens) */}
        <span
          aria-hidden="true"
          className="hidden sm:block pointer-events-none absolute inset-x-10 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/80 to-transparent"
        />
        <span
          aria-hidden="true"
          className="hidden sm:block pointer-events-none absolute inset-0 bg-gradient-to-b from-white/[0.15] via-transparent to-black/[0.06]"
        />
        <span
          aria-hidden="true"
          className="hidden sm:block pointer-events-none absolute inset-0 transition-opacity duration-500"
          style={{
            opacity: cardSpot.active ? 1 : 0,
            background: `radial-gradient(300px circle at ${cardSpot.x}% ${cardSpot.y}%, rgba(255, 240, 242, 0.16), transparent 65%)`,
          }}
        />

        <motion.div
          variants={formStagger}
          initial="hidden"
          animate="visible"
          className="relative z-10 my-auto sm:my-0"
        >
          <motion.p
            variants={fieldFade}
            className="font-perandory text-[10px] uppercase tracking-[0.34em] text-white/80 mb-2.5"
          >
            House of Avira
          </motion.p>

          <AnimatePresence mode="wait">
            {showGoogleExtraForm ? (
              <motion.h1
                key="google-heading"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="font-perandory text-[34px] sm:text-[38px] leading-[1.08] tracking-[0.02em] text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.1)] mb-10"
              >
                Complete
                <br />
                <span className="font-aston-script text-[44px] sm:text-[50px] leading-[0.86] font-normal tracking-normal text-white">
                  your profile
                </span>
              </motion.h1>
            ) : (
              <motion.h1
                key="login-heading"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="font-perandory text-[34px] sm:text-[38px] leading-[1.08] tracking-[0.02em] text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.1)] mb-10"
              >
                Log into
                <br />
                your{' '}
                <span className="font-aston-script text-[46px] sm:text-[52px] leading-[0.82] font-normal tracking-normal text-white">
                  account
                </span>
              </motion.h1>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.25 }}
                className="mb-5 rounded-2xl border border-white/35 bg-[#8A001A]/65 backdrop-blur-xl px-4 py-2.5 text-[12.5px] font-medium text-white shadow-[0_8px_24px_-6px_rgba(138,0,26,0.45)]"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {resetEmailSent && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.25 }}
                className="mb-5 rounded-2xl border border-emerald-200/50 bg-emerald-700/45 backdrop-blur-xl px-4 py-2.5 text-[12.5px] font-medium text-white shadow-sm"
              >
                Password reset email sent! Check your inbox and spam folder.
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait">
            {showGoogleExtraForm ? (
              <motion.form
                key="google-extra-form"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.3 }}
                className="space-y-6"
                onSubmit={handleGoogleExtraSubmit}
              >
                <div className="group relative pb-2.5">
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full bg-transparent text-[15px] text-white placeholder:text-white/80 focus:outline-none"
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/50 group-hover:bg-white/70 transition-colors" />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-white shadow-[0_0_10px_rgba(255,255,255,0.7)] scale-x-0 group-focus-within:scale-x-100 origin-left transition-transform duration-300 ease-out" />
                </div>

                <div className="group relative flex items-center pb-2.5">
                  <span className="text-[14px] text-white/85 pr-3">+91</span>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) =>
                      setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    placeholder="Phone Number"
                    className="w-full bg-transparent text-[15px] text-white placeholder:text-white/80 focus:outline-none"
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/50 group-hover:bg-white/70 transition-colors" />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-white shadow-[0_0_10px_rgba(255,255,255,0.7)] scale-x-0 group-focus-within:scale-x-100 origin-left transition-transform duration-300 ease-out" />
                </div>

                <div className="pt-2">
                  <LiquidGlassButton
                    type="submit"
                    variant="obsidian"
                    disabled={loading}
                    loading={loading}
                  >
                    <span className="font-perandory text-[14px] tracking-[0.18em] uppercase">
                      {loading ? 'Saving...' : 'Complete Setup'}
                    </span>
                  </LiquidGlassButton>
                </div>
              </motion.form>
            ) : (
              <motion.form
                key="login-form"
                variants={formStagger}
                initial="hidden"
                animate="visible"
                className="space-y-6"
                onSubmit={handleLogin}
              >
                {/* Minimalist Hairline Email Field with Animated Liquid Focus Bar */}
                <motion.div variants={fieldFade} className="group relative pb-2.5">
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="Email Address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-transparent text-[15px] font-normal text-white placeholder:text-white/85 focus:outline-none"
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/50 group-hover:bg-white/70 transition-colors" />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-white shadow-[0_0_10px_rgba(255,255,255,0.75)] scale-x-0 group-focus-within:scale-x-100 origin-left transition-transform duration-300 ease-out" />
                </motion.div>

                {/* Minimalist Hairline Password Field + Eye Toggle + Inline Forgot? */}
                <motion.div
                  variants={fieldFade}
                  className="group relative flex items-center gap-2 pb-2.5"
                >
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex-1 min-w-0 bg-transparent text-[15px] font-normal text-white placeholder:text-white/85 focus:outline-none"
                  />
                  <motion.button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.88 }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="p-1 text-white/75 hover:text-white transition-colors cursor-pointer shrink-0"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4 stroke-[1.6]" />
                    ) : (
                      <Eye className="w-4 h-4 stroke-[1.6]" />
                    )}
                  </motion.button>
                  <motion.button
                    type="button"
                    onClick={handleResetPassword}
                    disabled={loading}
                    whileHover={{ x: 1 }}
                    whileTap={{ scale: 0.96 }}
                    className="text-[13px] font-medium text-white/90 hover:text-white transition-colors cursor-pointer shrink-0 pl-1"
                  >
                    Forgot?
                  </motion.button>
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/50 group-hover:bg-white/70 transition-colors" />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-white shadow-[0_0_10px_rgba(255,255,255,0.75)] scale-x-0 group-focus-within:scale-x-100 origin-left transition-transform duration-300 ease-out" />
                </motion.div>

                {/* Minimalist Spring Glass Remember Me Checkbox */}
                <motion.div variants={fieldFade} className="pt-0.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={rememberMe}
                    onClick={() => setRememberMe((prev) => !prev)}
                    className="inline-flex items-center gap-2.5 text-[12.5px] font-medium text-white/95 cursor-pointer select-none group"
                  >
                    <span
                      className={`w-[17px] h-[17px] rounded-[5px] flex items-center justify-center backdrop-blur-md transition-all duration-200 ${
                        rememberMe
                          ? 'bg-white text-[#7B5B5E] shadow-[0_2px_10px_rgba(255,255,255,0.35)]'
                          : 'bg-white/20 border border-white/60 text-transparent group-hover:bg-white/30'
                      }`}
                    >
                      <AnimatePresence initial={false}>
                        {rememberMe && (
                          <motion.span
                            key="check"
                            initial={{ scale: 0, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0, opacity: 0 }}
                            transition={{
                              type: 'spring',
                              stiffness: 520,
                              damping: 26,
                            }}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                    Remember me
                  </button>
                </motion.div>

                {/* Stacked Apple Liquid Glass Pill CTAs */}
                <motion.div variants={fieldFade} className="space-y-3.5 pt-2.5">
                  <LiquidGlassButton
                    type="submit"
                    variant="obsidian"
                    disabled={loading}
                    loading={loading}
                  >
                    <span className="font-perandory text-[14px] tracking-[0.2em] uppercase">
                      {loading ? 'Signing in...' : 'Log In'}
                    </span>
                  </LiquidGlassButton>

                  <LiquidGlassButton
                    type="button"
                    variant="crystal"
                    onClick={handleGoogleLogin}
                    disabled={loading}
                  >
                    <span className="flex items-center justify-center gap-2.5 text-[14px] font-semibold">
                      <GoogleGlyph className="w-[18px] h-[18px]" />
                      <span>Log in with Google</span>
                    </span>
                  </LiquidGlassButton>
                </motion.div>
              </motion.form>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Bottom Sign Up Link */}
        {!showGoogleExtraForm && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.38, duration: 0.4 }}
            className="relative z-10 w-full pt-8 sm:pt-9 text-center text-[12.5px] text-white/85"
          >
            Don&apos;t have an account?{' '}
            <Link
              prefetch={false}
              href="/auth/register"
              className="font-semibold text-white underline underline-offset-4 hover:text-white/80 transition-colors"
            >
              Sign Up
            </Link>
          </motion.p>
        )}
      </motion.div>
    </div>
  );
}
