"""Збирає звіт .docx на основі зразка (його стилі, поля, титульний аркуш).
   python tools/build_report.py"""
import copy
import os
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")
import docx
from docx.enum.text import WD_COLOR_INDEX
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLE = r"C:\Users\nasni\OneDrive\Рабочий стол\уник 4\мультимедіа\пз1_Никифорова_А.Д._ПЗПІ-23-7.docx"
OUTDIR = r"C:\Users\nasni\OneDrive\Рабочий стол\уник 4\блокчейн"
OUT = os.path.join(OUTDIR, "пз2_Никифорова_А.Д._ПЗПІ-23-7_смарт-контракти.docx")
SCR = os.path.join(ROOT, "docs", "screens")


def readtxt(path):
    raw = open(os.path.join(ROOT, path), "rb").read()
    enc = "utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig"
    return raw.decode(enc, errors="replace")


def bench(path):
    out = {}
    for ln in readtxt(path).splitlines():
        m = re.match(r"^(.*?)\s{2,}(\d+)\s*$", ln.strip())
        if m:
            out[m.group(1).strip()] = int(m.group(2))
    return out


B0, B1 = bench("docs/gas-bench-before.txt"), bench("docs/gas-bench-after.txt")


def sep(n):
    return f"{n:,.0f}".replace(",", "\u00a0")


def pct(a, b):
    return f"{(b - a) / a * 100:.1f}".replace(".", ",") + " %"


# ------------------------------------------------------------------ документ
d = docx.Document(SAMPLE)
body = d.element.body
tpl_tblPr = copy.deepcopy(d.tables[0]._tbl.tblPr)
for el in list(body)[42:-1]:
    body.remove(el)
for rid, rel in list(d.part.rels.items()):
    if rel.reltype.endswith("/image"):
        d.part.drop_rel(rid)


def set_text(par, text):
    runs = par.runs
    runs[0].text = text
    for r in runs[1:]:
        r._r.getparent().remove(r._r)


tp = d.paragraphs
set_text(tp[13], "Практичне заняття №2")
set_text(tp[14], "з дисципліни: «Технології блокчейн»")
set_text(tp[15], "на тему: «Смарт-контракти та децентралізований застосунок»")

FIGS = ["diagram-interaction", "diagram-states", "term-tests-1", "term-tests-2", "term-attack", "term-coverage",
        "term-slither-before", "term-slither-after", "term-gas-before", "term-bench", "term-deploy-local",
        "ui-01-wrong-network", "ui-02-connected-not-author", "ui-03-admin-approved-author", "ui-04-campaign-created",
        "ui-05-error-zero-contribution", "ui-06-contributions", "ui-07-deadline-passed", "ui-08-finalized-successful",
        "ui-09-author-withdrawn", "ui-10-reward-claimed", "ui-11-failed-refund-available", "ui-12-refunded",
        "ui-13-paused-error", "SEPOLIA-DEPLOY", "SEPOLIA-ETHERSCAN", "SEPOLIA-UI"]
TABS = ["roles", "usecases", "funcs", "gas", "opt", "slither", "addr", "self"]
fn = lambda k: f"3.{FIGS.index(k) + 1}"
tn = lambda k: f"3.{TABS.index(k) + 1}"


def H1(text, page_break=False):
    p = d.add_paragraph(text, style=d.styles["Heading 1"])
    if page_break:
        p.paragraph_format.page_break_before = True
    return p


def H2(text):
    return d.add_paragraph(text, style=d.styles["Heading 2"])


def P(text):
    return d.add_paragraph(text)


def TODO(text):
    """Жовтий маркер: що студентка має підставити/зробити сама."""
    p = d.add_paragraph()
    r = p.add_run(text)
    r.font.highlight_color = WD_COLOR_INDEX.YELLOW
    return p


def sol_fn(path, name):
    lines = open(os.path.join(ROOT, path), encoding="utf-8").read().splitlines()
    start = next(i for i, l in enumerate(lines) if re.search(rf"\bfunction {name}\(", l) or re.search(rf"\bfunction {name}\b", l))
    depth, out, seen = 0, [], False
    # беремо NatSpec зверху, якщо є
    s = start
    while s > 0 and lines[s - 1].strip().startswith(("///", "/**", "*")):
        s -= 1
    for l in lines[s:start]:
        out.append(l)
    for l in lines[start:]:
        out.append(l)
        depth += l.count("{") - l.count("}")
        if "{" in l:
            seen = True
        if seen and depth == 0:
            break
    return out


def CODE_LINES(lines):
    base = min(len(l) - len(l.lstrip()) for l in lines if l.strip())
    lines = [l[base:].rstrip() for l in lines]
    wrapped = []
    for ln in lines:
        while len(ln) > 100:
            wrapped.append(ln[:100])
            ln = "        " + ln[100:]
        wrapped.append(ln)
    p = d.add_paragraph(style=d.styles["Code"])
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(8)
    rr = p.add_run("\n".join(wrapped))
    rr.font.size = Pt(8)


def CODE(path, *names):
    out = []
    for n in names:
        out += sol_fn(path, n) + [""]
    CODE_LINES(out[:-1])


def FIG(key, caption, width=16.0):
    if key.startswith("SEPOLIA"):
        TODO(f"[ВСТАВТЕ СКРИНШОТ: {caption}]").paragraph_format.keep_with_next = True
        d.add_paragraph(f"Рисунок {fn(key)} – {caption}", style=d.styles["Figure caption"])
        return
    p = d.add_paragraph(style=d.styles["Picture"])
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(os.path.join(SCR, key + ".png"), width=Cm(width))
    d.add_paragraph(f"Рисунок {fn(key)} – {caption}", style=d.styles["Figure caption"])


