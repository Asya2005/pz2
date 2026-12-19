// dApp «Краудфандинг із поверненням коштів». Бібліотека: ethers v6 (локальна копія у vendor/).
const { ethers } = window;
const $ = (id) => document.getElementById(id);
const PAGE = 5;
const STATUS = ["Active", "Successful", "Failed", "Paid"];
const STATUS_UA = { Active: "Збір триває", Successful: "Успішна", Failed: "Провалена", Paid: "Кошти виплачено" };
const NETWORKS = { 31337: "Hardhat (локальна)", 11155111: "Sepolia (тестова)" };

let provider, signer, account, chainId, dep, campaigns, registry, token;
let page = 0, refreshTimer = null;

// ------------------------------------------------------------ допоміжне
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const eth = (wei) => Number(ethers.formatEther(wei)).toLocaleString("uk-UA", { maximumFractionDigits: 4 });
function fmtDate(sec) { return new Date(Number(sec) * 1000).toLocaleString("uk-UA"); }
function setTx(cls, text) { $("txStatus").className = cls; $("txStatus").innerHTML = text; }
function logEvent(text) {
  const box = $("log");
  if (box.querySelector(".muted")) box.innerHTML = "";
  const d = document.createElement("div");
  d.textContent = new Date().toLocaleTimeString("uk-UA") + "  " + text;
  box.prepend(d);
}

/** Перетворює помилку контракту / MetaMask на зрозуміле повідомлення українською. */
function friendly(e) {
  if (e && (e.code === 4001 || e.code === "ACTION_REJECTED" || /user rejected|denied transaction/i.test(e.message || ""))) {
    return "Ви скасували підтвердження в гаманці.";
  }
  const data = e?.data?.data || e?.data || e?.error?.data?.data || e?.error?.data || e?.info?.error?.data?.data || e?.info?.error?.data;
  const raw = typeof data === "string" ? data : data?.data;
  const iface = new ethers.Interface([...window.ABI.campaigns, ...window.ABI.registry, ...window.ABI.token].filter((f, i, a) => f.type !== "error" || a.findIndex((x) => x.type === "error" && x.name === f.name) === i));
  if (raw && typeof raw === "string" && raw.startsWith("0x")) {
    try {
      const err = iface.parseError(raw);
      const a = err.args;
      const M = {
        NotAuthor: "У вас немає права створювати кампанії: спершу подайте заявку автора та дочекайтесь схвалення.",
        InvalidGoal: "Ціль збору має бути більшою за нуль.",
        InvalidDuration: "Тривалість має бути від 1 години до 90 днів.",
        TitleEmptyOrTooLong: "Назва має містити від 1 до 100 символів.",
        CampaignNotFound: "Такої кампанії не існує.",
        WrongStatus: "Ця дія недоступна в поточному стані кампанії.",
        CampaignEnded: "Строк збору вже минув - внески більше не приймаються.",
        CampaignNotEnded: "Строк збору ще не минув - закрити кампанію поки що не можна.",
        ZeroContribution: "Сума внеску має бути більшою за нуль.",
        NotCampaignAuthor: "Забрати кошти може лише автор цієї кампанії.",
        NothingToClaim: "Для вас тут нічого отримувати: внесок відсутній або вже забраний.",
        TransferFailed: "Не вдалося надіслати ETH на вашу адресу.",
        EnforcedPause: "Контракт на аварійній паузі - ця дія тимчасово заблокована (повернення коштів працює).",
        ExpectedPause: "Контракт не на паузі.",
        AccessControlUnauthorizedAccount: "У вас немає потрібної ролі для цієї дії.",
        AlreadyRegistered: "Заявку з цієї адреси вже подано.",
        EmptyName: "Вкажіть ім'я автора.",
        NameTooLong: "Ім'я задовге (максимум 64 символи).",
        WrongAuthorStatus: "Для цієї адреси така дія зараз неможлива (перевірте статус заявки).",
        ReentrancyGuardReentrantCall: "Повторний виклик заблоковано захистом від reentrancy.",
      };
      return (M[err.name] || `Контракт відхилив операцію: ${err.name}`) + ` [${err.name}]`;
    } catch (_) { /* не наша помилка */ }
  }
  if (/insufficient funds/i.test(e?.message || "")) return "Недостатньо ETH на балансі для суми та комісії.";
  return "Помилка: " + (e?.shortMessage || e?.reason || e?.message || String(e));
}

