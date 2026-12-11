'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Check, ArrowRight } from 'lucide-react';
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

function LoginEditorialCard() {
  return (
    <div className="w-full flex justify-center lg:justify-end">
      <div className="relative w-full max-w-[360px] sm:max-w-[400px] lg:max-w-[435px] aspect-[3/4] rounded-[30px] p-[3px] bg-gradient-to-br from-[#8A001A]/45 via-[#2D040C]/35 to-[#0D0204]/55 shadow-[0_24px_60px_-16px_rgba(74,0,15,0.28),0_10px_24px_-8px_rgba(0,0,0,0.14)]">
        <div className="relative w-full h-full rounded-[27px] overflow-hidden bg-[#1D0206]">
          <Image
            src="/images/login-hero.webp"
            alt="House of Avira Editorial"
            fill
            sizes="(max-width: 1024px) 92vw, 435px"
            loading="eager"
            unoptimized
            className="object-cover object-center select-none"
            draggable={false}
          />
          <div className="pointer-events-none absolute inset-0 rounded-[27px] ring-1 ring-inset ring-white/20 shadow-[inset_0_0_26px_rgba(14,1,4,0.45)]" />
        </div>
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
      // Some strict mobile WebViews disallow runtime persistence changes; continue cleanly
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
      className="relative flex-1 flex items-center justify-center bg-gradient-to-br from-[#FFFFFF] via-[#FDF9FA] to-[#F7ECEE] px-4 sm:px-8 lg:px-12 py-6 sm:py-8 lg:py-8 overflow-hidden"
      style={{ fontFamily: 'var(--font-dm-sans), "DM Sans", sans-serif' }}
    >
      {/* Subtle minimalist ambient crimson & ivory glow for authentic liquid glass refraction */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-[420px] h-[420px] rounded-full bg-[#8A001A]/[0.06] blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/4 w-[360px] h-[360px] rounded-full bg-[#8A001A]/[0.07] blur-3xl" />

      <div className="relative z-10 w-full max-w-[1060px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 xl:gap-14 items-center">
        {/* Left: Minimalist Form Column */}
        <div className="lg:col-span-6 w-full max-w-[410px] mx-auto lg:mx-0 lg:justify-self-center">
          <div className="mb-6">
            <span className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.26em] text-[#8A001A] mb-3">
              <span className="w-1.5 h-1.5 rounded-full bg-[#8A001A]" />
              House of Avira
            </span>

            {showGoogleExtraForm ? (
              <>
                <h1 className="text-[32px] sm:text-[38px] font-semibold tracking-[-0.03em] text-[#111111] leading-[1.12]">
                  Complete your <span className="font-serif italic font-normal text-[#8A001A]">Profile</span>
                </h1>
                <p className="mt-2 text-sm text-[#736D6E]">
                  Just a few details to finish setting up your account.
                </p>
              </>
            ) : (
              <>
                <h1 className="text-[34px] sm:text-[40px] font-semibold tracking-[-0.03em] text-[#111111] leading-[1.12]">
                  Welcome <span className="font-serif italic font-normal text-[#8A001A]">Back!</span>
                </h1>
                <p className="mt-2 text-sm text-[#736D6E]">
                  Sign in to your account
                </p>
              </>
            )}
          </div>

          {error && (
            <div className="mb-5 rounded-2xl border border-[#8A001A]/20 bg-[#8A001A]/[0.06] px-4 py-3 text-[13px] font-medium text-[#8A001A] backdrop-blur-md">
              {error}
            </div>
          )}

          {resetEmailSent && (
            <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-[13px] font-medium text-emerald-800 backdrop-blur-md">
              Password reset email sent! Please check your inbox and spam folder.
            </div>
          )}

          {showGoogleExtraForm ? (
            <form className="space-y-5" onSubmit={handleGoogleExtraSubmit}>
              <div>
                <label className="block text-[12px] font-medium text-[#3F3B3C] mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  className="block w-full h-12 px-4 rounded-xl border border-black/12 bg-white/85 backdrop-blur-sm text-[14px] text-[#111111] placeholder:text-[#A39E9F] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none focus:border-[#8A001A] focus:ring-4 focus:ring-[#8A001A]/[0.08] transition-all"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#3F3B3C] mb-1.5">
                  Phone Number
                </label>
                <div className="flex">
                  <span className="inline-flex items-center justify-center w-[76px] h-12 px-3 rounded-l-xl border border-r-0 border-black/12 bg-black/[0.025] text-[13px] font-medium text-[#3F3B3C]">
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
                    className="block w-full h-12 px-4 rounded-r-xl border border-black/12 bg-white/85 backdrop-blur-sm text-[14px] text-[#111111] placeholder:text-[#A39E9F] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none focus:border-[#8A001A] focus:ring-4 focus:ring-[#8A001A]/[0.08] transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group relative overflow-hidden w-full h-[52px] rounded-2xl border border-[#B84A5E]/35 bg-gradient-to-b from-[#9E001F]/92 via-[#8A001A]/95 to-[#630013] text-white text-[14px] font-semibold tracking-wide backdrop-blur-2xl shadow-[0_14px_28px_-8px_rgba(138,0,26,0.42),inset_0_1.5px_1px_rgba(255,255,255,0.42),inset_0_-2px_6px_rgba(40,0,8,0.35)] hover:brightness-110 active:scale-[0.985] transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <span className="pointer-events-none absolute inset-x-1 top-[1px] h-[46%] rounded-t-2xl bg-gradient-to-b from-white/35 via-white/10 to-transparent" />
                <span className="relative z-10 flex items-center gap-2">
                  {loading ? 'Saving...' : 'Complete Setup'}
                  {!loading && <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />}
                </span>
              </button>
            </form>
          ) : (
            <>
              <form className="space-y-4" onSubmit={handleLogin}>
                <div>
                  <label className="block text-[12px] font-medium text-[#3F3B3C] mb-1.5">
                    Your Email Address
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="block w-full h-12 px-4 rounded-xl border border-black/12 bg-white/85 backdrop-blur-sm text-[14px] text-[#111111] placeholder:text-[#A39E9F] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none focus:border-[#8A001A] focus:ring-4 focus:ring-[#8A001A]/[0.08] transition-all"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-[#3F3B3C] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="block w-full h-12 pl-4 pr-11 rounded-xl border border-black/12 bg-white/85 backdrop-blur-sm text-[14px] text-[#111111] placeholder:text-[#A39E9F] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none focus:border-[#8A001A] focus:ring-4 focus:ring-[#8A001A]/[0.08] transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#8B8586] hover:text-[#111111] hover:bg-black/[0.04] transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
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
                    className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[#3F3B3C] cursor-pointer select-none group"
                  >
                    <span
                      className={`w-4 h-4 rounded-[5px] flex items-center justify-center border transition-all ${
                        rememberMe
                          ? 'bg-[#8A001A] border-[#8A001A] text-white shadow-[0_2px_6px_rgba(138,0,26,0.28)]'
                          : 'bg-white border-black/20 group-hover:border-[#8A001A]/60'
                      }`}
                    >
                      {rememberMe && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    Remember Me
                  </button>

                  <button
                    type="button"
                    onClick={handleResetPassword}
                    disabled={loading}
                    className="text-[12.5px] font-medium text-[#736D6E] hover:text-[#8A001A] transition-colors cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>

                {/* Primary iPhone Liquid Glassmorphism CTA */}
                <button
                  type="submit"
                  disabled={loading}
                  className="group relative overflow-hidden w-full h-[52px] rounded-2xl border border-[#B84A5E]/35 bg-gradient-to-b from-[#9E001F]/92 via-[#8A001A]/95 to-[#630013] text-white text-[14px] font-semibold tracking-wide backdrop-blur-2xl shadow-[0_14px_28px_-8px_rgba(138,0,26,0.42),0_4px_10px_-2px_rgba(0,0,0,0.12),inset_0_1.5px_1px_rgba(255,255,255,0.45),inset_0_-2px_6px_rgba(40,0,8,0.35)] hover:brightness-110 active:scale-[0.985] transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center"
                >
                  <span className="pointer-events-none absolute inset-x-1 top-[1px] h-[46%] rounded-t-2xl bg-gradient-to-b from-white/35 via-white/10 to-transparent" />
                  <span className="relative z-10">
                    {loading ? 'Signing in...' : 'Login'}
                  </span>
                </button>
              </form>

              {/* Divider */}
              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-black/[0.08]" />
                </div>
                <div className="relative flex justify-center">
                  <span className="px-3 bg-[#FDFBFA] text-[11px] font-medium text-[#9A9495]">
                    Instant Login
                  </span>
                </div>
              </div>

              {/* Secondary iPhone Frosted Liquid Glassmorphism CTA */}
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="relative overflow-hidden w-full h-[50px] rounded-2xl border border-[#8A001A]/15 hover:border-[#8A001A]/30 bg-gradient-to-b from-white/95 via-white/80 to-[#F6ECEE]/85 backdrop-blur-2xl text-[14px] font-medium text-[#1A1818] shadow-[0_10px_26px_-8px_rgba(138,0,26,0.14),0_2px_6px_rgba(0,0,0,0.05),inset_0_1.5px_1px_rgba(255,255,255,1),inset_0_-1.5px_4px_rgba(138,0,26,0.08)] active:scale-[0.985] transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2.5"
              >
                <span className="pointer-events-none absolute inset-x-1 top-[1px] h-[46%] rounded-t-2xl bg-gradient-to-b from-white/80 via-white/25 to-transparent" />
                <svg
                  className="relative z-10 w-[18px] h-[18px]"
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
                <span className="relative z-10">Continue with Google</span>
              </button>

              {/* Register link */}
              <p className="mt-7 text-center text-[13px] text-[#736D6E]">
                Don&apos;t have any account?{' '}
                <Link
                  prefetch={false}
                  href="/auth/register"
                  className="font-semibold text-[#8A001A] hover:text-[#660013] transition-colors"
                >
                  Register Now
                </Link>
              </p>
            </>
          )}
        </div>

        {/* Right: Minimalist Smooth Edgy Border Image */}
        <div className="lg:col-span-6">
          <LoginEditorialCard />
        </div>
      </div>
    </div>
  );
}
