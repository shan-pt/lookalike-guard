"use client";

import { sameAddress } from "@/lib/lookalike";
import type { Feed } from "@/lib/useFeed";
import { AddressView, Card, SectionTitle } from "./ui";

export function Lists({ feed }: { feed: Feed }) {
  const s = feed.state;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <SectionTitle title="Vault contacts" subtitle="Addresses the owner trusts. The guard learns each one and protects it on every chain." />
        {s.vaultContacts.length === 0 ? (
          <p className="text-sm text-muted">{s.loaded ? "No contacts yet." : "Loading…"}</p>
        ) : (
          <ul className="space-y-2">
            {s.vaultContacts.map((c, i) => {
              const learned = s.guardContacts.some((g) => sameAddress(g, c));
              return (
                <li key={c} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-black/10 px-3 py-2">
                  <span className="flex items-center gap-2">
                    {i === 0 && <span className="rounded bg-good/15 px-1.5 py-0.5 text-[10px] font-bold text-good">ALICE</span>}
                    <AddressView address={c} keep={s.prefix} />
                  </span>
                  <span className={`text-xs ${learned ? "text-teal" : "text-warn"}`}>{learned ? "✓ learned by guard" : "… not learned yet"}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card>
        <SectionTitle title="Blocked lookalikes" subtitle="Blocked automatically by Reactive Network callbacks. The vault will never pay them." />
        {s.blocked.length === 0 ? (
          <p className="text-sm text-muted">{s.loaded ? "Nothing blocked yet." : "Loading…"}</p>
        ) : (
          <ul className="space-y-2">
            {s.blocked.map((b) => (
              <li key={b.address} className="rounded-lg border border-line bg-black/10 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <AddressView address={b.address} keep={s.prefix} compare />
                  <span className={b.active ? "font-semibold text-bad" : "text-muted"}>{b.active ? "⛔ blocked" : "unblocked by owner"}</span>
                </div>
                <div className="mt-1 text-muted">
                  imitates <AddressView address={b.imitated} keep={s.prefix} full={false} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
