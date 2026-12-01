"use client";

import { useCallback, useState } from "react";
import type { Hex } from "viem";
import { AttackPanel } from "@/components/AttackPanel";
import { LiveMonitor } from "@/components/LiveMonitor";
import { Lists } from "@/components/Lists";
import { PaymentChecker } from "@/components/PaymentChecker";
import { RecordedProof } from "@/components/RecordedProof";
import { StatusBar } from "@/components/StatusBar";
import { AddressView, ExternalIcon, ShieldIcon } from "@/components/ui";
import { ADDR, CHAIN_LABEL, REPO_URL, addressUrl, type ChainKey } from "@/lib/config";
import { useFeed } from "@/lib/useFeed";

const ALICE = "0xEE4811b9462956C9C3535E79c08776D769CA9F3a";
const SCAM = "0xEe4848FD216062455c0CAceD9A99D96254ED9F3A";

export default function Home() {
  const feed = useFeed();
  const [mine, setMine] = useState<Hex>();
  const onTrack = useCallback((h?: Hex) => setMine(h), []);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <Header />
      <Hero />
      <div className="mt-8" id="status">
        <StatusBar feed={feed} />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2" id="try">
        <AttackPanel feed={feed} onTrack={onTrack} />
        <PaymentChecker feed={feed} />
      </div>
      <div className="mt-6" id="live">
        <LiveMonitor feed={feed} mineId={mine} />
      </div>
      <div className="mt-6" id="lists">
        <Lists feed={feed} />
      </div>
      <div className="mt-6">
        <RecordedProof />
      </div>
      <Footer />
    </main>
  );
}

function Header() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 py-5">
      <div className="flex items-center gap-2.5">
        <span className="text-teal">
          <ShieldIcon className="h-8 w-8" />
        </span>
        <span className="text-lg font-bold tracking-tight">Lookalike Guard</span>
        <span className="rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[11px] font-medium text-warn">testnet demo</span>
      </div>
      <nav className="flex items-center gap-4 text-sm text-muted">
        <a href="#live" className="hover:text-ink">
          Live activity
        </a>
        <a href="#contracts" className="hover:text-ink">
          Contracts
        </a>
        {REPO_URL && (
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-ink">
            GitHub
            <ExternalIcon />
          </a>
        )}
      </nav>
    </header>
  );
}

function Hero() {
  const steps = [
    ["1", "A scammer copies an address you trust", "Same first and last characters, different middle. Then they put it in your history with fake dust or a forged 0-value transfer, hoping you copy it next time."],
    ["2", "Reactive Network spots it in seconds", "Our Reactive Smart Contract watches your vault's events on every chain and compares each new address with your contacts."],
    ["3", "Your vault on every chain blocks it", "A cross-chain callback adds the lookalike to the vault's block list. Paying it now fails, everywhere. No bot, no server."],
  ];
  return (
    <section className="pt-6 sm:pt-10">
      <h1 className="max-w-3xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
        Stop address-poisoning scams <span className="text-teal">before</span> you paste the wrong address.
      </h1>
      <p className="mt-4 max-w-2xl text-base text-muted sm:text-lg">
        Two victims lost about{" "}
        <a
          href="https://cointelegraph.com/news/over-62m-lost-address-poisoning-since-december-scam-sniffer"
          target="_blank"
          rel="noreferrer"
          className="text-ink underline decoration-muted/50 underline-offset-2"
        >
          $62M
        </a>{" "}
        to lookalike addresses in just two months. Lookalike Guard blocks them on-chain, across chains, automatically, powered by
        Reactive Network.
      </p>

      <div className="mt-6 rounded-2xl border border-line bg-card/70 p-4 text-sm">
        <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Can you spot the difference?</div>
        <div className="grid gap-1.5 sm:grid-cols-[110px_1fr] sm:gap-x-3">
          <span className="text-muted">Alice (real)</span>
          <AddressView address={ALICE} compare />
          <span className="text-muted">Scammer</span>
          <AddressView address={SCAM} compare />
        </div>
        <p className="mt-2 text-xs text-muted">
          Most wallets show both as <b className="font-mono text-ink">0xEE48…9F3a</b>. The green parts match; only the red middle is
          different.
        </p>
      </div>

      <ol className="mt-6 grid gap-3 md:grid-cols-3">
        {steps.map(([n, t, d]) => (
          <li key={n} className="rounded-2xl border border-line bg-card/50 p-4">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-teal/15 text-sm font-bold text-teal">{n}</span>
              <span className="text-sm font-semibold">{t}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">{d}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Footer() {
  const rows: [string, ChainKey, string][] = [
    ["LookalikeGuard (reactive contract)", "lasna", ADDR.guard],
    ["GuardedVault", "sepolia", ADDR.vault],
    ["DemoToken (tUSD)", "sepolia", ADDR.token],
    ["PoisonKit (demo attacker)", "sepolia", ADDR.poisonKit],
    ["Reactive callback proxy", "sepolia", ADDR.callbackProxy],
  ];
  return (
    <footer id="contracts" className="mt-10 border-t border-line pt-6 text-sm">
      <h2 className="mb-3 text-base font-semibold">Contracts</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <tbody>
            {rows.map(([name, chain, a]) => (
              <tr key={a} className="border-b border-line/60">
                <td className="py-2 pr-4 font-medium">{name}</td>
                <td className="py-2 pr-4 text-muted">{CHAIN_LABEL[chain]}</td>
                <td className="py-2 font-mono">
                  <a href={addressUrl(chain, a)} target="_blank" rel="noreferrer" className="text-[#aab6ff] hover:underline">
                    {a}
                    <ExternalIcon />
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-muted">
        Testnets only. No real money. This page has no backend: it reads Ethereum Sepolia and Reactive Lasna directly from your
        browser, and the only transactions it can send are the demo attacks you sign in your own wallet.
      </p>
    </footer>
  );
}
