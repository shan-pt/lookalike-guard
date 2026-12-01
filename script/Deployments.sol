// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";

/// @notice Reads and writes deployed addresses in ./deployments/<chainId>.json (public data, safe to commit).
abstract contract Deployments is Script {
    function _path(uint256 chainId) internal view returns (string memory) {
        return string.concat(vm.projectRoot(), "/deployments/", vm.toString(chainId), ".json");
    }

    function _has(uint256 chainId) internal view returns (bool) {
        return vm.exists(_path(chainId));
    }

    function _load(uint256 chainId, string memory key) internal view returns (address) {
        string memory path = _path(chainId);
        require(vm.exists(path), string.concat("Missing ", path, " - deploy that step first"));
        // Safe: foundry.toml `fs_permissions` limits file access to ./deployments (public addresses only).
        // forge-lint: disable-next-line(unsafe-cheatcode)
        return vm.parseJsonAddress(vm.readFile(path), string.concat(".", key));
    }

    /// @dev Only writes when really broadcasting, so a dry run never records fake addresses.
    function _write(uint256 chainId, string memory json) internal {
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            vm.writeJson(json, _path(chainId));
        }
    }
}
