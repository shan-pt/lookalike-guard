import { createPublicClient, fallback, http } from "viem";
import { LASNA_RPC, SEPOLIA_RPCS, lasna, sepolia } from "./config";

// Read-only clients. The website never holds a key; writes go through the visitor's own wallet (see wallet.ts).

export const sepoliaClient = createPublicClient({
  chain: sepolia,
  transport: fallback(SEPOLIA_RPCS.map((url) => http(url, { timeout: 20_000, retryCount: 1 }))),
});

export const lasnaClient = createPublicClient({
  chain: lasna,
  transport: http(LASNA_RPC, { timeout: 20_000, retryCount: 2 }),
});
