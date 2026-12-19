// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Інтерфейс токена винагород
/// @notice Через нього контракт кампаній карбує винагороду вкладникам
interface IRewardToken {
    /// @notice Випускає `amount` токенів на адресу `to`
    /// @dev Викликач повинен мати роль MINTER_ROLE
    function mint(address to, uint256 amount) external;
}
