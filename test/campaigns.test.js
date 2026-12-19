const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { ETH, DAY, Status, deployAll, createCampaign } = require("./helpers");

const HOUR = 3600;

describe("CrowdfundingCampaigns: створення", () => {
  it("createCampaign: зберігає дані, збільшує id, видає подію", async () => {
    const { campaigns, author } = await loadFixture(deployAll);
    const tx = await campaigns.connect(author).createCampaign("Гра", ETH(10), 7 * DAY);
    const ts = BigInt(await time.latest());
    await expect(tx).to.emit(campaigns, "CampaignCreated")
      .withArgs(0n, author.address, ETH(10), ts + BigInt(7 * DAY), "Гра");
    const c = await campaigns.getCampaign(0);
    expect(c.author).to.equal(author.address);
    expect(c.goal).to.equal(ETH(10));
    expect(c.raised).to.equal(0n);
    expect(c.status).to.equal(Status.Active);
    expect(c.title).to.equal("Гра");
    await campaigns.connect(author).createCampaign("Друга", 1n, HOUR);
    expect(await campaigns.campaignCount()).to.equal(2n);
  });

  it("createCampaign: не-автор і призупинений автор отримують NotAuthor", async () => {
    const { campaigns, registry, alice, author } = await loadFixture(deployAll);
    await expect(campaigns.connect(alice).createCampaign("x", 1n, DAY))
      .to.be.revertedWithCustomError(campaigns, "NotAuthor").withArgs(alice.address);
    await registry.suspend(author.address);
    await expect(campaigns.connect(author).createCampaign("x", 1n, DAY))
      .to.be.revertedWithCustomError(campaigns, "NotAuthor");
  });

  it("createCampaign: нульова ціль відхиляється", async () => {
    const { campaigns, author } = await loadFixture(deployAll);
    await expect(campaigns.connect(author).createCampaign("x", 0, DAY))
      .to.be.revertedWithCustomError(campaigns, "InvalidGoal");
  });

  it("createCampaign: межі тривалості (1 година ... 90 днів)", async () => {
    const { campaigns, author } = await loadFixture(deployAll);
    await expect(campaigns.connect(author).createCampaign("x", 1n, HOUR - 1))
      .to.be.revertedWithCustomError(campaigns, "InvalidDuration").withArgs(HOUR - 1);
    await campaigns.connect(author).createCampaign("x", 1n, HOUR);
    await campaigns.connect(author).createCampaign("x", 1n, 90 * DAY);
    await expect(campaigns.connect(author).createCampaign("x", 1n, 90 * DAY + 1))
      .to.be.revertedWithCustomError(campaigns, "InvalidDuration");
  });

  it("createCampaign: межі довжини назви (1...100 байт)", async () => {
    const { campaigns, author } = await loadFixture(deployAll);
    await expect(campaigns.connect(author).createCampaign("", 1n, DAY))
      .to.be.revertedWithCustomError(campaigns, "TitleEmptyOrTooLong").withArgs(0);
    await campaigns.connect(author).createCampaign("a".repeat(100), 1n, DAY);
    await expect(campaigns.connect(author).createCampaign("a".repeat(101), 1n, DAY))
      .to.be.revertedWithCustomError(campaigns, "TitleEmptyOrTooLong").withArgs(101);
  });
});

