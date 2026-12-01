"use client";

import type { ReactNode } from "react";
import { ADDR, addressUrl } from "@/lib/config";
import type { Feed } from "@/lib/useFeed";
import { ExternalIcon, fmtAmount } from "./ui";

function Tile({ title, href, ok, children }: { title: string; href?: string; ok?: boolean; children: ReactNode }) {
  const dot = ok === undefined ? "bg-muted/50" : ok ? "bg-good" : "bg-bad";
  return (
    <div className="rounded-2xl border border-line bg-card/70 p-4">
      <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className="hover:text-ink">
            {title}
            <ExternalIcon />
          </a>
        ) : (
          title
        )}
      </div>
      <div className="space-y-1 text-sm">{children}</div>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex justify-between gap-3">
    <span className="text-muted">{k}</span>
    <span className="text-right font-medium">{v}</span>
  </div>
);

export function StatusBar({ feed }: { feed: Feed }) {
  const s = feed.state;
  const loading = !s.loaded;
  // Healthy = not paused, no unpaid fees, and prepaid fees left (or coins in the contract to cover them).
  const guardOk = loading ? undefined : s.guardPaused === false && (s.guardDebt ?? 0n) === 0n && (s.guardReserves ?? 0n) + (s.guardBalance ?? 0n) > 0n;
  const vaultOk = loading ? undefined : (s.vaultDebt ?? 0n) === 0n && (s.vaultReserves ?? 0n) + (s.vaultBalance ?? 0n) > 0n;
  const secs = (x?: number) => (x === undefined ? undefined : x < 1 ? "<1 s" : `${x} s`);

  const blocks = feed.incidents.filter((i) => i.outcome === "blocked" && i.steps[2]?.ts && i.steps[0]?.ts);
  const times = blocks.map((i) => (i.steps[2].ts ?? 0) - (i.steps[0].ts ?? 0));
  const reacts = blocks.map((i) => (i.steps[1].ts ?? 0) - (i.steps[0].ts ?? 0));
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : undefined);
  const activeBlocked = s.blocked.filter((b) => b.active).length;

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Tile title="Reactive guard · Lasna" href={addressUrl("lasna", ADDR.guard)} ok={guardOk}>
        <Row k="Status" v={loading ? "…" : s.guardPaused ? <span className="text-bad">Paused</span> : <span className="text-good">Active</span>} />
        <Row k="Contacts learned" v={loading ? "…" : s.guardContacts.length} />
        <Row k="Vaults protected" v={loading ? "…" : s.guardVaults.length} />
        <Row k="Prepaid fees" v={loading ? "…" : `${fmtAmount(s.guardReserves, 18, 3)} lREACT`} />
        <Row k="Unpaid fees" v={loading ? "…" : `${fmtAmount(s.guardDebt)} lREACT`} />
      </Tile>
      <Tile title="Guarded vault · Sepolia" href={addressUrl("sepolia", ADDR.vault)} ok={vaultOk}>
        <Row k="Contacts" v={loading ? "…" : s.vaultContacts.length} />
        <Row k="Blocked lookalikes" v={loading ? "…" : <span className={activeBlocked ? "text-bad" : ""}>{activeBlocked}</span>} />
        <Row k="Prepaid callback fees" v={loading ? "…" : `${fmtAmount((s.vaultReserves ?? 0n) + (s.vaultBalance ?? 0n), 18, 4)} ETH`} />
        <Row k="Unpaid fees" v={loading ? "…" : `${fmtAmount(s.vaultDebt)} ETH`} />
      </Tile>
      <Tile title="Speed (live data)" ok={times.length ? true : undefined}>
        <Row k="Attack → detected" v={secs(avg(reacts)) ?? "~1 s (recorded)"} />
        <Row k="Attack → blocked" v={secs(avg(times)) ?? "~13 s (recorded)"} />
        <Row k="Blocks in window" v={feed.status === "live" ? blocks.length : "…"} />
        <Row k="Servers / bots" v={<span className="text-good">none</span>} />
      </Tile>
      <Tile title="Match rule">
        <Row k="Same first" v={`${s.prefix} characters`} />
        <Row k="Same last" v={`${s.suffix} characters`} />
        <Row k="Different middle" v="yes" />
        <p className="pt-1 text-xs leading-snug text-muted">Exactly what a wallet shows in its short form, like 0xEE48…9F3a.</p>
      </Tile>
    </div>
  );
}
