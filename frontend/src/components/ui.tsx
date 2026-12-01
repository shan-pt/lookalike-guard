"use client";

import type { ReactNode } from "react";
import { getAddress } from "viem";
import { CHAIN_LABEL, addressUrl, txUrl, type ChainKey } from "@/lib/config";
import type { StepState } from "@/lib/feed";
import { shortHash } from "@/lib/lookalike";

// ---------------------------------------------------------------------------------------------------------------------
// Icons (inline SVG, no icon library)
// ---------------------------------------------------------------------------------------------------------------------

export function ShieldIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path d="M12 2.5 4 5.5v6.2c0 4.7 3.3 8.6 8 9.8 4.7-1.2 8-5.1 8-9.8V5.5l-8-3Z" fill="currentColor" opacity=".18" />
      <path d="M12 2.5 4 5.5v6.2c0 4.7 3.3 8.6 8 9.8 4.7-1.2 8-5.1 8-9.8V5.5l-8-3Z" stroke="currentColor" strokeWidth="1.6" />
      <path d="m8.5 12 2.4 2.4 4.6-4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ExternalIcon() {
  return (
    <svg viewBox="0 0 20 20" className="ml-0.5 inline h-3 w-3 opacity-70" aria-hidden>
      <path d="M11 3h6v6M17 3l-8 8M8 5H4v11h11v-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} animate-spin text-warn`} aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" fill="none" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** The ✅ / ❌ / ⏳ / – circle in front of every step. */
export function StepIcon({ state, size = "h-7 w-7" }: { state: StepState; size?: string }) {
  if (state === "waiting")
    return (
      <span className={`${size} grid shrink-0 place-items-center rounded-full border border-warn/40 bg-warn/10`} title="Waiting">
        <Spinner className="h-4 w-4" />
      </span>
    );
  if (state === "done")
    return (
      <span className={`${size} grid shrink-0 place-items-center rounded-full bg-good text-[#06281d]`} title="Success">
        <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
          <path d="m5 10.5 3.2 3.2L15 6.8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  if (state === "failed")
    return (
      <span className={`${size} grid shrink-0 place-items-center rounded-full bg-bad text-[#2b0909]`} title="Failed">
        <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
          <path d="m6 6 8 8M14 6l-8 8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </span>
    );
  return (
    <span className={`${size} grid shrink-0 place-items-center rounded-full border border-line text-muted`} title="Not needed">
      <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
        <path d="M6 10h8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------------------------------------------------

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-card/80 p-5 shadow-xl shadow-black/20 ${className}`}>{children}</section>;
}

export function SectionTitle({ title, subtitle, right }: { title: string; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function ChainBadge({ chain }: { chain: ChainKey }) {
  const style = chain === "lasna" ? "border-teal/40 bg-teal/10 text-teal" : "border-[#7b8cff]/40 bg-[#7b8cff]/10 text-[#aab6ff]";
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${style}`}>{CHAIN_LABEL[chain]}</span>;
}

export function TxLink({ chain, hash }: { chain: ChainKey; hash: string }) {
  return (
    <a href={txUrl(chain, hash)} target="_blank" rel="noreferrer" className="font-mono text-xs text-[#aab6ff] hover:underline">
      {shortHash(hash)}
      <ExternalIcon />
    </a>
  );
}

/**
 * An address with the characters a wallet shows ("0xEE48…9F3a") highlighted. With `compare`, the matching start/end
 * are green and the hidden middle is red, which is exactly the address-poisoning trick.
 */
export function AddressView({
  address,
  keep = 4,
  compare,
  chain = "sepolia",
  link = true,
  full = true,
}: {
  address: string;
  keep?: number;
  compare?: boolean;
  chain?: ChainKey;
  link?: boolean;
  full?: boolean;
}) {
  const a = getAddress(address);
  const head = a.slice(0, 2 + keep);
  const mid = a.slice(2 + keep, 42 - keep);
  const tail = a.slice(42 - keep);
  const body = full ? (
    <span className="font-mono text-[13px] break-all">
      <span className={compare ? "rounded bg-good/15 px-0.5 font-semibold text-good" : "font-semibold"}>{head}</span>
      <span className={compare ? "text-bad/90" : "text-muted"}>{mid}</span>
      <span className={compare ? "rounded bg-good/15 px-0.5 font-semibold text-good" : "font-semibold"}>{tail}</span>
    </span>
  ) : (
    <span className="font-mono text-[13px]">
      {head}…{tail}
    </span>
  );
  if (!link) return body;
  return (
    <a href={addressUrl(chain, a)} target="_blank" rel="noreferrer" className="hover:underline" title={a}>
      {body}
    </a>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------------------------------------------------

export function fmtTime(ts?: number) {
  if (!ts) return "";
  return new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function fmtDateTime(ts?: number) {
  if (!ts) return "";
  return new Date(ts * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function ago(ts: number | undefined, now: number) {
  if (!ts || !now) return "";
  const s = Math.max(0, now - ts);
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function fmtAmount(v: bigint | undefined, decimals = 18, digits = 4) {
  if (v === undefined) return "—";
  const n = Number(v) / 10 ** decimals;
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}