def TABLE(key, caption, headers, data, widths_cm, center_cols=()):
    d.add_paragraph(f"Таблиця {tn(key)} – {caption}", style=d.styles["Table caption"])
    t = d.add_table(rows=1 + len(data), cols=len(headers))
    tbl = t._tbl
    tbl.remove(tbl.tblPr)
    tbl.insert(0, copy.deepcopy(tpl_tblPr))
    tw = [int(w * 567) for w in widths_cm]
    for gc, w in zip(tbl.tblGrid.findall(qn("w:gridCol")), tw):
        gc.set(qn("w:w"), str(w))
    for ri, row in enumerate([headers] + data):
        tr = t.rows[ri]._tr
        trPr = tr.get_or_add_trPr()
        trPr.append(OxmlElement("w:cantSplit"))
        if ri == 0:
            trPr.append(OxmlElement("w:tblHeader"))
        if isinstance(row, tuple):
            merged = t.rows[ri].cells[0].merge(t.rows[ri].cells[len(headers) - 1])
            par = merged.paragraphs[0]
            par.style = d.styles["Cell"]
            par.add_run(row[1]).bold = True
            par.paragraph_format.keep_with_next = True
            continue
        for ci, val in enumerate(row):
            cell = t.rows[ri].cells[ci]
            cell.width = docx.shared.Twips(tw[ci])
            par = cell.paragraphs[0]
            par.style = d.styles["Cell"]
            run = par.add_run(str(val))
            if str(val).startswith("[ВСТАВТЕ") or str(val).startswith("ПОТРІБНО"):
                run.font.highlight_color = WD_COLOR_INDEX.YELLOW
            if ri == 0:
                par.paragraph_format.keep_with_next = True
                par.alignment = 1
            elif ci in center_cols:
                par.alignment = 1
    d.add_paragraph()


CAMP = "contracts/CrowdfundingCampaigns.sol"

# ================================================================== 1-2
H1("1 Постановка завдання", page_break=True)
P("Розробити систему з трьох смарт-контрактів, що працюють разом, за сценарієм A «Краудфандинг із поверненням "
  "коштів»: токен винагород для вкладників (ERC-20), контракт кампаній (ціль, дедлайн, внески, повернення грошей, "
  "якщо ціль не досягнуто) та реєстр авторів кампаній з ролями. Забезпечити безпечну роботу з коштами (виплати за "
  "схемою «отримувач забирає сам»), аварійну зупинку, власноруч показати атаку reentrancy на вразливу версію та її "
  "відбиття, написати не менше 25 тестів із покриттям рядків і гілок не нижче 90 %, проаналізувати газ та Slither, "
  "розгорнути контракти локально і в Sepolia та створити вебзастосунок із MetaMask.")
H1("2 Мета роботи")
P("Навчитися проєктувати та тестувати смарт-контракти, у яких помилка коштує грошей: розібратися, чому небезпечний "
  "зовнішній виклик до зміни стану, як виміряти й зменшити вартість операцій у газі та як інтерфейс користувача "
  "перетворює відмову контракту на зрозуміле повідомлення.")

# ================================================================== 3
H1("3 Опис процесу роботи")
P("Стек: Solidity 0.8.24, Hardhat 2 (ethers v6, chai-matchers, solidity-coverage, hardhat-gas-reporter), "
  "OpenZeppelin Contracts 5, Slither 0.11, вебзастосунок на чистому JavaScript із бібліотекою ethers v6 (локальна "
  "копія, без збірки). Усі контракти написано для цієї роботи; з готового коду використано лише бібліотеку "
  "OpenZeppelin (ERC20, AccessControl, Pausable, ReentrancyGuard, SafeCast).")
P("Під час виконання роботи використано ШІ-асистента Claude (Anthropic): він допоміг скласти початковий код "
  "контрактів, тестів та інтерфейсу й текст звіту. Усі програми запущено на власному комп’ютері, наведені результати "
  "та знімки екрана отримано з реальних запусків команд проєкту.")

