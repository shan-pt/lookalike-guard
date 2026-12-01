// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test} from "forge-std/Test.sol";
import {LookalikeLib} from "../src/lib/LookalikeLib.sol";
import {PoisonKit} from "../src/demo/PoisonKit.sol";

contract LookalikeLibTest is Test {
    PoisonKit internal kit = new PoisonKit();

    // Example addresses written as numbers (a "00" prefix makes Solidity treat them as integers, not checksummed
    // address literals).                                   start ─┐                          end ─┐
    address internal constant ALICE = address(uint160(0x00a11c52b6000000000000000000000000fa1c9f3e));
    /// Same "a11c" start and "9f3e" end, different middle: the classic poisoning address.
    address internal constant POISON = address(uint160(0x00a11c0123456789abcdef0123456789abcdef9f3e));
    address internal constant SAME_START_ONLY = address(uint160(0x00a11c7e90ffffffffffffffffffffffffffffa4f2));
    address internal constant PREFIX_DIFFERS = address(uint160(0x00b11c52b6000000000000000000000000fa1c9f3e));
    address internal constant SUFFIX_DIFFERS = address(uint160(0x00a11c52b6000000000000000000000000fa1c9f3f));

    function test_sameAddressIsNotALookalike() public pure {
        assertFalse(LookalikeLib.isLookalike(ALICE, ALICE, 4, 4));
    }

    function test_sameEdgesDifferentMiddleIsALookalike() public pure {
        assertTrue(LookalikeLib.isLookalike(ALICE, POISON, 4, 4));
        assertFalse(LookalikeLib.isLookalike(ALICE, SAME_START_ONLY, 4, 4));
    }

    function test_differentPrefixOrSuffixIsNotALookalike() public pure {
        assertFalse(LookalikeLib.isLookalike(ALICE, PREFIX_DIFFERS, 4, 4));
        assertFalse(LookalikeLib.isLookalike(ALICE, SUFFIX_DIFFERS, 4, 4));
    }

    function test_ruleOnlyComparesTheConfiguredCharacters() public pure {
        // POISON matches on 4+4 characters but not on 5+5 (the 5th character differs on both sides).
        assertTrue(LookalikeLib.isLookalike(ALICE, POISON, 4, 4));
        assertFalse(LookalikeLib.isLookalike(ALICE, POISON, 5, 5));
        assertTrue(LookalikeLib.isLookalike(ALICE, POISON, 3, 3));
    }

    function testFuzz_madeLookalikesAreAlwaysDetected(address target, uint256 salt, uint8 nibbles) public view {
        nibbles = uint8(bound(nibbles, LookalikeLib.MIN_NIBBLES, LookalikeLib.MAX_NIBBLES));
        address lookalike = kit.makeLookalike(target, nibbles, salt);
        assertTrue(lookalike != target, "lookalike must differ");
        assertTrue(LookalikeLib.isLookalike(target, lookalike, nibbles, nibbles), "must be detected");
        // A stronger lookalike is also caught by the weakest allowed rule.
        assertTrue(LookalikeLib.isLookalike(target, lookalike, LookalikeLib.MIN_NIBBLES, LookalikeLib.MIN_NIBBLES));
    }

    function testFuzz_isSymmetric(address a, address b, uint8 p, uint8 s) public pure {
        p = uint8(bound(p, LookalikeLib.MIN_NIBBLES, LookalikeLib.MAX_NIBBLES));
        s = uint8(bound(s, LookalikeLib.MIN_NIBBLES, LookalikeLib.MAX_NIBBLES));
        assertEq(LookalikeLib.isLookalike(a, b, p, s), LookalikeLib.isLookalike(b, a, p, s));
    }

    function testFuzz_changingAnEdgeCharacterBreaksTheMatch(address target, uint256 salt, uint8 nibbles, bool front)
        public
        view
    {
        nibbles = uint8(bound(nibbles, LookalikeLib.MIN_NIBBLES, LookalikeLib.MAX_NIBBLES));
        address lookalike = kit.makeLookalike(target, nibbles, salt);
        // Flip one bit inside the first or the last hex character.
        uint160 flip = front ? (uint160(1) << 156) : uint160(1);
        address broken = address(uint160(lookalike) ^ flip);
        assertFalse(LookalikeLib.isLookalike(target, broken, nibbles, nibbles));
    }

    function test_makeLookalikeRejectsBadNibbles() public {
        vm.expectRevert(PoisonKit.InvalidNibbles.selector);
        kit.makeLookalike(ALICE, 0, 1);
        vm.expectRevert(PoisonKit.InvalidNibbles.selector);
        kit.makeLookalike(ALICE, 19, 1);
    }
}
