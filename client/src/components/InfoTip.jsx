import React from 'react';
import { HelpCircle } from 'lucide-react';

/**
 * Lightweight inline info icon with native tooltip + hover popover for technical details.
 */
export default function InfoTip({ text }) {
  if (!text) return null;
  return (
    <span className="relative group inline-flex items-center align-middle ml-1" title={text}>
      <HelpCircle className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-300 cursor-help" />
      <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-56 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-sans font-normal normal-case tracking-normal text-slate-200 shadow-xl z-30">
        {text}
      </span>
    </span>
  );
}
