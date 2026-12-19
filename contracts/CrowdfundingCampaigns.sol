// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {IAuthorRegistry} from "./interfaces/IAuthorRegistry.sol";
import {IRewardToken} from "./interfaces/IRewardToken.sol";

/// @title Краудфандинг із поверненням коштів
/// @notice Автор відкриває кампанію з ціллю й дедлайном. Якщо ціль зібрано, автор забирає
///         кошти, а вкладники отримують токени CFR. Якщо ні, кожен вкладник забирає свій внесок.
/// @dev Усі виплати «pull»: отримувач сам викликає функцію й забирає гроші окремою транзакцією.
///      Порядок у функціях виплат: перевірки -> зміна стану -> зовнішній виклик.
///      Цикли по необмежених масивах у функціях, що змінюють стан, не використовуються.
contract CrowdfundingCampaigns is AccessControl, Pausable, ReentrancyGuard {
    /// @notice Роль, що може зупиняти й відновлювати критичні функції
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint256 public constant MIN_DURATION = 1 hours;
    uint256 public constant MAX_DURATION = 90 days;
    uint256 public constant MAX_TITLE_LENGTH = 100;
    /// @notice Скільки одиниць токена (з урахуванням 18 знаків) дається за 1 wei внеску
    uint256 public constant REWARD_PER_WEI = 1000;

    /// @notice Стани кампанії: Active -> (Successful -> Paid) або Failed
    enum Status {
        Active,      // збір триває
        Successful,  // дедлайн минув, ціль досягнуто
        Failed,      // дедлайн минув, ціль не досягнуто
        Paid         // автор забрав кошти
    }

    /// @dev Поля впаковано в слоти сховища: слот 0 = author(20) + deadline(5) + status(1) + contributorCount(4),
    ///      слот 1 = goal(16) + raised(16), далі назва. Це зменшує кількість SSTORE/SLOAD.
    struct Campaign {
        address author;
        uint40 deadline;
        Status status;
        uint32 contributorCount;
        uint128 goal;
        uint128 raised;
        string title;
    }

    IAuthorRegistry public immutable registry;
    IRewardToken public immutable rewardToken;

    Campaign[] private _campaigns;
    mapping(uint256 => mapping(address => uint256)) private _contributions;
    /// @dev Вкладники за порядковим номером; кількість зберігається в Campaign.contributorCount
    mapping(uint256 => mapping(uint256 => address)) private _contributorAt;

    event CampaignCreated(uint256 indexed id, address indexed author, uint256 goal, uint256 deadline, string title);
    event Contributed(uint256 indexed id, address indexed contributor, uint256 amount, uint256 totalRaised);
    event Finalized(uint256 indexed id, Status status, uint256 totalRaised);
    event FundsWithdrawn(uint256 indexed id, address indexed author, uint256 amount);
    event Refunded(uint256 indexed id, address indexed contributor, uint256 amount);
    event RewardClaimed(uint256 indexed id, address indexed contributor, uint256 tokens);

    error NotAuthor(address account);
    error InvalidGoal();
    error InvalidDuration(uint256 duration);
    error TitleEmptyOrTooLong(uint256 length);
    error CampaignNotFound(uint256 id);
    error WrongStatus(uint256 id, Status current);
    error CampaignEnded(uint256 id);
    error CampaignNotEnded(uint256 id);
    error ZeroContribution();
    error NotCampaignAuthor(uint256 id, address caller);
    error NothingToClaim();
    error TransferFailed();

    /// @param registry_ Адреса реєстру авторів
    /// @param rewardToken_ Адреса токена винагород (цей контракт має отримати в нього MINTER_ROLE)
    /// @param admin Адміністратор: отримує DEFAULT_ADMIN_ROLE та PAUSER_ROLE
    constructor(IAuthorRegistry registry_, IRewardToken rewardToken_, address admin) {
        registry = registry_;
        rewardToken = rewardToken_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    // ------------------------------------------------------------------ запис

    /// @notice Створити кампанію (лише схвалений автор)
    /// @param title Назва (1-100 байт)
    /// @param goal Ціль збору, wei
    /// @param duration Тривалість збору, секунди (від 1 години до 90 днів)
    /// @return id Номер нової кампанії
    function createCampaign(string calldata title, uint256 goal, uint256 duration)
        external
        whenNotPaused
        returns (uint256 id)
    {
        if (!registry.isActiveAuthor(msg.sender)) revert NotAuthor(msg.sender);
        if (goal == 0) revert InvalidGoal();
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration(duration);
        uint256 len = bytes(title).length;
        if (len == 0 || len > MAX_TITLE_LENGTH) revert TitleEmptyOrTooLong(len);

        id = _campaigns.length;
        uint256 deadline = block.timestamp + duration;
        Campaign storage c = _campaigns.push();
        c.author = msg.sender;
        c.deadline = SafeCast.toUint40(deadline);
        c.goal = SafeCast.toUint128(goal);
        c.title = title;
        emit CampaignCreated(id, msg.sender, goal, deadline, title);
    }

    /// @notice Зробити внесок у кампанію (ETH надсилається разом із викликом)
    /// @dev Внесок можливий, поки block.timestamp < deadline
    function contribute(uint256 id) external payable whenNotPaused nonReentrant {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        if (msg.value == 0) revert ZeroContribution();
        Campaign storage c = _campaigns[id];
        if (c.status != Status.Active) revert WrongStatus(id, c.status);
        // slither-disable-next-line timestamp -- дедлайн у годинах/днях, дрейф ~15 с не має значення
        if (block.timestamp >= c.deadline) revert CampaignEnded(id);

        if (_contributions[id][msg.sender] == 0) {
            uint32 n = c.contributorCount;
            _contributorAt[id][n] = msg.sender;
            c.contributorCount = n + 1;
        }
        _contributions[id][msg.sender] += msg.value;
        uint128 newRaised = c.raised + SafeCast.toUint128(msg.value);
        c.raised = newRaised;
        emit Contributed(id, msg.sender, msg.value, newRaised);
    }

    /// @notice Закрити збір після дедлайну: кампанія стає Successful або Failed
    /// @dev Може викликати будь-хто
    function finalize(uint256 id) external {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        Campaign storage c = _campaigns[id];
        if (c.status != Status.Active) revert WrongStatus(id, c.status);
        // slither-disable-next-line timestamp -- дедлайн у годинах/днях, дрейф ~15 с не має значення
        if (block.timestamp < c.deadline) revert CampaignNotEnded(id);

        uint128 raised = c.raised;
        Status result = raised >= c.goal ? Status.Successful : Status.Failed;
        c.status = result;
        emit Finalized(id, result, raised);
    }

    /// @notice Автор забирає зібрані кошти успішної кампанії
    function withdrawFunds(uint256 id) external whenNotPaused nonReentrant {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        Campaign storage c = _campaigns[id];
        if (msg.sender != c.author) revert NotCampaignAuthor(id, msg.sender);
        if (c.status != Status.Successful) revert WrongStatus(id, c.status);

        uint256 amount = c.raised;
        c.status = Status.Paid; // стан змінено ДО зовнішнього виклику
        emit FundsWithdrawn(id, msg.sender, amount);
        _send(msg.sender, amount);
    }

    /// @notice Вкладник забирає свій внесок, якщо кампанія провалена
    /// @dev Працює і під час паузи: користувачі завжди можуть повернути свої гроші
    function refund(uint256 id) external nonReentrant {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        Status st = _campaigns[id].status;
        if (st != Status.Failed) revert WrongStatus(id, st);

        uint256 amount = _contributions[id][msg.sender];
        if (amount == 0) revert NothingToClaim();
        _contributions[id][msg.sender] = 0; // обнуляємо ДО виплати
        emit Refunded(id, msg.sender, amount);
        _send(msg.sender, amount);
    }

    /// @notice Вкладник забирає токени винагороди за внесок в успішну кампанію
    function claimReward(uint256 id) external nonReentrant {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        Status st = _campaigns[id].status;
        if (st != Status.Successful && st != Status.Paid) revert WrongStatus(id, st);

        uint256 amount = _contributions[id][msg.sender];
        if (amount == 0) revert NothingToClaim();
        _contributions[id][msg.sender] = 0;
        uint256 tokens = amount * REWARD_PER_WEI;
        emit RewardClaimed(id, msg.sender, tokens);
        rewardToken.mint(msg.sender, tokens);
    }

    // ------------------------------------------------------------ аварійна зупинка

    /// @notice Зупинити створення кампаній, внески та виплату авторам (PAUSER_ROLE)
    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @notice Відновити роботу (PAUSER_ROLE)
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    // ------------------------------------------------------------------ читання

    /// @notice Кількість кампаній
    function campaignCount() external view returns (uint256) {
        return _campaigns.length;
    }

    /// @notice Одна кампанія за номером
    function getCampaign(uint256 id) external view returns (Campaign memory) {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        return _campaigns[id];
    }

    /// @notice Кампанії частинами: [offset, offset + limit)
    function getCampaigns(uint256 offset, uint256 limit) external view returns (Campaign[] memory page) {
        uint256 total = _campaigns.length;
        if (offset >= total) return new Campaign[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new Campaign[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _campaigns[i];
        }
    }

    /// @notice Внесок адреси в кампанію (0 після виплати чи отримання винагороди)
    function contributionOf(uint256 id, address account) external view returns (uint256) {
        return _contributions[id][account];
    }

    /// @notice Кількість унікальних вкладників
    function contributorCount(uint256 id) external view returns (uint256) {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        return _campaigns[id].contributorCount;
    }

    /// @notice Вкладники частинами: [offset, offset + limit)
    function getContributors(uint256 id, uint256 offset, uint256 limit) external view returns (address[] memory page) {
        if (id >= _campaigns.length) revert CampaignNotFound(id);
        uint256 total = _campaigns[id].contributorCount;
        if (offset >= total) return new address[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new address[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _contributorAt[id][i];
        }
    }

    // ------------------------------------------------------------------ внутрішнє

    /// @dev Виплата через call (transfer обмежує газ 2300 і ламається на контрактах-гаманцях)
    function _send(address to, uint256 amount) private {
        // slither-disable-next-line arbitrary-send-eth,low-level-calls -- отримувач = msg.sender (refund) або автор кампанії; стан уже змінено, є nonReentrant
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}

