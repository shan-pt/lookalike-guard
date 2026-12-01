// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title IGuardedVault
/// @notice The callback that the LookalikeGuard reactive contract sends to every GuardedVault.
interface IGuardedVault {
    /// @notice Blocks `lookalike`, an address that imitates the contact `imitated`.
    /// @param rc Filled in by Reactive Network with the address of the reactive contract that requested the
    ///        callback (the payload carries `address(0)` in this slot). Used for authentication.
    /// @param lookalike The imitating address to block.
    /// @param imitated The real contact that `lookalike` imitates.
    /// @param originChainId Chain where the poisoning transfer happened.
    /// @param originTxHash Hash of the poisoning transaction on the origin chain.
    function blockLookalike(
        address rc,
        address lookalike,
        address imitated,
        uint256 originChainId,
        uint256 originTxHash
    ) external;
}
