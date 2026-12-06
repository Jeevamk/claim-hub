import { Link } from "react-router";
import { cn } from "@/lib/utils";

export const Logo = ({ className }: { className?: string }) => (
  <Link to="/" className={cn("flex items-center gap-2 rounded-md text-[15px] font-semibold tracking-tight", className)}>
    <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-accent" />
      <path d="M9 16.5l4.5 4.5L23 11.5" fill="none" className="stroke-primary" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    ClaimHub
  </Link>
);
