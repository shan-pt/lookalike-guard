import type { Address, Hex } from "viem";
import { ADDR, CALLBACK_TIMEOUT_S, ORIGIN_CHAIN_ID, REACTION_TIMEOUT_S, type ChainKey } from "./config";
import { findImitated, sameAddress } from "./lookalike";

// =====================================================================================================================
// Events as the website stores them (decoded, with block time).
// =====================================================================================================================

interface Base {
  txHash: Hex;
  logIndex: number;
  blockNumber: bigint;
  /** Unix seconds (filled in after the block time is fetched; 0 while unknown). */
  ts: number;
}

/** Sepolia: an ERC-20 style Transfer that touches the vault (from ANY contract, like the guard's subscription). */
export interface TransferEv extends Base {
  type: "Transfer";
  token: Address;
  from: Address;
  to: Address;
  value: bigint;
}
export interface ContactAddedEv extends Base {
  type: "ContactAdded";
  contact: Address;
}
export interface LookalikeBlockedEv extends Base {
  type: "LookalikeBlocked";
  lookalike: Address;
  imitated: Address;
  originChainId: bigint;
  originTxHash: Hex;
}
export interface UnblockedEv extends Base {
  type: "Unblocked";
  account: Address;
}
/** Lasna: events of the LookalikeGuard reactive contract. */
export interface ContactLearnedEv extends Base {
  type: "ContactLearned";
  contact: Address;
  originChainId: bigint;
}
export interface TransferCheckedEv extends Base {
  type: "TransferChecked";
  originChainId: bigint;
  counterparty: Address;
  kind: number;
  verdict: number;
}
export interface LookalikeDetectedEv extends Base {
  type: "LookalikeDetected";
  lookalike: Address;
  imitated: Address;
  originChainId: bigint;
  originTxHash: Hex;
  kind: number;
}
export interface ProtectionRequestedEv extends Base {
  type: "ProtectionRequested";
  chainId: bigint;
  vault: Address;
  lookalike: Address;
}

export type SepoliaEv = TransferEv | ContactAddedEv | LookalikeBlockedEv | UnblockedEv;
export type LasnaEv = ContactLearnedEv | TransferCheckedEv | LookalikeDetectedEv | ProtectionRequestedEv;

export const KIND_INCOMING = 1;
export const KIND_ZERO_VALUE = 2;
export const VERDICT_CLEAN = 0;

// =====================================================================================================================
// Incidents: one origin event on Sepolia + what Reactive Network did about it, step by step.
// =====================================================================================================================

export type StepState = "waiting" | "done" | "failed" | "skipped";

export interface Step {
  title: string;
  chain: ChainKey;
  state: StepState;
  detail: string;
  txHash?: Hex;
  ts?: number;
  /** Seconds after the previous step (for "+12 s"). */
  delta?: number;
  reactive?: boolean;
}

export type IncidentKind = "dust" | "zero" | "payment" | "contact";
export type Outcome = "blocked" | "clean" | "learned" | "already" | "trusted" | "pending" | "failed";

export interface Incident {
  id: string;
  kind: IncidentKind;
  ts: number;
  originTxHash: Hex;
  /** The address that was checked (the possible lookalike) or the contact that was learned. */
  subject: Address;
  imitated?: Address;
  outcome: Outcome;
  steps: Step[];
}

export interface Snapshot {
  sepolia: SepoliaEv[];
  lasna: LasnaEv[];
  guardContacts: readonly Address[];
  prefix: number;
  suffix: number;
}

