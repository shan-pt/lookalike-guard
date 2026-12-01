// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {console} from "forge-std/Script.sol";
import {LookalikeGuard} from "../src/LookalikeGuard.sol";
import {Addresses, IDepositTo} from "./Addresses.sol";
import {Deployments} from "./Deployments.sol";

/// @notice Step 1 (Reactive Lasna): deploy and fund the reactive contract.
///   forge script script/DeployGuard.s.sol --rpc-url lasna --account <name> --broadcast \
///     --verify --verifier sourcify
/// Optional env (in wei): GUARD_BALANCE (default 0.5 lREACT, kept in the contract for pay()) and GUARD_RESERVE
/// (default 1.5 lREACT, prepaid at the system contract with depositTo). One reaction costs about 0.016-0.02 lREACT,
/// so the default covers roughly 75+ reactions; top up later with depositTo.
contract DeployGuard is Deployments {
    function run() external returns (LookalikeGuard guard) {
        require(block.chainid == Addresses.LASNA, "Run this on Reactive Lasna: --rpc-url lasna");
        uint256 balanceFunding = vm.envOr("GUARD_BALANCE", uint256(0.5 ether));
        uint256 reserveFunding = vm.envOr("GUARD_RESERVE", uint256(1.5 ether));

        vm.startBroadcast();
        guard = new LookalikeGuard{value: balanceFunding}();
        IDepositTo(Addresses.SYSTEM_CONTRACT).depositTo{value: reserveFunding}(address(guard));
        vm.stopBroadcast();

        string memory obj = "lasna";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeAddress(obj, "owner", guard.owner());
        string memory json = vm.serializeAddress(obj, "guard", address(guard));
        _write(block.chainid, json);

        console.log("LookalikeGuard deployed on Lasna:", address(guard));
        console.log("Next: run DeployVault on each user chain (ethereum_sepolia, base_sepolia, unichain_sepolia),");
        console.log("then RegisterVaults on lasna.");
    }
}