/** Відправляє транзакцію й показує статус: очікує підтвердження -> у мережі -> підтверджено / помилка. */
async function send(label, fn) {
  try {
    setTx("tx-pending", `⏳ ${label}: підтвердьте у гаманці…`);
    const tx = await fn();
    setTx("tx-pending", `⏳ ${label}: транзакцію надіслано (<span class="mono">${short(tx.hash)}</span>), очікуємо підтвердження…`);
    const rc = await tx.wait();
    setTx("tx-ok", `✔ ${label}: підтверджено в блоці ${rc.blockNumber} (газ: ${rc.gasUsed.toString()}) <span class="mono">${short(tx.hash)}</span>`);
    await refreshAll();
  } catch (e) {
    setTx("tx-err", `✖ ${label}: ${friendly(e)}`);
  }
}

// ------------------------------------------------------------ підключення
async function connect() {
  if (!window.ethereum) {
    $("notice").style.display = "block";
    $("notice").innerHTML = "MetaMask не знайдено. Встановіть розширення MetaMask та оновіть сторінку.";
    return;
  }
  try {
    provider = new ethers.BrowserProvider(window.ethereum);
    provider.pollingInterval = 1500;
    await provider.send("eth_requestAccounts", []);
    signer = await provider.getSigner();
    account = await signer.getAddress();
    chainId = Number((await provider.getNetwork()).chainId);
    $("acct").textContent = short(account);
    $("btnConnect").textContent = "Підключено";
    await setupContracts();
  } catch (e) {
    setTx("tx-err", "✖ Підключення: " + friendly(e));
  }
}

async function setupContracts() {
  const supported = NETWORKS[chainId];
  const badge = $("netBadge");
  dep = (window.DEPLOYMENTS || {})[chainId];
  if (!supported || !dep) {
    badge.className = "badge b-net-bad"; badge.textContent = "Невірна мережа (chainId " + chainId + ")";
    $("notice").style.display = "block";
    $("notice").innerHTML = `Ви підключені до мережі з chainId ${chainId}. Застосунок працює у мережах: Sepolia (11155111) та локальній Hardhat (31337).
      <button id="btnSwitch">Перемкнути на Sepolia</button>`;
    $("btnSwitch").onclick = switchToSepolia;
    campaigns = null;
    return;
  }
  badge.className = "badge b-net-ok"; badge.textContent = supported;
  $("notice").style.display = "none";
  // при зміні акаунта/мережі знімаємо старі підписки, інакше події дублюватимуться
  if (campaigns) campaigns.removeAllListeners();
  if (registry) registry.removeAllListeners();
  campaigns = new ethers.Contract(dep.CrowdfundingCampaigns, window.ABI.campaigns, signer);
  registry = new ethers.Contract(dep.AuthorRegistry, window.ABI.registry, signer);
  token = new ethers.Contract(dep.RewardToken, window.ABI.token, signer);
  subscribe();
  await refreshAll();
}

async function switchToSepolia() {
  try { await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] }); }
  catch (e) { setTx("tx-err", "✖ Перемикання мережі: " + friendly(e)); }
}