/** Turns the raw events into incidents, newest first. `now` is unix seconds. */
export function buildIncidents(s: Snapshot, now: number): Incident[] {
  const lasna = s.lasna.filter((e) => !("originChainId" in e) || e.originChainId === ORIGIN_CHAIN_ID);
  const detected = lasna.filter((e): e is LookalikeDetectedEv => e.type === "LookalikeDetected");
  const checked = lasna.filter((e): e is TransferCheckedEv => e.type === "TransferChecked");
  const learned = lasna.filter((e): e is ContactLearnedEv => e.type === "ContactLearned");
  const requested = lasna.filter((e): e is ProtectionRequestedEv => e.type === "ProtectionRequested");
  const blocked = s.sepolia.filter((e): e is LookalikeBlockedEv => e.type === "LookalikeBlocked");
  const usedChecks = new Set<string>();

  const out: Incident[] = [];
  const sorted = [...s.sepolia].sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex);

  for (const ev of sorted) {
    if (ev.type === "ContactAdded") {
      out.push(contactIncident(ev, learned, s.guardContacts, now));
      continue;
    }
    if (ev.type !== "Transfer") continue;

    // Same filter as LookalikeGuard.react(): incoming transfers, or ZERO-value transfers out of the vault.
    let suspect: Address;
    let kind: number;
    if (sameAddress(ev.to, ADDR.vault)) {
      suspect = ev.from;
      kind = KIND_INCOMING;
    } else if (sameAddress(ev.from, ADDR.vault) && ev.value === 0n) {
      suspect = ev.to;
      kind = KIND_ZERO_VALUE;
    } else {
      continue; // a real payment sent by the vault: the new contact shows up as a ContactAdded incident
    }
    if (/^0x0{40}$/i.test(suspect) || sameAddress(suspect, ADDR.vault)) continue; // mints are never checked

    const isToken = sameAddress(ev.token, ADDR.token);
    const looksLike = findImitated(suspect, s.guardContacts, s.prefix, s.suffix);
    const ikind: IncidentKind = kind === KIND_ZERO_VALUE ? "zero" : isToken && !looksLike ? "payment" : "dust";
    const id = `${ev.txHash}:${ev.logIndex}`;

    const origin: Step = {
      title: kind === KIND_ZERO_VALUE ? "Forged 0-value transfer seen" : isToken ? "Payment arrived in the vault" : "Fake-token dust arrived",
      chain: "sepolia",
      state: "done",
      detail:
        kind === KIND_ZERO_VALUE
          ? "A Transfer(vault → stranger, 0) appeared in the vault's history. Nobody signed it."
          : isToken
            ? "A tUSD Transfer into the vault."
            : "A token contract logged a Transfer into the vault.",
      txHash: ev.txHash,
      ts: ev.ts,
    };

    // ---- step 2: the reactive transaction on Lasna ----
    const det = detected.find((d) => d.originTxHash.toLowerCase() === ev.txHash.toLowerCase() && sameAddress(d.lookalike, suspect));
    let reaction: Step;
    let callback: Step;
    let outcome: Outcome;
    let imitated: Address | undefined = looksLike;

    if (det) {
      imitated = det.imitated;
      const req = requested.filter((r) => r.txHash === det.txHash);
      reaction = {
        title: "Reactive Network detected a lookalike",
        chain: "lasna",
        state: "done",
        reactive: true,
        detail: `It copies the first ${s.prefix} and last ${s.suffix} characters of a contact. Callback requested to ${Math.max(req.length, 1)} vault${req.length > 1 ? "s" : ""}.`,
        txHash: det.txHash,
        ts: det.ts,
      };
      const blk = blocked.find((b) => b.originTxHash.toLowerCase() === ev.txHash.toLowerCase() && sameAddress(b.lookalike, suspect));
      if (blk) {
        callback = {
          title: "Vault blocked the lookalike",
          chain: "sepolia",
          state: "done",
          detail: "Delivered by the Reactive callback proxy. Sending to this address now fails.",
          txHash: blk.txHash,
          ts: blk.ts,
        };
        outcome = "blocked";
      } else {
        const waited = det.ts ? now - det.ts : 0;
        const late = waited > CALLBACK_TIMEOUT_S;
        callback = {
          title: late ? "Vault callback not seen" : "Waiting for the vault callback…",
          chain: "sepolia",
          state: late ? "failed" : "waiting",
          detail: late
            ? `No LookalikeBlocked event ${CALLBACK_TIMEOUT_S / 60} min after detection. Check the vault's callback funds.`
            : "Reactive Network sends blockLookalike() to the vault (usually ~12 s).",
        };
        outcome = late ? "failed" : "pending";
      }
    } else {
      // A "checked" event for the same address, emitted after the origin (TransferChecked has no origin hash).
      const chk = checked.find(
        (c) =>
          !usedChecks.has(`${c.txHash}:${c.logIndex}`) &&
          sameAddress(c.counterparty, suspect) &&
          c.kind === kind &&
          (!c.ts || !ev.ts || c.ts >= ev.ts - 30),
      );
      if (chk) {
        usedChecks.add(`${chk.txHash}:${chk.logIndex}`);
        const clean = chk.verdict === VERDICT_CLEAN;
        reaction = {
          title: clean ? "Reactive Network checked it: clean" : "Reactive Network: already flagged",
          chain: "lasna",
          state: "done",
          reactive: true,
          detail: clean
            ? "The sender does not imitate any contact. Verdict: clean."
            : "This address was flagged before, so it is already blocked.",
          txHash: chk.txHash,
          ts: chk.ts,
        };
        callback = {
          title: clean ? "No block needed" : "Already blocked",
          chain: "sepolia",
          state: "skipped",
          detail: clean ? "Nothing to do: normal payments are never blocked." : "The vault blocked it the first time.",
        };
        outcome = clean ? "clean" : "already";
      } else if (s.guardContacts.some((c) => sameAddress(c, suspect))) {
        reaction = {
          title: "Sender is a trusted contact",
          chain: "lasna",
          state: "skipped",
          reactive: true,
          detail: "The guard ignores transfers from known contacts.",
        };
        callback = { title: "No block needed", chain: "sepolia", state: "skipped", detail: "Contacts are never blocked." };
        outcome = "trusted";
      } else {
        const waited = ev.ts ? now - ev.ts : 0;
        const late = waited > REACTION_TIMEOUT_S;
        reaction = {
          title: late ? "No reaction seen" : "Waiting for Reactive Network…",
          chain: "lasna",
          state: late ? "failed" : "waiting",
          reactive: true,
          detail: late
            ? `No guard event ${REACTION_TIMEOUT_S / 60} min after the transfer. Is the guard paused or out of funds?`
            : "The guard on Lasna reacts to the Sepolia event (usually 1-5 s).",
        };
        callback = { title: "Vault callback", chain: "sepolia", state: "waiting", detail: "Runs after step 2 if needed." };
        outcome = late ? "failed" : "pending";
      }
    }

    out.push({
      id,
      kind: ikind,
      ts: ev.ts,
      originTxHash: ev.txHash,
      subject: suspect,
      imitated,
      outcome,
      steps: withDeltas([origin, reaction, callback]),
    });
  }

  return out.sort((a, b) => (b.ts || Infinity) - (a.ts || Infinity) || b.id.localeCompare(a.id));
}

