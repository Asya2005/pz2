// Знімає скриншоти повного сценарію dApp: безголовий Edge керується через DevTools Protocol.
// Потрібні: запущена локальна нода (npm run node), розгорнуті контракти (npm run deploy:local з DEMO_SEED=true),
// і запущений UI (npm run ui). Результат: docs/screens/*.png
//   node tools/shoot-ui.js
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const OUT = path.join(__dirname, "..", "docs", "screens");
const BASE = "http://localhost:8080/";
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, seq = 0;
const pending = new Map();
function cdp(method, params = {}) {
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
const ev = async (expr) => {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "eval error");
  return r.result.value;
};

async function shot(name) {
  const h = await ev("Math.max(document.documentElement.scrollHeight, 700)");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1180, height: Math.min(h, 1700), deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(r.data, "base64"));
  console.log("screen", name);
}
async function open(url) {
  await cdp("Page.navigate", { url });
  await sleep(2200);
}
async function setAcct(i) {
  await ev(`(()=>{const s=document.getElementById('devAcct');s.value='${i}';s.dispatchEvent(new Event('change'));})()`);
  await sleep(1500);
}
const fill = (id, v) => ev(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input'));})()`);
const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const clickText = (txt) => ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes(${JSON.stringify(txt)})&&!x.disabled);if(!b)throw new Error('no button '+${JSON.stringify(txt)});b.click();})()`);
async function waitTx() {
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const c = await ev("document.getElementById('txStatus').className");
    if (c !== "tx-pending") break;
  }
  await sleep(900);
  return ev("document.getElementById('txStatus').textContent");
}

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "edge-shoot-"));
  const proc = spawn(EDGE, ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });
  try {
    let targets;
    for (let i = 0; i < 30; i++) {
      try { targets = await (await fetch("http://127.0.0.1:9333/json")).json(); if (targets.length) break; } catch (_) {}
      await sleep(500);
    }
    const page = targets.find((t) => t.type === "page");
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); }
    };
    await cdp("Page.enable");

    // 0. невірна мережа
    await open(BASE + "?mock=1&acct=2&chain=1");
    await shot("ui-01-wrong-network");

    // 1. звичайний користувач (Богдан): не автор, нова кампанія недоступна
    await open(BASE + "?mock=1&acct=3");
    await shot("ui-02-connected-not-author");

    // 2. Богдан подає заявку автора, адмін схвалює
    await fill("rName", "Bohdan Games");
    await clickText("Подати заявку автора");
    console.log(await waitTx());
    await setAcct(0);
    // адреса Богдана - четвертий акаунт Hardhat
    await fill("modAddr", "0x90F79bf6EB2c4f870365E785982E1f101E93b906");
    await clickText("Схвалити");
    console.log(await waitTx());
    await shot("ui-03-admin-approved-author");

    // 3. автор (акаунт 1) створює кампанію
    await setAcct(1);
    await fill("cTitle", "Настільна гра «Кордони»");
    await fill("cGoal", "3");
    await fill("cDur", "24");
    await clickText("Створити кампанію");
    console.log(await waitTx());
    await shot("ui-04-campaign-created");

    // 4. помилка: внесок нульової суми (Аліса)
    await setAcct(2);
    await fill("amt0", "0");
    await clickText("Зробити внесок");
    console.log(await waitTx());
    await shot("ui-05-error-zero-contribution");

    // 5. внески Аліси і Богдана
    await fill("amt0", "2");
    await clickText("Зробити внесок");
    console.log(await waitTx());
    await setAcct(3);
    await fill("amt0", "1.5");
    await clickText("Зробити внесок");
    console.log(await waitTx());
    await shot("ui-06-contributions");

    // 6. перемотка часу на добу -> дедлайн минув -> finalize
    await setAcct(2);
    await click("#t1d"); await sleep(1800);
    await shot("ui-07-deadline-passed");
    await clickText("Закрити збір");
    console.log(await waitTx());
    await shot("ui-08-finalized-successful");

    // 8. автор забирає кошти
    await setAcct(1);
    await clickText("Забрати кошти");
    console.log(await waitTx());
    await shot("ui-09-author-withdrawn");

    // 9. Аліса отримує винагороду CFR
    await setAcct(2);
    await clickText("Отримати винагороду");
    console.log(await waitTx());
    await shot("ui-10-reward-claimed");

    // 10. провалена кампанія з поверненням коштів
    await setAcct(1);
    await fill("cTitle", "Документальний фільм");
    await fill("cGoal", "10");
    await fill("cDur", "2");
    await clickText("Створити кампанію");
    console.log(await waitTx());
    await setAcct(2);
    // кампанія #1 - друга за порядком; на сторінці вона має id 1
    await fill("amt1", "1");
    await ev("(()=>{const b=document.querySelector('button[data-act=contribute][data-id=\"1\"]');b.click();})()");
    console.log(await waitTx());
    await click("#t1d"); await sleep(1800);
    await ev("document.querySelector('button[data-act=finalize][data-id=\"1\"]').click()");
    console.log(await waitTx());
    await shot("ui-11-failed-refund-available");
    await ev("document.querySelector('button[data-act=refund][data-id=\"1\"]').click()");
    console.log(await waitTx());
    await shot("ui-12-refunded");

    // 11. аварійна пауза (адмін) і відмова у внеску
    await setAcct(0);
    await clickText("Аварійна пауза");
    console.log(await waitTx());
    await setAcct(1);
    await fill("cTitle", "Під час паузи");
    await clickText("Створити кампанію");
    console.log(await waitTx());
    await shot("ui-13-paused-error");
    await setAcct(0);
    await clickText("Відновити роботу");
    console.log(await waitTx());
  } catch (e) {
    console.error("ПОМИЛКА:", e);
    process.exitCode = 1;
  } finally {
    try { ws.close(); } catch (_) {}
    proc.kill();
  }
})();
