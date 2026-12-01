"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import { erc20Abi, guardAbi, guardEvents, payableAbi, transferEvent, vaultAbi, vaultEvents } from "./abi";
import { lasnaClient, sepoliaClient } from "./clients";
import {
  ADDR,
  LASNA_MAX_RANGE,
  LOOKBACK_HOURS,
  POLL_MS,
  SEPOLIA_BLOCK_SECONDS,
  SEPOLIA_MAX_RANGE,
} from "./config";
import { buildIncidents, type Incident, type LasnaEv, type SepoliaEv } from "./feed";

export interface BlockedEntry {
  address: Address;
  imitated: Address;
  active: boolean;
}

export interface ContractState {
  loaded: boolean;
  guardPaused?: boolean;
  guardBalance?: bigint;
  /** lREACT prepaid at the system contract (pays for reactions). */
  guardReserves?: bigint;
  guardDebt?: bigint;
  guardContacts: Address[];
  guardVaults: { chainId: bigint; vault: Address }[];
  prefix: number;
  suffix: number;
  vaultOwner?: Address;
  vaultContacts: Address[];
  blocked: BlockedEntry[];
  vaultBalance?: bigint;
  /** ETH prepaid at the Sepolia callback proxy (pays for callbacks). */
  vaultReserves?: bigint;
  vaultDebt?: bigint;
  vaultTokens?: bigint;
}

export interface Feed {
  status: "loading" | "live" | "error";
  /** Last connection problem (the monitor keeps retrying). */
  warning?: string;
  /** ms since epoch of the last successful poll. */
  lastUpdate?: number;
  /** Unix seconds: start of the live window. */
  windowStart?: number;
  sepoliaHead?: bigint;
  lasnaHead?: bigint;
  /** Unix seconds, ticks every second (0 before the page is mounted). */
  now: number;
  incidents: Incident[];
  state: ContractState;
  refresh: () => void;
}

const EMPTY_STATE: ContractState = {
  loaded: false,
  guardContacts: [],
  guardVaults: [],
  prefix: 4,
  suffix: 4,
  vaultContacts: [],
  blocked: [],
};

const key = (e: { txHash: Hex; logIndex: number }) => `${e.txHash}:${e.logIndex}`;
const minB = (a: bigint, b: bigint) => (a < b ? a : b);
const maxB = (a: bigint, b: bigint) => (a > b ? a : b);

/** Runs `fn` over `items` with at most `n` requests in flight (public RPCs dislike bursts). */
async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const j = i++;
        out[j] = await fn(items[j]);
      }
    }),
  );
  return out;
}

function ranges(from: bigint, to: bigint, size: bigint): [bigint, bigint][] {
  const r: [bigint, bigint][] = [];
  for (let a = from; a <= to; a += size) r.push([a, minB(a + size - 1n, to)]);
  return r;
}

async function fetchSepolia(from: bigint, to: bigint): Promise<SepoliaEv[]> {
  const parts = await pool(ranges(from, to, SEPOLIA_MAX_RANGE), 2, async ([a, b]) => {
    const [incoming, outgoing, own] = await Promise.all([
      sepoliaClient.getLogs({ event: transferEvent, args: { to: ADDR.vault }, fromBlock: a, toBlock: b, strict: true }),
      sepoliaClient.getLogs({ event: transferEvent, args: { from: ADDR.vault }, fromBlock: a, toBlock: b, strict: true }),
      sepoliaClient.getLogs({ address: ADDR.vault, events: vaultEvents, fromBlock: a, toBlock: b, strict: true }),
    ]);
    const evs: SepoliaEv[] = [];
    for (const l of [...incoming, ...outgoing]) {
      evs.push({
        type: "Transfer",
        txHash: l.transactionHash,
        logIndex: l.logIndex,
        blockNumber: l.blockNumber,
        ts: 0,
        token: l.address,
        from: l.args.from,
        to: l.args.to,
        value: l.args.value,
      });
    }
    for (const l of own) {
      const base = { txHash: l.transactionHash, logIndex: l.logIndex, blockNumber: l.blockNumber, ts: 0 };
      if (l.eventName === "ContactAdded") evs.push({ ...base, type: "ContactAdded", contact: l.args.contact });
      else if (l.eventName === "LookalikeBlocked")
        evs.push({
          ...base,
          type: "LookalikeBlocked",
          lookalike: l.args.lookalike,
          imitated: l.args.imitated,
          originChainId: l.args.originChainId,
          originTxHash: `0x${l.args.originTxHash.toString(16).padStart(64, "0")}`,
        });
      else if (l.eventName === "Unblocked") evs.push({ ...base, type: "Unblocked", account: l.args.account });
    }
    return evs;
  });
  return parts.flat();
}

