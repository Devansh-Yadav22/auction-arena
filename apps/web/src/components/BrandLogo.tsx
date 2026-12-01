"use client";

interface BrandLogoProps {
  variant?: "light" | "dark";
  size?: "sm" | "md";
}

export function BrandLogo({ variant = "light", size = "md" }: BrandLogoProps) {
  const textColor = variant === "dark" ? "text-white" : "text-slate-900";
  const iconBg = variant === "dark" ? "text-amber-300" : "text-slate-900";
  const textSize = size === "sm" ? "text-base" : "text-xl";

  return (
    <span className="inline-flex items-center gap-2 font-bold tracking-tight">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`h-6 w-6 ${iconBg}`}
        aria-hidden="true"
      >
        <path d="m14 13-7.5 7.5c-.83.83-2.17.83-3 0 0 0 0 0 0 0a2.12 2.12 0 0 1 0-3L11 10" />
        <path d="m16 16 6-6" />
        <path d="m8 8 6-6" />
        <path d="m9 7 8 8" />
        <path d="m21 11-8-8" />
      </svg>
      <span className={`${textSize} ${textColor}`}>
        Auction<span className="text-[#4F75E8]">Arena</span>
      </span>
    </span>
  );
}
