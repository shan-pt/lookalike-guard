import { parseAbi, parseAbiItem } from "viem";

// Only the parts of the contracts the website uses. Source of truth: ../src/*.sol

export const guardEvents = parseAbi([
  "event ContactLearned(address indexed contact, uint256 indexed originChainId)",
  "event TransferChecked(uint256 indexed originChainId, address indexed counterparty, uint8 kind, uint8 verdict)",
  "event LookalikeDetected(address indexed lookalike, address indexed imitated, uint256 indexed originChainId, uint256 originTxHash, uint8 kind)",
  "event ProtectionRequested(uint256 indexed chainId, address indexed vault, address indexed lookalike)",
]);

export const guardAbi = [
  ...parseAbi([
    "function owner() view returns (address)",
    "function paused() view returns (bool)",
    "function prefixNibbles() view returns (uint8)",
    "function suffixNibbles() view returns (uint8)",
    "function contacts() view returns (address[])",
    "function vaults() view returns ((uint256 chainId, address vault)[])",
  ]),
  ...guardEvents,
] as const;

export const vaultEvents = parseAbi([
  "event ContactAdded(address indexed contact)",
  "event LookalikeBlocked(address indexed lookalike, address indexed imitated, uint256 originChainId, uint256 originTxHash)",
  "event Unblocked(address indexed account)",
]);

export const vaultAbi = [
  ...parseAbi([
    "function owner() view returns (address)",
    "function isContact(address) view returns (bool)",
    "function isBlocked(address) view returns (bool)",
    "function looksLike(address) view returns (address)",
    "function contacts() view returns (address[])",
    "function blockedList() view returns (address[])",
    "function sendToken(address token, address to, uint256 amount)",
    "error NotOwner(address caller)",
    "error ZeroAddress()",
    "error RecipientBlocked(address recipient, address looksLike)",
    "error NativeTransferFailed()",
    "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  ]),
  ...vaultEvents,
] as const;

export const poisonKitAbi = parseAbi([
  "function fakeDust(address fakeSender, address victim, uint256 amount)",
  "function zeroValueTransfer(address token, address victim, address lookalike)",
]);

export const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)"]);

/** Callback proxy (Sepolia) / system contract (Lasna): prepaid fees (`depositTo`) and outstanding debt of a contract. */
export const payableAbi = parseAbi([
  "function debt(address) view returns (uint256)",
  "function reserves(address) view returns (uint256)",
]);

export const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
