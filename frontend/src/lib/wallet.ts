"use client";

import {
  BaseError,
  ContractFunctionRevertedError,
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type Hex,
  type WalletClient,
} from "viem";
import { poisonKitAbi, vaultAbi } from "./abi";
import { sepoliaClient } from "./clients";
import { ADDR, SEPOLIA_RPCS, sepolia } from "./config";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export const hasWallet = () => typeof window !== "undefined" && !!window.ethereum;

export interface Connected {
  client: WalletClient;
  account: Address;
}

/** Asks the visitor's browser wallet (MetaMask, Rabby, …) for an account and switches it to Ethereum Sepolia. */
export async function connectWallet(): Promise<Connected> {
  if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask or Rabby to send a test attack.");
  const client = createWalletClient({ chain: sepolia, transport: custom(window.ethereum) });
  const [account] = await client.requestAddresses();
  if (!account) throw new Error("The wallet did not share an account.");
  await ensureSepolia(client);
  return { client, account };
}

async function ensureSepolia(client: WalletClient) {
  if ((await client.getChainId()) === sepolia.id) return;
  try {
    await client.switchChain({ id: sepolia.id });
  } catch (e) {
    if (codeOf(e) !== 4902) throw e;
    await client.addChain({ chain: { ...sepolia, rpcUrls: { default: { http: SEPOLIA_RPCS } } } });
  }
}

export type AttackKind = "dust" | "zero";

/** Sends one demo attack from the visitor's wallet. Returns the transaction hash as soon as the wallet signs. */
export async function sendAttack(c: Connected, kind: AttackKind, lookalike: Address): Promise<Hex> {
  await ensureSepolia(c.client);
  if (kind === "dust") {
    // A believable dust amount: 0.01 - 0.99 "FAKE" (6 decimals).
    const amount = BigInt(10_000 + Math.floor(Math.random() * 980_000));
    return c.client.writeContract({
      account: c.account,
      chain: sepolia,
      address: ADDR.poisonKit,
      abi: poisonKitAbi,
      functionName: "fakeDust",
      args: [lookalike, ADDR.vault, amount],
    });
  }
  return c.client.writeContract({
    account: c.account,
    chain: sepolia,
    address: ADDR.poisonKit,
    abi: poisonKitAbi,
    functionName: "zeroValueTransfer",
    args: [ADDR.token, ADDR.vault, lookalike],
  });
}

export type PaymentCheck =
  | { result: "allowed" }
  | { result: "blocked"; imitated: Address }
  | { result: "error"; message: string };

/**
 * Dry run of vault.sendToken(tUSD, to, 1 unit) as the vault owner (eth_call: nothing is signed or sent).
 * The vault itself decides: it reverts with RecipientBlocked for a blocked lookalike.
 */
export async function checkPayment(owner: Address, to: Address): Promise<PaymentCheck> {
  try {
    await sepoliaClient.simulateContract({
      account: owner,
      address: ADDR.vault,
      abi: vaultAbi,
      functionName: "sendToken",
      args: [ADDR.token, to, 1n],
    });
    return { result: "allowed" };
  } catch (e) {
    if (e instanceof BaseError) {
      const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
      if (revert instanceof ContractFunctionRevertedError && revert.data?.errorName === "RecipientBlocked") {
        return { result: "blocked", imitated: revert.data.args?.[1] as Address };
      }
      if (revert instanceof ContractFunctionRevertedError && revert.data?.errorName === "ERC20InsufficientBalance") {
        // The vault ran out of demo tokens; the block list still decides, so ask it directly.
        const blocked = await sepoliaClient.readContract({ address: ADDR.vault, abi: vaultAbi, functionName: "isBlocked", args: [to] });
        if (!blocked) return { result: "allowed" };
        const imitated = await sepoliaClient.readContract({ address: ADDR.vault, abi: vaultAbi, functionName: "looksLike", args: [to] });
        return { result: "blocked", imitated };
      }
    }
    return { result: "error", message: friendlyError(e) };
  }
}

function codeOf(e: unknown): number | undefined {
  let cur: unknown = e;
  for (let i = 0; i < 6 && cur && typeof cur === "object"; i++) {
    const c = (cur as { code?: unknown }).code;
    if (typeof c === "number") return c;
    cur = (cur as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Short, plain-English error text for the page. */
export function friendlyError(e: unknown): string {
  const code = codeOf(e);
  const text = e instanceof BaseError ? e.shortMessage : e instanceof Error ? e.message : String(e);
  if (code === 4001 || /reject|denied|cancel/i.test(text)) return "You cancelled the request in your wallet.";
  if (/insufficient funds/i.test(text) || (e instanceof BaseError && /insufficient funds/i.test(e.details ?? "")))
    return "Your wallet needs a little Sepolia ETH for gas (free from a Sepolia faucet).";
  if (code === 4902) return "Please add the Ethereum Sepolia network to your wallet.";
  return text.length > 180 ? `${text.slice(0, 180)}…` : text;
}
