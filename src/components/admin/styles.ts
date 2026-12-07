// Shared admin class names. Kept out of ui.tsx ("use client") so server
// components can use them too: a value imported from a client module is a
// client reference on the server, not the string.
export const INPUT_CLASS =
  "w-full px-3 py-2 text-[13px] bg-[#f6f6f7] border border-[#e8e8eb] rounded-[10px] text-[#1b1b20] focus:outline-none focus:border-[#0066ff]";
export const LABEL_CLASS = "text-[12px] font-medium text-[#666666] block mb-1";
export const CARD_CLASS = "bg-white border border-[#e8e8eb] rounded-[12px] p-4 sm:p-5";
export const PRIMARY_BTN =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-white bg-[#0066ff] rounded-[10px] hover:bg-[#0052cc] disabled:opacity-50 disabled:cursor-not-allowed transition-colors";
export const SECONDARY_BTN =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-[#1b1b20] bg-white border border-[#e8e8eb] rounded-[10px] hover:bg-[#f6f6f7] disabled:opacity-50 disabled:cursor-not-allowed transition-colors";
