// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {LookalikeGuard} from "../../src/LookalikeGuard.sol";
import {GuardedVault} from "../../src/GuardedVault.sol";
import {PoisonKit} from "../../src/demo/PoisonKit.sol";
import {Addresses, IDepositTo} from "../../script/Addresses.sol";

/// @notice Runs our contracts against FORKS of the real testnets (real system contract, real callback proxies).
///         No keys, no real transactions. Skipped unless FORK_TESTS=true:
///           FORK_TESTS=true forge test --match-path test/fork/LiveNetworks.t.sol -vv
contract LiveNetworksForkTest is Test {
    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    bytes32 internal constant CALLBACK_REQUEST_TOPIC =
        keccak256("CallbackRequest(uint256,address,address,uint8,bytes)");

    function setUp() public {
        if (!vm.envOr("FORK_TESTS", false)) vm.skip(true);
    }

    /// The real Lasna system contract accepts our subscriptions, and requestCallbackV_1_0 from react() works.
    function test_lasna_guardWorksWithTheRealSystemContract() public {
        vm.createSelectFork("lasna");
        assertEq(block.chainid, Addresses.LASNA);
        vm.deal(owner, 10 ether);

        address vaultBase = makeAddr("vaultBase");
        address vaultUni = makeAddr("vaultUnichain");

        vm.startPrank(owner);
        LookalikeGuard guard = new LookalikeGuard{value: 1 ether}();
        IDepositTo(Addresses.SYSTEM_CONTRACT).depositTo{value: 2 ether}(address(guard));
        guard.addVault(Addresses.BASE_SEPOLIA, vaultBase); // 3 real subscribe() calls
        guard.addVault(Addresses.UNICHAIN_SEPOLIA, vaultUni); // 3 more
        vm.stopPrank();

        emit log_named_uint(
            "guard reserves after deposit (wei)", IDepositTo(Addresses.SYSTEM_CONTRACT).reserves(address(guard))
        );
        emit log_named_uint("guard debt (wei)", IDepositTo(Addresses.SYSTEM_CONTRACT).debt(address(guard)));
        assertEq(IDepositTo(Addresses.SYSTEM_CONTRACT).debt(address(guard)), 0, "no debt after setup");

        // Learn Alice, then a lookalike dusts the Base vault. The network calls react() from the system contract.
        IReactive.LogRecord memory learn;
        learn.chainId = Addresses.BASE_SEPOLIA;
        learn.contractAddress = vaultBase;
        learn.topic0 = guard.CONTACT_ADDED_TOPIC_0();
        learn.topic1 = uint256(uint160(alice));
        learn.opCode = 2;
        vm.prank(Addresses.SYSTEM_CONTRACT);
        guard.react(learn);
        assertTrue(guard.isContact(alice));

        address poison = new PoisonKit().makeLookalike(alice, 4, 1);
        IReactive.LogRecord memory dust;
        dust.chainId = Addresses.BASE_SEPOLIA;
        dust.contractAddress = makeAddr("fakeToken");
        dust.topic0 = guard.TRANSFER_TOPIC_0();
        dust.topic1 = uint256(uint160(poison));
        dust.topic2 = uint256(uint160(vaultBase));
        dust.data = abi.encode(uint256(1));
        dust.opCode = 3;
        dust.txHash = 0x1234;

        vm.recordLogs();
        vm.prank(Addresses.SYSTEM_CONTRACT);
        guard.react(dust);

        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 requests;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == Addresses.SYSTEM_CONTRACT && logs[i].topics[0] == CALLBACK_REQUEST_TOPIC) {
                ++requests;
            }
        }
        assertEq(requests, 2, "the real system contract emitted one CallbackRequest per vault");
        assertTrue(guard.isFlagged(poison));
    }

    function test_baseSepolia_vaultWorksWithTheRealCallbackProxy() public {
        _checkVaultOnFork("base_sepolia", Addresses.BASE_SEPOLIA);
    }

    function test_unichainSepolia_vaultWorksWithTheRealCallbackProxy() public {
        _checkVaultOnFork("unichain_sepolia", Addresses.UNICHAIN_SEPOLIA);
    }

    function test_ethereumSepolia_vaultWorksWithTheRealCallbackProxy() public {
        _checkVaultOnFork("ethereum_sepolia", Addresses.ETHEREUM_SEPOLIA);
    }

    function _checkVaultOnFork(string memory rpc, uint256 chainId) internal {
        vm.createSelectFork(rpc);
        assertEq(block.chainid, chainId);
        address proxy = Addresses.callbackProxy(chainId);
        address guard = makeAddr("guardOnLasna");
        vm.deal(owner, 1 ether);

        vm.startPrank(owner);
        GuardedVault vault = new GuardedVault(IPayable(payable(proxy)), guard);
        IDepositTo(proxy).depositTo{value: 0.01 ether}(address(vault));
        vm.stopPrank();

        assertEq(IDepositTo(proxy).reserves(address(vault)), 0.01 ether, "funded at the real proxy");
        assertEq(IDepositTo(proxy).debt(address(vault)), 0);

        // The real proxy is the only address allowed to deliver, and only on behalf of our guard.
        address poison = new PoisonKit().makeLookalike(alice, 4, 2);
        vm.prank(proxy);
        vault.blockLookalike(guard, poison, alice, Addresses.BASE_SEPOLIA, 0x1234);
        assertTrue(vault.isBlocked(poison));
    }
}