describe("CrowdfundingCampaigns: внески", () => {
  it("contribute: оновлює суми, список вкладників і видає подію", async () => {
    const { campaigns, author, alice, bob } = await loadFixture(deployAll);
    const { id } = await createCampaign(campaigns, author);
    await expect(campaigns.connect(alice).contribute(id, { value: ETH(2) }))
      .to.emit(campaigns, "Contributed").withArgs(id, alice.address, ETH(2), ETH(2));
    await expect(campaigns.connect(bob).contribute(id, { value: ETH(3) }))
      .to.emit(campaigns, "Contributed").withArgs(id, bob.address, ETH(3), ETH(5));
    expect((await campaigns.getCampaign(id)).raised).to.equal(ETH(5));
    expect(await campaigns.contributionOf(id, alice.address)).to.equal(ETH(2));
    expect(await campaigns.contributorCount(id)).to.equal(2n);
    expect(await ethers.provider.getBalance(await campaigns.getAddress())).to.equal(ETH(5));
  });

  it("contribute: повторний внесок того ж вкладника не дублює його в списку", async () => {
    const { campaigns, author, alice } = await loadFixture(deployAll);
    const { id } = await createCampaign(campaigns, author);
    await campaigns.connect(alice).contribute(id, { value: ETH(1) });
    await campaigns.connect(alice).contribute(id, { value: ETH(1) });
    expect(await campaigns.contributorCount(id)).to.equal(1n);
    expect(await campaigns.contributionOf(id, alice.address)).to.equal(ETH(2));
  });

  it("contribute: нульова сума та неіснуюча кампанія відхиляються", async () => {
    const { campaigns, author, alice } = await loadFixture(deployAll);
    const { id } = await createCampaign(campaigns, author);
    await expect(campaigns.connect(alice).contribute(id, { value: 0 }))
      .to.be.revertedWithCustomError(campaigns, "ZeroContribution");
    await expect(campaigns.connect(alice).contribute(99, { value: 1 }))
      .to.be.revertedWithCustomError(campaigns, "CampaignNotFound").withArgs(99);
  });

  it("contribute: остання секунда перед дедлайном проходить, у момент дедлайну — відмова", async () => {
    const { campaigns, author, alice, bob } = await loadFixture(deployAll);
    const { id, deadline } = await createCampaign(campaigns, author);
    await time.setNextBlockTimestamp(deadline - 1n);
    await campaigns.connect(alice).contribute(id, { value: 1n });
    await time.setNextBlockTimestamp(deadline);
    await expect(campaigns.connect(bob).contribute(id, { value: 1n }))
      .to.be.revertedWithCustomError(campaigns, "CampaignEnded").withArgs(id);
  });

  it("contribute: у фіналізовану кампанію внести не можна", async () => {
    const { campaigns, author, alice } = await loadFixture(deployAll);
    const { id, deadline } = await createCampaign(campaigns, author);
    await time.increaseTo(deadline);
    await campaigns.finalize(id);
    await expect(campaigns.connect(alice).contribute(id, { value: 1n }))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(id, Status.Failed);
  });
});

describe("CrowdfundingCampaigns: finalize", () => {
  it("до дедлайну — CampaignNotEnded; з першої секунди після — Failed/Successful з подією", async () => {
    const { campaigns, author, alice } = await loadFixture(deployAll);
    const a = await createCampaign(campaigns, author, ETH(10));
    const b = await createCampaign(campaigns, author, ETH(1));
    await campaigns.connect(alice).contribute(b.id, { value: ETH(1) });
    await time.setNextBlockTimestamp(a.deadline - 1n);
    await expect(campaigns.finalize(a.id)).to.be.revertedWithCustomError(campaigns, "CampaignNotEnded");
    await time.setNextBlockTimestamp(a.deadline);
    await expect(campaigns.finalize(a.id)).to.emit(campaigns, "Finalized").withArgs(a.id, Status.Failed, 0n);
    await expect(campaigns.finalize(b.id)).to.emit(campaigns, "Finalized").withArgs(b.id, Status.Successful, ETH(1));
  });

  it("межа цілі: raised == goal -> Successful, goal - 1 wei -> Failed", async () => {
    const { campaigns, author, alice } = await loadFixture(deployAll);
    const a = await createCampaign(campaigns, author, ETH(5));
    const b = await createCampaign(campaigns, author, ETH(5));
    await campaigns.connect(alice).contribute(a.id, { value: ETH(5) });
    await campaigns.connect(alice).contribute(b.id, { value: ETH(5) - 1n });
    await time.increaseTo(a.deadline);
    await campaigns.finalize(a.id);
    await campaigns.finalize(b.id);
    expect((await campaigns.getCampaign(a.id)).status).to.equal(Status.Successful);
    expect((await campaigns.getCampaign(b.id)).status).to.equal(Status.Failed);
  });

  it("повторний finalize і finalize неіснуючої кампанії відхиляються", async () => {
    const { campaigns, author } = await loadFixture(deployAll);
    const { id, deadline } = await createCampaign(campaigns, author);
    await time.increaseTo(deadline);
    await campaigns.finalize(id);
    await expect(campaigns.finalize(id)).to.be.revertedWithCustomError(campaigns, "WrongStatus");
    await expect(campaigns.finalize(7)).to.be.revertedWithCustomError(campaigns, "CampaignNotFound");
  });
});