async function fetchLasna(from: bigint, to: bigint): Promise<LasnaEv[]> {
  const parts = await pool(ranges(from, to, LASNA_MAX_RANGE), 3, async ([a, b]) => {
    const logs = await lasnaClient.getLogs({ address: ADDR.guard, events: guardEvents, fromBlock: a, toBlock: b, strict: true });
    const evs: LasnaEv[] = [];
    for (const l of logs) {
      const base = { txHash: l.transactionHash, logIndex: l.logIndex, blockNumber: l.blockNumber, ts: 0 };
      switch (l.eventName) {
        case "ContactLearned":
          evs.push({ ...base, type: "ContactLearned", contact: l.args.contact, originChainId: l.args.originChainId });
          break;
        case "TransferChecked":
          evs.push({
            ...base,
            type: "TransferChecked",
            originChainId: l.args.originChainId,
            counterparty: l.args.counterparty,
            kind: l.args.kind,
            verdict: l.args.verdict,
          });
          break;
        case "LookalikeDetected":
          evs.push({
            ...base,
            type: "LookalikeDetected",
            lookalike: l.args.lookalike,
            imitated: l.args.imitated,
            originChainId: l.args.originChainId,
            originTxHash: `0x${l.args.originTxHash.toString(16).padStart(64, "0")}`,
            kind: l.args.kind,
          });
          break;
        case "ProtectionRequested":
          evs.push({ ...base, type: "ProtectionRequested", chainId: l.args.chainId, vault: l.args.vault, lookalike: l.args.lookalike });
          break;
      }
    }
    return evs;
  });
  return parts.flat();
}

