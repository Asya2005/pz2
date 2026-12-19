const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { deployAll } = require("./helpers");

describe("AuthorRegistry", () => {
  it("register: зберігає профіль зі статусом Pending і видає подію", async () => {
    const { registry, alice } = await loadFixture(deployAll);
    await expect(registry.connect(alice).register("Alice Labs"))
      .to.emit(registry, "AuthorRegistered").withArgs(alice.address, "Alice Labs");
    const a = await registry.getAuthor(alice.address);
    expect(a.name).to.equal("Alice Labs");
    expect(a.status).to.equal(1n); // Pending
    expect(await registry.isActiveAuthor(alice.address)).to.equal(false);
  });

  it("register: порожнє ім'я, задовге ім'я та повторна заявка відхиляються", async () => {
    const { registry, alice, author } = await loadFixture(deployAll);
    await expect(registry.connect(alice).register("")).to.be.revertedWithCustomError(registry, "EmptyName");
    await expect(registry.connect(alice).register("x".repeat(65)))
      .to.be.revertedWithCustomError(registry, "NameTooLong").withArgs(65);
    await registry.connect(alice).register("x".repeat(64)); // межа 64 байти дозволена
    await expect(registry.connect(alice).register("again"))
      .to.be.revertedWithCustomError(registry, "AlreadyRegistered").withArgs(alice.address);
    await expect(registry.connect(author).register("dup"))
      .to.be.revertedWithCustomError(registry, "AlreadyRegistered");
  });

  it("approve: модератор видає роль AUTHOR_ROLE; не-модератор отримує відмову", async () => {
    const { registry, alice, bob } = await loadFixture(deployAll);
    await registry.connect(alice).register("Alice");
    await expect(registry.connect(bob).approve(alice.address))
      .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    await expect(registry.approve(alice.address)).to.emit(registry, "AuthorApproved");
    expect(await registry.isActiveAuthor(alice.address)).to.equal(true);
    expect(await registry.hasRole(await registry.AUTHOR_ROLE(), alice.address)).to.equal(true);
  });

  it("approve: для незареєстрованої адреси та вже схваленої відхиляється", async () => {
    const { registry, bob, author } = await loadFixture(deployAll);
    await expect(registry.approve(bob.address)).to.be.revertedWithCustomError(registry, "WrongAuthorStatus");
    await expect(registry.approve(author.address)).to.be.revertedWithCustomError(registry, "WrongAuthorStatus");
  });

  it("suspend: забирає роль; повторне схвалення повертає її", async () => {
    const { registry, author, bob } = await loadFixture(deployAll);
    await expect(registry.connect(bob).suspend(author.address))
      .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    await expect(registry.suspend(author.address)).to.emit(registry, "AuthorSuspended");
    expect(await registry.isActiveAuthor(author.address)).to.equal(false);
    await expect(registry.suspend(author.address)).to.be.revertedWithCustomError(registry, "WrongAuthorStatus");
    await registry.approve(author.address);
    expect(await registry.isActiveAuthor(author.address)).to.equal(true);
  });

  it("getAuthors: читання сторінками й вихід за межі", async () => {
    const { registry, alice, bob, carol, author } = await loadFixture(deployAll);
    for (const s of [alice, bob, carol]) await registry.connect(s).register("n");
    expect(await registry.authorCount()).to.equal(4n);
    expect(await registry.getAuthors(0, 2)).to.deep.equal([author.address, alice.address]);
    expect(await registry.getAuthors(2, 10)).to.deep.equal([bob.address, carol.address]);
    expect(await registry.getAuthors(4, 5)).to.deep.equal([]);
    expect(await registry.getAuthors(100, 5)).to.deep.equal([]);
  });
});

describe("RewardToken", () => {
  it("ERC-20: назва, символ, карбувати може лише MINTER_ROLE", async () => {
    const { token, alice, bob, admin } = await loadFixture(deployAll);
    expect(await token.name()).to.equal("Crowdfund Reward");
    expect(await token.symbol()).to.equal("CFR");
    await expect(token.connect(alice).mint(bob.address, 1n))
      .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
    await expect(token.connect(admin).mint(bob.address, 1n))
      .to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount"); // навіть адмін без MINTER_ROLE
    await token.grantRole(await token.MINTER_ROLE(), alice.address);
    await token.connect(alice).mint(bob.address, 5n);
    expect(await token.balanceOf(bob.address)).to.equal(5n);
    expect(await token.totalSupply()).to.equal(5n);
  });
});