H2("3.1 Вибір сценарію, ролі та користувацькі сценарії")
P("Обрано сценарій A (краудфандинг із поверненням коштів); про вибір повідомлено викладача.")
TABLE("roles", "Ролі системи", ["Роль", "Де задається", "Що може"], [
    ["Адміністратор (DEFAULT_ADMIN_ROLE)", "всі три контракти", "призначає модераторів і PAUSER, видає MINTER_ROLE контракту кампаній"],
    ["Модератор (MODERATOR_ROLE)", "AuthorRegistry", "схвалює заявки авторів і призупиняє їх"],
    ["Автор (AUTHOR_ROLE)", "AuthorRegistry (видається при схваленні)", "створює кампанії та забирає зібрані кошти своєї успішної кампанії"],
    ["Аварійник (PAUSER_ROLE)", "CrowdfundingCampaigns", "зупиняє й відновлює критичні функції"],
    ["Мінтер (MINTER_ROLE)", "RewardToken", "карбує токени CFR (має лише контракт кампаній)"],
    ["Вкладник", "будь-яка адреса", "вносить ETH, повертає внесок провалених кампаній, отримує CFR за успішні"],
], [4.3, 4.6, 7.6])
TABLE("usecases", "Користувацькі сценарії", ["№", "Сценарій", "Результат"], [
    ["1", "Користувач подає заявку автора (register)", "статус Pending, подія AuthorRegistered"],
    ["2", "Модератор схвалює автора (approve)", "автор отримує AUTHOR_ROLE"],
    ["3", "Автор створює кампанію з ціллю і дедлайном", "кампанія Active, подія CampaignCreated"],
    ["4", "Вкладник вносить ETH до дедлайну (contribute)", "збільшується raised, подія Contributed"],
    ["5", "Після дедлайну будь-хто закриває збір (finalize)", "Successful, якщо зібрано ≥ ціль, інакше Failed"],
    ["6", "Автор успішної кампанії забирає кошти (withdrawFunds)", "статус Paid, ETH на гаманці автора"],
    ["7", "Вкладник провалу забирає свій внесок (refund)", "ETH повертається, внесок обнулено"],
    ["8", "Вкладник успішної кампанії забирає токени (claimReward)", "mint: 1 wei внеску = 1000 одиниць CFR"],
    ["9", "Аварійник зупиняє контракт (pause) під час інциденту", "створення, внески та виплата автору блокуються"],
    ["10", "Модератор призупиняє автора (suspend)", "новий автор не може створювати кампанії"],
], [1.0, 8.5, 7.0], center_cols=(0,))

H2("3.2 Архітектура: взаємодія контрактів і діаграма станів")
P(f"Схему взаємодії показано на рисунку {fn('diagram-interaction')}. Контракт кампаній не залежить від конкретних "
  "реалізацій: він знає лише інтерфейси IAuthorRegistry (isActiveAuthor) і IRewardToken (mint). Реєстр і токен "
  "можна замінити іншими реалізаціями без зміни контракту кампаній.")
FIG("diagram-interaction", "Схема взаємодії контрактів і ролей", 15.0)
P(f"Життєвий цикл кампанії показано на діаграмі станів (рисунок {fn('diagram-states')}): Active → Successful або "
  "Failed (після дедлайну, функцією finalize) → Paid (автор забрав кошти). Перехід визначається часом і сумою, "
  "тобто логіка спрацьовує за умовою: дедлайн і поріг суми.")
FIG("diagram-states", "Діаграма станів кампанії (CrowdfundingCampaigns)", 16.0)

H2("3.3 Контракти та таблиця функцій")
P("RewardToken успадковує ERC20 і AccessControl; AuthorRegistry – AccessControl; CrowdfundingCampaigns – "
  "AccessControl, Pausable і ReentrancyGuard. Дані кампаній зберігаються як масив struct Campaign плюс "
  "mapping(id → mapping(адреса → внесок)); читання виконується частинами функціями getCampaigns(offset, limit), "
  "getContributors(id, offset, limit) і getAuthors(offset, limit). Усі зміни стану супроводжуються подіями, "
  "помилки власні (custom errors), публічні функції мають коментарі NatSpec. Функції, що змінюють стан, не "
  "містять циклів по необмежених масивах: цикли є лише у функціях читання сторінками з обмеженням limit.")
TABLE("funcs", "Таблиця функцій", ["Функція", "Хто викликає", "Що змінює", "Події / помилки"], [
    ("G", "CrowdfundingCampaigns"),
    ["createCampaign(title, goal, duration)", "автор (AUTHOR_ROLE); не на паузі", "додає кампанію зі станом Active",
     "CampaignCreated / NotAuthor, InvalidGoal, InvalidDuration, TitleEmptyOrTooLong, EnforcedPause"],
    ["contribute(id) payable", "будь-хто; не на паузі; до дедлайну", "внесок вкладника, raised, лічильник вкладників",
     "Contributed / CampaignNotFound, ZeroContribution, WrongStatus, CampaignEnded, EnforcedPause"],
    ["finalize(id)", "будь-хто, після дедлайну", "статус Active → Successful / Failed",
     "Finalized / CampaignNotFound, WrongStatus, CampaignNotEnded"],
    ["withdrawFunds(id)", "автор кампанії; не на паузі", "статус Successful → Paid, надсилає raised автору",
     "FundsWithdrawn / NotCampaignAuthor, WrongStatus, TransferFailed, EnforcedPause"],
    ["refund(id)", "вкладник Failed-кампанії (працює й на паузі)", "обнуляє внесок, надсилає його назад",
     "Refunded / WrongStatus, NothingToClaim, TransferFailed"],
    ["claimReward(id)", "вкладник Successful/Paid кампанії", "обнуляє внесок, карбує CFR",
     "RewardClaimed / WrongStatus, NothingToClaim"],
    ["pause() / unpause()", "PAUSER_ROLE", "вмикає / вимикає паузу", "Paused, Unpaused / AccessControlUnauthorizedAccount"],
    ["getCampaign, getCampaigns, getContributors, contributionOf, campaignCount, contributorCount", "будь-хто (view)", "нічого",
     "CampaignNotFound"],
    ("G", "AuthorRegistry"),
    ["register(name)", "будь-хто", "створює заявку Pending", "AuthorRegistered / EmptyName, NameTooLong, AlreadyRegistered"],
    ["approve(account)", "MODERATOR_ROLE", "Pending/Suspended → Approved, видає AUTHOR_ROLE",
     "AuthorApproved / WrongAuthorStatus, AccessControlUnauthorizedAccount"],
    ["suspend(account)", "MODERATOR_ROLE", "Approved → Suspended, забирає AUTHOR_ROLE",
     "AuthorSuspended / WrongAuthorStatus, AccessControlUnauthorizedAccount"],
    ["isActiveAuthor, getAuthor, getAuthors, authorCount", "будь-хто (view)", "нічого", "–"],
    ("G", "RewardToken"),
    ["mint(to, amount)", "MINTER_ROLE (контракт кампаній)", "збільшує баланс і totalSupply", "Transfer / AccessControlUnauthorizedAccount"],
], [4.0, 3.6, 4.2, 4.7])

