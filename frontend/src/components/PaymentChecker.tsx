"use client";

import { useState } from "react";
import { getAddress, isAddress, type Address } from "viem";
import { findImitated, makeLookalike, sameAddress } from "@/lib/lookalike";
import type { Feed } from "@/lib/useFeed";
import { checkPayment, type PaymentCheck } from "@/lib/wallet";
import { AddressView, Card, SectionTitle, Spinner } from "./ui";

interface Result {
  to: Address;
  check: PaymentCheck;
  looksLike?: Address;
  known: boolean;
}

export function PaymentChecker({ feed }: { feed: Feed }) {
  const { state } = feed;
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>();
  const [inputError, setInputError] = useState<string>();

  const alice = state.vaultContacts[0];
  const blocked = state.blocked.find((b) => b.active);
  const allContacts = [...state.vaultContacts, ...state.guardContacts];

  const run = async (raw: string) => {
    setInput(raw);
    setResult(undefined);
    setInputError(undefined);
    const v = raw.trim();
    if (!isAddress(v, { strict: false })) {
      setInputError("Please paste a full 0x… address (42 characters).");
      return;
    }
    if (!state.vaultOwner) {
      setInputError("Still loading the vault. Try again in a second.");
      return;
    }
    const to = getAddress(v);
    setBusy(true);
    try {
      const check = await checkPayment(state.vaultOwner, to);
      setResult({
        to,
        check,
        looksLike: findImitated(to, allContacts, state.prefix, state.suffix),
        known: state.vaultContacts.some((c) => sameAddress(c, to)),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col">
      <SectionTitle
        title="Try a payment"
        subtitle="Paste an address and ask the vault: would you send tokens to it? This is a dry run, nothing is sent."
      />
      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run(input)}
          placeholder="0x… recipient address"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-xl border border-line bg-black/20 px-3 py-2.5 font-mono text-sm outline-none placeholder:text-muted/60 focus:border-teal"
        />
        <button
          onClick={() => run(input)}
          disabled={busy || !state.loaded}
          className="rounded-xl bg-teal px-4 text-sm font-semibold text-[#04201c] transition hover:brightness-110 disabled:opacity-40"
        >
          {busy ? <Spinner className="h-4 w-4" /> : "Check"}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <span className="py-1 text-muted">Try:</span>
        {alice && (
          <button onClick={() => run(alice)} className="rounded-full border border-line px-2.5 py-1 hover:border-good hover:text-good">
            Alice (real contact)
          </button>
        )}
        {blocked && (
          <button onClick={() => run(blocked.address)} className="rounded-full border border-line px-2.5 py-1 hover:border-bad hover:text-bad">
            A blocked lookalike
          </button>
        )}
        {alice && (
          <button
            onClick={() => run(makeLookalike(alice, state.prefix))}
            className="rounded-full border border-line px-2.5 py-1 hover:border-warn hover:text-warn"
          >
            A brand-new lookalike
          </button>
        )}
      </div>
      {inputError && <p className="mt-3 text-xs text-bad">{inputError}</p>}

      {result && <Verdict r={result} keep={state.prefix} />}

      <p className="mt-auto pt-4 text-xs text-muted">
        How: the page calls <code className="font-mono text-ink">vault.sendToken(tUSD, address, 1)</code> as the owner with{" "}
        <code className="font-mono">eth_call</code>. The vault contract itself decides, so this is the same answer a real payment gets.
      </p>
    </Card>
  );
}

function Verdict({ r, keep }: { r: Result; keep: number }) {
  if (r.check.result === "blocked") {
    return (
      <div className="mt-4 rounded-xl border border-bad/50 bg-bad/10 p-4">
        <div className="flex items-center gap-2 text-base font-semibold text-bad">⛔ Payment blocked by the vault</div>
        <p className="mt-1 text-sm">
          The vault refuses with <code className="font-mono">RecipientBlocked</code>: this address imitates one of your contacts.
        </p>
        <div className="mt-3 grid gap-1 text-xs sm:grid-cols-[auto_1fr] sm:gap-x-3">
          <span className="text-muted">You typed</span>
          <AddressView address={r.to} keep={keep} compare />
          <span className="text-muted">Real contact</span>
          <AddressView address={r.check.imitated} keep={keep} compare />
        </div>
      </div>
    );
  }
  if (r.check.result === "error") {
    return (
      <div className="mt-4 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
        Could not ask the vault: {r.check.message}
      </div>
    );
  }
  if (r.looksLike && !r.known) {
    return (
      <div className="mt-4 rounded-xl border border-warn/50 bg-warn/10 p-4">
        <div className="text-base font-semibold text-warn">⚠️ Allowed for now, but it looks like a contact</div>
        <p className="mt-1 text-sm">
          It is not blocked yet because it never appeared in the vault&apos;s history. The moment a scammer uses it (dust or a fake
          0-value transfer), Reactive Network blocks it on every chain. Try it in <b>Simulate an attack</b>.
        </p>
        <div className="mt-3 grid gap-1 text-xs sm:grid-cols-[auto_1fr] sm:gap-x-3">
          <span className="text-muted">You typed</span>
          <AddressView address={r.to} keep={keep} compare link={false} />
          <span className="text-muted">Contact</span>
          <AddressView address={r.looksLike} keep={keep} compare />
        </div>
      </div>
    );
  }
  return (
    <div className="mt-4 rounded-xl border border-good/50 bg-good/10 p-4">
      <div className="text-base font-semibold text-good">✅ Payment allowed</div>
      <p className="mt-1 text-sm">
        {r.known
          ? "This is a trusted contact. The vault sends normally."
          : "A new address that does not imitate any contact. After a real payment it becomes a contact, and the guard protects it on every chain."}
      </p>
      <div className="mt-2 text-xs">
        <AddressView address={r.to} keep={keep} link={!r.known ? false : true} />
      </div>
    </div>
  );
}
