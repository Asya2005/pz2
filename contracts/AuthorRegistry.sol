// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IAuthorRegistry} from "./interfaces/IAuthorRegistry.sol";

/// @title Реєстр авторів кампаній з ролями
/// @notice Будь-хто може подати заявку; модератор її схвалює або призупиняє автора
/// @dev Ролі: DEFAULT_ADMIN_ROLE (призначає модераторів), MODERATOR_ROLE (схвалює),
///      AUTHOR_ROLE (має право створювати кампанії)
contract AuthorRegistry is AccessControl, IAuthorRegistry {
    bytes32 public constant MODERATOR_ROLE = keccak256("MODERATOR_ROLE");
    bytes32 public constant AUTHOR_ROLE = keccak256("AUTHOR_ROLE");

    uint256 public constant MAX_NAME_LENGTH = 64;

    /// @notice Стан заявки автора
    enum Status {
        None,       // не подавав заявку
        Pending,    // очікує схвалення
        Approved,   // схвалений
        Suspended   // призупинений
    }

    /// @notice Профіль автора
    struct Author {
        string name;
        Status status;
        uint64 registeredAt;
    }

    mapping(address => Author) private _authors;
    address[] private _authorList;

    event AuthorRegistered(address indexed account, string name);
    event AuthorApproved(address indexed account, address indexed moderator);
    event AuthorSuspended(address indexed account, address indexed moderator);

    error AlreadyRegistered(address account);
    error EmptyName();
    error NameTooLong(uint256 length);
    error WrongAuthorStatus(address account, Status current);

    /// @param admin Адреса, що отримує DEFAULT_ADMIN_ROLE та MODERATOR_ROLE
    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MODERATOR_ROLE, admin);
    }

    /// @notice Подати заявку на статус автора
    /// @param name Ім'я або назва автора (1-64 байти)
    function register(string calldata name) external {
        uint256 len = bytes(name).length;
        if (len == 0) revert EmptyName();
        if (len > MAX_NAME_LENGTH) revert NameTooLong(len);
        // slither-disable-next-line timestamp -- порівнюється статус, а не час (хибне спрацювання через block.timestamp нижче)
        if (_authors[msg.sender].status != Status.None) revert AlreadyRegistered(msg.sender);

        _authors[msg.sender] = Author(name, Status.Pending, uint64(block.timestamp));
        _authorList.push(msg.sender);
        emit AuthorRegistered(msg.sender, name);
    }

    /// @notice Схвалити автора (модератор)
    function approve(address account) external onlyRole(MODERATOR_ROLE) {
        Status s = _authors[account].status;
        if (s != Status.Pending && s != Status.Suspended) revert WrongAuthorStatus(account, s);
        _authors[account].status = Status.Approved;
        _grantRole(AUTHOR_ROLE, account);
        emit AuthorApproved(account, msg.sender);
    }

    /// @notice Призупинити автора (модератор); нові кампанії він створювати не зможе
    function suspend(address account) external onlyRole(MODERATOR_ROLE) {
        Status s = _authors[account].status;
        if (s != Status.Approved) revert WrongAuthorStatus(account, s);
        _authors[account].status = Status.Suspended;
        _revokeRole(AUTHOR_ROLE, account);
        emit AuthorSuspended(account, msg.sender);
    }

    /// @inheritdoc IAuthorRegistry
    function isActiveAuthor(address account) external view override returns (bool) {
        return hasRole(AUTHOR_ROLE, account);
    }

    /// @notice Профіль автора
    function getAuthor(address account) external view returns (Author memory) {
        return _authors[account];
    }

    /// @notice Кількість заявок
    function authorCount() external view returns (uint256) {
        return _authorList.length;
    }

    /// @notice Адреси авторів частинами: [offset, offset + limit)
    /// @dev Читання сторінками, щоб не повертати весь масив одразу
    function getAuthors(uint256 offset, uint256 limit) external view returns (address[] memory page) {
        uint256 total = _authorList.length;
        if (offset >= total) return new address[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new address[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _authorList[i];
        }
    }
}
