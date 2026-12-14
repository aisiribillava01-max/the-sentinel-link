import React from 'react';
import { HelpCircle } from 'lucide-react';

export default function InfoTip({ text }) {
  if (!text) return null;
  return (
    <span className="relative inline-flex items-center ml-1 group align-middle">
      <button
        type="button"
        aria-label={text}
        title={text}
        className="text-slate-500 hover:text-slate-300 focus:text-slate-200 focus:outline-none inline-flex items-center"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none hidden group-hover:block group-focus-within:block absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 w-56 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-normal normal-case leading-snug text-slate-200 shadow-xl z-40"
      >
        {text}
      </span>
    </span>
  );
}
