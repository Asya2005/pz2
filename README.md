# Краудфандинг із поверненням коштів (ПЗ 2: смарт-контракти та dApp)

Три контракти, що працюють разом (Solidity 0.8.24, Hardhat, OpenZeppelin 5):

| Контракт | Призначення |
|---|---|
| `RewardToken` | ERC-20 «CFR»; карбувати може лише адреса з `MINTER_ROLE` (контракт кампаній) |
| `AuthorRegistry` | реєстр авторів з ролями `DEFAULT_ADMIN`, `MODERATOR`, `AUTHOR` |
| `CrowdfundingCampaigns` | кампанії: ціль, дедлайн, внески, повернення коштів, виплата автору, винагорода; пауза |

Контракти взаємодіють через інтерфейси `IAuthorRegistry` і `IRewardToken`.
Виплати робляться за схемою *pull* (отримувач сам викликає `withdrawFunds` / `refund` / `claimReward`).

## Швидкий старт

```powershell
npm install
npx hardhat compile
npx hardhat test              # 39 тестів
npx hardhat coverage          # покриття рядків і гілок
npm run gas                   # звіт про газ -> docs/gas-report.txt
npm run slither               # потрібні: pip install slither-analyzer solc-select; solc-select install 0.8.24
```

## Локальне розгортання і інтерфейс

```powershell
npm run node                                    # термінал 1: локальна мережа Hardhat (chainId 31337)
$env:DEMO_SEED="true"; npm run deploy:local     # термінал 2: розгортання + схвалення демо-автора
npm run ui                                      # термінал 2: http://localhost:8080
```

Відкрийте `http://localhost:8080` з MetaMask, підключеним до `http://127.0.0.1:8545` (chainId 31337).
Для перевірки **без MetaMask** є режим розробки `http://localhost:8080/?mock=1`: він імітує гаманець
над локальною мережею (перемикач акаунтів і перемотування часу). У звичайному режимі цей файл нічого не робить.

## Sepolia

1. Скопіюйте `.env.example` у `.env` і заповніть `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`
   (**окремий тестовий гаманець**), `ETHERSCAN_API_KEY`. Файл `.env` у `.gitignore`, у репозиторій він не потрапляє.
2. Test-ETH: будь-який Sepolia-кран (наприклад, <https://sepoliafaucet.com>, <https://www.alchemy.com/faucets/ethereum-sepolia>).
3. `npm run deploy:sepolia` — розгортає, видає `MINTER_ROLE`, пише адреси в `deployments/sepolia.json` і `frontend/deployment.js`,
   друкує готові команди верифікації.
4. Виконайте надруковані `npx hardhat verify --network sepolia ...`.

## Структура

```
contracts/                    робочі контракти + interfaces/
contracts/vulnerable/         навмисно вразлива копія + контракт-атакувальник (лише для тесту атаки)
contracts/test/Rejecter.sol   допоміжний контракт для тестів відмови
test/                         39 тестів (helpers.js, campaigns, registry_token, attack)
bench/gas.js                  вимір газу сценаріїв (до/після оптимізацій)
scripts/deploy.js             розгортання (параметри зі змінних середовища)
frontend/                     dApp (ethers v6, без збірки)
docs/                         звіти: покриття, газ, Slither, скриншоти
tools/                        генерація скриншотів і діаграм для звіту
.github/workflows/ci.yml      CI: тести, покриття, Slither
```

## Безпека

* Порядок у функціях виплат: перевірки → зміна стану → зовнішній виклик; додатково `nonReentrant`.
* `refund` працює і під час паузи: користувачі завжди можуть забрати свої гроші.
* Приватні ключі лише в `.env` (ігнорується git). У репозиторії їх немає.
* `contracts/vulnerable/*` не можна розгортати в реальних мережах.
