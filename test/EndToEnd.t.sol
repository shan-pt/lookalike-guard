// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Vm} from "forge-std/Test.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {LookalikeGuard} from "../src/LookalikeGuard.sol";
import {GuardedVault} from "../src/GuardedVault.sol";
import {DemoToken} from "../src/demo/DemoToken.sol";
import {PoisonKit} from "../src/demo/PoisonKit.sol";
import {MockSystemContract} from "./mocks/MockSystemContract.sol";
import {ReactiveTestBase} from "./utils/ReactiveTestBase.sol";

/// @notice Simulates the whole cross-chain loop on one local EVM:
///         real contract events -> (Reactive Network relays matching logs) -> LookalikeGuard.react()
///         -> callback requests -> (callback proxy delivers, with the guard address injected) -> GuardedVaults.
contract EndToEndTest is ReactiveTestBase {
    uint256 internal constant CONTACT_ADDED_TOPIC_0 = uint256(keccak256("ContactAdded(address)"));

    LookalikeGuard internal guard;
    GuardedVault internal vaultBase;
    GuardedVault internal vaultUni;
    DemoToken internal tUsd;
    PoisonKit internal kit;

    address internal owner = makeAddr("owner");
    address internal attacker = makeAddr("attacker");
    address internal proxyBase = makeAddr("callbackProxyBaseSepolia");
    address internal proxyUni = makeAddr("callbackProxyUnichainSepolia");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        _installMockSystem();

        vm.startPrank(owner);
        // Deployment order from the Reactive docs: reactive contract -> callback contracts -> register them.
        guard = new LookalikeGuard();
        vaultBase = new GuardedVault(IPayable(payable(proxyBase)), address(guard));
        vaultUni = new GuardedVault(IPayable(payable(proxyUni)), address(guard));
        guard.addVault(BASE_SEPOLIA, address(vaultBase));
        guard.addVault(UNICHAIN_SEPOLIA, address(vaultUni));

        tUsd = new DemoToken();
        tUsd.mint(address(vaultBase), 1_000e6);
        tUsd.mint(address(vaultUni), 1_000e6);
        vm.stopPrank();

        kit = new PoisonKit();
    }

    // --- the simulated network --------------------------------------------------------------------------------------

    function _vaultOn(uint256 chainId) internal view returns (address) {
        return chainId == BASE_SEPOLIA ? address(vaultBase) : address(vaultUni);
    }

    /// @dev Mirrors the guard's three subscriptions for the vault on `chainId`.
    function _matchesSubscription(Vm.Log memory l, uint256 chainId) internal view returns (bool) {
        if (l.topics.length == 0) return false;
        bytes32 vaultTopic = bytes32(uint256(uint160(_vaultOn(chainId))));
        if (uint256(l.topics[0]) == CONTACT_ADDED_TOPIC_0) return l.emitter == _vaultOn(chainId);
        if (uint256(l.topics[0]) == TRANSFER_TOPIC_0 && l.topics.length >= 3) {
            return l.topics[2] == vaultTopic || l.topics[1] == vaultTopic;
        }
        return false;
    }

    /// @dev Reactive Network: every recorded log that matches a subscription triggers one reactive transaction.
    function _relay(uint256 chainId) internal returns (uint256 reactions) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (!_matchesSubscription(logs[i], chainId)) continue;
            vm.prank(SYSTEM_ADDR);
            guard.react(_toRecord(logs[i], chainId));
            ++reactions;
        }
    }

    /// @dev Callback proxies: deliver every requested callback, writing the requester into the first argument.
    function _deliverCallbacks() internal returns (uint256 delivered, uint256 maxGasUsed) {
        uint256 n = sys.callbackCount();
        for (uint256 i; i < n; ++i) {
            MockSystemContract.Callback memory cb = sys.callbackAt(i);
            address proxy = cb.chainId == BASE_SEPOLIA ? proxyBase : proxyUni;
            bytes memory payload = _injectSender(cb.payload, cb.requester);

            vm.prank(proxy);
            uint256 before = gasleft();
            (bool ok,) = cb.recipient.call{gas: cb.gasLimit}(payload);
            uint256 used = before - gasleft();

            assertTrue(ok, "callback must succeed");
            if (used > maxGasUsed) maxGasUsed = used;
            ++delivered;
        }
        sys.clearCallbacks();
    }

    function _ownerSends(GuardedVault vault, uint256 chainId, address to, uint256 amount) internal {
        vm.recordLogs();
        vm.prank(owner);
        vault.sendToken(tUsd, to, amount);
        _relay(chainId);
    }

    // --- scenarios ------------------------------------------------------------------------------------------------

    /// Attack on Base Sepolia, protection on BOTH chains.
    function test_fakeTokenDustOnBaseBlocksTheLookalikeOnEveryChain() public {
        // 1. The owner pays Alice from the Base vault -> the guard learns Alice.
        _ownerSends(vaultBase, BASE_SEPOLIA, alice, 10e6);
        assertTrue(guard.isContact(alice));

        // 2. The attacker dusts the Base vault from an address that looks like Alice (fake token, nothing moves).
        address poison = kit.makeLookalike(alice, 4, 42);
        vm.recordLogs();
        vm.prank(attacker);
        kit.fakeDust(poison, address(vaultBase), 1e6);
        assertEq(_relay(BASE_SEPOLIA), 1);

        // 3. One reactive transaction -> one callback per chain.
        assertEq(sys.callbackCount(), 2);
        (uint256 delivered, uint256 maxGas) = _deliverCallbacks();
        assertEq(delivered, 2);
        assertLt(maxGas, 150_000, "blockLookalike is cheap; 1,000,000 gas leaves room for proxy overhead");

        assertTrue(vaultBase.isBlocked(poison));
        assertTrue(vaultUni.isBlocked(poison));

        // 4. On Unichain, where nothing happened, the owner copies the poisoned address by mistake: blocked.
        vm.expectRevert(abi.encodeWithSelector(GuardedVault.RecipientBlocked.selector, poison, alice));
        vm.prank(owner);
        vaultUni.sendToken(tUsd, poison, 50e6);

        // ...while paying the real Alice still works.
        vm.prank(owner);
        vaultUni.sendToken(tUsd, alice, 50e6);
        assertEq(tUsd.balanceOf(alice), 60e6);
        assertEq(tUsd.balanceOf(poison), 0);
    }

    /// Zero-value transferFrom forgery on Unichain, contact learned on Base.
    function test_zeroValueForgeryOnUnichainIsBlockedEverywhere() public {
        vm.recordLogs();
        vm.prank(owner);
        vaultBase.addContact(alice);
        _relay(BASE_SEPOLIA);

        address poison = kit.makeLookalike(alice, 5, 9);
        vm.recordLogs();
        vm.prank(attacker);
        kit.zeroValueTransfer(tUsd, address(vaultUni), poison); // logs Transfer(vaultUni -> poison, 0)
        assertEq(_relay(UNICHAIN_SEPOLIA), 1);

        _deliverCallbacks();
        assertTrue(vaultBase.isBlocked(poison));
        assertTrue(vaultUni.isBlocked(poison));
        assertEq(vaultUni.looksLike(poison), alice);
    }

    /// Normal life: mints, payments from strangers and the owner's own payments never block anything.
    function test_normalActivityNeverBlocksAnything() public {
        _ownerSends(vaultBase, BASE_SEPOLIA, alice, 10e6);

        vm.startPrank(owner);
        tUsd.mint(bob, 100e6);
        vm.stopPrank();

        vm.recordLogs();
        vm.prank(owner);
        tUsd.mint(address(vaultBase), 5e6); // mint (from = 0)
        vm.prank(bob);
        assertTrue(tUsd.transfer(address(vaultBase), 7e6)); // payment from an unrelated address
        vm.prank(owner);
        vaultBase.sendToken(tUsd, alice, 1e6); // owner pays a known contact again
        assertEq(_relay(BASE_SEPOLIA), 3);

        assertEq(sys.callbackCount(), 0);
        assertFalse(guard.isFlagged(bob));
        assertEq(vaultBase.blockedList().length, 0);
    }

    /// Reactive Network has no dedup: delivering the same callbacks twice must be harmless.
    function test_duplicateDeliveryIsHarmless() public {
        _ownerSends(vaultBase, BASE_SEPOLIA, alice, 1e6);
        address poison = kit.makeLookalike(alice, 4, 1);

        vm.recordLogs();
        kit.fakeDust(poison, address(vaultBase), 1);
        _relay(BASE_SEPOLIA);

        MockSystemContract.Callback memory cb = sys.callbackAt(0);
        bytes memory payload = _injectSender(cb.payload, cb.requester);
        _deliverCallbacks();

        vm.recordLogs();
        vm.prank(proxyBase);
        (bool ok,) = cb.recipient.call(payload); // the same callback again
        assertTrue(ok);
        assertEq(vm.getRecordedLogs().length, 0, "second delivery must be a no-op");
        assertEq(vaultBase.blockedList().length, 1);
    }

    /// Only the guard may trigger blocking, even through the real proxy.
    function test_aForeignReactiveContractCannotBlockAnything() public {
        address foreignRc = makeAddr("foreignReactiveContract");
        bytes memory payload =
            abi.encodeCall(GuardedVault.blockLookalike, (foreignRc, makeAddr("victimContact"), alice, BASE_SEPOLIA, 1));
        vm.prank(proxyBase);
        (bool ok,) = address(vaultBase).call(payload);
        assertFalse(ok);
    }
}
