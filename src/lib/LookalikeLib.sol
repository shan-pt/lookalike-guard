// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title LookalikeLib
/// @notice Recognises "lookalike" addresses: two different addresses that share the same first and last hex
///         characters. Address-poisoning scams depend on this, because wallets usually show only `0xA11c…9F3e`.
library LookalikeLib {
    /// @notice Smallest number of hex characters the guard may compare on each side.
    uint8 internal constant MIN_NIBBLES = 3;
    /// @notice Largest number of hex characters the guard may compare on each side.
    uint8 internal constant MAX_NIBBLES = 8;

    /// @notice Returns true when `a` and `b` are different addresses that share their first `prefixNibbles`
    ///         and their last `suffixNibbles` hex characters.
    /// @dev Hex characters are compared as 4-bit nibbles, so the check ignores upper/lower case (checksums).
    ///      Callers keep both counts within [MIN_NIBBLES, MAX_NIBBLES]; values up to 20 each are still safe.
    function isLookalike(address a, address b, uint8 prefixNibbles, uint8 suffixNibbles) internal pure returns (bool) {
        if (a == b) return false;

        uint160 x = uint160(a);
        uint160 y = uint160(b);

        uint256 prefixShift = 160 - uint256(prefixNibbles) * 4;
        if ((x >> prefixShift) != (y >> prefixShift)) return false;

        uint160 suffixMask = uint160((uint256(1) << (uint256(suffixNibbles) * 4)) - 1);
        return (x & suffixMask) == (y & suffixMask);
    }
}
