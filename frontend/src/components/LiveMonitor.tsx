"use client";

import { useState } from "react";
import { LOOKBACK_HOURS } from "@/lib/config";
import type { Incident } from "@/lib/feed";
import type { Feed } from "@/lib/useFeed";
import { IncidentCard } from "./IncidentCard";
import { Card, SectionTitle, Spinner } from "./ui";

type Filter = "all" | "attacks" | "payments" | "contacts";

const match = (f: Filter, i: Incident) =>
  f === "all" ||
  (f === "attacks" && (i.kind === "dust" || i.kind === "zero")) ||
  (f === "payments" && i.kind === "payment") ||
  (f === "contacts" && i.kind === "contact");

export function LiveIndicator({ feed }: { feed: Feed }) {
  const age = feed.lastUpdate && feed.now ? Math.max(0, feed.now - Math.floor(feed.lastUpdate / 1000)) : undefined;
  if (feed.status === "loading")
    return (
      <span className="inline-flex items-center gap-2 text-xs text-muted">
        <Spinner className="h-3.5 w-3.5" /> Connecting to Ethereum Sepolia and Reactive Lasna…
      </span>
    );
  if (feed.status === "error")
    return <span className="text-xs text-bad">Can&apos;t reach the blockchains right now. Retrying…</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      <span className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-good opacity-60" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-good" />
      </span>
      <span className="font-semibold text-good">Live</span>
      <span>Sepolia #{feed.sepoliaHead?.toLocaleString()}</span>
      <span>· Lasna #{feed.lasnaHead?.toLocaleString()}</span>
      {age !== undefined && <span>· updated {age} s ago</span>}
    </span>
  );
}

export function LiveMonitor({ feed, mineId }: { feed: Feed; mineId?: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(8);
  const list = feed.incidents.filter((i) => match(filter, i));
  const count = (f: Filter) => feed.incidents.filter((i) => match(f, i)).length;

  return (
    <Card>
      <SectionTitle
        title="Live activity"
        subtitle={`Every event that touched the vault in the last ${LOOKBACK_HOURS} hours, and what Reactive Network did about it. Updates by itself.`}
        right={<LiveIndicator feed={feed} />}
      />
      {feed.warning && feed.status !== "error" && <p className="mb-3 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-warn">{feed.warning}</p>}

      <div className="mb-4 flex flex-wrap gap-2">
        {(["all", "attacks", "payments", "contacts"] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
              filter === f ? "border-teal bg-teal/15 text-teal" : "border-line text-muted hover:text-ink"
            }`}
          >
            {f} <span className="opacity-70">({count(f)})</span>
          </button>
        ))}
      </div>

      {feed.status === "loading" ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl border border-line bg-white/[0.03]" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">
          Nothing here in the last {LOOKBACK_HOURS} hours. Send a test attack above, or look at the recorded proof below.
        </p>
      ) : (
        <div className="space-y-3">
          {list.slice(0, limit).map((i) => (
            <IncidentCard key={i.id} incident={i} now={feed.now} mine={i.id.startsWith(mineId ?? "-")} />
          ))}
          {list.length > limit && (
            <button onClick={() => setLimit((l) => l + 10)} className="w-full rounded-xl border border-line py-2 text-sm text-muted hover:text-ink">
              Show more ({list.length - limit} older)
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