// ------------------------------------------------------------ події
const seenLogs = new Set(); // одну й ту саму подію показуємо один раз (txHash:index)
function listen(contract, name, fmt) {
  contract.on(name, (...a) => {
    const log = a[a.length - 1].log;
    const key = log.transactionHash + ":" + log.index;
    if (seenLogs.has(key)) return;
    seenLogs.add(key);
    logEvent(fmt(a.slice(0, -1)));
    scheduleRefresh();
  });
}
function subscribe() {
  const on = (name, fmt) => listen(campaigns, name, fmt);
  on("CampaignCreated", ([id, author, goal, , title]) => `CampaignCreated #${id} «${title}» ціль ${eth(goal)} ETH, автор ${short(author)}`);
  on("Contributed", ([id, who, amt, total]) => `Contributed #${id}: ${short(who)} вніс ${eth(amt)} ETH (разом ${eth(total)})`);
  on("Finalized", ([id, st, raised]) => `Finalized #${id}: ${STATUS[Number(st)]}, зібрано ${eth(raised)} ETH`);
  on("FundsWithdrawn", ([id, who, amt]) => `FundsWithdrawn #${id}: автор ${short(who)} забрав ${eth(amt)} ETH`);
  on("Refunded", ([id, who, amt]) => `Refunded #${id}: ${short(who)} повернув ${eth(amt)} ETH`);
  on("RewardClaimed", ([id, who, tokens]) => `RewardClaimed #${id}: ${short(who)} отримав ${eth(tokens)} CFR`);
  on("Paused", () => "Paused: контракт призупинено");
  on("Unpaused", () => "Unpaused: роботу відновлено");
  listen(registry, "AuthorRegistered", ([a, n]) => `AuthorRegistered: ${short(a)} «${n}»`);
  listen(registry, "AuthorApproved", ([a]) => `AuthorApproved: ${short(a)}`);
  listen(registry, "AuthorSuspended", ([a]) => `AuthorSuspended: ${short(a)}`);
}
function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(refreshAll, 300); }

// ------------------------------------------------------------ стан
async function refreshAll() {
  if (!campaigns) return;
  try { await Promise.all([refreshMe(), refreshList(), refreshAdmin()]); }
  catch (e) { setTx("tx-err", "✖ Читання стану: " + friendly(e)); }
}

async function refreshMe() {
  const [bal, author, cfr] = await Promise.all([provider.getBalance(account), registry.getAuthor(account), token.balanceOf(account)]);
  const st = ["не подавав заявку", "заявка очікує схвалення", "схвалений автор", "автора призупинено"][Number(author.status)];
  $("me").innerHTML = `Адреса: <span class="mono">${account}</span><br>Баланс: <b>${eth(bal)} ETH</b> &nbsp; Токени винагород: <b>${eth(cfr)} CFR</b><br>Статус автора: <b>${st}</b>`;
  const isActive = Number(author.status) === 2;
  $("btnCreate").disabled = !isActive;
  $("authorBox").innerHTML = Number(author.status) === 0
    ? `<div class="field"><label>Ім'я або назва автора</label><input id="rName" maxlength="64" placeholder="Studio One"></div><button id="btnReg" class="sec">Подати заявку автора</button>`
    : "";
  if ($("btnReg")) $("btnReg").onclick = () => send("Заявка автора", () => registry.register($("rName").value));
}

async function refreshList() {
  const total = Number(await campaigns.campaignCount());
  $("count").textContent = `(усього: ${total})`;
  const maxPage = Math.max(0, Math.ceil(total / PAGE) - 1);
  if (page > maxPage) page = maxPage;
  $("pageLbl").textContent = `сторінка ${page + 1} з ${maxPage + 1}`;
  $("prev").disabled = page === 0; $("next").disabled = page >= maxPage;
  const [items, blk] = await Promise.all([campaigns.getCampaigns(page * PAGE, PAGE), provider.getBlock("latest")]);
  const now = Number(blk.timestamp);
  if (!items.length) { $("list").innerHTML = '<div class="muted">Кампаній ще немає.</div>'; return; }
  const cards = [];
  for (let i = 0; i < items.length; i++) {
    const id = page * PAGE + i, c = items[i];
    const st = STATUS[Number(c.status)];
    const mine = await campaigns.contributionOf(id, account);
    const pct = Math.min(100, Number((c.raised * 100n) / c.goal));
    const ended = now >= Number(c.deadline);
    const isAuthor = c.author.toLowerCase() === account.toLowerCase();
    const btns = [];
    if (st === "Active" && !ended) btns.push(`<input id="amt${id}" type="number" step="0.01" min="0" value="0.1" style="width:90px"> ETH <button data-act="contribute" data-id="${id}">Зробити внесок</button>`);
    if (st === "Active" && ended) btns.push(`<button data-act="finalize" data-id="${id}">Закрити збір (finalize)</button>`);
    if (st === "Successful" && isAuthor) btns.push(`<button data-act="withdraw" data-id="${id}">Забрати кошти</button>`);
    if (st === "Failed" && mine > 0n) btns.push(`<button class="warn" data-act="refund" data-id="${id}">Повернути мій внесок (${eth(mine)} ETH)</button>`);
    if ((st === "Successful" || st === "Paid") && mine > 0n) btns.push(`<button data-act="claim" data-id="${id}">Отримати винагороду (${eth(mine * 1000n)} CFR)</button>`);
    cards.push(`<div class="camp">
      <h3>#${id} · ${escapeHtml(c.title)} <span class="badge b-${st}">${STATUS_UA[st]}</span></h3>
      <div class="small muted">Автор ${short(c.author)} · дедлайн ${fmtDate(c.deadline)} ${st === "Active" ? (ended ? "(час вийшов)" : "") : ""} · вкладників: ${c.contributorCount}</div>
      <div class="bar"><div style="width:${pct}%"></div></div>
      <div>Зібрано <b>${eth(c.raised)}</b> з ${eth(c.goal)} ETH (${pct}%) ${mine > 0n ? `· ваш внесок: <b>${eth(mine)} ETH</b>` : ""}</div>
      <div class="row" style="margin-top:8px">${btns.join(" ")}</div></div>`);
  }
  $("list").innerHTML = cards.join("");
  $("list").querySelectorAll("button[data-act]").forEach((b) => (b.onclick = () => act(b.dataset.act, Number(b.dataset.id))));
}

