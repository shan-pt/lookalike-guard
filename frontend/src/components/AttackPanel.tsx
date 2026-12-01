"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatEther, isHash, type Address, type Hex } from "viem";
import { sepoliaClient } from "@/lib/clients";
import type { Step } from "@/lib/feed";
import { makeLookalike } from "@/lib/lookalike";
import type { Feed } from "@/lib/useFeed";
import { checkPayment, connectWallet, friendlyError, hasWallet, sendAttack, type AttackKind, type Connected } from "@/lib/wallet";
import { StepBox } from "./IncidentCard";
import { AddressView, Card, SectionTitle } from "./ui";

interface Tracked {
  hash?: Hex;
  kind: AttackKind;
  lookalike?: Address;
  /** Set when this browser sent it (then we also show the wallet steps). */
  local: boolean;
  signError?: string;
  receipt?: "success" | "reverted" | "timeout";
  startedAt: number;
}

const FAUCET = "https://cloud.google.com/application/web3/faucet/ethereum/sepolia";

export function AttackPanel({ feed, onTrack }: { feed: Feed; onTrack: (hash?: Hex) => void }) {
  const { state } = feed;
  const contacts = state.vaultContacts;
  const [target, setTarget] = useState<Address>();
  const [kind, setKind] = useState<AttackKind>("dust");
  const [lookalike, setLookalike] = useState<Address>();
  const [wallet, setWallet] = useState<Connected>();
  const [balance, setBalance] = useState<bigint>();
  const [walletError, setWalletError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [tracked, setTracked] = useState<Tracked>();
  const [proof, setProof] = useState<"blocked" | "allowed" | "error">();
  const [walletPresent, setWalletPresent] = useState(false);

  useEffect(() => setWalletPresent(hasWallet()), []);

  // Default target: the first contact (Alice in the demo).
  useEffect(() => {
    if (!target && contacts.length) setTarget(contacts[0]);
  }, [contacts, target]);

  const keep = state.prefix;
  const regenerate = useCallback(() => {
    if (target) setLookalike(makeLookalike(target, keep));
  }, [target, keep]);
  useEffect(regenerate, [regenerate]);

  // ?tx=0x… in the URL: follow an attack that was sent from somewhere else (for sharing a link).
  useEffect(() => {
    const tx = new URLSearchParams(window.location.search).get("tx");
    if (tx && isHash(tx)) {
      setTracked({ hash: tx.toLowerCase() as Hex, kind: "dust", local: false, startedAt: Date.now() });
      onTrack(tx.toLowerCase() as Hex);
    }
  }, [onTrack]);

  const connect = async () => {
    setWalletError(undefined);
    try {
      const c = await connectWallet();
      setWallet(c);
      setBalance(await sepoliaClient.getBalance({ address: c.account }));
    } catch (e) {
      setWalletError(friendlyError(e));
    }
  };

  const attack = async () => {
    if (!wallet || !lookalike) return;
    setBusy(true);
    setProof(undefined);
    const t: Tracked = { kind, lookalike, local: true, startedAt: Date.now() };
    setTracked(t);
    onTrack(undefined);
    try {
      const hash = await sendAttack(wallet, kind, lookalike);
      const h = hash.toLowerCase() as Hex;
      setTracked({ ...t, hash: h });
      onTrack(h);
      try {
        const r = await sepoliaClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
        setTracked({ ...t, hash: h, receipt: r.status });
      } catch {
        setTracked({ ...t, hash: h, receipt: "timeout" });
      }
      feed.refresh();
      sepoliaClient.getBalance({ address: wallet.account }).then(setBalance, () => {});
      setLookalike(target ? makeLookalike(target, keep) : undefined); // next attack uses a fresh address
    } catch (e) {
      setTracked({ ...t, signError: friendlyError(e) });
    } finally {
      setBusy(false);
    }
  };

  const incident = useMemo(
    () => (tracked?.hash ? feed.incidents.find((i) => i.originTxHash.toLowerCase() === tracked.hash) : undefined),
    [feed.incidents, tracked?.hash],
  );
  const subject = tracked?.lookalike ?? incident?.subject;

  // Final proof: once the vault blocked the address, a dry-run payment to it must fail.
  const blockedDone = incident?.steps[2]?.state === "done" && incident.outcome === "blocked";
  useEffect(() => {
    if (!blockedDone || !subject || !state.vaultOwner || proof) return;
    checkPayment(state.vaultOwner, subject).then(
      (r) => setProof(r.result),
      () => setProof("error"),
    );
  }, [blockedDone, subject, state.vaultOwner, proof]);

  const steps = useMemo(() => buildTrackerSteps(tracked, incident?.steps, proof), [tracked, incident, proof]);
  const totalS =
    incident?.steps[2]?.ts && incident.steps[0]?.ts ? incident.steps[2].ts - incident.steps[0].ts : undefined;

  return (
    <Card className="flex flex-col">
      <SectionTitle
        title="Simulate an attack"
        subtitle="Play the scammer: create a lookalike of a contact and put it in the vault's history. Then watch Reactive Network stop it."
      />

      <div className="mb-3 grid grid-cols-2 gap-2">
        {(
          [
            ["dust", "Fake-token dust", "A fake token “sends” a tiny amount from the lookalike."],
            ["zero", "Zero-value transfer", "A forged 0-token transfer from the vault to the lookalike."],
          ] as const
        ).map(([k, title, text]) => (
          <button
            key={k}
            onClick={() => setKind(k)}
            className={`rounded-xl border p-3 text-left transition ${kind === k ? "border-teal bg-teal/10" : "border-line hover:border-muted"}`}
          >
            <div className="text-sm font-semibold">{title}</div>
            <div className="mt-1 text-xs leading-snug text-muted">{text}</div>
          </button>
        ))}
      </div>

      <div className="mb-3 space-y-2 rounded-xl border border-line bg-black/15 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-muted">Contact to imitate</span>
          {contacts.length > 1 && (
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value as Address)}
              className="max-w-[60%] rounded-md border border-line bg-card px-2 py-1 font-mono text-xs"
            >
              {contacts.map((c) => (
                <option key={c} value={c}>
                  {c.slice(0, 8)}…{c.slice(-6)}
                </option>
              ))}
            </select>
          )}
        </div>
        {target ? <AddressView address={target} keep={keep} compare /> : <span className="text-muted">Loading contacts…</span>}
        <div className="flex items-center justify-between pt-1">
          <span className="text-muted">Lookalike (new random address)</span>
          <button onClick={regenerate} className="rounded-md border border-line px-2 py-0.5 text-[11px] text-muted hover:text-ink">
            ↻ new
          </button>
        </div>
        {lookalike ? <AddressView address={lookalike} keep={keep} compare link={false} /> : <span className="text-muted">…</span>}
        <p className="pt-1 text-muted">
          A wallet shows both as <b className="font-mono text-ink">{target ? `${target.slice(0, 2 + keep)}…${target.slice(-keep)}` : "…"}</b>. Green
          characters match, red ones are different.
        </p>
      </div>

      {!wallet ? (
        <div className="space-y-2">
          <button
            onClick={connect}
            disabled={!walletPresent}
            className="w-full rounded-xl bg-teal px-4 py-2.5 text-sm font-semibold text-[#04201c] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {walletPresent ? "Connect wallet (Ethereum Sepolia)" : "Needs a browser wallet (MetaMask, Rabby…)"}
          </button>
          <p className="text-xs text-muted">
            Uses your own wallet and ~0.0001 free Sepolia ETH for gas. The attack can&apos;t move funds: like a real scam, it only
            adds a fake entry to the vault&apos;s history. {!walletPresent && "Without a wallet you can still watch the live activity below."}
          </p>
          {walletError && <p className="text-xs text-bad">{walletError}</p>}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              Wallet <span className="font-mono text-ink">{wallet.account.slice(0, 6)}…{wallet.account.slice(-4)}</span>
            </span>
            <span>{balance !== undefined ? `${Number(formatEther(balance)).toFixed(4)} Sepolia ETH` : ""}</span>
          </div>
          {balance === 0n && (
            <p className="text-xs text-warn">
              You need a little Sepolia ETH for gas:{" "}
              <a href={FAUCET} target="_blank" rel="noreferrer" className="underline">
                free faucet
              </a>
              .
            </p>
          )}
          <button
            onClick={attack}
            disabled={busy || !lookalike || !target}
            className="w-full rounded-xl bg-bad px-4 py-2.5 text-sm font-semibold text-[#2b0909] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "Attack in progress…" : `Send ${kind === "dust" ? "fake dust" : "zero-value transfer"} on Sepolia`}
          </button>
        </div>
      )}

      {tracked && (
        <div className="mt-4 space-y-2 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{tracked.local ? "Your attack, step by step" : "Attack from a shared link, step by step"}</h3>
            {totalS !== undefined ? (
              <span className="rounded-full bg-good/15 px-2 py-0.5 text-xs font-semibold text-good">Blocked {totalS} s after the attack</span>
            ) : tracked.hash && !tracked.signError ? (
              <span className="text-xs text-muted">{Math.max(0, Math.floor((Date.now() - tracked.startedAt) / 1000))} s elapsed</span>
            ) : null}
          </div>
          {steps.map((s, i) => (
            <StepBox key={i} step={s} n={i + 1} />
          ))}
          {tracked.local && tracked.hash && (
            <a href={`?tx=${tracked.hash}`} className="block pt-1 text-xs text-[#aab6ff] hover:underline">
              Link to this result (share it to show the steps)
            </a>
          )}
        </div>
      )}
    </Card>
  );
}

