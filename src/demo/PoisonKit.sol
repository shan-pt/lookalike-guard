// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title PoisonKit (DEMO ONLY, TESTNET ONLY)
/// @notice Reproduces the two most common address-poisoning tricks so Lookalike Guard can be demonstrated live.
///         It has no owner, holds no funds and can't move anyone's tokens; it only creates misleading history
///         entries, exactly what a real attacker can do on any chain.
contract PoisonKit {
    using SafeERC20 for IERC20;

    /// @notice Same signature as the ERC-20 `Transfer` event, so wallets and indexers show this contract's logs as
    ///         token transfers. That is how fake-token poisoning works.
    event Transfer(address indexed from, address indexed to, uint256 value);

    error InvalidNibbles();

    /// @notice ERC-20-style metadata, so explorers display this contract like a token.
    function name() external pure returns (string memory) {
        return "Fake USD (poisoning demo)";
    }

    function symbol() external pure returns (string memory) {
        return "FAKE";
    }

    function decimals() external pure returns (uint8) {
        return 6;
    }

    /// @notice Trick 1, fake-token dust: logs a transfer that claims `fakeSender` sent `amount` to `victim`.
    ///         Nothing is really transferred; `fakeSender` never signs anything.
    function fakeDust(address fakeSender, address victim, uint256 amount) external {
        emit Transfer(fakeSender, victim, amount);
    }

    /// @notice Trick 2, zero-value transfer: makes a real ERC-20 log `Transfer(victim, lookalike, 0)`. Standard tokens
    ///         allow a 0-amount `transferFrom` without any allowance, so this shows up as an outgoing transfer in the
    ///         victim's history, ready to be copied by mistake.
    function zeroValueTransfer(IERC20 token, address victim, address lookalike) external {
        token.safeTransferFrom(victim, lookalike, 0);
    }

    /// @notice Builds an address that keeps the first and last `keepNibbles` hex characters of `target` and fills the
    ///         middle with pseudo-random bits. Real attackers mine such addresses with vanity-address tools.
    /// @param keepNibbles Hex characters kept on each side (1 to 18).
    /// @param salt Any number; different salts give different lookalikes.
    function makeLookalike(address target, uint8 keepNibbles, uint256 salt) public pure returns (address lookalike) {
        if (keepNibbles == 0 || keepNibbles > 18) revert InvalidNibbles();
        uint256 keepBits = uint256(keepNibbles) * 4;
        uint160 lowMask = uint160((uint256(1) << keepBits) - 1);
        // All bits set except the lowest (160 - keepBits) ones, i.e. the top `keepBits` bits.
        uint160 highMask = type(uint160).max ^ uint160((uint256(1) << (160 - keepBits)) - 1);
        uint160 edgeMask = highMask | lowMask;

        uint160 middle = uint160(uint256(keccak256(abi.encode(target, salt)))) & ~edgeMask;
        lookalike = address((uint160(target) & edgeMask) | middle);

        // Astronomically unlikely, but never return the target itself: flip one middle bit (bit 80 is always in the
        // middle because keepNibbles <= 18 keeps at most 72 bits on each side).
        if (lookalike == target) lookalike = address(uint160(lookalike) ^ (uint160(1) << 80));
    }
}
