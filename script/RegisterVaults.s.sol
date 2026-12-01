// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {console} from "forge-std/Script.sol";
import {LookalikeGuard} from "../src/LookalikeGuard.sol";
import {Addresses} from "./Addresses.sol";
import {Deployments} from "./Deployments.sol";

/// @notice Step 3 (Reactive Lasna): register every deployed vault with the guard, which subscribes to its events.
///   forge script script/RegisterVaults.s.sol --rpc-url lasna --account <name> --broadcast
contract RegisterVaults is Deployments {
    function run() external {
        require(block.chainid == Addresses.LASNA, "Run this on Reactive Lasna: --rpc-url lasna");
        LookalikeGuard guard = LookalikeGuard(payable(_load(Addresses.LASNA, "guard")));

        uint256[3] memory chains = [Addresses.BASE_SEPOLIA, Addresses.UNICHAIN_SEPOLIA, Addresses.ETHEREUM_SEPOLIA];
        vm.startBroadcast();
        for (uint256 i; i < chains.length; ++i) {
            if (!_has(chains[i])) continue;
            address vault = _load(chains[i], "vault");
            if (guard.isVault(chains[i], vault)) {
                console.log("already registered:", vault);
                continue;
            }
            guard.addVault(chains[i], vault);
            console.log("registered vault", vault, "on chain", chains[i]);
        }
        vm.stopBroadcast();
    }
}
