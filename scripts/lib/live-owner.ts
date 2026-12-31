// scripts/lib/live-owner.ts — 持ち主の名前を今いる作業員に読み替える表（純関数・1か所・作業員N2・2026-11-22・統括役の頼み）
//
// 統括役 11/22 朝（毎朝の1枚から）: 直しの候補の持ち主が、連携の地図（app/lib/linkage-map.ts）などの昔の名前（作業員1・作業員K・作業員9 など）のままで出ていた。
//   読み替え: 統括役の決め（作業員K → 作業員K2・作業員1／4／7／25 → 作業員L）。それ以外のもういない作業員は、行の段（read・writer・tool_rank など）の持ち主
//   （owner-feedback-check の STAGE_OWNER と同じ割り振り）に、それも無ければ統括役へ。今いる作業員の名前はそのまま。
//   作業員が増えた・減った時はここ（LIVE_WORKERS・OLD_WORKER_TO_LIVE）だけを直す。
// 2026-12-25 作業員W2（#1695 ③・統括役の付け替え #1723 の後）: 表が 11/24 の2人体制（作業員A・L）のままだった。今いるのは作業員W1・作業員W2
//   （12/17 竹内さん「作業員へらす」＝同時に2人まで）。そのため、もういない A・L が「今いる作業員」として返り、
//   (i) 毎朝の自動の台帳の行（found_gap）の持ち主が A・L に付いた（12/01 から self-improve の自動の行 111 のうち A 9・L 8）
//   (ii) 毎朝の1枚の「作業員ごとの割り振り」は A・L の欄を出し、W1・W2 の開いた行は統括役の「持ち主が今いない名前」に数えた（W1・W2 の欄が出ない）
//   (iii) 芯の直しの宛先も「→ 作業員L」だった。
//   もういない作業員の名前は全部統括役へ（統括役 12/25 09:42 の付け替えと同じ＝A・L の自動の行は統括役へ）。段の持ち場は統括役の決め待ち（それまでは統括役）。
//   見張り: worker-assign.ownerTableDrift（開いた行の持ち主なのに表に無い名前があれば、毎朝の1枚の割り振りの頭に1行）。

/** 今いる作業員 */
// 2026-11-22 統括役の分担 → 2026-11-23 4人体制 → 2026-11-24 竹内さんの決め（2人体制・A・L）
// 2026-12-25: 今いるのは作業員W1・作業員W2（A・L はもういない）
export const LIVE_WORKERS: readonly string[] = ["作業員W1", "作業員W2"];

/** もういない作業員 → 今の作業員（統括役の決め）。ここに無い名前は統括役へ */
// 2026-11-23 統括役の決め（4人体制の付け替え）: K2→P・M→A・H→N2・G→L・N→N2・R→A・K→P
// 2026-11-24: 2人体制（K2→P→A・H→N2→L・N→N2→L・K→P→A・1／4／7／25→L）
// 2026-12-25: 付け替えの先の A・L ももういない＝昔の名前は全部統括役（表を空に）。統括役が付け替え先を決めた名前だけここに足す
export const OLD_WORKER_TO_LIVE: Readonly<Record<string, string>> = {};

/** 連携の地図の段 → 持ち主（段の持ち場・owner-feedback-check.gapOwnerOf もここを通す） */
// 2026-11-23: 段の持ち主も付け替え先に（M→A・H→N2・K2→P）／2026-11-24: 2人体制（in・read・sent・next・bridge・check→L・ほか→A）
// 2026-12-25: 段の持ち場は統括役の決め待ち（決まったら作業員W1／作業員W2 をここに書く・それまでは統括役）
export const STAGE_TO_LIVE: Readonly<Record<string, string>> = {
  in: "統括役", read: "統括役", sent: "統括役", next: "統括役", bridge: "統括役",
  writer: "統括役", conductor: "統括役", staff: "統括役", check: "統括役", tool_cond: "統括役", tool_rank: "統括役", tool_api: "統括役", tool_react: "統括役",
};

/** 持ち主の欄を名前に分ける（純関数・括弧の注記は見ない・「・」「,」「、」空白で分ける） */
export function ownerNamesOf(owner: string | null | undefined): string[] {
  return String(owner ?? "").trim().replace(/（[^）]*）/g, "").split(/[・,、\s]+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * 持ち主を今いる作業員1人に（純関数）。
 * @param owner 名前（「作業員L・作業員H」のように複数でもよい・括弧の注記は無視）か段の鍵
 * @param id 行の id（「read.facts」なら段 read）。名前で決まらない時に段で決める
 */
export function currentOwnerOf(owner: string | null | undefined, id?: string | null): string {
  const raw = String(owner ?? "").trim();
  if (STAGE_TO_LIVE[raw]) return STAGE_TO_LIVE[raw];
  const names = ownerNamesOf(raw);
  for (const n of names) {
    const m = OLD_WORKER_TO_LIVE[n] ?? n;
    if (LIVE_WORKERS.includes(m)) return m;
  }
  if (raw === "統括役" || names.includes("統括役")) return "統括役";
  const stage = String(id ?? "").split(".")[0];
  if (STAGE_TO_LIVE[stage]) return STAGE_TO_LIVE[stage];
  return "統括役";
}