H2("3.4 Безпечна робота з коштами")
P("Усі виплати побудовано за схемою pull: контракт нічого не розсилає, а отримувач сам викликає withdrawFunds, "
  "refund чи claimReward. Тому відмова одного отримувача (наприклад, контракту без функції receive) не блокує "
  "інших, а розсилка по масиву вкладників не потрібна (її вартість зростала б із кількістю вкладників, а один "
  "збій зупиняв би всіх). У всіх функціях виплат дотримано порядок «перевірки → зміна стану → зовнішній виклик»; "
  "додатково застосовано nonReentrant. Нижче – refund, де внесок обнуляється до надсилання ETH:")
CODE(CAMP, "refund", "_send")
P("Виплата зроблено через call, а не transfer: transfer передає лише 2300 газу, тож ламається на гаманцях-контрактах "
  "(мультипідпис, смарт-акаунт) і залежить від вартості опкодів, яка змінювалася в хардфорках; call передає весь "
  "газ, тому результат обов’язково перевіряється, а безпеку забезпечує порядок дій і nonReentrant. Функція refund "
  "доступна й під час паузи: пауза блокує створення, внески та виплату автору, але гроші вкладників "
  "заблокованими бути не можуть.")
CODE(CAMP, "contribute", "finalize")

H2("3.5 Атака на власний контракт: reentrancy у refund")
P("Для атаки створено навмисно вразливу копію contracts/vulnerable/VulnerableCampaigns.sol. У ній refund спершу "
  "надсилає ETH, а внесок обнуляє потім, і немає nonReentrant:")
CODE_LINES(sol_fn("contracts/vulnerable/VulnerableCampaigns.sol", "refund"))
P("Контракт-атакувальник ReentrancyAttacker робить внесок у 1 ETH, а після провалу кампанії викликає refund. Коли "
  "вразливий контракт надсилає йому ETH, спрацьовує функція receive, що знову викликає refund; внесок ще не "
  "обнулено, тому перевірка проходить повторно, і так, доки на балансі цілі є ETH:")
CODE_LINES(sol_fn("contracts/vulnerable/ReentrancyAttacker.sol", "steal") + [""] + [
    "receive() external payable {",
    "    if (address(target).balance >= deposit) {",
    "        reentries++;",
    "        target.refund(campaignId);",
    "    }",
    "}"])
P("Хід атаки в тесті: двоє чесних вкладників вносять по 5 ETH, атакувальник – 1 ETH, ціль не досягнуто. На "
  "вразливій версії атакувальник виводить усі 11 ETH (10 повторних входів), контракт спорожнено. Виправлення – "
  "порядок «стан, потім виклик» і ReentrancyGuard: той самий сценарій на справжньому контракті закінчується "
  f"відкотом із TransferFailed, 11 ETH залишаються на місці (рисунок {fn('term-attack')}).")
FIG("term-attack", "Тест атаки: успішна на вразливій версії, відбита на виправленій")

H2("3.6 Тести та покриття")
P(f"Написано 39 тестів (вимога – не менше 25): створення, внески, finalize, виплата автору, повернення коштів, "
  "винагорода, пауза, пагінація, ролі, токен, сценарій двох акаунтів та атака. Керування часом: "
  "time.setNextBlockTimestamp і time.increaseTo; перевіряються межі (нульова сума, остання секунда до дедлайну "
  "проходить, у момент дедлайну – відмова; raised = goal → Successful, goal – 1 wei → Failed; межі довжини назви "
  "та тривалості) і всі гілки відмови, зокрема TransferFailed на контракті без receive. Результати – на "
  f"рисунках {fn('term-tests-1')} і {fn('term-tests-2')}.")
FIG("term-tests-1", "Результат npm test (частина 1)")
FIG("term-tests-2", "Результат npm test (частина 2)")
P("Покриття (solidity-coverage) робочих контрактів: рядки – 100 %, оператори – 100 %, функції – 100 %, гілки – "
  f"95,1 % (рисунок {fn('term-coverage')}); вимога – не нижче 90 %. Допоміжні Rejecter і вразливі контракти з "
  "підрахунку виключено (.solcover.js). Непокриті гілки: спрацювання захисту nonReentrant у contribute, withdrawFunds і claimReward "
  "(у тестах атаку на нього перевірено лише на refund) та відмова CampaignNotFound у допоміжних view-функціях "
  "contributorCount і getContributors.")
FIG("term-coverage", "Звіт про покриття")

H2("3.7 Аналіз Slither")
P("Slither 0.11.6 знайшов 5 зауважень у робочих контрактах (рисунок "
  f"{fn('term-slither-before')}); жодне не є вразливістю, кожне пояснено в таблиці {tn('slither')}. Для "
  "обґрунтованих випадків у коді додано коментарі slither-disable з поясненням, після чого запуск дає 0 "
  f"зауважень (рисунок {fn('term-slither-after')}). Наочно: Slither не знаходить reentrancy у виправленому коді, "
  "бо внесок обнулюється до виклику.")
