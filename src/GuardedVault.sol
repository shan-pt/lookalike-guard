// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {AbstractCallback} from "@reactive/src/base/AbstractCallback.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IGuardedVault} from "./interfaces/IGuardedVault.sol";

/// @title GuardedVault
/// @notice A small smart-contract wallet that refuses to send tokens to addresses imitating one of its contacts.
/// @dev Deployed on each user chain (Base Sepolia, Unichain Sepolia). Every new contact emits `ContactAdded`, which the
///      LookalikeGuard reactive contract on Reactive Network learns from. When the guard sees a poisoning attempt on
///      ANY chain, Reactive Network delivers `blockLookalike` to the vaults on EVERY chain through the callback proxy.
///      Callback fees are paid from this contract's balance/reserves at the proxy (fund it with `depositTo`).
contract GuardedVault is AbstractCallback, IGuardedVault {
    using SafeERC20 for IERC20;

    /// @notice The wallet owner (the deployer). Kept as `owner()` (the conventional getter name) on purpose.
    // forge-lint: disable-next-line(screaming-snake-case-immutable)
    address public immutable owner;

    /// @notice Addresses the owner has sent to or added on purpose.
    mapping(address account => bool) public isContact;
    /// @notice Addresses the guard blocked because they imitate a contact.
    mapping(address account => bool) public isBlocked;
    /// @notice For a blocked lookalike: the contact it imitates.
    mapping(address lookalike => address contact) public looksLike;

    address[] private _contacts;
    address[] private _blocked;

    event ContactAdded(address indexed contact);
    event LookalikeBlocked(
        address indexed lookalike, address indexed imitated, uint256 originChainId, uint256 originTxHash
    );
    event Unblocked(address indexed account);
    event Sent(address indexed token, address indexed to, uint256 amount);

    error NotOwner(address caller);
    error ZeroAddress();
    error RecipientBlocked(address recipient, address looksLike);
    error NativeTransferFailed();

    modifier onlyOwner() {
        _onlyOwner();
        _;
    }

    /// @param callbackProxy_ Reactive callback proxy of THIS chain (https://dev.reactive.network/origins-and-destinations).
    /// @param guard_ The LookalikeGuard reactive contract on Reactive Network. It is the only contract allowed to
    ///        trigger callbacks here, and it cannot be changed later.
    constructor(IPayable callbackProxy_, address guard_) payable AbstractCallback(callbackProxy_, guard_) {
        if (address(callbackProxy_) == address(0) || guard_ == address(0)) revert ZeroAddress();
        owner = msg.sender;
    }

    /// @notice Adds a trusted contact without sending anything.
    function addContact(address contact) external onlyOwner {
        _addContact(contact);
    }

    /// @notice Sends `amount` of `token` to `to`. Reverts if `to` was blocked as a lookalike. A new recipient
    ///         becomes a contact, so the guard learns it on every chain.
    function sendToken(IERC20 token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (isBlocked[to]) revert RecipientBlocked(to, looksLike[to]);
        _addContact(to);
        emit Sent(address(token), to, amount);
        token.safeTransfer(to, amount);
    }

    /// @inheritdoc IGuardedVault
    /// @dev Both guards are required (Reactive docs: "Use both, always"): `onlyServiceProvider` accepts only this
    ///      chain's callback proxy; `onlyCallbackSender(rc)` accepts only callbacks requested by our guard contract.
    ///      Idempotent: a repeated or late callback is a no-op. A real contact is never blocked.
    function blockLookalike(
        address rc,
        address lookalike,
        address imitated,
        uint256 originChainId,
        uint256 originTxHash
    ) external override onlyServiceProvider onlyCallbackSender(rc) {
        if (lookalike == address(0) || isBlocked[lookalike] || isContact[lookalike]) return;
        if (looksLike[lookalike] == address(0)) _blocked.push(lookalike);
        isBlocked[lookalike] = true;
        looksLike[lookalike] = imitated;
        emit LookalikeBlocked(lookalike, imitated, originChainId, originTxHash);
    }

    /// @notice Owner escape hatch for a false positive. To trust the address afterwards, call `addContact`.
    function unblock(address account) external onlyOwner {
        if (!isBlocked[account]) return;
        isBlocked[account] = false;
        emit Unblocked(account);
    }

    /// @notice Pays any outstanding callback debt from this contract's balance (Reactive "coverDebt" pattern).
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Returns native coins (left over from callback funding) to the owner.
    function withdrawNative(uint256 amount) external onlyOwner {
        (bool ok,) = payable(owner).call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
    }

    /// @notice All contacts, in the order they were added.
    function contacts() external view returns (address[] memory) {
        return _contacts;
    }

    /// @notice Every address that was ever blocked (check `isBlocked` for the current state).
    function blockedList() external view returns (address[] memory) {
        return _blocked;
    }

    function _onlyOwner() internal view {
        if (msg.sender != owner) revert NotOwner(msg.sender);
    }

    function _addContact(address contact) internal {
        if (contact == address(0)) revert ZeroAddress();
        if (isContact[contact]) return;
        isContact[contact] = true;
        _contacts.push(contact);
        emit ContactAdded(contact);
    }
}
