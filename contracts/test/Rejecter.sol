// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev ТЕСТОВИЙ допоміжний контракт: учасник, який не вміє приймати ETH.
///      Потрібен, щоб перевірити гілку TransferFailed (отримувач відхиляє платіж).
interface IRegistryLike {
    function register(string calldata name) external;
}

interface ICampaignsLike {
    function createCampaign(string memory title, uint256 goal, uint256 duration) external returns (uint256);
    function contribute(uint256 id) external payable;
    function withdrawFunds(uint256 id) external;
    function refund(uint256 id) external;
}

contract Rejecter {
    function register(IRegistryLike registry) external {
        registry.register("Rejecter");
    }

    function create(ICampaignsLike c, uint256 goal, uint256 duration) external returns (uint256) {
        return c.createCampaign("Rejecting author", goal, duration);
    }

    function contribute(ICampaignsLike c, uint256 id) external payable {
        c.contribute{value: msg.value}(id);
    }

    function withdraw(ICampaignsLike c, uint256 id) external {
        c.withdrawFunds(id);
    }

    function refund(ICampaignsLike c, uint256 id) external {
        c.refund(id);
    }
    // немає receive()/fallback(): будь-який ETH-платіж на цей контракт відхиляється
}