FIG("term-slither-before", "Slither: вихідні зауваження")
TABLE("slither", "Зауваження Slither і пояснення", ["Детектор", "Де", "Висновок і пояснення"], [
    ["arbitrary-send-eth", "CrowdfundingCampaigns._send", "Хибне спрацьовування: отримувач – msg.sender у refund або автор кампанії у withdrawFunds (перевіряється), "
     "стан змінено до виклику, є nonReentrant."],
    ["low-level-calls", "CrowdfundingCampaigns._send", "Навмисно: call замість transfer (2300 газу ламає смарт-гаманці); результат перевіряється, "
     "при збої – TransferFailed."],
    ["timestamp", "contribute, finalize", "Прийнято: дедлайни вимірюються годинами й добами, відхилення мітки часу валідатором (секунди) "
     "не змінює суті."],
    ["timestamp", "AuthorRegistry.register", "Хибне спрацьовування: порівнюється статус автора, а не час; block.timestamp лише записується."],
], [3.2, 4.4, 8.9])
FIG("term-slither-after", "Slither після пояснень (0 зауважень)")

H2("3.8 Газ і оптимізації")
P("Спочатку написано «наївну» версію v1 (структура з окремими слотами, масив вкладників, memory-параметри), "
  "виміряно газ, потім виконано оптимізації. Вимірювання робить bench/gas.js (точні значення gasUsed окремих "
  f"транзакцій) і звіт hardhat-gas-reporter (рисунок {fn('term-gas-before')}, версія v1).")
FIG("term-gas-before", "Звіт про газ по функціях (версія v1, до оптимізацій)")
rows = []
order = [
    "createCampaign (назва 8 символів)", "createCampaign (назва 100 байт)", "contribute (перший внесок вкладника)",
    "contribute (повторний внесок)", "contribute (новий вкладник, 2-й у списку)", "finalize", "withdrawFunds",
    "claimReward", "refund",
]
for k in order:
    rows.append([k, sep(B0[k]), sep(B1[k]), pct(B0[k], B1[k])])
TABLE("gas", "Газ функцій контракту кампаній до і після оптимізацій", ["Операція", "До, газ", "Після, газ", "Зміна"],
      rows, [8.0, 2.8, 2.8, 2.9], center_cols=(1, 2, 3))
c0, c1 = B0["contribute (перший внесок вкладника)"], B1["contribute (перший внесок вкладника)"]
r0, r1 = B0["createCampaign (назва 8 символів)"], B1["createCampaign (назва 8 символів)"]
P(f"Найдорожчі функції: createCampaign ({sep(r0)} газу в v1) і contribute для першого внеску ({sep(c0)}): обидві "
  "записують у сховище, а SSTORE у новий слот коштує 22 100 газу. Виконано три оптимізації; усі 39 тестів після "
  "них проходять без змін.")
TABLE("opt", "Оптимізації", ["№", "Що змінено", "Чому дешевше", "Де ефект"], [
    ["1", "Упаковка struct Campaign: address author + uint40 deadline + uint8 status + uint32 contributorCount "
          "в одному слоті, uint128 goal + uint128 raised у другому (SafeCast при записі)",
     "Менше SSTORE/SLOAD: замість п’яти слотів під числові поля – два; читання кількох полів з одного слота – "
     "один SLOAD", f"createCampaign: {sep(r0)} → {sep(r1)}; finalize, withdrawFunds"],
    ["2", "Замість масиву address[] вкладників: mapping(id → індекс → адреса) і лічильник у впакованому слоті",
     "push у масив записує і довжину (окремий слот), і елемент; лічильник уже лежить у «теплому» слоті, "
     "який читається разом зі статусом", f"contribute (перший внесок): {sep(c0)} → {sep(c1)}"],
    ["3", "calldata замість memory для назви, локальні змінні замість повторних читань storage (raised, status), "
          "емісія події з локальних значень", "Не копіюється рядок у пам’ять, менше SLOAD по 100 газу (warm)",
     "createCampaign, contribute, finalize"],
], [0.9, 6.7, 5.4, 3.5], center_cols=(0,))
P(f"Підсумок: createCampaign стала дешевшою на {sep(r0 - r1)} газу ({pct(r0, r1)}), перший внесок – на "
  f"{sep(c0 - c1)} ({pct(c0, c1)}), finalize – на {sep(B0['finalize'] - B1['finalize'])}. Найбільший внесок "
  "дають пункти 1 і 2 (кожний прибирає записи в окремі слоти сховища); пункт 3 дає сотні газу на виклик. Окремі "
  "вимірювання внеску кожної оптимізації не проводилися: у таблиці наведено загальний ефект.")
FIG("term-bench", "Газ сценаріїв до і після оптимізацій (bench/gas.js)")

H2("3.9 Розгортання")
P("Скрипт scripts/deploy.js приймає параметри зі змінних середовища (SEPOLIA_RPC_URL, DEPLOYER_PRIVATE_KEY, "
  "ETHERSCAN_API_KEY, ADMIN_ADDRESS; шаблон – .env.example), ключів у коді немає, файл .env ігнорується git. "
  "Скрипт розгортає три контракти, видає MINTER_ROLE контракту кампаній, записує адреси в "
  "deployments/<мережа>.json і frontend/deployment.js та друкує команди верифікації. Локальне розгортання "
  f"виконано в мережі Hardhat (рисунок {fn('term-deploy-local')}).")
