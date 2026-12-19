// ТІЛЬКИ ДЛЯ РОЗРОБКИ: імітація MetaMask поверх локальної ноди Hardhat (розблоковані тестові акаунти).
// Вмикається адресою ?mock=1. У звичайному режимі (з MetaMask) цей файл нічого не робить.
(function () {
  const params = new URLSearchParams(location.search);
  if (!params.get("mock")) return;
  const RPC = "http://127.0.0.1:8545";
  const listeners = {};
  let accounts = [];
  let current = Number(params.get("acct") || 0);
  let nextId = 1;

  async function rpc(method, p) {
    const r = await fetch(RPC, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params: p || [] }),
    });
    const j = await r.json();
    if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
    return j.result;
  }
  const emit = (ev, arg) => (listeners[ev] || []).forEach((f) => f(arg));

  const provider = {
    isMetaMask: true, isMock: true,
    async request({ method, params: p }) {
      if (!accounts.length) accounts = await rpc("eth_accounts");
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [accounts[current]];
      if (method === "wallet_switchEthereumChain") return null;
      // ?chain=1 імітує підключення до чужої мережі (для перевірки повідомлення «невірна мережа»)
      if (params.get("chain") && (method === "eth_chainId" || method === "net_version")) {
        return method === "eth_chainId" ? "0x" + Number(params.get("chain")).toString(16) : params.get("chain");
      }
      if (method === "eth_sendTransaction") { p[0].from = accounts[current]; }
      return rpc(method, p);
    },
    on(ev, f) { (listeners[ev] = listeners[ev] || []).push(f); },
    removeListener(ev, f) { listeners[ev] = (listeners[ev] || []).filter((x) => x !== f); },
  };
  window.ethereum = provider;

  // Панель розробника: перемикання акаунтів і перемотування часу
  window.addEventListener("DOMContentLoaded", async () => {
    accounts = await rpc("eth_accounts");
    const bar = document.getElementById("devbar");
    bar.style.display = "block";
    bar.innerHTML = '<b>РЕЖИМ РОЗРОБКИ (імітація MetaMask).</b> Акаунт: <select id="devAcct"></select> ' +
      '&nbsp; Перемотати час: <button id="t1h" class="sec">+1 год</button> <button id="t1d" class="sec">+1 доба</button> <button id="t8d" class="sec">+8 діб</button>';
    const sel = document.getElementById("devAcct");
    const names = ["0: адмін", "1: автор", "2: Аліса", "3: Богдан", "4: Карина"];
    accounts.slice(0, 5).forEach((a, i) => { const o = document.createElement("option"); o.value = i; o.textContent = `${names[i]} (${a.slice(0, 8)}…)`; sel.appendChild(o); });
    sel.value = current;
    sel.onchange = () => { current = Number(sel.value); emit("accountsChanged", [accounts[current]]); };
    const skip = async (s) => { await rpc("evm_increaseTime", [s]); await rpc("evm_mine"); window.dispatchEvent(new Event("timeskip")); };
    document.getElementById("t1h").onclick = () => skip(3600);
    document.getElementById("t1d").onclick = () => skip(86400);
    document.getElementById("t8d").onclick = () => skip(8 * 86400);
  });
})();