describe("CrowdfundingCampaigns: виплата автору", () => {
  async function successful() {
    const f = await deployAll();
    const { id, deadline } = await createCampaign(f.campaigns, f.author, ETH(4));
    await f.campaigns.connect(f.alice).contribute(id, { value: ETH(3) });
    await f.campaigns.connect(f.bob).contribute(id, { value: ETH(2) });
    await time.increaseTo(deadline);
    await f.campaigns.finalize(id);
    return { ...f, id };
  }

  it("автор сам забирає кошти: баланс зростає, статус Paid, подія", async () => {
    const { campaigns, author, id } = await loadFixture(successful);
    const before = await ethers.provider.getBalance(author.address);
    const tx = await campaigns.connect(author).withdrawFunds(id);
    const receipt = await tx.wait();
    await expect(tx).to.emit(campaigns, "FundsWithdrawn").withArgs(id, author.address, ETH(5));
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    expect(await ethers.provider.getBalance(author.address)).to.equal(before + ETH(5) - gasCost);
    expect((await campaigns.getCampaign(id)).status).to.equal(Status.Paid);
    expect(await ethers.provider.getBalance(await campaigns.getAddress())).to.equal(0n);
  });

  it("не автор кампанії й повторна виплата відхиляються", async () => {
    const { campaigns, author, alice, id } = await loadFixture(successful);
    await expect(campaigns.connect(alice).withdrawFunds(id))
      .to.be.revertedWithCustomError(campaigns, "NotCampaignAuthor").withArgs(id, alice.address);
    await campaigns.connect(author).withdrawFunds(id);
    await expect(campaigns.connect(author).withdrawFunds(id))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(id, Status.Paid);
  });

  it("до finalize і для проваленої кампанії виплата неможлива; неіснуюча — CampaignNotFound", async () => {
    const { campaigns, author, alice } = await loadFixture(deployAll);
    const a = await createCampaign(campaigns, author, ETH(10));
    await campaigns.connect(alice).contribute(a.id, { value: ETH(1) });
    await expect(campaigns.connect(author).withdrawFunds(a.id))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(a.id, Status.Active);
    await time.increaseTo(a.deadline);
    await campaigns.finalize(a.id);
    await expect(campaigns.connect(author).withdrawFunds(a.id))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(a.id, Status.Failed);
    await expect(campaigns.connect(author).withdrawFunds(55))
      .to.be.revertedWithCustomError(campaigns, "CampaignNotFound");
  });

  it("якщо автор — контракт без receive(), виплата відхиляється з TransferFailed", async () => {
    const { campaigns, registry, alice } = await loadFixture(deployAll);
    const rej = await (await ethers.getContractFactory("Rejecter")).deploy();
    await rej.register(await registry.getAddress());
    await registry.approve(await rej.getAddress());
    await rej.create(await campaigns.getAddress(), ETH(1), DAY);
    await campaigns.connect(alice).contribute(0, { value: ETH(1) });
    await time.increase(DAY);
    await campaigns.finalize(0);
    await expect(rej.withdraw(await campaigns.getAddress(), 0))
      .to.be.revertedWithCustomError(campaigns, "TransferFailed");
  });
});