FIG("term-deploy-local", "Локальне розгортання контрактів")
P("Розгортання в Sepolia виконується власником тестового гаманця (приватний ключ у звіті й репозиторії не "
  "зберігається). Адреси та посилання на верифікований код підставляються після розгортання:")
d.add_paragraph(f"Таблиця {tn('addr')} – Адреси контрактів у Sepolia (chainId 11155111)", style=d.styles["Table caption"])
t = d.add_table(rows=4, cols=3)
tbl = t._tbl
tbl.remove(tbl.tblPr)
tbl.insert(0, copy.deepcopy(tpl_tblPr))
for ri, row in enumerate([("Контракт", "Адреса", "Верифікований код"),
        ("RewardToken", "0x3Ad49166Fb910B43e777F8cBe0C11483E29a2fb2", "https://sepolia.etherscan.io/address/0x3Ad49166Fb910B43e777F8cBe0C11483E29a2fb2#code"),
        ("AuthorRegistry", "0x85a0baCb1e8AFCd3C62C7Fbc3da890cB17792f87", "https://sepolia.etherscan.io/address/0x85a0baCb1e8AFCd3C62C7Fbc3da890cB17792f87#code"),
        ("CrowdfundingCampaigns", "0x3693c70d8f3F765e009046EC7bA809391d010845", "https://sepolia.etherscan.io/address/0x3693c70d8f3F765e009046EC7bA809391d010845#code")]):
    for ci, txt in enumerate(row):
        par = t.rows[ri].cells[ci].paragraphs[0]
        par.style = d.styles["Cell"]
        run = par.add_run(txt)
        run.font.size = Pt(8) if ri else Pt(12)
d.add_paragraph()
P("Розгортання виконано з тестового гаманця 0x7528b168cF12BAfF68B69D7929c05eAC43b4D235; приватний ключ у звіті та репозиторії відсутній.")
FIG("SEPOLIA-DEPLOY", "Розгортання у Sepolia (вивід deploy:sepolia)")
FIG("SEPOLIA-ETHERSCAN", "Верифікований код контракту CrowdfundingCampaigns в Etherscan")

H2("3.10 Вебзастосунок")
P("Застосунок (frontend/) підключається до MetaMask через window.ethereum; одразу перевіряє мережу (підтримуються "
  "Sepolia і локальна Hardhat) і за невірної мережі показує попередження з кнопкою перемикання. Він читає стан "
  "контрактів (профіль автора, баланси ETH і CFR, список кампаній по 5 на сторінці), надсилає транзакції зі "
  "статусами «очікуємо підтвердження у гаманці → надіслано → підтверджено в блоці / помилка», підписується на "
  "події контрактів і автоматично оновлює інтерфейс та журнал подій, а відмови контракту перетворює на "
  "зрозумілі повідомлення (розбір custom errors за ABI, наприклад ZeroContribution → «Сума внеску має бути більшою "
  "за нуль»). Скриншоти нижче зроблено в режимі розробки ?mock=1: це імітація гаманця над локальною мережею "
  "Hardhat, що дає змогу працювати з кількома акаунтами (на скриншотах видно жовту панель режиму розробки). "
  "У звичайному режимі застосунок працює з MetaMask.")
FIG("ui-01-wrong-network", "Перевірка мережі: підключення до чужої мережі (chainId 1)")
FIG("ui-02-connected-not-author", "Акаунт 3 (Богдан): підключено, не автор")
P("Далі сценарій виконано від імені п’яти різних акаунтів: Богдан подає заявку автора, адміністратор схвалює, "
  "автор створює кампанію, Аліса і Богдан вносять кошти, час перемотується, кампанію закрито, автор забирає ETH, "
  "Аліса отримує токени CFR.")
FIG("ui-03-admin-approved-author", "Акаунт 0 (адмін) схвалив заявку автора")
FIG("ui-04-campaign-created", "Акаунт 1 (автор) створив кампанію «Настільна гра «Кордони»»")
FIG("ui-05-error-zero-contribution", "Помилка: внесок нульової суми – зрозуміле повідомлення")
FIG("ui-06-contributions", "Внески Аліси (2 ETH) та Богдана (1,5 ETH); події в журналі")
FIG("ui-07-deadline-passed", "Дедлайн минув: з’явилася кнопка закриття збору")
FIG("ui-08-finalized-successful", "Кампанія закрита зі статусом «Успішна»")
FIG("ui-09-author-withdrawn", "Автор забрав кошти (статус «Кошти виплачено»)")
FIG("ui-10-reward-claimed", "Аліса отримала 2 000 CFR")
FIG("ui-11-failed-refund-available", "Друга кампанія не досягла цілі: доступне повернення внеску")
FIG("ui-12-refunded", "Внесок повернено")
FIG("ui-13-paused-error", "Аварійна пауза: створення кампанії відхилено з поясненням")
FIG("SEPOLIA-UI", "Застосунок з MetaMask у мережі Sepolia (виконати самостійно)")

H2("3.11 Додаткові завдання")
P("Виконано: автоматичний запуск тестів, покриття і Slither на кожен коміт у GitHub Actions "
  "(.github/workflows/ci.yml) – одне додаткове завдання з переліку; публікація інтерфейсу на хостингу "
  "(GitHub Pages) потребує дій власниці репозиторію після розгортання в Sepolia.")

