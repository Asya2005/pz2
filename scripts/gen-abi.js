// Генерує frontend/abi.js з артефактів компіляції (npm run abi)
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const names = { CrowdfundingCampaigns: "campaigns", AuthorRegistry: "registry", RewardToken: "token" };
const out = {};
for (const [n, k] of Object.entries(names)) {
  out[k] = require(path.join(root, "artifacts", "contracts", `${n}.sol`, `${n}.json`)).abi;
}
fs.writeFileSync(path.join(root, "frontend", "abi.js"), "window.ABI = " + JSON.stringify(out) + ";\n");
console.log("frontend/abi.js записано");
