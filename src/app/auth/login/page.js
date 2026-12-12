'use client';

import { useState, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Eye, EyeOff, ArrowRight, Mail, Lock, Check } from 'lucide-react';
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

function LiquidGlassActionButton({
  variant = 'primary',
  type = 'button',
  onClick,
  disabled = false,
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

  const isPrimary = variant === 'primary';

  return (
    <motion.button
      ref={btnRef}
      type={type}
      onClick={onClick}
      disabled={disabled}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setSpot((s) => ({ ...s, active: false }))}
      whileHover={disabled ? undefined : { y: -1 }}
      whileTap={disabled ? undefined : { scale: 0.982 }}
      transition={{ type: 'spring', stiffness: 450, damping: 30 }}
      className={`group relative isolate overflow-hidden w-full h-[54px] rounded-full cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed flex items-center justify-center transition-all duration-300 ${
        isPrimary
          ? 'bg-gradient-to-b from-[#A30020]/90 via-[#8A001A]/95 to-[#54000F]/95 text-white border border-white/25 backdrop-blur-2xl shadow-[0_18px_36px_-10px_rgba(138,0,26,0.52),0_4px_12px_-2px_rgba(0,0,0,0.18),inset_0_1.5px_1px_rgba(255,255,255,0.55),inset_0_-2px_6px_rgba(32,0,6,0.5)] hover:shadow-[0_22px_42px_-10px_rgba(138,0,26,0.65),inset_0_1.5px_1.5px_rgba(255,255,255,0.7),inset_0_-2px_6px_rgba(32,0,6,0.5)]'
          : 'bg-white/45 hover:bg-white/65 text-[#141112] border border-white/85 ring-1 ring-[#8A001A]/[0.12] backdrop-blur-2xl backdrop-saturate-150 shadow-[0_12px_30px_-10px_rgba(24,0,6,0.14),0_2px_8px_rgba(0,0,0,0.04),inset_0_1.5px_1px_rgba(255,255,255,0.98),inset_0_-2px_5px_rgba(138,0,26,0.07)]'
      } ${className}`}
    >
      {/* Top curved Apple liquid-glass specular dome highlight */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-[3px] top-[2px] h-[48%] rounded-full ${
          isPrimary
            ? 'bg-gradient-to-b from-white/38 via-white/10 to-transparent'
            : 'bg-gradient-to-b from-white/95 via-white/35 to-transparent'
        }`}
      />

      {/* Interactive cursor-tracking optical glass refraction */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          background: isPrimary
            ? `radial-gradient(150px circle at ${spot.x}% ${spot.y}%, rgba(255,225,232,0.38), transparent 65%)`
            : `radial-gradient(160px circle at ${spot.x}% ${spot.y}%, rgba(138,0,26,0.11), transparent 65%)`,
        }}
      />

      {/* Smooth crystal glint sweep on hover */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -inset-y-4 -left-1/3 w-1/3 rotate-12 -translate-x-full group-hover:translate-x-[420%] transition-transform duration-1000 ease-out ${
          isPrimary
            ? 'bg-gradient-to-r from-transparent via-white/30 to-transparent'
            : 'bg-gradient-to-r from-transparent via-white/85 to-transparent'
        }`}
      />

      {/* Bottom subtle inner rim glow */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-6 bottom-[1px] h-[1px] ${
          isPrimary
            ? 'bg-gradient-to-r from-transparent via-[#FF9EB0]/45 to-transparent'
            : 'bg-gradient-to-r from-transparent via-white/90 to-transparent'
        }`}
      />

      <span className="relative z-10 flex items-center justify-center w-full px-5">
        {children}
      </span>
    </motion.button>
  );
}

function LoginEditorialCard() {
  return (
    <div className="relative w-full h-full aspect-[3/4] max-w-[420px] lg:max-w-none mx-auto rounded-[26px] p-[2px] bg-gradient-to-br from-[#8A001A]/40 via-[#2E060E]/35 to-black/50 shadow-[0_24px_60px_-18px_rgba(74,0,15,0.3)]">
      <div className="relative w-full h-full rounded-[24px] overflow-hidden bg-[#180205]">
        <Image
          src="/images/login-hero.webp"
          alt="House of Avira Editorial"
          fill
          sizes="(max-width: 1024px) 92vw, 420px"
          loading="eager"
          unoptimized
          className="object-cover object-center select-none"
          draggable={false}
        />
        <div className="pointer-events-none absolute inset-0 rounded-[24px] ring-1 ring-inset ring-white/15 shadow-[inset_0_0_28px_rgba(12,1,3,0.45)]" />
      </div>
    </div>
  );
}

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

  const router = useRouter();

  const applySelectedPersistence = async () => {
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
    } catch {
      // Strict mobile WebViews may disallow switching persistence cleanly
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
      className="relative flex-1 flex items-center justify-center bg-[#F7F4F4] px-4 sm:px-8 py-6 sm:py-8 overflow-hidden"
      style={{ fontFamily: 'var(--font-dm-sans), "DM Sans", sans-serif' }}
    >
      {/* Subtle architectural gallery ambient wash */}
      <div className="pointer-events-none absolute top-0 left-1/4 w-[520px] h-[520px] rounded-full bg-[#8A001A]/[0.04] blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 right-1/4 w-[440px] h-[440px] rounded-full bg-[#680014]/[0.05] blur-3xl" />

      {/* Unified Minimalist Bento Container */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-[920px] mx-auto rounded-[34px] bg-white/95 backdrop-blur-xl border border-black/[0.06] shadow-[0_32px_90px_-24px_rgba(32,0,8,0.12),0_4px_16px_rgba(0,0,0,0.03)] p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
      >
        {/* Left: Sleek Minimalist Form Panel */}
        <div className="relative lg:col-span-6 flex flex-col justify-center px-5 sm:px-8 lg:px-9 py-6 sm:py-7 rounded-[26px] overflow-hidden">
          {/* Silk-crimson refraction aura layered behind the glass buttons */}
          <div className="pointer-events-none absolute -bottom-10 left-1/2 -translate-x-1/2 w-[320px] h-[190px] rounded-full bg-gradient-to-tr from-[#8A001A]/20 via-[#E08A9A]/24 to-[#8A001A]/12 blur-2xl" />

          <div className="relative z-10 w-full max-w-[370px] mx-auto">
            {/* Editorial Eyebrow */}
            <div className="flex items-center gap-2.5 mb-3">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#8A001A] shadow-[0_0_8px_rgba(138,0,26,0.65)]" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#8A001A]">
                House of Avira
              </span>
            </div>

            {showGoogleExtraForm ? (
              <div className="mb-6">
                <h1 className="font-serif text-[34px] sm:text-[38px] font-normal tracking-[-0.02em] text-[#111111] leading-[1.08]">
                  Complete <span className="italic text-[#8A001A]">Profile</span>
                </h1>
                <p className="mt-1.5 text-[13.5px] text-[#787172]">
                  Add your phone number to finish setting up your account.
                </p>
              </div>
            ) : (
              <div className="mb-6">
                <h1 className="font-serif text-[36px] sm:text-[40px] font-normal tracking-[-0.02em] text-[#111111] leading-[1.08]">
                  Welcome <span className="italic text-[#8A001A]">Back</span>
                </h1>
                <p className="mt-1.5 text-[13.5px] text-[#787172]">
                  Sign in to access your saved wardrobe &amp; orders.
                </p>
              </div>
            )}

            {error && (
              <div className="mb-4 rounded-2xl border border-[#8A001A]/20 bg-[#8A001A]/[0.06] px-4 py-2.5 text-[12.5px] font-medium text-[#8A001A]">
                {error}
              </div>
            )}

            {resetEmailSent && (
              <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-2.5 text-[12.5px] font-medium text-emerald-800">
                Password reset email sent! Check your inbox and spam folder.
              </div>
            )}

            {showGoogleExtraForm ? (
              <form className="space-y-4" onSubmit={handleGoogleExtraSubmit}>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6465] mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    className="block w-full h-12 px-4 rounded-2xl border border-black/[0.08] bg-[#F7F5F5]/80 focus:bg-white text-[14px] text-[#111111] placeholder:text-[#A39B9C] focus:outline-none focus:border-[#8A001A]/45 focus:ring-4 focus:ring-[#8A001A]/[0.07] transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6465] mb-1.5">
                    Phone Number
                  </label>
                  <div className="flex">
                    <span className="inline-flex items-center justify-center w-[72px] h-12 px-3 rounded-l-2xl border border-r-0 border-black/[0.08] bg-black/[0.03] text-[13px] font-semibold text-[#3F3B3C]">
                      +91
                    </span>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) =>
                        setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                      }
                      placeholder="1234567890"
                      className="block w-full h-12 px-4 rounded-r-2xl border border-black/[0.08] bg-[#F7F5F5]/80 focus:bg-white text-[14px] text-[#111111] placeholder:text-[#A39B9C] focus:outline-none focus:border-[#8A001A]/45 focus:ring-4 focus:ring-[#8A001A]/[0.07] transition-all"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <LiquidGlassActionButton
                    type="submit"
                    variant="primary"
                    disabled={loading}
                  >
                    <span className="flex items-center justify-between w-full">
                      <span className="text-[14px] font-semibold tracking-wide">
                        {loading ? 'Saving...' : 'Complete Setup'}
                      </span>
                      <span className="w-8 h-8 rounded-full bg-white/18 border border-white/25 flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
                        <ArrowRight className="w-4 h-4 text-white" />
                      </span>
                    </span>
                  </LiquidGlassActionButton>
                </div>
              </form>
            ) : (
              <>
                <form className="space-y-3.5" onSubmit={handleLogin}>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6465] mb-1.5">
                      Email Address
                    </label>
                    <div className="relative flex items-center rounded-2xl border border-black/[0.08] bg-[#F7F5F5]/85 hover:bg-[#F7F5F5] focus-within:bg-white focus-within:border-[#8A001A]/45 focus-within:shadow-[0_0_0_4px_rgba(138,0,26,0.06)] transition-all">
                      <Mail className="w-4 h-4 text-[#9A9192] ml-4 shrink-0 stroke-[1.6]" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="name@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full h-12 px-3 bg-transparent text-[14px] text-[#111111] placeholder:text-[#A39B9C] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6465] mb-1.5">
                      Password
                    </label>
                    <div className="relative flex items-center rounded-2xl border border-black/[0.08] bg-[#F7F5F5]/85 hover:bg-[#F7F5F5] focus-within:bg-white focus-within:border-[#8A001A]/45 focus-within:shadow-[0_0_0_4px_rgba(138,0,26,0.06)] transition-all">
                      <Lock className="w-4 h-4 text-[#9A9192] ml-4 shrink-0 stroke-[1.6]" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full h-12 pl-3 pr-11 bg-transparent text-[14px] text-[#111111] placeholder:text-[#A39B9C] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 p-2 rounded-xl text-[#8E8687] hover:text-[#111111] hover:bg-black/[0.04] transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4 stroke-[1.75]" />
                        ) : (
                          <Eye className="w-4 h-4 stroke-[1.75]" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Remember Me & Forgot Password */}
                  <div className="flex items-center justify-between pt-0.5 pb-2">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={rememberMe}
                      onClick={() => setRememberMe((prev) => !prev)}
                      className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[#4A4445] cursor-pointer select-none group"
                    >
                      <span
                        className={`w-4 h-4 rounded-[5px] flex items-center justify-center border transition-all ${
                          rememberMe
                            ? 'bg-[#8A001A] border-[#8A001A] text-white shadow-[0_2px_6px_rgba(138,0,26,0.3)]'
                            : 'bg-white border-black/20 group-hover:border-[#8A001A]/60'
                        }`}
                      >
                        {rememberMe && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>
                      Remember me
                    </button>

                    <button
                      type="button"
                      onClick={handleResetPassword}
                      disabled={loading}
                      className="text-[12.5px] font-medium text-[#787172] hover:text-[#8A001A] transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>

                  {/* Crazy Button #1: Reactive Crimson iPhone Liquid Glass Pill */}
                  <LiquidGlassActionButton
                    type="submit"
                    variant="primary"
                    disabled={loading}
                  >
                    <span className="flex items-center justify-between w-full">
                      <span className="pl-2 text-[14px] font-semibold tracking-wide">
                        {loading ? 'Signing in...' : 'Sign In'}
                      </span>
                      <span className="w-8 h-8 rounded-full bg-white/18 border border-white/30 shadow-[inset_0_1px_0.5px_rgba(255,255,255,0.45)] flex items-center justify-center group-hover:translate-x-0.5 group-hover:bg-white/25 transition-all">
                        <ArrowRight className="w-4 h-4 text-white" />
                      </span>
                    </span>
                  </LiquidGlassActionButton>
                </form>

                {/* Minimalist Hairline Divider */}
                <div className="relative my-5 flex items-center gap-3">
                  <div className="flex-1 h-px bg-gradient-to-r from-transparent via-black/10 to-black/10" />
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[#9A9192]">
                    or
                  </span>
                  <div className="flex-1 h-px bg-gradient-to-l from-transparent via-black/10 to-black/10" />
                </div>

                {/* Crazy Button #2: Translucent Frosted iPhone Liquid Glass Pill */}
                <LiquidGlassActionButton
                  type="button"
                  variant="glass"
                  onClick={handleGoogleLogin}
                  disabled={loading}
                >
                  <span className="flex items-center justify-between w-full">
                    <span className="flex items-center gap-2.5 pl-1">
                      <svg
                        className="w-[18px] h-[18px] shrink-0"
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
                      <span className="text-[13.5px] font-semibold tracking-tight text-[#141112]">
                        Continue with Google
                      </span>
                    </span>
                    <span className="w-8 h-8 rounded-full bg-black/[0.045] border border-black/[0.06] flex items-center justify-center group-hover:translate-x-0.5 group-hover:bg-[#8A001A]/[0.08] transition-all">
                      <ArrowRight className="w-3.5 h-3.5 text-[#3F3B3C] group-hover:text-[#8A001A] transition-colors" />
                    </span>
                  </span>
                </LiquidGlassActionButton>

                <p className="mt-6 text-center text-[12.5px] text-[#787172]">
                  New to House of Avira?{' '}
                  <Link
                    prefetch={false}
                    href="/auth/register"
                    className="font-semibold text-[#8A001A] hover:underline underline-offset-4 transition-all"
                  >
                    Create Account
                  </Link>
                </p>
              </>
            )}
          </div>
        </div>

        {/* Right: Framed Editorial Card */}
        <div className="lg:col-span-6">
          <LoginEditorialCard />
        </div>
      </motion.div>
    </div>
  );
}
