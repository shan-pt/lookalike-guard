// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test} from "forge-std/Test.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {AbstractPayer} from "@reactive/src/base/AbstractPayer.sol";
import {AbstractCallback} from "@reactive/src/base/AbstractCallback.sol";
import {GuardedVault} from "../src/GuardedVault.sol";
import {DemoToken} from "../src/demo/DemoToken.sol";
import {PoisonKit} from "../src/demo/PoisonKit.sol";
import {MockSystemContract} from "./mocks/MockSystemContract.sol";

contract GuardedVaultTest is Test {
    GuardedVault internal vault;
    DemoToken internal token;
    PoisonKit internal kit;

    address internal owner = makeAddr("owner");
    address internal proxy = makeAddr("callbackProxy");
    address internal guard = makeAddr("lookalikeGuard");
    address internal alice = makeAddr("alice");
    address internal stranger = makeAddr("stranger");
    address internal lookalike;

    event ContactAdded(address indexed contact);
    event LookalikeBlocked(
        address indexed lookalike, address indexed imitated, uint256 originChainId, uint256 originTxHash
    );
    event Unblocked(address indexed account);
    event Sent(address indexed token, address indexed to, uint256 amount);

    function setUp() public {
        kit = new PoisonKit();
        lookalike = kit.makeLookalike(alice, 4, 1);

        vm.prank(owner);
        vault = new GuardedVault(IPayable(payable(proxy)), guard);

        token = new DemoToken();
        token.mint(address(vault), 1_000e6);
    }

    function _deliverBlock(address lookalike_) internal {
        vm.prank(proxy);
        vault.blockLookalike(guard, lookalike_, alice, 84532, 0xabc);
    }

    // --- construction -------------------------------------------------------------------------------------------

    function test_constructorWiresOwnerProxyAndGuard() public view {
        assertEq(vault.owner(), owner);
        assertEq(address(vault._SERVICE_PROVIDER()), proxy);
        assertEq(vault._CALLBACK_SENDER(), guard);
    }

    function test_constructorRejectsZeroAddresses() public {
        vm.expectRevert(GuardedVault.ZeroAddress.selector);
        new GuardedVault(IPayable(payable(address(0))), guard);
        vm.expectRevert(GuardedVault.ZeroAddress.selector);
        new GuardedVault(IPayable(payable(proxy)), address(0));
    }

    // --- contacts and sending -----------------------------------------------------------------------------------

    function test_addContactEmitsOnce() public {
        vm.expectEmit(address(vault));
        emit ContactAdded(alice);
        vm.prank(owner);
        vault.addContact(alice);

        vm.recordLogs();
        vm.prank(owner);
        vault.addContact(alice); // second time: no new event
        assertEq(vm.getRecordedLogs().length, 0);
        assertEq(vault.contacts().length, 1);
    }

    function test_onlyOwnerCanAddContactOrSend() public {
        vm.expectRevert(abi.encodeWithSelector(GuardedVault.NotOwner.selector, stranger));
        vm.prank(stranger);
        vault.addContact(alice);

        vm.expectRevert(abi.encodeWithSelector(GuardedVault.NotOwner.selector, stranger));
        vm.prank(stranger);
        vault.sendToken(token, alice, 1);
    }

    function test_sendTokenTransfersAndLearnsTheRecipient() public {
        vm.expectEmit(address(vault));
        emit ContactAdded(alice);
        vm.expectEmit(address(vault));
        emit Sent(address(token), alice, 25e6);

        vm.prank(owner);
        vault.sendToken(token, alice, 25e6);

        assertEq(token.balanceOf(alice), 25e6);
        assertTrue(vault.isContact(alice));
    }

    function test_sendTokenToZeroAddressReverts() public {
        vm.expectRevert(GuardedVault.ZeroAddress.selector);
        vm.prank(owner);
        vault.sendToken(token, address(0), 1);
    }

    // --- the protective callback --------------------------------------------------------------------------------

    function test_blockLookalikeFromProxyBlocksTheAddress() public {
        vm.expectEmit(address(vault));
        emit LookalikeBlocked(lookalike, alice, 84532, 0xabc);
        _deliverBlock(lookalike);

        assertTrue(vault.isBlocked(lookalike));
        assertEq(vault.looksLike(lookalike), alice);
        assertEq(vault.blockedList().length, 1);
    }

    function test_sendToBlockedLookalikeReverts() public {
        _deliverBlock(lookalike);
        vm.expectRevert(abi.encodeWithSelector(GuardedVault.RecipientBlocked.selector, lookalike, alice));
        vm.prank(owner);
        vault.sendToken(token, lookalike, 1e6);
        assertEq(token.balanceOf(lookalike), 0);
    }

    function test_callbackFromAnyoneButTheProxyReverts() public {
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, stranger, proxy));
        vm.prank(stranger);
        vault.blockLookalike(guard, lookalike, alice, 84532, 0xabc);
    }

    function test_callbackRequestedByAnotherReactiveContractReverts() public {
        address otherRc = makeAddr("someOtherReactiveContract");
        vm.expectRevert(abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, otherRc, guard));
        vm.prank(proxy);
        vault.blockLookalike(otherRc, lookalike, alice, 84532, 0xabc);
    }

    function test_blockLookalikeIsIdempotent() public {
        _deliverBlock(lookalike);
        vm.recordLogs();
        _deliverBlock(lookalike); // late or duplicated delivery
        assertEq(vm.getRecordedLogs().length, 0);
        assertEq(vault.blockedList().length, 1);
    }

    function test_neverBlocksARealContact() public {
        vm.prank(owner);
        vault.addContact(lookalike); // the owner really trusts this address
        _deliverBlock(lookalike);
        assertFalse(vault.isBlocked(lookalike));
    }

    function test_ownerCanUnblockAFalsePositive() public {
        _deliverBlock(lookalike);

        vm.expectRevert(abi.encodeWithSelector(GuardedVault.NotOwner.selector, stranger));
        vm.prank(stranger);
        vault.unblock(lookalike);

        vm.expectEmit(address(vault));
        emit Unblocked(lookalike);
        vm.prank(owner);
        vault.unblock(lookalike);
        assertFalse(vault.isBlocked(lookalike));

        // A later poisoning attempt blocks it again, without duplicating the history list.
        _deliverBlock(lookalike);
        assertTrue(vault.isBlocked(lookalike));
        assertEq(vault.blockedList().length, 1);

        // The owner decides to trust it: unblock, then sending works (and the address becomes a contact).
        vm.prank(owner);
        vault.unblock(lookalike);
        vm.prank(owner);
        vault.sendToken(token, lookalike, 1e6);
        assertEq(token.balanceOf(lookalike), 1e6);
        assertTrue(vault.isContact(lookalike));
    }

    // --- native funds for callback fees -------------------------------------------------------------------------

    function test_acceptsAndReturnsNativeFunds() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(vault).call{value: 0.5 ether}("");
        assertTrue(ok);

        vm.expectRevert(abi.encodeWithSelector(GuardedVault.NotOwner.selector, stranger));
        vm.prank(stranger);
        vault.withdrawNative(0.1 ether);

        vm.prank(owner);
        vault.withdrawNative(0.2 ether);
        assertEq(owner.balance, 0.2 ether);
        assertEq(address(vault).balance, 0.3 ether);
    }

    function test_coverDebtPaysTheProxyFromTheVaultBalance() public {
        // Put a minimal debt-tracking contract at the proxy address (same behaviour as Reactive's proxies).
        vm.etch(proxy, address(new MockSystemContract()).code);
        MockSystemContract(payable(proxy)).setDebt(0.05 ether);
        vm.deal(address(vault), 0.2 ether);

        vault.coverDebt(); // anyone may trigger it; funds only ever go to the proxy

        assertEq(MockSystemContract(payable(proxy)).debtAmount(), 0);
        assertEq(proxy.balance, 0.05 ether);
        assertEq(address(vault).balance, 0.15 ether);
    }

    function test_payCanOnlyBeCalledByTheProxy() public {
        vm.deal(address(vault), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, stranger, proxy));
        vm.prank(stranger);
        vault.pay(0.5 ether);

        vm.prank(proxy);
        vault.pay(0.5 ether);
        assertEq(proxy.balance, 0.5 ether);
    }
}
