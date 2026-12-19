// Розгортання трьох контрактів: RewardToken, AuthorRegistry, CrowdfundingCampaigns.
//   npx hardhat run scripts/deploy.js --network localhost
//   npx hardhat run scripts/deploy.js --network sepolia
// Параметри (необов'язкові) беруться зі змінних середовища; приватні ключі в коді відсутні.
//   ADMIN_ADDRESS    адміністратор (за замовчуванням - адреса того, хто розгортає)
//   DEMO_SEED=true   на локальній мережі одразу схвалити автора (для демонстрації)
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("Немає акаунта для розгортання: задайте DEPLOYER_PRIVATE_KEY у .env");
  const admin = process.env.ADMIN_ADDRESS || deployer.address;
  console.log(`Мережа: ${network.name}, розгортає: ${deployer.address}, адмін: ${admin}`);

  const token = await (await ethers.getContractFactory("RewardToken")).deploy(admin);
  await token.waitForDeployment();
  const registry = await (await ethers.getContractFactory("AuthorRegistry")).deploy(admin);
  await registry.waitForDeployment();
  const tokenAddr = await token.getAddress();
  const registryAddr = await registry.getAddress();
  const campaigns = await (await ethers.getContractFactory("CrowdfundingCampaigns")).deploy(registryAddr, tokenAddr, admin);
  await campaigns.waitForDeployment();
  const campaignsAddr = await campaigns.getAddress();

  // Видати контракту кампаній право карбувати винагороду (потрібен admin = deployer)
  if (admin.toLowerCase() === deployer.address.toLowerCase()) {
    await (await token.grantRole(await token.MINTER_ROLE(), campaignsAddr)).wait();
    console.log("MINTER_ROLE видано контракту кампаній");
  } else {
    console.log("УВАГА: admin інший - викличте token.grantRole(MINTER_ROLE, campaigns) від його імені");
  }

  if (process.env.DEMO_SEED === "true" && network.name !== "sepolia") {
    const signers = await ethers.getSigners();
    const author = signers[1];
    await (await registry.connect(author).register("Demo Studio")).wait();
    await (await registry.approve(author.address)).wait();
    console.log(`Демо-автор схвалений: ${author.address}`);
  }

  const out = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    deployer: deployer.address,
    admin,
    RewardToken: tokenAddr,
    AuthorRegistry: registryAddr,
    CrowdfundingCampaigns: campaignsAddr,
    constructorArgs: {
      RewardToken: [admin],
      AuthorRegistry: [admin],
      CrowdfundingCampaigns: [registryAddr, tokenAddr, admin],
    },
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2));
  // адреси для фронтенду: словник за chainId (нові мережі додаються, старі зберігаються)
  const fe = path.join(__dirname, "..", "frontend", "deployment.js");
  let all = {};
  if (fs.existsSync(fe)) {
    try { all = JSON.parse(fs.readFileSync(fe, "utf8").replace(/^window\.DEPLOYMENTS = /, "").replace(/;\s*$/, "")); } catch (_) {}
  }
  all[out.chainId] = out;
  fs.writeFileSync(fe, `window.DEPLOYMENTS = ${JSON.stringify(all, null, 2)};\n`);
  console.log(JSON.stringify(out, null, 2));
  if (network.name === "sepolia") {
    console.log("\nВерифікація (виконайте після кількох підтверджень блоку):");
    console.log(`npx hardhat verify --network sepolia ${tokenAddr} ${admin}`);
    console.log(`npx hardhat verify --network sepolia ${registryAddr} ${admin}`);
    console.log(`npx hardhat verify --network sepolia ${campaignsAddr} ${registryAddr} ${tokenAddr} ${admin}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