describe("CrowdfundingCampaigns: повернення коштів", () => {
  async function failed() {
    const f = await deployAll();
    const { id, deadline } = await createCampaign(f.campaigns, f.author, ETH(10));
    await f.campaigns.connect(f.alice).contribute(id, { value: ETH(2) });
    await f.campaigns.connect(f.bob).contribute(id, { value: ETH(1) });
    await time.increaseTo(deadline);
    await f.campaigns.finalize(id);
    return { ...f, id };
  }

  it("вкладник сам забирає рівно свій внесок; подія; контракт тримає чужі гроші", async () => {
    const { campaigns, alice, id } = await loadFixture(failed);
    const before = await ethers.provider.getBalance(alice.address);
    const tx = await campaigns.connect(alice).refund(id);
    const r = await tx.wait();
    await expect(tx).to.emit(campaigns, "Refunded").withArgs(id, alice.address, ETH(2));
    expect(await ethers.provider.getBalance(alice.address)).to.equal(before + ETH(2) - r.gasUsed * r.gasPrice);
    expect(await campaigns.contributionOf(id, alice.address)).to.equal(0n);
    expect(await ethers.provider.getBalance(await campaigns.getAddress())).to.equal(ETH(1)); // внесок Bob цілий
  });

  it("повторне повернення й повернення без внеску — NothingToClaim", async () => {
    const { campaigns, alice, carol, id } = await loadFixture(failed);
    await campaigns.connect(alice).refund(id);
    await expect(campaigns.connect(alice).refund(id)).to.be.revertedWithCustomError(campaigns, "NothingToClaim");
    await expect(campaigns.connect(carol).refund(id)).to.be.revertedWithCustomError(campaigns, "NothingToClaim");
  });

  it("повернення неможливе для активної та успішної кампанії", async () => {
    const { campaigns, author, alice } = await loadFixture(deployAll);
    const a = await createCampaign(campaigns, author, ETH(1));
    await campaigns.connect(alice).contribute(a.id, { value: ETH(1) });
    await expect(campaigns.connect(alice).refund(a.id))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(a.id, Status.Active);
    await time.increaseTo(a.deadline);
    await campaigns.finalize(a.id);
    await expect(campaigns.connect(alice).refund(a.id))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(a.id, Status.Successful);
    await expect(campaigns.connect(alice).refund(42)).to.be.revertedWithCustomError(campaigns, "CampaignNotFound");
  });

  it("вкладник-контракт без receive(): повернення відхиляється з TransferFailed", async () => {
    const { campaigns, registry, author } = await loadFixture(deployAll);
    const rej = await (await ethers.getContractFactory("Rejecter")).deploy();
    const { id, deadline } = await createCampaign(campaigns, author, ETH(10));
    await rej.contribute(await campaigns.getAddress(), id, { value: ETH(1) });
    await time.increaseTo(deadline);
    await campaigns.finalize(id);
    await expect(rej.refund(await campaigns.getAddress(), id))
      .to.be.revertedWithCustomError(campaigns, "TransferFailed");
  });
});

describe("CrowdfundingCampaigns: винагорода токенами", () => {
  async function successful() {
    const f = await deployAll();
    const { id, deadline } = await createCampaign(f.campaigns, f.author, ETH(3));
    await f.campaigns.connect(f.alice).contribute(id, { value: ETH(2) });
    await f.campaigns.connect(f.bob).contribute(id, { value: ETH(1) });
    await time.increaseTo(deadline);
    await f.campaigns.finalize(id);
    return { ...f, id };
  }

  it("claimReward: 1 wei внеску = 1000 одиниць CFR; подія; токени на балансі", async () => {
    const { campaigns, token, alice, id } = await loadFixture(successful);
    await expect(campaigns.connect(alice).claimReward(id))
      .to.emit(campaigns, "RewardClaimed").withArgs(id, alice.address, ETH(2) * 1000n);
    expect(await token.balanceOf(alice.address)).to.equal(ETH(2) * 1000n);
  });

  it("claimReward: повторно, без внеску, для активної та проваленої — відмова", async () => {
    const { campaigns, author, alice, carol, id } = await loadFixture(successful);
    await campaigns.connect(alice).claimReward(id);
    await expect(campaigns.connect(alice).claimReward(id)).to.be.revertedWithCustomError(campaigns, "NothingToClaim");
    await expect(campaigns.connect(carol).claimReward(id)).to.be.revertedWithCustomError(campaigns, "NothingToClaim");
    const active = await createCampaign(campaigns, author);
    await expect(campaigns.connect(alice).claimReward(active.id))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(active.id, Status.Active);
    await time.increaseTo(active.deadline);
    await campaigns.finalize(active.id);
    await expect(campaigns.connect(alice).claimReward(active.id))
      .to.be.revertedWithCustomError(campaigns, "WrongStatus").withArgs(active.id, Status.Failed);
    await expect(campaigns.connect(alice).claimReward(77)).to.be.revertedWithCustomError(campaigns, "CampaignNotFound");
  });

  it("claimReward працює і після того, як автор забрав кошти (статус Paid)", async () => {
    const { campaigns, token, author, bob, id } = await loadFixture(successful);
    await campaigns.connect(author).withdrawFunds(id);
    await campaigns.connect(bob).claimReward(id);
    expect(await token.balanceOf(bob.address)).to.equal(ETH(1) * 1000n);
  });
});

