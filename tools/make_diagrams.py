"""Малює схему взаємодії контрактів і діаграму станів кампанії.
   python tools/make_diagrams.py -> docs/screens/diagram-*.png"""
import os
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "screens")
os.makedirs(OUT, exist_ok=True)
plt.rcParams["font.family"] = "Segoe UI"


def box(ax, x, y, w, h, title, lines, fc="#eef2ff", ec="#3556d8"):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.02,rounding_size=0.15", fc=fc, ec=ec, lw=1.8))
    ax.text(x + w / 2, y + h - 0.28, title, ha="center", va="top", fontsize=12.5, fontweight="bold")
    for i, l in enumerate(lines):
        ax.text(x + w / 2, y + h - 0.85 - i * 0.36, l, ha="center", va="top", fontsize=9.5, color="#333")


def arrow(ax, p, q, text="", rad=0.0, color="#444", ls="-", off=(0, 0.12), fs=9):
    ax.add_patch(FancyArrowPatch(p, q, arrowstyle="-|>", mutation_scale=16, lw=1.6, color=color, ls=ls,
                                 connectionstyle=f"arc3,rad={rad}"))
    if text:
        ax.text((p[0] + q[0]) / 2 + off[0], (p[1] + q[1]) / 2 + off[1], text, ha="center", va="center", fontsize=fs,
                color=color, bbox=dict(fc="white", ec="none", pad=1.2))


# ---------------- взаємодія
fig, ax = plt.subplots(figsize=(11, 6.4))
ax.set_xlim(0, 11); ax.set_ylim(0, 6.7); ax.axis("off")
box(ax, 0.3, 4.0, 3.4, 2.4, "AuthorRegistry", ["AccessControl", "ролі: ADMIN, MODERATOR, AUTHOR", "register / approve / suspend", "isActiveAuthor()"], "#fff4e0", "#d98a00")
box(ax, 4.0, 0.5, 3.2, 2.3, "CrowdfundingCampaigns", ["Pausable + ReentrancyGuard", "ролі: ADMIN, PAUSER", "create / contribute / finalize", "withdrawFunds / refund / claimReward"], "#e8f5ee", "#1d8a4f")
box(ax, 7.3, 4.0, 3.4, 2.4, "RewardToken (ERC-20)", ["CFR; AccessControl", "роль MINTER_ROLE", "mint(to, amount)"], "#fbe8f3", "#b03a8a")
arrow(ax, (4.6, 2.85), (2.4, 3.95), "IAuthorRegistry.isActiveAuthor()", rad=-0.1, off=(-0.9, 0.0))
arrow(ax, (6.6, 2.85), (8.6, 3.95), "IRewardToken.mint()", rad=0.1, off=(0.8, 0.0))
ax.text(0.3, 0.35, "● Автор: createCampaign, withdrawFunds\n● Вкладник: contribute, refund, claimReward\n● Будь-хто: finalize після дедлайну\n● Модератор: approve / suspend\n● PAUSER: pause / unpause",
        fontsize=9.5, va="bottom", color="#333")
fig.savefig(os.path.join(OUT, "diagram-interaction.png"), dpi=170, bbox_inches="tight", facecolor="white")
plt.close(fig)

# ---------------- діаграма станів
fig, ax = plt.subplots(figsize=(11, 4.6))
ax.set_xlim(0, 11); ax.set_ylim(0, 4.6); ax.axis("off")
def state(x, y, name, fc, ec):
    ax.add_patch(FancyBboxPatch((x, y), 2.1, 0.9, boxstyle="round,pad=0.02,rounding_size=0.3", fc=fc, ec=ec, lw=2))
    ax.text(x + 1.05, y + 0.45, name, ha="center", va="center", fontsize=12, fontweight="bold")
ax.add_patch(plt.Circle((0.45, 2.3), 0.16, color="#222"))
state(1.2, 1.85, "Active", "#e3ebff", "#3556d8")
state(5.0, 3.2, "Successful", "#dcf4e6", "#1d8a4f")
state(5.0, 0.5, "Failed", "#fbe1e1", "#c23a3a")
state(8.7, 3.2, "Paid", "#ececec", "#777")
arrow(ax, (0.62, 2.3), (1.18, 2.3), "createCampaign()", off=(0.1, 0.3), fs=8.5)
arrow(ax, (3.3, 2.5), (5.0, 3.5), "finalize():\nзібрано ≥ ціль,\nblock.timestamp ≥ deadline", off=(-0.2, 0.75), fs=8.5)
arrow(ax, (3.3, 2.1), (5.0, 0.95), "finalize():\nзібрано < ціль", off=(-0.1, -0.75), fs=8.5)
arrow(ax, (7.1, 3.65), (8.7, 3.65), "withdrawFunds()\n(автор)", off=(0, 0.45), fs=8.5)
ax.text(2.25, 1.4, "contribute() залишає стан Active\nлише до дедлайну", ha="center", fontsize=8.5, color="#3556d8")
ax.text(6.05, 0.1, "refund() для вкладника: кошти повертаються (стан не змінюється, внесок обнуляється)", ha="center", fontsize=8.5, color="#c23a3a")
ax.text(6.05, 2.7, "claimReward(): внесок -> CFR (Successful та Paid)", ha="center", fontsize=8.5, color="#1d8a4f")
ax.text(0.3, 4.4, "Пауза (Pausable) блокує createCampaign, contribute, withdrawFunds; refund і finalize працюють завжди", fontsize=9, color="#b7791f")
fig.savefig(os.path.join(OUT, "diagram-states.png"), dpi=170, bbox_inches="tight", facecolor="white")
plt.close(fig)
print("діаграми збережено")
