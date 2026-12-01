// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Vm} from "forge-std/Test.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {AbstractPayer} from "@reactive/src/base/AbstractPayer.sol";
import {LookalikeGuard} from "../src/LookalikeGuard.sol";
import {IGuardedVault} from "../src/interfaces/IGuardedVault.sol";
import {PoisonKit} from "../src/demo/PoisonKit.sol";
import {MockSystemContract} from "./mocks/MockSystemContract.sol";
import {ReactiveTestBase} from "./utils/ReactiveTestBase.sol";

contract LookalikeGuardTest is ReactiveTestBase {
    uint256 internal constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    uint256 internal constant CONTACT_ADDED_TOPIC_0 = uint256(keccak256("ContactAdded(address)"));

    LookalikeGuard internal guard;
    PoisonKit internal kit;

    address internal owner = makeAddr("owner");
    address internal stranger = makeAddr("stranger");
    address internal vaultBase = makeAddr("vaultBase");
    address internal vaultUni = makeAddr("vaultUnichain");
    address internal token = makeAddr("anyToken");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal lookalike;

    function setUp() public {
        _installMockSystem();
        kit = new PoisonKit();
        lookalike = kit.makeLookalike(alice, 4, 7);

        vm.startPrank(owner);
        guard = new LookalikeGuard();
        guard.addVault(BASE_SEPOLIA, vaultBase);
        guard.addVault(UNICHAIN_SEPOLIA, vaultUni);
        vm.stopPrank();
    }

    // --- helpers -------------------------------------------------------------------------------------------------

    function _react(IReactive.LogRecord memory r) internal {
        vm.prank(SYSTEM_ADDR);
        guard.react(r);
    }

    function _contactLog(uint256 chainId, address vault, address contact)
        internal
        pure
        returns (IReactive.LogRecord memory r)
    {
        r.chainId = chainId;
        r.contractAddress = vault;
        r.topic0 = CONTACT_ADDED_TOPIC_0;
        r.topic1 = uint256(uint160(contact));
        r.opCode = 2;
        r.txHash = uint256(keccak256(abi.encode("contact", chainId, contact)));
    }

    function _learnAlice() internal {
        _react(_contactLog(BASE_SEPOLIA, vaultBase, alice));
    }

    function _assertNothingHappens(IReactive.LogRecord memory r) internal {
        vm.recordLogs();
        _react(r);
        assertEq(vm.getRecordedLogs().length, 0, "no event expected");
        assertEq(sys.callbackCount(), 0, "no callback expected");
    }

    // --- registration & subscriptions -----------------------------------------------------------------------------

    function test_addVaultSubscribesThreeFiltersPerVault() public view {
        assertEq(sys.subscriptionCount(), 6);
        address[2] memory vaults = [vaultBase, vaultUni];
        uint256[2] memory chains = [BASE_SEPOLIA, UNICHAIN_SEPOLIA];
        for (uint256 i; i < 2; ++i) {
            uint256 vaultTopic = uint256(uint160(vaults[i]));
            assertTrue(
                sys.isActive(
                    sys.key(
                        address(guard),
                        chains[i],
                        vaults[i],
                        CONTACT_ADDED_TOPIC_0,
                        REACTIVE_IGNORE,
                        REACTIVE_IGNORE,
                        REACTIVE_IGNORE
                    )
                ),
                "ContactAdded filter"
            );
            assertTrue(
                sys.isActive(
                    sys.key(
                        address(guard),
                        chains[i],
                        address(0),
                        TRANSFER_TOPIC_0,
                        REACTIVE_IGNORE,
                        vaultTopic,
                        REACTIVE_IGNORE
                    )
                ),
                "incoming Transfer filter"
            );
            assertTrue(
                sys.isActive(
                    sys.key(
                        address(guard),
                        chains[i],
                        address(0),
                        TRANSFER_TOPIC_0,
                        vaultTopic,
                        REACTIVE_IGNORE,
                        REACTIVE_IGNORE
                    )
                ),
                "outgoing Transfer filter"
            );
        }
    }

    function test_addVaultValidation() public {
        vm.expectRevert(abi.encodeWithSelector(LookalikeGuard.NotOwner.selector, stranger));
        vm.prank(stranger);
        guard.addVault(BASE_SEPOLIA, makeAddr("x"));

        vm.startPrank(owner);
        vm.expectRevert(LookalikeGuard.InvalidVault.selector);
        guard.addVault(0, makeAddr("x"));
        vm.expectRevert(LookalikeGuard.InvalidVault.selector);
        guard.addVault(BASE_SEPOLIA, address(0));
        vm.expectRevert(LookalikeGuard.VaultAlreadyAdded.selector);
        guard.addVault(BASE_SEPOLIA, vaultBase);

        guard.addVault(11155111, makeAddr("vaultSepolia"));
        guard.addVault(BASE_SEPOLIA, makeAddr("secondBaseVault"));
        vm.expectRevert(LookalikeGuard.TooManyVaults.selector);
        guard.addVault(UNICHAIN_SEPOLIA, makeAddr("fifthVault"));
        vm.stopPrank();
        assertEq(guard.vaults().length, 4);
    }

    function test_reactOnlyAcceptsTheSystemContract() public {
        IReactive.LogRecord memory r = _transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1);
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, stranger, SYSTEM_ADDR));
        vm.prank(stranger);
        guard.react(r);
    }

    // --- 1. LEARN -----------------------------------------------------------------------------------------------

    function test_learnsContactsFromRegisteredVaults() public {
        vm.expectEmit(address(guard));
        emit LookalikeGuard.ContactLearned(alice, BASE_SEPOLIA);
        _learnAlice();
        assertTrue(guard.isContact(alice));
        assertEq(guard.contacts().length, 1);
    }

    function test_ignoresContactEventsFromAnythingButARegisteredVault() public {
        _assertNothingHappens(_contactLog(BASE_SEPOLIA, makeAddr("notAVault"), alice));
        // vaultBase is registered on Base Sepolia only, not on Unichain Sepolia.
        _assertNothingHappens(_contactLog(UNICHAIN_SEPOLIA, vaultBase, alice));
        assertFalse(guard.isContact(alice));
    }

    function test_contactLimit() public {
        vm.startPrank(SYSTEM_ADDR);
        for (uint256 i; i < guard.MAX_CONTACTS(); ++i) {
            guard.react(_contactLog(BASE_SEPOLIA, vaultBase, vm.addr(i + 1)));
        }
        address extra = makeAddr("oneTooMany");
        vm.expectEmit(address(guard));
        emit LookalikeGuard.ContactLimitReached(extra);
        guard.react(_contactLog(BASE_SEPOLIA, vaultBase, extra));
        vm.stopPrank();
        assertFalse(guard.isContact(extra));
        assertEq(guard.contacts().length, guard.MAX_CONTACTS());
    }

    // --- 2. CHECK + 3. PROTECT ------------------------------------------------------------------------------------

    function test_incomingDustFromALookalikeProtectsEveryVault() public {
        _learnAlice();
        IReactive.LogRecord memory r = _transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1);
        uint8 kindIncoming = guard.KIND_INCOMING();

        vm.expectEmit(address(guard));
        emit LookalikeGuard.LookalikeDetected(lookalike, alice, BASE_SEPOLIA, r.txHash, kindIncoming);
        _react(r);

        assertTrue(guard.isFlagged(lookalike));
        assertEq(sys.callbackCount(), 2);
        bytes memory expected =
            abi.encodeCall(IGuardedVault.blockLookalike, (address(0), lookalike, alice, BASE_SEPOLIA, r.txHash));

        MockSystemContract.Callback memory cb0 = sys.callbackAt(0);
        assertEq(cb0.requester, address(guard));
        assertEq(cb0.chainId, BASE_SEPOLIA);
        assertEq(cb0.recipient, vaultBase);
        assertEq(cb0.gasLimit, 1_000_000);
        assertEq(cb0.payload, expected);

        MockSystemContract.Callback memory cb1 = sys.callbackAt(1);
        assertEq(cb1.chainId, UNICHAIN_SEPOLIA);
        assertEq(cb1.recipient, vaultUni);
        assertEq(cb1.payload, expected);
    }

    function test_zeroValueForgeryIsDetected() public {
        _learnAlice(); // learned on Base, attack on Unichain
        IReactive.LogRecord memory r = _transferLog(UNICHAIN_SEPOLIA, token, vaultUni, lookalike, 0);
        uint8 kindZero = guard.KIND_ZERO_VALUE();

        vm.expectEmit(address(guard));
        emit LookalikeGuard.LookalikeDetected(lookalike, alice, UNICHAIN_SEPOLIA, r.txHash, kindZero);
        _react(r);
        assertEq(sys.callbackCount(), 2);
    }

    function test_realSendFromAVaultIsIgnored() public {
        _learnAlice();
        // A non-zero send from the vault is a real payment (learned via ContactAdded), never a suspect.
        _assertNothingHappens(_transferLog(BASE_SEPOLIA, token, vaultBase, lookalike, 5));
    }

    function test_cleanIncomingTransferIsCheckedButNothingIsBlocked() public {
        _learnAlice();
        IReactive.LogRecord memory r = _transferLog(BASE_SEPOLIA, token, bob, vaultBase, 100);
        uint8 kindIncoming = guard.KIND_INCOMING();
        uint8 clean = guard.VERDICT_CLEAN();

        vm.expectEmit(address(guard));
        emit LookalikeGuard.TransferChecked(BASE_SEPOLIA, bob, kindIncoming, clean);
        _react(r);
        assertEq(sys.callbackCount(), 0);
        assertFalse(guard.isFlagged(bob));
    }

    function test_aLookalikeIsReportedOnlyOnce() public {
        _learnAlice();
        IReactive.LogRecord memory r = _transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1);
        _react(r);
        sys.clearCallbacks();

        uint8 kindIncoming = guard.KIND_INCOMING();
        uint8 already = guard.VERDICT_ALREADY_FLAGGED();
        vm.expectEmit(address(guard));
        emit LookalikeGuard.TransferChecked(BASE_SEPOLIA, lookalike, kindIncoming, already);
        _react(r);
        assertEq(sys.callbackCount(), 0);
    }

    function test_ignoresNftTransfersMintsOtherChainsAndUnknownEvents() public {
        _learnAlice();

        IReactive.LogRecord memory nft = _transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1);
        nft.opCode = 4; // ERC-721 Transfer has 4 topics
        nft.topic3 = 1;
        _assertNothingHappens(nft);

        _assertNothingHappens(_transferLog(BASE_SEPOLIA, token, address(0), vaultBase, 1_000)); // mint
        _assertNothingHappens(_transferLog(UNICHAIN_SEPOLIA, token, lookalike, vaultBase, 1)); // vaultBase isn't on Unichain
        _assertNothingHappens(_transferLog(BASE_SEPOLIA, token, alice, bob, 1)); // doesn't touch a vault

        IReactive.LogRecord memory unknown = _transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1);
        unknown.topic0 = 123;
        _assertNothingHappens(unknown);

        IReactive.LogRecord memory shortData = _transferLog(BASE_SEPOLIA, token, vaultBase, lookalike, 0);
        shortData.data = hex"00";
        _assertNothingHappens(shortData);
    }

    function test_contactsAndVaultsAreNeverSuspects() public {
        _learnAlice();
        _react(_contactLog(BASE_SEPOLIA, vaultBase, lookalike)); // the owner really trusts this address
        _assertNothingHappens(_transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1));
        _assertNothingHappens(_transferLog(BASE_SEPOLIA, token, vaultBase, vaultBase, 0));
    }

    // --- owner controls -----------------------------------------------------------------------------------------

    function test_pauseUnsubscribesAndResumeSubscribesAgain() public {
        bytes32 incomingKey = sys.key(
            address(guard),
            BASE_SEPOLIA,
            address(0),
            TRANSFER_TOPIC_0,
            REACTIVE_IGNORE,
            uint256(uint160(vaultBase)),
            REACTIVE_IGNORE
        );

        vm.expectRevert(abi.encodeWithSelector(LookalikeGuard.NotOwner.selector, stranger));
        vm.prank(stranger);
        guard.pause();

        vm.prank(owner);
        guard.pause();
        assertTrue(guard.paused());
        assertFalse(sys.isActive(incomingKey));

        _learnAlice(); // ignored while paused
        assertFalse(guard.isContact(alice));

        vm.prank(owner);
        guard.resume();
        assertFalse(guard.paused());
        assertTrue(sys.isActive(incomingKey));

        _learnAlice();
        _react(_transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1));
        assertEq(sys.callbackCount(), 2);
    }

    function test_pauseAndResumeAreIdempotent() public {
        uint256 subsBefore = sys.subscriptionCount();
        vm.startPrank(owner);
        guard.resume(); // not paused: no-op
        guard.pause();
        guard.pause(); // already paused: no-op
        guard.resume();
        vm.stopPrank();
        assertFalse(guard.paused());
        assertEq(sys.subscriptionCount(), subsBefore + 6, "resubscribed exactly once per filter");
    }

    function test_anyoneCanSettleDebtButFundsOnlyGoToTheSystemContract() public {
        sys.setDebt(0.02 ether);
        vm.deal(address(guard), 0.1 ether);
        vm.prank(stranger);
        guard.coverDebt();
        assertEq(sys.debtAmount(), 0);
        assertEq(SYSTEM_ADDR.balance, 0.02 ether);
    }

    function test_resumeSettlesDebtFromTheBalance() public {
        vm.prank(owner);
        guard.pause();
        sys.setDebt(0.1 ether);

        vm.deal(owner, 1 ether);
        vm.prank(owner);
        guard.resume{value: 0.25 ether}();

        assertEq(sys.debtAmount(), 0);
        assertEq(SYSTEM_ADDR.balance, 0.1 ether);
        assertEq(address(guard).balance, 0.15 ether);
    }

    function test_matchRuleCanBeTightenedWithinBounds() public {
        vm.startPrank(owner);
        vm.expectRevert(LookalikeGuard.InvalidMatchRule.selector);
        guard.setMatchRule(2, 4);
        vm.expectRevert(LookalikeGuard.InvalidMatchRule.selector);
        guard.setMatchRule(4, 9);
        guard.setMatchRule(6, 6);
        vm.stopPrank();

        _learnAlice();
        address weak = kit.makeLookalike(alice, 4, 100); // matches only 4+4 characters (almost surely)
        address strong = kit.makeLookalike(alice, 6, 100);

        _react(_transferLog(BASE_SEPOLIA, token, weak, vaultBase, 1));
        assertFalse(guard.isFlagged(weak));
        _react(_transferLog(BASE_SEPOLIA, token, strong, vaultBase, 1));
        assertTrue(guard.isFlagged(strong));
    }

    function test_callbackGasLimitIsConfigurableWithinBounds() public {
        vm.startPrank(owner);
        vm.expectRevert(LookalikeGuard.InvalidGasLimit.selector);
        guard.setCallbackGasLimit(99_999);
        vm.expectRevert(LookalikeGuard.InvalidGasLimit.selector);
        guard.setCallbackGasLimit(3_000_001);
        guard.setCallbackGasLimit(500_000);
        vm.stopPrank();

        _learnAlice();
        _react(_transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1));
        assertEq(sys.callbackAt(0).gasLimit, 500_000);
    }

    function test_ownerCanWithdrawFunds() public {
        vm.deal(address(guard), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(LookalikeGuard.NotOwner.selector, stranger));
        vm.prank(stranger);
        guard.withdraw(1 ether);

        vm.prank(owner);
        guard.withdraw(0.4 ether);
        assertEq(owner.balance, 0.4 ether);
    }

    // --- safety properties -------------------------------------------------------------------------------------

    /// @dev Worst case: 4 vaults, 32 contacts, the match is the last contact -> full loop + 4 callback requests.
    ///      The mock runs in "light mode" (emits CallbackRequest like the real system contract, stores nothing).
    ///      A reactive transaction may use at most 900,000 gas, and react() gets that minus 100,000 overhead.
    function test_worstCaseReactionStaysFarBelowTheGasCap() public {
        vm.startPrank(owner);
        guard.addVault(11155111, makeAddr("vaultSepolia"));
        guard.addVault(BASE_SEPOLIA, makeAddr("secondBaseVault"));
        vm.stopPrank();

        vm.startPrank(SYSTEM_ADDR);
        for (uint256 i; i < guard.MAX_CONTACTS() - 1; ++i) {
            guard.react(
                _contactLog(BASE_SEPOLIA, vaultBase, address(uint160(uint256(keccak256(abi.encode("contact", i))))))
            );
        }
        guard.react(_contactLog(BASE_SEPOLIA, vaultBase, alice)); // last contact
        vm.stopPrank();

        sys.setLightMode(true);
        IReactive.LogRecord memory r = _transferLog(BASE_SEPOLIA, token, lookalike, vaultBase, 1);
        vm.recordLogs();
        vm.prank(SYSTEM_ADDR);
        uint256 before = gasleft();
        guard.react(r);
        uint256 used = before - gasleft();

        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 requestTopic = keccak256("CallbackRequest(uint256,address,address,uint8,bytes)");
        uint256 requests;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == SYSTEM_ADDR && logs[i].topics[0] == requestTopic) ++requests;
        }
        assertEq(requests, 4, "one callback per vault");
        assertLt(used, 400_000, "keep at least 2x headroom under the ~800k available to react()");
        emit log_named_uint("worst-case react() gas (4 vaults, 32 contacts)", used);
    }

    /// @dev react() must never revert: a reverted reaction is still charged and repeated reverts drain the contract.
    function testFuzz_reactNeverReverts(
        uint8 which,
        address from,
        address to,
        uint8 opCode,
        bytes memory data,
        bool onUnichain
    ) public {
        _learnAlice();
        if (which % 5 == 0) to = vaultBase;
        if (which % 7 == 0) from = vaultUni;
        if (which % 11 == 0) from = kit.makeLookalike(alice, 4, which);

        IReactive.LogRecord memory r;
        r.chainId = onUnichain ? UNICHAIN_SEPOLIA : BASE_SEPOLIA;
        r.contractAddress = which % 3 == 0 ? vaultBase : token;
        r.topic0 = which % 3 == 0 ? CONTACT_ADDED_TOPIC_0 : (which % 3 == 1 ? TRANSFER_TOPIC_0 : uint256(which));
        r.topic1 = uint256(uint160(from));
        r.topic2 = uint256(uint160(to));
        r.opCode = opCode % 5;
        r.data = data;

        vm.prank(SYSTEM_ADDR);
        guard.react(r); // the test fails if this reverts
    }
}