describe("CrowdfundingCampaigns: аварійна зупинка", () => {
  it("pause блокує створення, внески та виплату автору; refund залишається доступним", async () => {
    const { campaigns, author, alice, bob } = await loadFixture(deployAll);
    const a = await createCampaign(campaigns, author, ETH(10));
    await campaigns.connect(alice).contribute(a.id, { value: ETH(1) });
    const b = await createCampaign(campaigns, author, ETH(1));
    await campaigns.connect(bob).contribute(b.id, { value: ETH(1) });
    await time.increaseTo(a.deadline);
    await campaigns.finalize(a.id);
    await campaigns.finalize(b.id);

    await expect(campaigns.pause()).to.emit(campaigns, "Paused");
    await expect(campaigns.connect(author).createCampaign("x", 1n, DAY)).to.be.revertedWithCustomError(campaigns, "EnforcedPause");
    await expect(campaigns.connect(alice).contribute(a.id, { value: 1n })).to.be.revertedWithCustomError(campaigns, "EnforcedPause");
    await expect(campaigns.connect(author).withdrawFunds(b.id)).to.be.revertedWithCustomError(campaigns, "EnforcedPause");
    await expect(campaigns.connect(alice).refund(a.id)).to.emit(campaigns, "Refunded"); // гроші користувача не заблоковано

    await expect(campaigns.unpause()).to.emit(campaigns, "Unpaused");
    await expect(campaigns.connect(author).withdrawFunds(b.id)).to.emit(campaigns, "FundsWithdrawn");
  });

  it("pause/unpause доступні лише PAUSER_ROLE", async () => {
    const { campaigns, alice } = await loadFixture(deployAll);
    await expect(campaigns.connect(alice).pause()).to.be.revertedWithCustomError(campaigns, "AccessControlUnauthorizedAccount");
    await campaigns.pause();
    await expect(campaigns.connect(alice).unpause()).to.be.revertedWithCustomError(campaigns, "AccessControlUnauthorizedAccount");
  });
});

describe("CrowdfundingCampaigns: читання сторінками", () => {
  it("getCampaigns: сторінки, остання неповна, вихід за межі", async () => {
    const { campaigns, author } = await loadFixture(deployAll);
    for (let i = 0; i < 5; i++) await createCampaign(campaigns, author, ETH(1), DAY, `К${i}`);
    const p1 = await campaigns.getCampaigns(0, 2);
    expect(p1.map((c) => c.title)).to.deep.equal(["К0", "К1"]);
    const p3 = await campaigns.getCampaigns(4, 10);
    expect(p3.map((c) => c.title)).to.deep.equal(["К4"]);
    expect(await campaigns.getCampaigns(5, 1)).to.have.length(0);
    await expect(campaigns.getCampaign(5)).to.be.revertedWithCustomError(campaigns, "CampaignNotFound");
  });

  it("getContributors: сторінки вкладників", async () => {
    const { campaigns, author, alice, bob, carol } = await loadFixture(deployAll);
    const { id } = await createCampaign(campaigns, author);
    for (const s of [alice, bob, carol]) await campaigns.connect(s).contribute(id, { value: 1n });
    expect(await campaigns.getContributors(id, 0, 2)).to.deep.equal([alice.address, bob.address]);
    expect(await campaigns.getContributors(id, 2, 5)).to.deep.equal([carol.address]);
    expect(await campaigns.getContributors(id, 3, 5)).to.deep.equal([]);
  });
});

describe("CrowdfundingCampaigns: повний сценарій двох акаунтів", () => {
  it("автор створює -> Alice і Bob вкладають -> успіх -> автор забирає -> вкладники отримують CFR", async () => {
    const { campaigns, token, author, alice, bob } = await loadFixture(deployAll);
    const { id, deadline } = await createCampaign(campaigns, author, ETH(4));
    await campaigns.connect(alice).contribute(id, { value: ETH(3) });
    await campaigns.connect(bob).contribute(id, { value: ETH(1) });
    await time.increaseTo(deadline);
    await campaigns.connect(alice).finalize(id); // фіналізувати може будь-хто
    await campaigns.connect(author).withdrawFunds(id);
    await campaigns.connect(alice).claimReward(id);
    await campaigns.connect(bob).claimReward(id);
    expect(await token.totalSupply()).to.equal(ETH(4) * 1000n);
    expect(await ethers.provider.getBalance(await campaigns.getAddress())).to.equal(0n);
  });
});