function contactIncident(ev: ContactAddedEv, learned: ContactLearnedEv[], guardContacts: readonly Address[], now: number): Incident {
  const origin: Step = {
    title: "Owner added a contact",
    chain: "sepolia",
    state: "done",
    detail: "The vault emitted ContactAdded (by addContact or by a real payment).",
    txHash: ev.txHash,
    ts: ev.ts,
  };
  const l = learned.find((x) => sameAddress(x.contact, ev.contact));
  let reaction: Step;
  let outcome: Outcome;
  if (l) {
    reaction = {
      title: "Reactive Network learned it",
      chain: "lasna",
      state: "done",
      reactive: true,
      detail: "Now every vault, on every chain, is protected against lookalikes of this contact.",
      txHash: l.txHash,
      ts: l.ts,
    };
    outcome = "learned";
  } else if (guardContacts.some((c) => sameAddress(c, ev.contact))) {
    reaction = { title: "Already known to the guard", chain: "lasna", state: "done", reactive: true, detail: "Learned earlier (outside the time window)." };
    outcome = "learned";
  } else {
    const late = ev.ts ? now - ev.ts > REACTION_TIMEOUT_S : false;
    reaction = {
      title: late ? "Not learned" : "Waiting for Reactive Network…",
      chain: "lasna",
      state: late ? "failed" : "waiting",
      reactive: true,
      detail: late ? "No ContactLearned event. The guard may be paused, full (32 contacts) or out of funds." : "The guard learns the new contact.",
    };
    outcome = late ? "failed" : "pending";
  }
  return {
    id: `${ev.txHash}:${ev.logIndex}`,
    kind: "contact",
    ts: ev.ts,
    originTxHash: ev.txHash,
    subject: ev.contact,
    outcome,
    steps: withDeltas([origin, reaction]),
  };
}

function withDeltas(steps: Step[]): Step[] {
  let prev = 0;
  return steps.map((s) => {
    const delta = s.ts && prev ? Math.max(0, s.ts - prev) : undefined;
    if (s.ts) prev = s.ts;
    return { ...s, delta };
  });
}