async function readState(): Promise<ContractState> {
  const g = { address: ADDR.guard, abi: guardAbi } as const;
  const v = { address: ADDR.vault, abi: vaultAbi } as const;
  const [paused, gContacts, gVaults, prefix, suffix, gBal, gDebt, owner, vContacts, blockedList, vBal, vDebt, vTok, gRes, vRes] =
    await Promise.allSettled([
      lasnaClient.readContract({ ...g, functionName: "paused" }),
      lasnaClient.readContract({ ...g, functionName: "contacts" }),
      lasnaClient.readContract({ ...g, functionName: "vaults" }),
      lasnaClient.readContract({ ...g, functionName: "prefixNibbles" }),
      lasnaClient.readContract({ ...g, functionName: "suffixNibbles" }),
      lasnaClient.getBalance({ address: ADDR.guard }),
      lasnaClient.readContract({ address: ADDR.system, abi: payableAbi, functionName: "debt", args: [ADDR.guard] }),
      sepoliaClient.readContract({ ...v, functionName: "owner" }),
      sepoliaClient.readContract({ ...v, functionName: "contacts" }),
      sepoliaClient.readContract({ ...v, functionName: "blockedList" }),
      sepoliaClient.getBalance({ address: ADDR.vault }),
      sepoliaClient.readContract({ address: ADDR.callbackProxy, abi: payableAbi, functionName: "debt", args: [ADDR.vault] }),
      sepoliaClient.readContract({ address: ADDR.token, abi: erc20Abi, functionName: "balanceOf", args: [ADDR.vault] }),
      lasnaClient.readContract({ address: ADDR.system, abi: payableAbi, functionName: "reserves", args: [ADDR.guard] }),
      sepoliaClient.readContract({ address: ADDR.callbackProxy, abi: payableAbi, functionName: "reserves", args: [ADDR.vault] }),
    ]);
  const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : undefined);

  const list = ok(blockedList) ?? [];
  let blocked: BlockedEntry[] = [];
  if (list.length) {
    const calls = list.flatMap((a) => [
      { ...v, functionName: "isBlocked" as const, args: [a] as const },
      { ...v, functionName: "looksLike" as const, args: [a] as const },
    ]);
    const res = await sepoliaClient.multicall({ contracts: calls, allowFailure: true });
    blocked = list.map((a, i) => ({
      address: a,
      active: res[2 * i].status === "success" ? (res[2 * i].result as boolean) : true,
      imitated: (res[2 * i + 1].status === "success" ? res[2 * i + 1].result : "0x0000000000000000000000000000000000000000") as Address,
    }));
  }

  return {
    loaded: true,
    guardPaused: ok(paused),
    guardBalance: ok(gBal),
    guardReserves: ok(gRes),
    guardDebt: ok(gDebt),
    guardContacts: [...(ok(gContacts) ?? [])],
    guardVaults: [...(ok(gVaults) ?? [])],
    prefix: ok(prefix) ?? 4,
    suffix: ok(suffix) ?? 4,
    vaultOwner: ok(owner),
    vaultContacts: [...(ok(vContacts) ?? [])],
    blocked: blocked.reverse(), // newest first
    vaultBalance: ok(vBal),
    vaultReserves: ok(vRes),
    vaultDebt: ok(vDebt),
    vaultTokens: ok(vTok),
  };
}

/**
 * Reads both chains straight from the browser (no backend):
 *  - Ethereum Sepolia: Transfer logs into / out of the vault (from any token contract) and the vault's own events;
 *  - Reactive Lasna: the guard's events.
 * Then polls for new blocks every few seconds.
 */
