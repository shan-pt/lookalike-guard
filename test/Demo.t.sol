// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test} from "forge-std/Test.sol";
import {DemoToken} from "../src/demo/DemoToken.sol";
import {PoisonKit} from "../src/demo/PoisonKit.sol";

/// @notice The demo helpers behave like the real-world things they imitate.
contract DemoHelpersTest is Test {
    DemoToken internal token;
    PoisonKit internal kit;
    address internal victim = makeAddr("victim");
    address internal stranger = makeAddr("stranger");

    event Transfer(address indexed from, address indexed to, uint256 value);

    function setUp() public {
        token = new DemoToken();
        kit = new PoisonKit();
    }

    function test_demoTokenLooksLikeAStablecoinAndOnlyTheMinterCanMint() public {
        assertEq(token.name(), "Test USD");
        assertEq(token.symbol(), "tUSD");
        assertEq(token.decimals(), 6);

        token.mint(victim, 5e6);
        assertEq(token.balanceOf(victim), 5e6);

        vm.expectRevert(abi.encodeWithSelector(DemoToken.NotMinter.selector, stranger));
        vm.prank(stranger);
        token.mint(stranger, 1);
    }

    function test_fakeDustOnlyLogsATransferAndMovesNothing() public {
        address fakeSender = kit.makeLookalike(victim, 4, 1);
        vm.expectEmit(address(kit));
        emit Transfer(fakeSender, victim, 1e6);
        kit.fakeDust(fakeSender, victim, 1e6);

        assertEq(kit.name(), "Fake USD (poisoning demo)");
        assertEq(kit.symbol(), "FAKE");
        assertEq(kit.decimals(), 6);
    }

    function test_zeroValueTransferNeedsNoAllowanceAndMovesNothing() public {
        token.mint(victim, 10e6);
        address lookalike = kit.makeLookalike(victim, 4, 2);

        vm.expectEmit(address(token));
        emit Transfer(victim, lookalike, 0);
        vm.prank(stranger);
        kit.zeroValueTransfer(token, victim, lookalike);

        assertEq(token.balanceOf(victim), 10e6);
        assertEq(token.balanceOf(lookalike), 0);
    }
}
