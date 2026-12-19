const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { ETH, DAY, deployAll, createCampaign } = require("./helpers");

/**
 * Атака повторного входу (reentrancy) на refund().
 * Той самий сценарій запускається проти ВРАЗЛИВОЇ та ПРАВИЛЬНОЇ версій контракту.
 */
describe("Атака reentrancy на refund()", () => {
  // Спільний сценарій: два чесні вкладники (по 5 ETH) + атакувальник (1 ETH), ціль не досягнута.
  async function runScenario(target, campaignId, deadline, honest, attackerOwner) {
    const attackerC = await (await ethers.getContractFactory("ReentrancyAttacker"))
      .connect(attackerOwner).deploy(await target.getAddress());
    await target.connect(honest[0]).contribute(campaignId, { value: ETH(5) });
    await target.connect(honest[1]).contribute(campaignId, { value: ETH(5) });
    await attackerC.attack(campaignId, { value: ETH(1) });
    await time.increaseTo(deadline);
    await target.finalize(campaignId);
    return attackerC;
  }

  it("ВРАЗЛИВА версія: атака вдається, 11 ETH (внесок 1 ETH + 10 ETH чужих) викрадено", async () => {
    const [, victim1, victim2, hacker] = await ethers.getSigners();
    const vuln = await (await ethers.getContractFactory("VulnerableCampaigns")).deploy();
    await vuln.createCampaign(ETH(100), DAY);
    const deadline = (await vuln.campaigns(0)).deadline;
    const attackerC = await runScenario(vuln, 0, deadline, [victim1, victim2], hacker);

    expect(await ethers.provider.getBalance(await vuln.getAddress())).to.equal(ETH(11));
    await attackerC.steal();

    expect(await ethers.provider.getBalance(await vuln.getAddress())).to.equal(0n); // контракт випотрошено
    expect(await ethers.provider.getBalance(await attackerC.getAddress())).to.equal(ETH(11));
    expect(await attackerC.reentries()).to.equal(10n); // 1 законний виклик + 10 повторних входів
  });

  it("ПРАВИЛЬНА версія: той самий сценарій провалюється, чужі кошти цілі", async () => {
    const f = await loadFixture(deployAll);
    const { id, deadline } = await createCampaign(f.campaigns, f.author, ETH(100));
    const attackerC = await runScenario(f.campaigns, id, deadline, [f.alice, f.bob], f.attacker);

    const campaignsAddr = await f.campaigns.getAddress();
    expect(await ethers.provider.getBalance(campaignsAddr)).to.equal(ETH(11));
    // повторний вхід ловить nonReentrant, зовнішній платіж зривається, вся транзакція відкочується
    await expect(attackerC.steal()).to.be.revertedWithCustomError(f.campaigns, "TransferFailed");
    expect(await ethers.provider.getBalance(campaignsAddr)).to.equal(ETH(11));
    expect(await ethers.provider.getBalance(await attackerC.getAddress())).to.equal(0n);
    // а чесний вкладник свої гроші повертає без проблем
    await f.campaigns.connect(f.alice).refund(id);
    expect(await f.campaigns.contributionOf(id, f.alice.address)).to.equal(0n);
  });

  it("ПРАВИЛЬНА версія: звичайний акаунт (не контракт) без проблем повертає свій внесок", async () => {
    const f = await loadFixture(deployAll);
    const { id, deadline } = await createCampaign(f.campaigns, f.author, ETH(100));
    await f.campaigns.connect(f.attacker).contribute(id, { value: ETH(1) });
    await time.increaseTo(deadline);
    await f.campaigns.finalize(id);
    await expect(f.campaigns.connect(f.attacker).refund(id)).to.emit(f.campaigns, "Refunded");
  });
});

