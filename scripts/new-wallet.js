// Створює НОВИЙ тестовий гаманець і дописує його ключ у .env (ключ на екран не виводиться).
//   node scripts/new-wallet.js
// Друкує лише адресу - її вставляють у кран Sepolia. Для справжніх грошей цей гаманець не використовуйте.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const envPath = path.resolve(__dirname, "..", ".env");
let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : fs.readFileSync(path.resolve(__dirname, "..", ".env.example"), "utf8");
const m = env.match(/^DEPLOYER_PRIVATE_KEY=(.*)$/m);
if (m && m[1].trim()) {
  const addr = new ethers.Wallet(m[1].trim()).address;
  console.log("У .env вже є ключ. Адреса гаманця:", addr);
  process.exit(0);
}
const w = ethers.Wallet.createRandom();
env = /^DEPLOYER_PRIVATE_KEY=/m.test(env)
  ? env.replace(/^DEPLOYER_PRIVATE_KEY=.*$/m, `DEPLOYER_PRIVATE_KEY=${w.privateKey}`)
  : env + `\nDEPLOYER_PRIVATE_KEY=${w.privateKey}\n`;
fs.writeFileSync(envPath, env);
console.log("Створено тестовий гаманець. Ключ записано в .env (на екран не виводиться).");
console.log("Адреса для крана Sepolia:", w.address);
