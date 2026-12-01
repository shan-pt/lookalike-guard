// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice Official Reactive Omni testnet values, copied from https://dev.reactive.network/origins-and-destinations
///         and https://dev.reactive.network/reactive-mainnet (checked on-chain on 2026-11-16/17).
library Addresses {
    uint256 internal constant LASNA = 5318007;
    uint256 internal constant BASE_SEPOLIA = 84532;
    uint256 internal constant UNICHAIN_SEPOLIA = 1301;
    uint256 internal constant ETHEREUM_SEPOLIA = 11155111;

    /// @notice System contract on Reactive Mainnet and Lasna.
    address internal constant SYSTEM_CONTRACT = 0x8888888888888888888888888888888888888888;

    /// @notice Omni callback proxies (NOT the legacy ones).
    address internal constant PROXY_BASE_SEPOLIA = 0x476F44b11F5C942c58f4c8E3d0300E5710743585;
    address internal constant PROXY_UNICHAIN_SEPOLIA = 0x775c9B990ADe401060B78D0e98684eEf8d2466C1;
    address internal constant PROXY_ETHEREUM_SEPOLIA = 0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4;

    error UnsupportedChain(uint256 chainId);

    function callbackProxy(uint256 chainId) internal pure returns (address) {
        if (chainId == BASE_SEPOLIA) return PROXY_BASE_SEPOLIA;
        if (chainId == UNICHAIN_SEPOLIA) return PROXY_UNICHAIN_SEPOLIA;
        if (chainId == ETHEREUM_SEPOLIA) return PROXY_ETHEREUM_SEPOLIA;
        revert UnsupportedChain(chainId);
    }
}

/// @notice `depositTo` exists on the system contract and on every callback proxy (Reactive docs: Economy).
interface IDepositTo {
    function depositTo(address contract_) external payable;
    function debt(address contract_) external view returns (uint256);
    function reserves(address contract_) external view returns (uint256);
}
