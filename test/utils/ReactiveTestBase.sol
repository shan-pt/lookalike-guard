// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {MockSystemContract} from "../mocks/MockSystemContract.sol";

/// @notice Shared helpers: installs the mock system contract at the real address and builds LogRecords.
abstract contract ReactiveTestBase is Test {
    address internal constant SYSTEM_ADDR = 0x8888888888888888888888888888888888888888;
    uint256 internal constant TRANSFER_TOPIC_0 = 0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef;

    uint256 internal constant BASE_SEPOLIA = 84532;
    uint256 internal constant UNICHAIN_SEPOLIA = 1301;

    MockSystemContract internal sys;

    function _installMockSystem() internal {
        vm.etch(SYSTEM_ADDR, address(new MockSystemContract()).code);
        sys = MockSystemContract(payable(SYSTEM_ADDR));
    }

    /// @dev An ERC-20 Transfer log as Reactive Network would deliver it (3 topics -> opCode 3).
    function _transferLog(uint256 chainId, address token, address from, address to, uint256 value)
        internal
        pure
        returns (IReactive.LogRecord memory r)
    {
        r.chainId = chainId;
        r.contractAddress = token;
        r.topic0 = TRANSFER_TOPIC_0;
        r.topic1 = uint256(uint160(from));
        r.topic2 = uint256(uint160(to));
        r.data = abi.encode(value);
        r.blockNumber = 1;
        r.opCode = 3;
        r.txHash = uint256(keccak256(abi.encode(chainId, token, from, to, value)));
    }

    /// @dev Converts a log captured with vm.recordLogs() into a LogRecord from `chainId`.
    function _toRecord(Vm.Log memory l, uint256 chainId) internal pure returns (IReactive.LogRecord memory r) {
        r.chainId = chainId;
        r.contractAddress = l.emitter;
        r.opCode = l.topics.length;
        if (l.topics.length > 0) r.topic0 = uint256(l.topics[0]);
        if (l.topics.length > 1) r.topic1 = uint256(l.topics[1]);
        if (l.topics.length > 2) r.topic2 = uint256(l.topics[2]);
        if (l.topics.length > 3) r.topic3 = uint256(l.topics[3]);
        r.data = l.data;
        r.blockNumber = 1;
        r.txHash = uint256(keccak256(abi.encode(l.emitter, l.topics, l.data)));
    }

    /// @dev What Reactive Network does before delivery: write the requesting contract into the first argument.
    function _injectSender(bytes memory payload, address rc) internal pure returns (bytes memory) {
        assembly {
            // payload data starts at payload+32; skip the 4-byte selector -> first argument word at payload+36.
            mstore(add(payload, 36), rc)
        }
        return payload;
    }
}
