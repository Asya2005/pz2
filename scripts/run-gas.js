// Кросплатформний запуск тестів зі звітом про газ: npm run gas
const { spawnSync } = require("child_process");
const r = spawnSync("npx", ["hardhat", "test"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, REPORT_GAS: "true", GAS_REPORT_FILE: "docs/gas-report.txt" },
});
process.exit(r.status ?? 1);
