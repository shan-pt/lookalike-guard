// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";

/// @notice Stand-in for Reactive Network's system contract (0x8888…8888) in local tests. Installed with `vm.etch`.
///         It records subscriptions and callback requests instead of acting on them.
contract MockSystemContract {
    struct Subscription {
        address subscriber;
        uint256 chainId;
        address contractAddress;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
    }

    struct Callback {
        address requester;
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    /// @notice Same event as the real system contract emits for every callback request.
    event CallbackRequest(
        uint256 indexed chainId, address indexed sender, address indexed recipient, uint8 version, bytes configuration
    );

    Subscription[] internal _subscriptions;
    mapping(bytes32 => bool) public isActive;
    Callback[] internal _callbacks;
    uint256 public debtAmount;
    /// @notice Light mode = behave like the real contract (emit an event, store nothing), for gas measurements.
    bool public lightMode;

    function setLightMode(bool on) external {
        lightMode = on;
    }

    function subscribe(uint256 chainId, address c, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        _subscriptions.push(
            Subscription({
                subscriber: msg.sender,
                chainId: chainId,
                contractAddress: c,
                topic0: t0,
                topic1: t1,
                topic2: t2,
                topic3: t3
            })
        );
        isActive[key(msg.sender, chainId, c, t0, t1, t2, t3)] = true;
    }

    function unsubscribe(uint256 chainId, address c, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        isActive[key(msg.sender, chainId, c, t0, t1, t2, t3)] = false;
    }

    // Name fixed by Reactive's ISystemContract.
    // forge-lint: disable-next-line(mixed-case-function)
    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory cfg) external {
        if (lightMode) {
            emit CallbackRequest(cfg.chainId, msg.sender, cfg.recipient, 0, abi.encode(cfg));
            return;
        }
        _callbacks.push(
            Callback({
                requester: msg.sender,
                chainId: cfg.chainId,
                recipient: cfg.recipient,
                gasLimit: cfg.gasLimit,
                payload: cfg.payload
            })
        );
    }

    function requestCallback(ISystemContract.CallbackVersion, bytes memory) external pure {
        revert("MockSystemContract: use requestCallbackV_1_0");
    }

    function debt(address) external view returns (uint256) {
        return debtAmount;
    }

    function setDebt(uint256 amount) external {
        debtAmount = amount;
    }

    receive() external payable {
        // Mimic the real contract: a payment clears the debt.
        debtAmount = 0;
    }

    function key(address subscriber, uint256 chainId, address c, uint256 t0, uint256 t1, uint256 t2, uint256 t3)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(subscriber, chainId, c, t0, t1, t2, t3));
    }

    function subscriptionCount() external view returns (uint256) {
        return _subscriptions.length;
    }

    function callbackCount() external view returns (uint256) {
        return _callbacks.length;
    }

    function callbackAt(uint256 i) external view returns (Callback memory) {
        return _callbacks[i];
    }

    function clearCallbacks() external {
        delete _callbacks;
    }
}
