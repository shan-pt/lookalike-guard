// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {IGuardedVault} from "./interfaces/IGuardedVault.sol";
import {LookalikeLib} from "./lib/LookalikeLib.sol";

/// @title LookalikeGuard
/// @notice Reactive contract (deployed on Reactive Network) that protects its owner's GuardedVaults on several chains
///         against address poisoning, with no bot and no server:
///         1. LEARN   - every `ContactAdded` event from any registered vault adds a contact (shared by all chains).
///         2. CHECK   - every ERC-20 `Transfer` that reaches a vault, or a zero-value `Transfer` that pretends to leave
///                      one, is compared with the contacts.
///         3. PROTECT - if the counterparty imitates a contact (same first and last hex characters, different
///                      middle), the guard asks EVERY vault, on every chain, to block that address.
/// @dev Never reverts inside `react()` (reverted reactions are still charged); unknown logs simply fall through.
contract LookalikeGuard is AbstractReactive {
    /// @notice topic0 of the ERC-20 `Transfer(address,address,uint256)` event.
    uint256 public constant TRANSFER_TOPIC_0 = 0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef;
    /// @notice topic0 of GuardedVault's `ContactAdded(address)` event.
    uint256 public constant CONTACT_ADDED_TOPIC_0 = uint256(keccak256("ContactAdded(address)"));

    /// @notice Limits that keep `react()` far below the 900,000 gas cap of a reactive transaction.
    uint256 public constant MAX_VAULTS = 4;
    uint256 public constant MAX_CONTACTS = 32;

    /// @notice Reactive Network ignores callback requests below 100,000 gas.
    uint64 public constant MIN_CALLBACK_GAS = 100_000;
    uint64 public constant MAX_CALLBACK_GAS = 3_000_000;

    /// @notice How the poisoning showed up: a transfer INTO a vault from a lookalike (dust or fake token)...
    uint8 public constant KIND_INCOMING = 1;
    /// @notice ...or a zero-value transfer that fakes a send FROM a vault TO a lookalike.
    uint8 public constant KIND_ZERO_VALUE = 2;

    uint8 public constant VERDICT_CLEAN = 0;
    uint8 public constant VERDICT_ALREADY_FLAGGED = 1;

    struct Vault {
        uint256 chainId;
        address vault;
    }

    /// @notice The deployer. Only the owner can register vaults and change settings. Kept as `owner()` on purpose.
    // forge-lint: disable-next-line(screaming-snake-case-immutable)
    address public immutable owner;

    Vault[] private _vaults;
    /// @notice Registered vaults, by chain.
    mapping(uint256 chainId => mapping(address vault => bool)) public isVault;

    address[] private _contacts;
    /// @notice Contacts learned from all vaults.
    mapping(address account => bool) public isContact;
    /// @notice Lookalikes already reported to the vaults (each is reported only once).
    mapping(address account => bool) public isFlagged;

    /// @notice Number of leading hex characters that must match (default 4).
    uint8 public prefixNibbles = 4;
    /// @notice Number of trailing hex characters that must match (default 4).
    uint8 public suffixNibbles = 4;
    /// @notice Gas limit for each `blockLookalike` callback. Callback proxies keep about 130k-200k for overhead.
    uint64 public callbackGasLimit = 1_000_000;
    /// @notice While paused, the guard is unsubscribed and stops paying for reactions.
    bool public paused;

    event VaultAdded(uint256 indexed chainId, address indexed vault);
    event ContactLearned(address indexed contact, uint256 indexed originChainId);
    event ContactLimitReached(address indexed contact);
    event TransferChecked(uint256 indexed originChainId, address indexed counterparty, uint8 kind, uint8 verdict);
    event LookalikeDetected(
        address indexed lookalike,
        address indexed imitated,
        uint256 indexed originChainId,
        uint256 originTxHash,
        uint8 kind
    );
    event ProtectionRequested(uint256 indexed chainId, address indexed vault, address indexed lookalike);
    event MatchRuleUpdated(uint8 prefixNibbles, uint8 suffixNibbles);
    event CallbackGasLimitUpdated(uint64 gasLimit);
    event Paused();
    event Resumed();

    error NotOwner(address caller);
    error InvalidVault();
    error VaultAlreadyAdded();
    error TooManyVaults();
    error InvalidMatchRule();
    error InvalidGasLimit();
    error WithdrawFailed();

    modifier onlyOwner() {
        _onlyOwner();
        _;
    }

    /// @dev Payable so the guard can be funded with REACT/lREACT at deployment.
    constructor() payable {
        owner = msg.sender;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Reactive entry point
    // ---------------------------------------------------------------------------------------------------------------

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external onlySystem {
        if (paused) return;

        // 1. LEARN: a vault recorded a new contact.
        if (log_.topic0 == CONTACT_ADDED_TOPIC_0) {
            if (log_.opCode == 2 && isVault[log_.chainId][log_.contractAddress]) {
                _learn(address(uint160(log_.topic1)), log_.chainId);
            }
            return;
        }

        // 2. CHECK: only ERC-20 transfers (exactly 3 topics; ERC-721 transfers have 4).
        if (log_.topic0 != TRANSFER_TOPIC_0 || log_.opCode != 3) return;

        address from = address(uint160(log_.topic1));
        address to = address(uint160(log_.topic2));
        address suspect;
        uint8 kind;

        if (isVault[log_.chainId][to]) {
            // Something arrived in a vault: does the sender imitate a contact? (dust / fake-token poisoning)
            suspect = from;
            kind = KIND_INCOMING;
        } else if (isVault[log_.chainId][from]) {
            // Real sends are learned through ContactAdded; only a ZERO-value "send" is suspicious, because anyone can
            // make many ERC-20s log `Transfer(vault, x, 0)` with transferFrom and no allowance.
            if (log_.data.length < 32 || uint256(bytes32(log_.data[:32])) != 0) return;
            suspect = to;
            kind = KIND_ZERO_VALUE;
        } else {
            return;
        }

        // Mints, known contacts and our own vaults are never suspects.
        if (suspect == address(0) || isContact[suspect] || isVault[log_.chainId][suspect]) return;

        _check(suspect, kind, log_.chainId, log_.txHash);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Owner functions
    // ---------------------------------------------------------------------------------------------------------------

    /// @notice Registers a GuardedVault on `chainId_` and subscribes to its events.
    /// @dev Deploy order (Reactive docs): this guard first, then each vault with this guard's address, then addVault.
    function addVault(uint256 chainId_, address vault_) external onlyOwner {
        if (chainId_ == 0 || vault_ == address(0)) revert InvalidVault();
        if (isVault[chainId_][vault_]) revert VaultAlreadyAdded();
        if (_vaults.length >= MAX_VAULTS) revert TooManyVaults();

        _vaults.push(Vault({chainId: chainId_, vault: vault_}));
        isVault[chainId_][vault_] = true;
        if (!paused) _subscribeVault(chainId_, vault_);

        emit VaultAdded(chainId_, vault_);
    }

    /// @notice Stops all reactions (and their cost) by unsubscribing from every vault.
    function pause() external onlyOwner {
        if (paused) return;
        paused = true;
        uint256 n = _vaults.length;
        for (uint256 i; i < n; ++i) {
            _unsubscribeVault(_vaults[i].chainId, _vaults[i].vault);
        }
        emit Paused();
    }

    /// @notice Settles any debt from the balance (send value to top up), then subscribes again.
    function resume() external payable onlyOwner {
        if (!paused) return;
        _coverDebt();
        paused = false;
        uint256 n = _vaults.length;
        for (uint256 i; i < n; ++i) {
            _subscribeVault(_vaults[i].chainId, _vaults[i].vault);
        }
        emit Resumed();
    }

    /// @notice Sets how many leading/trailing hex characters must match (each between 3 and 8).
    function setMatchRule(uint8 prefixNibbles_, uint8 suffixNibbles_) external onlyOwner {
        if (
            prefixNibbles_ < LookalikeLib.MIN_NIBBLES || prefixNibbles_ > LookalikeLib.MAX_NIBBLES
                || suffixNibbles_ < LookalikeLib.MIN_NIBBLES || suffixNibbles_ > LookalikeLib.MAX_NIBBLES
        ) revert InvalidMatchRule();
        prefixNibbles = prefixNibbles_;
        suffixNibbles = suffixNibbles_;
        emit MatchRuleUpdated(prefixNibbles_, suffixNibbles_);
    }

    /// @notice Sets the gas limit for each protective callback.
    function setCallbackGasLimit(uint64 gasLimit_) external onlyOwner {
        if (gasLimit_ < MIN_CALLBACK_GAS || gasLimit_ > MAX_CALLBACK_GAS) revert InvalidGasLimit();
        callbackGasLimit = gasLimit_;
        emit CallbackGasLimitUpdated(gasLimit_);
    }

    /// @notice Pays outstanding debt to the system contract from this contract's balance.
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Returns REACT/lREACT from this contract's balance to the owner.
    function withdraw(uint256 amount) external onlyOwner {
        (bool ok,) = payable(owner).call{value: amount}("");
        if (!ok) revert WithdrawFailed();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------------------------

    function vaults() external view returns (Vault[] memory) {
        return _vaults;
    }

    function contacts() external view returns (address[] memory) {
        return _contacts;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------------------------------------------------

    function _onlyOwner() internal view {
        if (msg.sender != owner) revert NotOwner(msg.sender);
    }

    function _learn(address contact, uint256 originChainId) internal {
        if (contact == address(0) || isContact[contact]) return;
        if (_contacts.length >= MAX_CONTACTS) {
            emit ContactLimitReached(contact);
            return;
        }
        isContact[contact] = true;
        _contacts.push(contact);
        emit ContactLearned(contact, originChainId);
    }

    function _check(address suspect, uint8 kind, uint256 originChainId, uint256 originTxHash) internal {
        if (isFlagged[suspect]) {
            emit TransferChecked(originChainId, suspect, kind, VERDICT_ALREADY_FLAGGED);
            return;
        }

        uint8 p = prefixNibbles;
        uint8 s = suffixNibbles;
        uint256 n = _contacts.length;
        for (uint256 i; i < n; ++i) {
            address contact = _contacts[i];
            if (LookalikeLib.isLookalike(suspect, contact, p, s)) {
                isFlagged[suspect] = true;
                emit LookalikeDetected(suspect, contact, originChainId, originTxHash, kind);
                _protectEveryVault(suspect, contact, originChainId, originTxHash);
                return;
            }
        }

        emit TransferChecked(originChainId, suspect, kind, VERDICT_CLEAN);
    }

    function _protectEveryVault(address lookalike, address contact, uint256 originChainId, uint256 originTxHash)
        internal
    {
        // First argument is a placeholder: Reactive Network overwrites it with this contract's address, which
        // the vault checks with `onlyCallbackSender`.
        bytes memory payload =
            abi.encodeCall(IGuardedVault.blockLookalike, (address(0), lookalike, contact, originChainId, originTxHash));
        uint64 gasLimit = callbackGasLimit;
        uint256 n = _vaults.length;
        for (uint256 i; i < n; ++i) {
            Vault memory v = _vaults[i];
            SYSTEM.requestCallbackV_1_0(
                ISystemContract.CallbackConfiguration_V_1_0({
                    chainId: v.chainId, recipient: v.vault, gasLimit: gasLimit, payload: payload
                })
            );
            emit ProtectionRequested(v.chainId, v.vault, lookalike);
        }
    }

    /// @dev Three filters per vault. `_unsubscribeVault` must use exactly the same six arguments.
    function _subscribeVault(uint256 chainId_, address vault_) internal {
        uint256 vaultTopic = uint256(uint160(vault_));
        SYSTEM.subscribe(chainId_, vault_, CONTACT_ADDED_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId_, address(0), TRANSFER_TOPIC_0, REACTIVE_IGNORE, vaultTopic, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId_, address(0), TRANSFER_TOPIC_0, vaultTopic, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function _unsubscribeVault(uint256 chainId_, address vault_) internal {
        uint256 vaultTopic = uint256(uint160(vault_));
        SYSTEM.unsubscribe(chainId_, vault_, CONTACT_ADDED_TOPIC_0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.unsubscribe(chainId_, address(0), TRANSFER_TOPIC_0, REACTIVE_IGNORE, vaultTopic, REACTIVE_IGNORE);
        SYSTEM.unsubscribe(chainId_, address(0), TRANSFER_TOPIC_0, vaultTopic, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }
}
