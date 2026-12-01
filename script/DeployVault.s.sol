// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {console} from "forge-std/Script.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {GuardedVault} from "../src/GuardedVault.sol";
import {DemoToken} from "../src/demo/DemoToken.sol";
import {PoisonKit} from "../src/demo/PoisonKit.sol";
import {Addresses, IDepositTo} from "./Addresses.sol";
import {Deployments} from "./Deployments.sol";

/// @notice Step 2 (each user chain): deploy the demo token, the GuardedVault and the PoisonKit, and fund the vault's
///         callback fees at this chain's callback proxy.
///   forge script script/DeployVault.s.sol --rpc-url ethereum_sepolia --account <name> --broadcast \
///     --verify --verifier sourcify
///   (supported: ethereum_sepolia, base_sepolia, unichain_sepolia)
/// Needs deployments/5318007.json from step 1 (or env GUARD). Optional env (in wei): VAULT_CALLBACK_FUNDS
/// (default 0.005 ETH; testnet callbacks cost a tiny fraction of that).
contract DeployVault is Deployments {
    function run() external {
        address proxy = Addresses.callbackProxy(block.chainid); // reverts on unsupported chains
        address guard = vm.envOr("GUARD", address(0));
        if (guard == address(0)) guard = _load(Addresses.LASNA, "guard");
        uint256 callbackFunds = vm.envOr("VAULT_CALLBACK_FUNDS", uint256(0.005 ether));

        vm.startBroadcast();
        DemoToken token = new DemoToken();
        GuardedVault vault = new GuardedVault(IPayable(payable(proxy)), guard);
        PoisonKit kit = new PoisonKit();
        token.mint(address(vault), 1_000e6);
        IDepositTo(proxy).depositTo{value: callbackFunds}(address(vault));
        vm.stopBroadcast();

        string memory obj = "chain";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeAddress(obj, "guard", guard);
        vm.serializeAddress(obj, "callbackProxy", proxy);
        vm.serializeAddress(obj, "token", address(token));
        vm.serializeAddress(obj, "poisonKit", address(kit));
        string memory json = vm.serializeAddress(obj, "vault", address(vault));
        _write(block.chainid, json);

        console.log("GuardedVault:", address(vault));
        console.log("DemoToken (tUSD):", address(token));
        console.log("PoisonKit (demo attacker):", address(kit));
    }
}
