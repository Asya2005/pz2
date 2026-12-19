// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IRewardToken} from "./interfaces/IRewardToken.sol";

/// @title Токен винагород для вкладників (ERC-20)
/// @notice Вкладники успішних кампаній отримують CFR пропорційно внеску
/// @dev Карбувати може лише адреса з роллю MINTER_ROLE (контракт кампаній)
contract RewardToken is ERC20, AccessControl, IRewardToken {
    /// @notice Роль, якій дозволено карбувати токени
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @param admin Адреса, що отримує DEFAULT_ADMIN_ROLE і може видавати MINTER_ROLE
    constructor(address admin) ERC20("Crowdfund Reward", "CFR") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @inheritdoc IRewardToken
    function mint(address to, uint256 amount) external override onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }
}
