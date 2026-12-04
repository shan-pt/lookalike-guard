import { defineChain, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";

// ---------------------------------------------------------------------------------------------------------------------
// Chains (testnets only). Addresses come from ../deployments/*.json and https://dev.reactive.network/origins-and-destinations
// ---------------------------------------------------------------------------------------------------------------------

export const lasna = defineChain({
  id: 5318007,
  name: "Reactive Lasna",
  nativeCurrency: { name: "Lasna REACT", symbol: "lREACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
  blockExplorers: { default: { name: "Reactscan", url: "https://lasna.reactscan.net" } },
  testnet: true,
});

export { sepolia };

/** Browser-friendly Sepolia RPCs (all send CORS headers). The first one is used unless it fails. */
export const SEPOLIA_RPCS = [
  "https://rpc.sepolia.ethpandaops.io",
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://sepolia.gateway.tenderly.co",
];
export const LASNA_RPC = "https://lasna-rpc.rnk.dev/";

export const ORIGIN_CHAIN_ID = 11155111n;

// ---------------------------------------------------------------------------------------------------------------------
// Live contracts
// ---------------------------------------------------------------------------------------------------------------------

export const ADDR = {
  /** LookalikeGuard reactive contract on Reactive Lasna. */
  guard: "0xBD9c7fea9629e188dCf9B305D71664806859b688",
  /** GuardedVault on Ethereum Sepolia (the protected wallet). */
  vault: "0xFf1A7E5766287fD857d13760e35fD3B70b2001a6",
  /** Demo ERC-20 (tUSD, 6 decimals) on Ethereum Sepolia. */
  token: "0xFC858436A0F36D5D34f6CF088ee77Bc13AF13293",
  /** Demo-only attack helper on Ethereum Sepolia (anyone can call it; it can't move funds). */
  poisonKit: "0x2B991Be6c0eCE7761615a634E40281BF14c027AC",
  /** Reactive callback proxy on Ethereum Sepolia. */
  callbackProxy: "0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4",
  /** Reactive system contract on Lasna. */
  system: "0x8888888888888888888888888888888888888888",
} as const satisfies Record<string, Address>;

/** Public GitHub repository. Leave empty until the repo is public; the link is hidden while empty. */
export const REPO_URL = "https://github.com/shan-pt/lookalike-guard";

// ---------------------------------------------------------------------------------------------------------------------
// Explorers
// ---------------------------------------------------------------------------------------------------------------------

export type ChainKey = "sepolia" | "lasna";

const EXPLORER: Record<ChainKey, string> = {
  sepolia: "https://sepolia.etherscan.io",
  lasna: "https://lasna.reactscan.net",
};

export const CHAIN_LABEL: Record<ChainKey, string> = {
  sepolia: "Ethereum Sepolia",
  lasna: "Reactive Lasna",
};

export const txUrl = (chain: ChainKey, hash: string) => `${EXPLORER[chain]}/tx/${hash}`;
export const addressUrl = (chain: ChainKey, address: string) => `${EXPLORER[chain]}/address/${address}`;

// ---------------------------------------------------------------------------------------------------------------------
// Live monitor timing
// ---------------------------------------------------------------------------------------------------------------------

/** How far back the live monitor looks when the page opens. */
export const LOOKBACK_HOURS = 72;
/** Sepolia: 12 s blocks. Its RPC accepts up to ~50,000 blocks per log query. */
export const SEPOLIA_BLOCK_SECONDS = 12;
export const SEPOLIA_MAX_RANGE = 20_000n;
/** Lasna: about 1.08 s blocks. Its RPC accepts at most 30,000 blocks per log query. */
export const LASNA_BLOCK_SECONDS = 1.08;
export const LASNA_MAX_RANGE = 25_000n;
/** Poll interval for new blocks. */
export const POLL_MS = 4_000;
/** Reactive Network normally reacts in ~1-5 s. After this long without a reaction, the step is shown as failed. */
export const REACTION_TIMEOUT_S = 180;
/** The destination callback normally lands ~12 s after the reaction. After this long, the step is shown as failed. */
export const CALLBACK_TIMEOUT_S = 300;

// ---------------------------------------------------------------------------------------------------------------------
// Recorded evidence (the same loops as in the README). Shown even if the live RPCs are down.
// ---------------------------------------------------------------------------------------------------------------------

export interface RecordedStep {
  label: string;
  chain: ChainKey;
  hash: Hex;
  time: string;
  reactive?: boolean;
}
export interface RecordedLoop {
  title: string;
  date: string;
  summary: string;
  steps: RecordedStep[];
}

export const RECORDED_LOOPS: RecordedLoop[] = [
  {
    title: "Loop 1: fake-token dust from a lookalike of Alice",
    date: "2026-11-23",
    summary:
      "The vault owner adds Alice. An attacker sends fake tokens from 0xEe48…9F3A, an address that copies Alice's first and last 4 characters. Reactive Network detects it 1 s later and the vault blocks the address 12 s after that.",
    steps: [
      { label: "Owner adds Alice", chain: "sepolia", hash: "0x15e818327cbfb527dbe6b2f249cce9b2bbf0b4c470681e3e0b099930eef75b81", time: "15:23:24" },
      { label: "Guard learns Alice", chain: "lasna", hash: "0x919b630db4defd77fa2b5afd114235d58e1e47169ba1e70c7325ca2f1f4037c1", time: "15:23:24", reactive: true },
      { label: "Attacker dusts the vault", chain: "sepolia", hash: "0x85c66c7dbe97c42c75bd1b12fa113de338b9d71517b76b57c52fb89f0d9570a8", time: "15:23:48" },
      { label: "Guard detects the lookalike", chain: "lasna", hash: "0xcc6d823e29f379bfd18f4b7086cd6e00958cee742bdfc662a7e67d7bb7397ba1", time: "15:23:49 (+1 s)", reactive: true },
      { label: "Vault blocks the lookalike", chain: "sepolia", hash: "0x053386b1c6b04195c07481b562f5d6188416dfeac35ac915c1a920cf4669bd85", time: "15:24:00 (+12 s)" },
    ],
  },
  {
    title: "Loop 2: forged zero-value transfer",
    date: "2026-11-29",
    summary:
      "Anyone can make a token log Transfer(vault → lookalike, 0) without permission, so the fake address appears in the vault's own history. The guard catches it in the same second; the vault blocks it 12 s later.",
    steps: [
      { label: "Forged zero-value transfer", chain: "sepolia", hash: "0x0d3d75bb350023cd94ec24afe2d3147c221a5e2076b47cdd6c4b8b8784650d63", time: "14:23:00" },
      { label: "Guard detects it", chain: "lasna", hash: "0xf613e4a2cbaa3220da61ac5e7891a1ed92164965ba776c06f3a2b8f92ce32a70", time: "14:23:00 (same second)", reactive: true },
      { label: "Vault blocks the lookalike", chain: "sepolia", hash: "0x0ac9e4d4744ce73e78091d73684d962b45e68b385dcd2bed9df307a3a4aae8ca", time: "14:23:12 (+12 s)" },
    ],
  },
  {
    title: "Loop 3: a normal payment (nothing should happen)",
    date: "2026-11-29",
    summary:
      "A real tUSD payment from an address that does not imitate any contact. The guard checks it and records verdict \"clean\". No callback is sent and nothing is blocked.",
    steps: [
      { label: "Normal tUSD payment into the vault", chain: "sepolia", hash: "0xfb0415a5212c755f34c71616a5504fb754e7f4480ec01547dfe8a5a09f0b9832", time: "" },
      { label: "Guard checks it: verdict clean", chain: "lasna", hash: "0x2a3a9f7413d3665a0f726937f229c446fde0998f11242ee4783d444de7cbbe54", time: "", reactive: true },
    ],
  },
];
