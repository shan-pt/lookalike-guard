import { getAddress, type Address } from "viem";

// Same rule as src/lib/LookalikeLib.sol: two DIFFERENT addresses whose first `prefix` and last `suffix` hex characters
// are equal (case-insensitive). That is exactly what a wallet shows in its short form "0xEE48…9F3a".

const hex = (a: string) => a.toLowerCase().replace(/^0x/, "");

export function isLookalike(suspect: string, contact: string, prefix = 4, suffix = 4): boolean {
  const s = hex(suspect);
  const c = hex(contact);
  if (s === c) return false;
  return s.slice(0, prefix) === c.slice(0, prefix) && s.slice(40 - suffix) === c.slice(40 - suffix);
}

/** The contact that `suspect` imitates, if any. */
export function findImitated(suspect: string, contacts: readonly string[], prefix = 4, suffix = 4): Address | undefined {
  const hit = contacts.find((c) => isLookalike(suspect, c, prefix, suffix));
  return hit ? getAddress(hit) : undefined;
}

/**
 * A fresh random address that keeps the first and last `keep` hex characters of `target` (an attacker would mine one
 * with a vanity-address tool; we just pick random middle characters). Uses the browser's crypto RNG.
 */
export function makeLookalike(target: string, keep = 4): Address {
  const t = hex(target);
  for (;;) {
    const bytes = new Uint8Array(20);
    crypto.getRandomValues(bytes);
    const rnd = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const middle = rnd.slice(keep, 40 - keep);
    const candidate = t.slice(0, keep) + middle + t.slice(40 - keep);
    // The first changed character must differ, otherwise the match would be longer than `keep` (still valid, but we
    // want the demo to show the minimum the guard catches).
    if (candidate[keep] !== t[keep] && candidate[39 - keep] !== t[39 - keep]) return getAddress(`0x${candidate}`);
  }
}

/** Splits a checksummed address into [head, middle, tail] for highlighting the characters a wallet shows. */
export function splitAddress(address: string, keep = 4): [string, string, string] {
  const a = getAddress(address);
  return [a.slice(0, 2 + keep), a.slice(2 + keep, 42 - keep), a.slice(42 - keep)];
}

export const short = (a: string, keep = 4) => `${a.slice(0, 2 + keep)}…${a.slice(42 - keep)}`;
export const shortHash = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;
export const sameAddress = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
