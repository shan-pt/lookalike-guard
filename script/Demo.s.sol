// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {console} from "forge-std/Script.sol";
import {GuardedVault} from "../src/GuardedVault.sol";
import {DemoToken} from "../src/demo/DemoToken.sol";
import {PoisonKit} from "../src/demo/PoisonKit.sol";
import {Deployments} from "./Deployments.sol";

/// @notice Demo actions on a user chain (Base Sepolia or Unichain Sepolia). Every action is one transaction.
///   forge script script/Demo.s.sol --sig "addContact(address)" <ALICE> \
///     --rpc-url base_sepolia --account <name> --broadcast
/// Actions:
///   addContact(address)            owner adds a contact            -> guard learns it (reactive tx, no callback)
///   pay(address,uint256)           owner pays someone from vault   -> learn + Transfer (ignored: real payment)
///   attackFakeDust(address,uint256)   fake-token dust from a 4+4 lookalike of the contact   -> BLOCKED on all chains
///   attackZeroValue(address,uint256)  zero-value transferFrom to a 5+5 lookalike            -> BLOCKED on all chains
///   normalPayment(uint256)         an unrelated address pays the vault   -> checked, nothing blocked
///   status(address)                read-only: is the address a contact / blocked here?
contract Demo is Deployments {
    function _vault() internal view returns (GuardedVault) {
        return GuardedVault(payable(_load(block.chainid, "vault")));
    }

    function _token() internal view returns (DemoToken) {
        return DemoToken(_load(block.chainid, "token"));
    }

    function _kit() internal view returns (PoisonKit) {
        return PoisonKit(_load(block.chainid, "poisonKit"));
    }

    function addContact(address contact) external {
        GuardedVault vault = _vault();
        vm.broadcast();
        vault.addContact(contact);
        console.log("contact added:", contact);
    }

    function pay(address to, uint256 amount) external {
        GuardedVault vault = _vault();
        DemoToken token = _token();
        vm.broadcast();
        vault.sendToken(token, to, amount);
        console.log("paid", amount, "tUSD units to", to);
    }

    function attackFakeDust(address contact, uint256 salt) external {
        PoisonKit kit = _kit();
        address lookalike = kit.makeLookalike(contact, 4, salt);
        vm.broadcast();
        kit.fakeDust(lookalike, address(_vault()), 1e6);
        console.log("contact:  ", contact);
        console.log("lookalike:", lookalike);
    }

    function attackZeroValue(address contact, uint256 salt) external {
        PoisonKit kit = _kit();
        address lookalike = kit.makeLookalike(contact, 5, salt);
        vm.broadcast();
        kit.zeroValueTransfer(_token(), address(_vault()), lookalike);
        console.log("contact:  ", contact);
        console.log("lookalike:", lookalike);
    }

    function normalPayment(uint256 amount) external {
        DemoToken token = _token();
        address vault = address(_vault());
        vm.startBroadcast();
        (, address payer,) = vm.readCallers(); // the wallet that is broadcasting
        token.mint(payer, amount);
        require(token.transfer(vault, amount), "transfer failed");
        vm.stopBroadcast();
        console.log("normal payment from", payer);
    }

    function status(address account) external view {
        GuardedVault vault = _vault();
        console.log("chain:", block.chainid);
        console.log("isContact:", vault.isContact(account));
        console.log("isBlocked:", vault.isBlocked(account));
        console.log("looksLike:", vault.looksLike(account));
    }
}
