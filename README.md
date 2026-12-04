# 🛡️ Lookalike Guard

**Stops address-poisoning scams across chains: no bot, no server, no keys.**
Built on [Reactive Network Omni](https://dev.reactive.network/).

▶️ **Demo video (2:46):** https://youtu.be/bwrmWG83hsE · 🌐 **Live website:** https://lookalike-guard.vercel.app

> Status: contracts and tests are done (58 tests passing, including fork tests against the real Lasna system contract and
> the Ethereum / Base / Unichain Sepolia callback proxies; 96.8% line coverage).
> **Live on Reactive Lasna + Ethereum Sepolia.** First full loop on 2026-11-23: attack → protection in **12 s**
> ([evidence below](#on-chain-evidence)). More loops and a second user chain are in progress.

---

## The problem: address poisoning

Wallets usually show addresses shortened, like `0xA11c…9F3e`. Scammers create an address with the **same first and last
characters** as someone you pay, then put it into your transaction history with a tiny transfer, a **fake-token**
transfer, or a **zero-value** `transferFrom` (no allowance needed). Later you copy the "familiar" address from your history,
and your money goes to the scammer.

- A peer-reviewed study (USENIX Security 2025) measured **"270M on-chain attacks targeting 17M victims"** on Ethereum and BSC
  over two years, and **"6,633 incidents [that] have caused at least 83.8M USD in losses"**
  ([paper](https://www.usenix.org/conference/usenixsecurity25/presentation/tsuchiya)).
- Two victims lost about **$62M** between December 2025 and January 2026 ([Cointelegraph](https://cointelegraph.com/news/over-62m-lost-address-poisoning-since-december-scam-sniffer)).

**Why I built it:** I copy addresses from my wallet history, which is exactly the habit poisoning exploits. I want
something that protects me **on every chain, 24/7, without trusting a server**, and keeps working once it is set up.

## How it works

```
 Eth / Base / Unichain Sepolia                 Reactive Lasna                              EVERY vault, on EVERY chain
 ┌──────────────────────────────┐  events  ┌───────────────────────────────────┐ callbacks ┌─────────────────────────────┐
 │ GuardedVault (your wallet)   │ ───────▶ │ LookalikeGuard (reactive contract)│ ────────▶ │ GuardedVault.blockLookalike │
 │  ContactAdded(contact)       │          │ 1. LEARN contacts from all chains │           │ → sends to the lookalike    │
 │ any token:                   │          │ 2. CHECK every transfer touching  │           │   now revert everywhere     │
 │  Transfer(x → vault, …)      │          │    a vault: does x imitate a      │           └─────────────────────────────┘
 │  Transfer(vault → x, 0)      │          │    contact?                       │
 └──────────────────────────────┘          │ 3. PROTECT: one callback per vault│
                                           └───────────────────────────────────┘
```

1. **Learn:** every `ContactAdded` from a registered vault adds that address to the guard's contact list, which all chains share.
2. **Check:** for every ERC-20 `Transfer` *into* a vault (dust or fake token), or a **zero-value** `Transfer` *out of* a vault
   (forged send), the guard compares the counterparty with every contact. It is a **lookalike** if it is a different address
   with the same first 4 and last 4 hex characters (adjustable, 3–8).
3. **Protect:** the guard requests a `blockLookalike` callback for **every** vault on **every** chain. From then on,
   `GuardedVault.sendToken` reverts with `RecipientBlocked(lookalike, looksLike)`.

**Learn on one chain, protect on all chains. Attacked on one chain, blocked everywhere, within seconds.**

### Why Reactive Network
Without Reactive you would need an **off-chain bot per chain**, watching every transfer 24/7 and holding a **hot key** to
update your wallets: a server to pay for and one more key to steal. Here the reactive contract **is** the monitor: it keeps
the state (contacts, flagged addresses), makes the decision, and pushes protection to every chain. It is keyless and
serverless. With Omni's ~1 s blocks and instant finality, protection lands seconds after the poisoning transaction, long
before you would copy the address.

## Contracts

| Contract | Chain | Role |
|---|---|---|
| [`LookalikeGuard`](src/LookalikeGuard.sol) | Reactive Lasna | Reactive contract: subscriptions, learn / check / protect logic, owner controls (pause, rule, gas limit) |
| [`GuardedVault`](src/GuardedVault.sol) | Ethereum Sepolia, Base Sepolia, Unichain Sepolia | The user's smart wallet + callback contract. Refuses blocked recipients. |
| [`LookalikeLib`](src/lib/LookalikeLib.sol) | (library) | The lookalike rule (nibble comparison, case-insensitive) |
| [`DemoToken`](src/demo/DemoToken.sol) | user chains | Test stablecoin (tUSD) for the demo |
| [`PoisonKit`](src/demo/PoisonKit.sol) | user chains | **Demo only:** reproduces fake-token dust and zero-value `transferFrom` poisoning |

**Subscriptions per vault** (`*` = `REACTIVE_IGNORE`, `address(0)` = any contract on that chain):

| chainId | contract | topic0 | topic1 | topic2 | Catches |
|---|---|---|---|---|---|
| vault chain | vault | `ContactAdded(address)` | * | * | new contacts |
| vault chain | `address(0)` | `Transfer(address,address,uint256)` | * | vault | incoming dust / fake-token transfers |
| vault chain | `address(0)` | `Transfer(address,address,uint256)` | vault | * | zero-value forged sends |

**Callback:** `blockLookalike(address rc, address lookalike, address imitated, uint256 originChainId, uint256 originTxHash)`.
The first argument is sent as `address(0)`, and Reactive Network replaces it with the guard's address.

## Security model

- `react()` is `onlySystem`: only Reactive's system contract can deliver events.
- `blockLookalike` has **both** `onlyServiceProvider` (only this chain's callback proxy) **and** `onlyCallbackSender(rc)`
  (only callbacks requested by *our* guard). Both are immutable and set at deployment.
- `react()` **never reverts** (fuzz-tested). Reverted reactions are still charged, so unknown logs simply fall through.
- Callbacks are **idempotent**. Duplicate or late deliveries are no-ops, and a real contact is never blocked.
- Bounded work: at most 4 vaults and 32 contacts. Worst case is 213,780 gas with cold storage, versus about 800,000 available.
- Owner-only setters, pause/resume (unsubscribe/resubscribe), and `unblock` as a false-positive escape hatch.

## Tests

```
forge test           # 54 tests: unit, fuzz (1,000 runs each), and a full simulated cross-chain loop
FORK_TESTS=true forge test --match-path test/fork/LiveNetworks.t.sol   # against forks of the REAL testnets
```

| Suite | What it proves |
|---|---|
| `LookalikeLib.t.sol` | The rule: exact edges, case-insensitive, symmetric, every generated lookalike is caught (fuzz) |
| `GuardedVault.t.sol` | Owner-only actions; both callback guards; blocked sends revert; idempotency; never blocks a contact; `coverDebt` |
| `LookalikeGuard.t.sol` | Exact subscriptions; learn/check/protect; ignores NFTs, mints, other chains, and real payments; pause/resume; limits; `react()` never reverts (fuzz); worst-case gas |
| `EndToEnd.t.sol` | **Full loop:** real events → guard → callbacks injected through each chain's proxy → both vaults blocked; normal activity blocks nothing |
| `fork/LiveNetworks.t.sol` | Against the **real** Lasna system contract and the Ethereum / Base / Unichain Sepolia callback proxies |

Coverage (`forge coverage --ir-minimum`): 96.8% of lines, 100% of functions.

## Run it

Requirements: [Foundry](https://getfoundry.sh/). On Windows without a native Foundry install, use the Docker wrapper in this
repo (`.\foundry.cmd forge test`).

```bash
git clone --recurse-submodules <this repo> && cd lookalike-guard
forge build && forge test
```

### Deploy (testnets)
Use a **testnet-only** wallet stored in Foundry's encrypted keystore (`cast wallet import <name> --interactive`), never a raw private key.
```bash
forge script script/DeployGuard.s.sol    --rpc-url lasna            --account <name> --broadcast --verify --verifier sourcify
forge script script/DeployVault.s.sol    --rpc-url ethereum_sepolia --account <name> --broadcast --verify --verifier sourcify
forge script script/DeployVault.s.sol    --rpc-url base_sepolia     --account <name> --broadcast --verify --verifier sourcify
forge script script/DeployVault.s.sol    --rpc-url unichain_sepolia --account <name> --broadcast --verify --verifier sourcify
forge script script/RegisterVaults.s.sol --rpc-url lasna            --account <name> --broadcast
```
Addresses are recorded in [`deployments/`](deployments/).

### Demo
```bash
forge script script/Demo.s.sol --sig "addContact(address)" <ALICE>              --rpc-url base_sepolia     --account <name> --broadcast
forge script script/Demo.s.sol --sig "attackFakeDust(address,uint256)" <ALICE> 1 --rpc-url base_sepolia     --account <name> --broadcast
forge script script/Demo.s.sol --sig "status(address)" <LOOKALIKE>               --rpc-url unichain_sepolia
forge script script/Demo.s.sol --sig "attackZeroValue(address,uint256)" <ALICE> 2 --rpc-url unichain_sepolia --account <name> --broadcast
forge script script/Demo.s.sol --sig "normalPayment(uint256)" 5000000            --rpc-url base_sepolia     --account <name> --broadcast
```

### Website (live dashboard)
Live at **https://lookalike-guard.vercel.app**. [`frontend/`](frontend/) is a static Next.js + TypeScript + Tailwind +
viem site with **no backend**: the browser reads Ethereum Sepolia and Reactive Lasna directly.

- **Live activity:** every event that touches the vault (last 72 h), joined with the guard's reaction on Lasna and the vault's
  callback on Sepolia, shown as steps that turn ✅ / ⏳ / ❌ (with a timeout if Reactive Network does not react).
- **Simulate an attack:** with your own wallet and a little Sepolia ETH, send fake-token dust or a forged 0-value transfer
  from a fresh lookalike of a contact, then follow it step by step until "paying the lookalike now fails". `?tx=<hash>` shares a run.
- **Try a payment:** dry-runs `vault.sendToken` as the owner (`eth_call`), so the vault contract itself answers
  "allowed" or `RecipientBlocked`.
- Status of the guard (active, contacts learned, prepaid fees) and the vault (contacts, blocked list), plus the recorded loops below.

```bash
cd frontend && npm ci && npm run build   # static site in frontend/out (Node 24)
npm run dev                              # http://localhost:3000
```

## On-chain evidence

### Deployed contracts
| Contract | Network | Address |
|---|---|---|
| `LookalikeGuard` (reactive) | Reactive Lasna (5318007) | [`0xBD9c7fea9629e188dCf9B305D71664806859b688`](https://lasna.reactscan.net/address/0xBD9c7fea9629e188dCf9B305D71664806859b688) |
| `GuardedVault` | Ethereum Sepolia (11155111) | [`0xFf1A7E5766287fD857d13760e35fD3B70b2001a6`](https://sepolia.etherscan.io/address/0xFf1A7E5766287fD857d13760e35fD3B70b2001a6) |
| `DemoToken` (tUSD) | Ethereum Sepolia | [`0xFC858436A0F36D5D34f6CF088ee77Bc13AF13293`](https://sepolia.etherscan.io/address/0xFC858436A0F36D5D34f6CF088ee77Bc13AF13293) |
| `PoisonKit` (demo attacker) | Ethereum Sepolia | [`0x2B991Be6c0eCE7761615a634E40281BF14c027AC`](https://sepolia.etherscan.io/address/0x2B991Be6c0eCE7761615a634E40281BF14c027AC) |

### Loop 1: fake-token dust from a lookalike of a contact (2026-11-23)
Contact "Alice" `0xEE4811b9462956C9C3535E79c08776D769CA9F3a` · lookalike `0xEe4848FD216062455c0CAceD9A99D96254ED9F3A`
(same `EE48…9F3a` edges, different middle).

| # | Step | Network | Transaction | Block time (UTC) |
|---|---|---|---|---|
| 1 | Owner adds Alice (origin) | Ethereum Sepolia | [`0x15e8…5b81`](https://sepolia.etherscan.io/tx/0x15e818327cbfb527dbe6b2f249cce9b2bbf0b4c470681e3e0b099930eef75b81) | 15:23:24 |
| 2 | Guard learns Alice (**reactive tx**) | Reactive Lasna | [`0x919b…37c1`](https://lasna.reactscan.net/tx/0x919b630db4defd77fa2b5afd114235d58e1e47169ba1e70c7325ca2f1f4037c1) | 15:23:24 |
| 3 | Attacker dusts the vault (origin) | Ethereum Sepolia | [`0x85c6…70a8`](https://sepolia.etherscan.io/tx/0x85c66c7dbe97c42c75bd1b12fa113de338b9d71517b76b57c52fb89f0d9570a8) | 15:23:48 |
| 4 | Guard detects the lookalike (**reactive tx**) | Reactive Lasna | [`0xcc6d…7ba1`](https://lasna.reactscan.net/tx/0xcc6d823e29f379bfd18f4b7086cd6e00958cee742bdfc662a7e67d7bb7397ba1) | 15:23:49 (+1 s) |
| 5 | Vault blocks the lookalike (**callback tx**) | Ethereum Sepolia | [`0x0533…bd85`](https://sepolia.etherscan.io/tx/0x053386b1c6b04195c07481b562f5d6188416dfeac35ac915c1a920cf4669bd85) | 15:24:00 (+12 s) |

- **End-to-end: 12 s** from the attack's block to the protection's block, which is the very next Sepolia block (Sepolia makes a
  block every 12 s). Reactive reacted **1 s** after the attack block.
- The reactive tx (step 4) is sent by Reactive's node (`0x038E…6B82`) to the system contract `0x8888…8888`. Its input contains
  the attack's tx hash (the `LogRecord`). The callback (step 5) is delivered by the Reactive signer through the official
  Ethereum Sepolia callback proxy `0xAa14…23b4`.
- After step 5, `sendToken(tUSD, lookalike, …)` reverts with `RecipientBlocked`, and paying the real Alice still works.

### Loop 2: zero-value `transferFrom` forgery (2026-11-29)
The attacker makes the real tUSD token log `Transfer(vault → lookalike, 0)` with no allowance, so a fake "send" appears in
the vault's history. Lookalike: `0xeE4819ec6B930ECfdDDedDB519EE59ABA27a9f3A` (5 + 5 matching characters of Alice).

| # | Step | Network | Transaction | Time (UTC) |
|---|---|---|---|---|
| 1 | Forged zero-value transfer (origin) | Ethereum Sepolia | [`0x0d3d…0d63`](https://sepolia.etherscan.io/tx/0x0d3d75bb350023cd94ec24afe2d3147c221a5e2076b47cdd6c4b8b8784650d63) | 14:23:00 |
| 2 | Guard detects it (**reactive tx**) | Reactive Lasna | [`0xf613…2a70`](https://lasna.reactscan.net/tx/0xf613e4a2cbaa3220da61ac5e7891a1ed92164965ba776c06f3a2b8f92ce32a70) | 14:23:00 (same second) |
| 3 | Vault blocks the lookalike (**callback tx**) | Ethereum Sepolia | [`0x0ac9…e8ca`](https://sepolia.etherscan.io/tx/0x0ac9e4d4744ce73e78091d73684d962b45e68b385dcd2bed9df307a3a4aae8ca) | 14:23:12 (+12 s) |

### Loop 3: "nothing should happen", a normal incoming payment (2026-11-29)
A payment into the vault from an address that does **not** imitate any contact.

| # | Step | Network | Transaction |
|---|---|---|---|
| 1 | Normal tUSD payment into the vault (origin) | Ethereum Sepolia | [`0xfb04…9832`](https://sepolia.etherscan.io/tx/0xfb0415a5212c755f34c71616a5504fb754e7f4480ec01547dfe8a5a09f0b9832) |
| 2 | Guard checks it: `TransferChecked(…, verdict = clean)` (**reactive tx**) | Reactive Lasna | [`0x2a3a…be54`](https://lasna.reactscan.net/tx/0x2a3a9f7413d3665a0f726937f229c446fde0998f11242ee4783d444de7cbbe54) |
| 3 | **No callback**: the vault's blocked list is unchanged | Ethereum Sepolia | — |

### Loop 4: recorded live on the website (2026-11-29)
A new fake-dust attack from `0xEe48F0C87872ed1D2AF2A80b701f1DD55BC59F3A` (a fresh lookalike of Alice), recorded on the
dashboard while it happened.

| # | Step | Network | Transaction | Block time (UTC) |
|---|---|---|---|---|
| 1 | Attacker dusts the vault (origin) | Ethereum Sepolia | [`0xae51…dbcc`](https://sepolia.etherscan.io/tx/0xae514d8df7c01d19737fbb16342f7334bbc6c41827a5685e7b8c0213b253dbcc) | 15:44:24 |
| 2 | Guard detects the lookalike (**reactive tx**) | Reactive Lasna | [`0xa1f0…9739`](https://lasna.reactscan.net/tx/0xa1f003961178f489ac3bb1910584a9610a6c5b95e422faf187427d602b759739) | 15:44:24 (same second) |
| 3 | Vault blocks the lookalike (**callback tx**) | Ethereum Sepolia | [`0x4aec…db68`](https://sepolia.etherscan.io/tx/0x4aec1f5f0f74a766c8183226b6c36d99eacb55bf630bfb2d04f25717f2fcdb68) | 15:44:36 (+12 s, next block) |

*Coming next: a second user chain (Base Sepolia), where one attack blocks the lookalike on both chains.*

## Honest limits

- Protection applies to funds sent **through a GuardedVault** (smart-wallet style). Plain wallets (EOAs) would need a wallet
  integration (for example a Safe module). That is future work.
- **Cold start:** an address can only be protected after the guard has learned it as a contact. A lookalike that reached
  the vault *before* its contact was learned is not blocked retroactively (the guard does not re-scan the past); it is
  blocked the next time it touches the vault, and the website's payment check warns about it meanwhile.
  *Future work:* keep a short memory of recent unknown senders and re-check it whenever a new contact is learned.
- Addresses the owner adds as contacts are trusted and never blocked, by design.
- **Cost of spam:** anyone can emit fake `Transfer` events to a vault, and each one costs the guard one reaction fee
  (about 0.016 lREACT on Lasna). The owner can `pause()`. A production version would add per-sender rate limits.
- The rule compares the first and last N hex characters (default 4). A lookalike that matches more characters is still
  caught; one that imitates a contact the guard never learned is not.
- Testnet demo. Not audited. Don't use with real funds.

## License
[MIT](LICENSE)
