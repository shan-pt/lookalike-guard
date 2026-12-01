// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title DemoToken (tUSD)
/// @notice Worthless test stablecoin for the demo. Only the deployer can mint. TESTNET ONLY.
contract DemoToken is ERC20 {
    /// @notice The only address allowed to mint.
    // forge-lint: disable-next-line(screaming-snake-case-immutable)
    address public immutable minter;

    error NotMinter(address caller);

    constructor() ERC20("Test USD", "tUSD") {
        minter = msg.sender;
    }

    /// @notice 6 decimals, like USDC.
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != minter) revert NotMinter(msg.sender);
        _mint(to, amount);
    }
}
