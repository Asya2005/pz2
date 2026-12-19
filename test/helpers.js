const { ethers } = require("hardhat");

const ETH = (n) => ethers.parseEther(String(n));
const DAY = 24 * 60 * 60;
const Status = { Active: 0n, Successful: 1n, Failed: 2n, Paid: 3n };

/** Розгортає всі три контракти, видає MINTER_ROLE та реєструє схваленого автора. */
async function deployAll() {
  const [admin, author, alice, bob, carol, attacker, other] = await ethers.getSigners();

  const token = await (await ethers.getContractFactory("RewardToken")).deploy(admin.address);
  const registry = await (await ethers.getContractFactory("AuthorRegistry")).deploy(admin.address);
  const campaigns = await (await ethers.getContractFactory("CrowdfundingCampaigns")).deploy(
    await registry.getAddress(),
    await token.getAddress(),
    admin.address
  );
  await token.grantRole(await token.MINTER_ROLE(), await campaigns.getAddress());

  await registry.connect(author).register("Studio One");
  await registry.approve(author.address);

  return { admin, author, alice, bob, carol, attacker, other, token, registry, campaigns };
}

/** Створює кампанію від імені автора й повертає { id, deadline }. */
async function createCampaign(campaigns, author, goal = ETH(10), duration = 7 * DAY, title = "Нова гра") {
  await campaigns.connect(author).createCampaign(title, goal, duration);
  const id = (await campaigns.campaignCount()) - 1n;
  const { deadline } = await campaigns.getCampaign(id);
  return { id, deadline };
}

module.exports = { ETH, DAY, Status, deployAll, createCampaign };
