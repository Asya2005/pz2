// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title УВАГА: НАВМИСНО ВРАЗЛИВА ВЕРСІЯ (лише для навчальної атаки, не розгортати!)
/// @notice Спрощена копія CrowdfundingCampaigns. У refund() кошти надсилаються ДО обнулення
///         внеску й немає захисту від повторного входу (reentrancy).
contract VulnerableCampaigns {
    struct Campaign {
        address author;
        uint256 goal;
        uint256 deadline;
        uint256 raised;
        bool finalized;
        bool failed;
    }

    Campaign[] public campaigns;
    mapping(uint256 => mapping(address => uint256)) public contributions;

    function createCampaign(uint256 goal, uint256 duration) external returns (uint256 id) {
        id = campaigns.length;
        campaigns.push(Campaign(msg.sender, goal, block.timestamp + duration, 0, false, false));
    }

    function contribute(uint256 id) external payable {
        Campaign storage c = campaigns[id];
        require(block.timestamp < c.deadline, "ended");
        contributions[id][msg.sender] += msg.value;
        c.raised += msg.value;
    }

    function finalize(uint256 id) external {
        Campaign storage c = campaigns[id];
        require(block.timestamp >= c.deadline && !c.finalized, "bad state");
        c.finalized = true;
        c.failed = c.raised < c.goal;
    }

    /// @dev ВРАЗЛИВІСТЬ: зовнішній виклик ДО зміни стану, без nonReentrant
    function refund(uint256 id) external {
        require(campaigns[id].failed, "not failed");
        uint256 amount = contributions[id][msg.sender];
        require(amount > 0, "nothing");
        (bool ok, ) = msg.sender.call{value: amount}(""); // 1) гроші пішли
        require(ok, "send failed");
        contributions[id][msg.sender] = 0;                // 2) стан змінено запізно
    }
}
