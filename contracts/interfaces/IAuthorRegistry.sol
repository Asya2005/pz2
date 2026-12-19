// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Інтерфейс реєстру авторів
/// @notice Контракт кампаній питає в реєстру, чи має адреса право створювати кампанії
interface IAuthorRegistry {
    /// @notice Чи є адреса схваленим автором
    function isActiveAuthor(address account) external view returns (bool);
}