export function useFeed(): Feed {
  const sep = useRef(new Map<string, SepoliaEv>());
  const las = useRef(new Map<string, LasnaEv>());
  const blockTs = useRef(new Map<string, number>());
  const cursor = useRef<{ s?: bigint; l?: bigint }>({});
  const wake = useRef<() => void>(() => {});

  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState<Feed["status"]>("loading");
  const [warning, setWarning] = useState<string>();
  const [lastUpdate, setLastUpdate] = useState<number>();
  const [windowStart, setWindowStart] = useState<number>();
  const [heads, setHeads] = useState<{ s?: bigint; l?: bigint }>({});
  const [state, setState] = useState<ContractState>(EMPTY_STATE);
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Math.floor(Date.now() / 1000));
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastStateRead = 0;

    const fillTimes = async () => {
      const need: { chain: "s" | "l"; n: bigint }[] = [];
      const seen = new Set<string>();
      for (const [chain, map] of [["s", sep.current], ["l", las.current]] as const) {
        for (const e of map.values()) {
          const k = `${chain}:${e.blockNumber}`;
          if (e.ts || blockTs.current.has(k) || seen.has(k)) continue;
          seen.add(k);
          need.push({ chain, n: e.blockNumber });
        }
      }
      await pool(need, 4, async ({ chain, n }) => {
        const client = chain === "s" ? sepoliaClient : lasnaClient;
        try {
          const b = await client.getBlock({ blockNumber: n });
          blockTs.current.set(`${chain}:${n}`, Number(b.timestamp));
        } catch {
          /* retried on the next poll */
        }
      });
      for (const [chain, map] of [["s", sep.current], ["l", las.current]] as const) {
        for (const e of map.values()) if (!e.ts) e.ts = blockTs.current.get(`${chain}:${e.blockNumber}`) ?? 0;
      }
    };

    const add = <E extends { txHash: Hex; logIndex: number }>(map: Map<string, E>, evs: E[]) => {
      let added = 0;
      for (const e of evs) {
        const k = key(e);
        if (!map.has(k)) {
          map.set(k, e);
          added++;
        }
      }
      return added;
    };

    const refreshState = async () => {
      lastStateRead = Date.now();
      try {
        const s = await readState();
        if (alive) setState(s);
      } catch {
        /* keep the previous state */
      }
    };

    const initial = async () => {
      const [sHead, lHead] = await Promise.all([sepoliaClient.getBlockNumber(), lasnaClient.getBlockNumber()]);
      const lHeadBlock = await lasnaClient.getBlock({ blockNumber: lHead });
      const nowS = Math.floor(Date.now() / 1000);
      const sFrom = maxB(0n, sHead - BigInt(Math.ceil((LOOKBACK_HOURS * 3600) / SEPOLIA_BLOCK_SECONDS)));

      const stateP = refreshState();
      add(sep.current, await fetchSepolia(sFrom, sHead));
      await fillTimes();

      // Only read Lasna as far back as the oldest Sepolia event (+30 min). Assume 1 block/s, which is a bit
      // more than the real ~1.08 s, so the range always covers enough.
      const oldest = Math.min(...[...sep.current.values()].map((e) => e.ts || nowS), nowS - 3600);
      const back = BigInt(Number(lHeadBlock.timestamp) - oldest + 1800);
      const lFrom = maxB(0n, lHead - back);
      add(las.current, await fetchLasna(lFrom, lHead));
      await fillTimes();
      await stateP;

      cursor.current = { s: sHead, l: lHead };
      if (!alive) return;
      setWindowStart(nowS - LOOKBACK_HOURS * 3600);
      setHeads({ s: sHead, l: lHead });
      setStatus("live");
      setWarning(undefined);
      setLastUpdate(Date.now());
      setVersion((x) => x + 1);
    };

    const poll = async () => {
      const [sHead, lHead] = await Promise.all([sepoliaClient.getBlockNumber(), lasnaClient.getBlockNumber()]);
      const c = cursor.current;
      let added = 0;
      // Re-read a few blocks of overlap: a log can show up slightly after the head moves. Duplicates are ignored.
      if (c.s !== undefined && sHead >= c.s) added += add(sep.current, await fetchSepolia(maxB(0n, c.s - 2n), sHead));
      if (c.l !== undefined && lHead >= c.l) added += add(las.current, await fetchLasna(maxB(0n, c.l - 5n), lHead));
      cursor.current = { s: maxB(sHead, c.s ?? 0n), l: maxB(lHead, c.l ?? 0n) };
      await fillTimes();
      if (added || Date.now() - lastStateRead > 20_000) await refreshState();
      if (!alive) return;
      setHeads({ s: cursor.current.s, l: cursor.current.l });
      setWarning(undefined);
      setLastUpdate(Date.now());
      if (added) setVersion((x) => x + 1);
    };

    const loop = async (first: boolean) => {
      try {
        if (first || cursor.current.s === undefined) await initial();
        else await poll();
      } catch (e) {
        if (!alive) return;
        const msg = e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message : String(e);
        setWarning(`Connection problem, retrying… (${msg.slice(0, 120)})`);
        if (cursor.current.s === undefined) setStatus("error");
      }
      if (!alive) return;
      timer = setTimeout(() => loop(false), cursor.current.s === undefined ? 8_000 : POLL_MS);
    };

    wake.current = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loop(false), 0);
    };
    loop(true);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, []);

  const tick = Math.floor(now / 5);
  const incidents = useMemo(
    () =>
      buildIncidents(
        {
          sepolia: [...sep.current.values()],
          lasna: [...las.current.values()],
          guardContacts: state.guardContacts,
          prefix: state.prefix,
          suffix: state.suffix,
        },
        tick * 5 || Math.floor(Date.now() / 1000),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, tick, state],
  );

  const refresh = useCallback(() => wake.current(), []);

  return {
    status,
    warning,
    lastUpdate,
    windowStart,
    sepoliaHead: heads.s,
    lasnaHead: heads.l,
    now,
    incidents,
    state,
    refresh,
  };
}