H2("3.12 Таблиця самоперевірки та посилання на проєкт")
YES = "так"
TODO_ = "ПОТРІБНО виконати"
TABLE("self", "Таблиця самоперевірки обов’язкових пунктів", ["№", "Пункт", "Виконано", "Де видно"], [
    ("G", "Проєктування і контракти"),
    ["1", "Опис ролей, користувацькі сценарії, діаграма станів головного контракту", YES, f"таблиці {tn('roles')}, {tn('usecases')}; рисунок {fn('diagram-states')}"],
    ["2", "Три контракти, які взаємодіють через інтерфейси; один із них реалізує стандарт ERC-20 або ERC-721", YES, f"рисунок {fn('diagram-interaction')}; RewardToken (ERC-20)"],
    ["3", "Рольова модель щонайменше з трьома ролями", YES, f"таблиця {tn('roles')} (6 ролей)"],
    ["4", "Структуровані дані (struct разом із mapping) і функції читання, які повертають записи частинами", YES, "getCampaigns, getContributors, getAuthors; підрозділ 3.3"],
    ["5", "Приймання і розподіл коштів, де отримувач сам забирає виплату", YES, "withdrawFunds, refund, claimReward; підрозділ 3.4"],
    ["6", "Логіка, що спрацьовує за умовою: дедлайн, поріг суми або кворум", YES, "finalize: дедлайн і поріг цілі; рисунок " + fn("diagram-states")],
    ["7", "Події для всіх змін стану, власні помилки, коментарі NatSpec", YES, f"таблиця {tn('funcs')}; код контрактів"],
    ["8", "Аварійна зупинка критичних функцій", YES, "Pausable; тест паузи; рисунок " + fn("ui-13-paused-error")],
    ("G", "Безпека і тести"),
    ["9", "Вразлива версія функції, контракт-атакувальник, тест з успішною атакою і тест із відбитою атакою", YES, f"підрозділ 3.5; рисунок {fn('term-attack')}"],
    ["10", "Не менше 25 тестів", YES, f"39 тестів; рисунки {fn('term-tests-1')}, {fn('term-tests-2')}"],
    ["11", "Покриття рядків і гілок не нижче 90 %; звіт про покриття наведено у звіті", YES, f"рядки 100 %, гілки 95,1 %; рисунок {fn('term-coverage')}"],
    ["12", "Тести з керуванням часом і тести на всі випадки відмови", YES, "time.increaseTo / setNextBlockTimestamp; підрозділ 3.6"],
    ["13", "Звіт Slither із поясненням до кожного зауваження", YES, f"таблиця {tn('slither')}; рисунки {fn('term-slither-before')}, {fn('term-slither-after')}"],
    ("G", "Газ і розгортання"),
    ["14", "Звіт про газ по функціях", YES, f"рисунок {fn('term-gas-before')}; таблиця {tn('gas')}"],
    ["15", "Щонайменше дві оптимізації з таблицею «до і після»", YES, f"таблиця {tn('opt')} (3 оптимізації)"],
    ["16", "Скрипт розгортання; контракти розгорнуті локально і в Sepolia", YES, f"scripts/deploy.js; рисунки {fn('term-deploy-local')}, {fn('SEPOLIA-DEPLOY')}"],
    ["17", "Адреси контрактів і посилання на верифікований код наведені у звіті", YES, "підрозділ 3.9, таблиця адрес; рисунок " + fn("SEPOLIA-ETHERSCAN")],
    ("G", "Застосунок"),
    ["18", "Підключення MetaMask і перевірка мережі", YES, f"app.js (connect, setupContracts); рисунок {fn('ui-01-wrong-network')}"],
    ["19", "Читання стану, надсилання транзакцій із відображенням статусу, реакція на події", YES, f"підрозділ 3.10; рисунки {fn('ui-06-contributions')}, {fn('ui-10-reward-claimed')}"],
    ["20", "Зрозумілі повідомлення про помилки", YES, f"рисунки {fn('ui-05-error-zero-contribution')}, {fn('ui-13-paused-error')}"],
    ["21", "Повний сценарій продемонстровано від імені двох різних акаунтів", YES, f"рисунки {fn('ui-03-admin-approved-author')}–{fn('ui-12-refunded')} (5 акаунтів)"],
    ["22", "README, файл .env.example; ключів у репозиторії немає", YES, "README.md, .env.example, .gitignore"],
    ("G", "Додаткові завдання (достатньо двох)"),
    ["23", "Автоматичний запуск тестів, покриття і Slither на кожен коміт у GitHub Actions; інтерфейс викладено на хостинг", "частково", ".github/workflows/ci.yml (хостинг інтерфейсу – не виконано)"],
], [0.9, 8.0, 3.0, 4.6], center_cols=(0, 2))
P("Примітка: контракти розгорнуто й верифіковано в Sepolia; на рисунках 3.25–3.27 потрібно вставити власні скриншоти (жовті поля).")
p = P("Посилання на проєкт: ")
r = p.add_run("[ВСТАВТЕ посилання на репозиторій GitHub]")
r.font.highlight_color = WD_COLOR_INDEX.YELLOW

# ================================================================== 4
H1("4 Висновки")
P(f"Побудовано систему з трьох контрактів (ERC-20 токен винагород, реєстр авторів із ролями, контракт кампаній) "
  "і вебзастосунок. 39 автоматичних тестів проходять, покриття становить 100 % рядків і 95,1 % гілок.")
