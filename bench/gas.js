// Точні виміри газу сценаріїв (для таблиці «до / після» оптимізацій).
//   npx hardhat run bench/gas.js
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const ETH = (n) => ethers.parseEther(String(n));
const used = async (txPromise) => (await (await txPromise).wait()).gasUsed;

async function main() {
  const [admin, author, alice, bob] = await ethers.getSigners();
  const token = await (await ethers.getContractFactory("RewardToken")).deploy(admin.address);
  const registry = await (await ethers.getContractFactory("AuthorRegistry")).deploy(admin.address);
  const c = await (await ethers.getContractFactory("CrowdfundingCampaigns")).deploy(
    await registry.getAddress(), await token.getAddress(), admin.address);
  await token.grantRole(await token.MINTER_ROLE(), await c.getAddress());
  await registry.connect(author).register("Studio");
  await registry.approve(author.address);

  const r = {};
  r["createCampaign (назва 8 символів)"] = await used(c.connect(author).createCampaign("Нова гра", ETH(10), 7 * 86400));
  r["createCampaign (назва 100 байт)"] = await used(c.connect(author).createCampaign("a".repeat(100), ETH(10), 7 * 86400));
  r["contribute (перший внесок вкладника)"] = await used(c.connect(alice).contribute(0, { value: ETH(1) }));
  r["contribute (повторний внесок)"] = await used(c.connect(alice).contribute(0, { value: ETH(1) }));
  r["contribute (новий вкладник, 2-й у списку)"] = await used(c.connect(bob).contribute(0, { value: ETH(9) }));
  await c.connect(author).createCampaign("Невдала", ETH(100), 3600);
  await c.connect(alice).contribute(1, { value: ETH(1) });
  await time.increase(8 * 86400);
  r["finalize"] = await used(c.finalize(0));
  await c.finalize(1);
  r["withdrawFunds"] = await used(c.connect(author).withdrawFunds(0));
  r["claimReward"] = await used(c.connect(alice).claimReward(0));
  r["refund"] = await used(c.connect(alice).refund(1));

  const w = Math.max(...Object.keys(r).map((k) => k.length));
  for (const [k, v] of Object.entries(r)) console.log(`${k.padEnd(w)}  ${v.toString().padStart(8)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
