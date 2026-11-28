'use client';

import React, { forwardRef } from 'react';

type LiquidButtonEvents = Record<string, (event?: unknown) => void>;

export interface LiquidButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  options?: Record<string, unknown>;
  events?: LiquidButtonEvents;
}

export const LiquidButton = forwardRef<HTMLButtonElement, LiquidButtonProps>(
  ({ label, options: _options, events: _events, className = '', children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        {...props}
        className={`relative overflow-hidden inline-flex items-center justify-center rounded-sm border border-white/25 bg-white/12 hover:bg-white/20 active:scale-[0.99] text-white font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-md transition-all duration-200 cursor-pointer disabled:cursor-not-allowed ${className}`}
      >
        <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/20 to-transparent" />
        <span className="relative z-10">{children ?? label}</span>
      </button>
    );
  },
);

LiquidButton.displayName = 'LiquidButton';