P("Атаку reentrancy відтворено на вразливій копії: за 10 повторних входів атакувальник вивів 11 ETH, з яких 10 ETH "
  "належали чесним вкладникам; на виправленому контракті той самий сценарій відкочується, 11 ETH залишаються на "
  "місці. Slither дав 5 зауважень, жодне не є вразливістю (усі пояснено).")
P(f"Оптимізація зберігання зменшила газ createCampaign із {sep(r0)} до {sep(r1)} ({pct(r0, r1)}), першого внеску – "
  f"з {sep(c0)} до {sep(c1)} ({pct(c0, c1)}), finalize – з {sep(B0['finalize'])} до {sep(B1['finalize'])}.")
P("Обмеження: інтерфейс у Sepolia не демонструвався з реальним MetaMask; скриншоти інтерфейсу "
  "зроблено в режимі розробки з імітацією MetaMask над локальною мережею; приватні дані в змінних private не "
  "є таємними, формула винагороди фіксована, а оракулів і аудиту в роботі немає.")

# ================================================================== 5
H1("5 Відповіді на питання до захисту")
QA = [
    ("Чому виплати зроблено так, що отримувач забирає їх сам, а не отримує розсилкою?",
     "Розсилка вимагає циклу по всіх вкладниках: газ зростає з їх кількістю і може перевищити ліміт блока, а один "
     "отримувач-контракт, що відхиляє платіж, зупинив би виплату всім (DoS). При схемі pull кожен платить газ за "
     "своє отримання, збій одного не впливає на інших, а зовнішній виклик виконується лише на адресу виклику."),
    ("Покажіть у своєму коді порядок «перевірки, зміна стану, зовнішній виклик». Що станеться, якщо поміняти місцями два останні кроки?",
     "У refund: перевірки статусу і наявності внеску, далі _contributions[id][msg.sender] = 0, і лише потім _send. "
     "Якщо надіслати ETH до обнулення, одержувач-контракт у receive знову викличе refund, перевірка пройде, бо "
     "внесок ще не обнулено, і він витягне більше свого: це показано на VulnerableCampaigns (11 ETH замість 1)."),
    ("Чим call відрізняється від transfer і чому transfer більше не радять використовувати?",
     "transfer дає одержувачу фіксовані 2300 газу і при збої відкочує транзакцію; call передає весь доступний газ і "
     "повертає прапорець успіху. 2300 газу не вистачає навіть смарт-гаманцям із простою логікою, а вартість опкодів "
     "змінюється хардфорками, тому transfer може зламатися. Безпека не в обмеженні газу, а в порядку дій і "
     "nonReentrant; результат call перевіряється вручну."),
    ("Яка функція у вас найдорожча за газом і чому? Що саме дала кожна оптимізація?",
     f"createCampaign ({sep(r0)} газу у v1, {sep(r1)} після) і перший contribute ({sep(c0)} → {sep(c1)}): вони "
     "записують нові слоти сховища (22 100 газу за слот). Упаковка struct зменшила кількість слотів, заміна "
     "масиву вкладників на mapping + лічильник прибрала запис довжини масиву, calldata і кешування читань дали "
     "менші виграші. Окремо кожну оптимізацію не вимірювали."),
    ("Чому не можна покладатися на block.timestamp з точністю до секунд?",
     "Мітку часу блока ставить валідатор: вона лише має бути більшою за мітку попереднього блока й не надто "
     "відставати від годинника, тож можливе зміщення на секунди. Рішення на межі дедлайну (останній внесок, "
     "закриття) можуть залежати від цього. У роботі дедлайни не менше години, а межа обробляється строго: "
     "внесок можливий при timestamp < deadline, закриття при timestamp ≥ deadline."),
    ("Що побачить користувач в інтерфейсі, якщо контракт відхилить його транзакцію?",
     "Статус «✖» і зрозуміле українське повідомлення: застосунок розбирає дані помилки за ABI (custom error) "
     "і підставляє текст, наприклад ZeroContribution → «Сума внеску має бути більшою за нуль» "
     f"(рисунок {fn('ui-05-error-zero-contribution')}); скасування в гаманці і нестача ETH також мають окремі тексти."),
    ("Чи справді дані у змінній, оголошеній як private, ніхто не може прочитати?",
     "Ні. private обмежує лише доступ з інших контрактів на рівні мови; усі дані зберігаються в публічному сховищі "
     "блокчейна, і їх можна прочитати за номером слота (eth_getStorageAt) чи з історії транзакцій. Секрети в "
     "контракті зберігати не можна; у роботі private-змінні містять лише дані, які й так доступні через view-функції."),
    ("Що довелося б змінити, якби систему розгортали в основній мережі?",
     "Незалежний аудит, формальна перевірка й fuzz/інваріантні тести; мультипідпис або timelock для адміністратора "
     "замість одного ключа; налаштування газових лімітів і перевірка вартості на актуальних цінах; верифікація "
     "коду; план реагування на інциденти (пауза, оновлення); оновлюваність (проксі) або чітке рішення проти неї; "
     "обробка реорганізацій і очікування кількох підтверджень в інтерфейсі; видалення вразливих і тестових "
     "контрактів із репозиторію розгортання."),
]
for i, (q, a) in enumerate(QA, 1):
    P(f"{i}. {q} {a}")

d.core_properties.title = "Практична робота №2. Смарт-контракти та децентралізований застосунок"
d.core_properties.author = "Никифорова А.Д."
d.save(OUT)
print("збережено", OUT)