function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function act(kind, id) {
  if (kind === "contribute") {
    const v = $("amt" + id).value;
    return send(`Внесок у кампанію #${id}`, () => campaigns.contribute(id, { value: ethers.parseEther(v || "0") }));
  }
  if (kind === "finalize") return send(`Закриття кампанії #${id}`, () => campaigns.finalize(id));
  if (kind === "withdraw") return send(`Виплата авторові (#${id})`, () => campaigns.withdrawFunds(id));
  if (kind === "refund") return send(`Повернення внеску (#${id})`, () => campaigns.refund(id));
  if (kind === "claim") return send(`Отримання винагороди (#${id})`, () => campaigns.claimReward(id));
}

async function refreshAdmin() {
  const [isPauser, isMod, paused] = await Promise.all([
    campaigns.hasRole(await campaigns.PAUSER_ROLE(), account), registry.hasRole(await registry.MODERATOR_ROLE(), account), campaigns.paused(),
  ]);
  $("adminBox").style.display = isPauser || isMod ? "block" : "none";
  $("pauseState").innerHTML = paused ? '<span class="badge b-Failed">ПАУЗА</span>' : '<span class="badge b-Successful">працює</span>';
  $("btnPause").textContent = paused ? "Відновити роботу" : "Аварійна пауза";
  $("btnPause").disabled = !isPauser;
  $("btnApprove").disabled = $("btnSuspend").disabled = !isMod;
  $("btnPause").onclick = () => send(paused ? "Відновлення роботи" : "Аварійна пауза", () => (paused ? campaigns.unpause() : campaigns.pause()));
  $("btnApprove").onclick = () => send("Схвалення автора", () => registry.approve($("modAddr").value.trim()));
  $("btnSuspend").onclick = () => send("Призупинення автора", () => registry.suspend($("modAddr").value.trim()));
}

// ------------------------------------------------------------ ініціалізація
$("btnConnect").onclick = connect;
$("btnRefresh").onclick = refreshAll;
$("prev").onclick = () => { page = Math.max(0, page - 1); refreshAll(); };
$("next").onclick = () => { page++; refreshAll(); };
$("btnCreate").onclick = () => {
  let goal;
  try { goal = ethers.parseEther($("cGoal").value || "0"); } catch { return setTx("tx-err", "✖ Ціль має бути числом."); }
  const secs = Math.round(Number($("cDur").value) * 3600);
  send("Створення кампанії", () => campaigns.createCampaign($("cTitle").value, goal, secs));
};
if (window.ethereum) {
  window.ethereum.on?.("accountsChanged", () => connect());
  window.ethereum.on?.("chainChanged", () => location.reload());
}
window.addEventListener("timeskip", () => refreshAll());
if (window.ethereum?.isMock) setTimeout(connect, 150);