function buildTrackerSteps(t: Tracked | undefined, inc: Step[] | undefined, proof: string | undefined): Step[] {
  if (!t) return [];
  const steps: Step[] = [];
  if (t.local) {
    steps.push({
      title: t.signError ? "Wallet signature failed" : t.hash ? "Signed in your wallet" : "Confirm in your wallet…",
      chain: "sepolia",
      state: t.signError ? "failed" : t.hash ? "done" : "waiting",
      detail: t.signError ?? (t.hash ? "Transaction sent to Ethereum Sepolia." : "Approve the transaction in the wallet pop-up."),
    });
    if (t.signError) return steps;
  }
  const origin = inc?.[0];
  const conf: Step =
    t.receipt === "reverted"
      ? { title: "Attack transaction failed", chain: "sepolia", state: "failed", detail: "The transaction reverted on Sepolia.", txHash: t.hash }
      : origin
        ? { ...origin, title: "Attack landed on Ethereum Sepolia", detail: "The fake entry is now in the vault's history." }
        : t.receipt === "timeout"
          ? { title: "Not confirmed yet", chain: "sepolia", state: "failed", detail: "Sepolia did not include it within 3 min. Try again with a higher fee.", txHash: t.hash }
          : { title: "Waiting for Sepolia to confirm…", chain: "sepolia", state: "waiting", detail: "A Sepolia block takes ~12 s.", txHash: t.hash };
  steps.push(conf);
  if (conf.state === "failed") return steps;

  const react = inc?.[1];
  const cb = inc?.[2];
  steps.push(
    react ?? { title: "Reactive Network detects it", chain: "lasna", state: "waiting", reactive: true, detail: "The guard on Lasna reacts to the Sepolia event." },
  );
  steps.push(cb ?? { title: "Vault blocks the lookalike", chain: "sepolia", state: "waiting", detail: "Callback from Reactive Network to the vault." });
  const blocked = cb?.state === "done";
  steps.push({
    title: proof === "blocked" ? "Paying the lookalike now fails" : proof === "allowed" ? "Payment still allowed" : "Proof: try to pay the lookalike",
    chain: "sepolia",
    state: proof === "blocked" ? "done" : proof === "allowed" || proof === "error" ? "failed" : react?.state === "failed" || cb?.state === "failed" ? "skipped" : "waiting",
    detail:
      proof === "blocked"
        ? "vault.sendToken(lookalike) reverts with RecipientBlocked. The money is safe."
        : proof === "allowed"
          ? "The vault would still pay this address. Something went wrong."
          : blocked
            ? "Running a dry-run payment…"
            : "Runs after the vault blocks the address.",
  });
  return steps;
}
