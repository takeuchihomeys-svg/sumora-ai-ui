/**
 * 一括検索パネル用の把握文（決定論・LLMなし）
 *
 * 2026-11-23 竹内さん「誰を一括で検索するのか／合計何件／次のお客さんは誰か／理解できているのか
 *   を拡張ツールの部分に表示する」
 * ★ 2.8.227: いまの行動（外している最中／入れている最中）を now に出す
 * ★ 2.8.228: task_now（間取外:2LDK 等）があれば now に優先
 */

import { panelPhaseWords } from "./loop-flow-map";

/**
 * ★ 2.8.319 竹内さん「拡張ツールに表示されているアナウンスの部分もちゃんと手順書とあわせる（確認できるから）」:
 *   パネルの「いま／つぎ」に出す言葉は、手順書（action-playbook.ts の手）と同じ言葉に揃える。
 *   手順書の手の文にも同じ言葉を入れてある（試験 bulk-panel-playbook-sync が両方に在るか見張る）。
 *   JS の写し: chrome-extension/bulk-panel-grasp.js の PANEL_PHASE_WORDS（同じ言葉・試験で一致を見る）。
 *
 * ★ 2.8.323 竹内さん「改善したらパネルも改善される仕組みちゃんとつくる／パネルに記載されている文字ちゃんと改善したながれにする」:
 *   この言葉は手で別に持たない。**流れの地図（app/lib/loop-flow-map.ts の各手の panel）が正本**。
 *   言葉を直す・手を足す時は地図を直し、`npx tsx scripts/gen-panel-words.ts` で拡張の写しを作り直す。
 *   試験 panel-from-flow-map.test.ts が「地図とパネルの食い違い・写しの古さ・手で書いた古い言葉」を止める。
 */
export const PANEL_PHASE_WORDS = panelPhaseWords();

/**
 * ★ 2.8.329 実測 #1677: 枠に内部の段の名前（handoff）がそのまま出た。英字だけの段名は日本語にするか出さない。
 */
const RAW_PHASE_JA: Record<string, string> = {
  handoff: "客完了→次のお客さんへ",
  ready_next: "客完了→次のお客さんへ",
  list_done: "物件送付完了",
  clear: PANEL_PHASE_WORDS.reset.now,
  next_clear: PANEL_PHASE_WORDS.reset.now,
  fill: PANEL_PHASE_WORDS.fill.now,
  search: PANEL_PHASE_WORDS.search.now,
  sort: PANEL_PHASE_WORDS.sort.now,
  list: PANEL_PHASE_WORDS.list.now,
};
/** 古い内部の言葉（page-script／bulk-dl が出す）を、手順書と同じ言葉に直して見せる */
function playbookAction(a: string): string {
  const t = String(a || "");
  if (/^[a-z][a-z_]*$/.test(t)) return RAW_PHASE_JA[t] || "";
  if (/外している最中|外し中/.test(t)) return PANEL_PHASE_WORDS.reset.now;
  if (/新しい条件を入れている最中/.test(t)) return PANEL_PHASE_WORDS.fill.now;
  return t;
}
/**
 * ★ 2.8.329 竹内さん「表記にずれのない内容にする」: リセットの「つぎ」は誰の条件を読み直すかを名前で言う。
 *   入れる前のリセット（pre_fill）＝いまの客、送付のあと（post_send・位置が分からない時も）＝次の客。
 *   地図の言葉の {after} をその名前に置き換える。
 */
export function resetAfterName(
  cur: string,
  nxt: string,
  resetPos: string | null | undefined,
  nextIsTier2?: boolean | null,
): string {
  if (nextIsTier2) return (cur || "このお客さん") + "の第2希望";
  if (resetPos === "pre_fill") return cur || "このお客さん";
  return nxt || "次のお客さん";
}
export function fillAfter(text: string, afterName: string): string {
  return String(text || "").split("{after}").join(afterName || "次のお客さん");
}
/** ★ 2.8.372: 直前の検索を枠に出す（第1希望／第2希望と、その前に何を検索したか） */
export function lastSearchLine(ls: BulkPanelGraspInput["lastSearch"]): string {
  if (!ls || typeof ls !== "object") return "";
  const name = nm(ls.name);
  const tier = String(ls.tier || "").trim().slice(0, 8);
  const summary = String(ls.summary || "").trim().slice(0, 60);
  const bits = ["直前の検索:" + (name || "不明")];
  bits.push(tier || "希望段なし");
  if (summary) bits.push(summary);
  if (ls.count != null && Number.isFinite(Number(ls.count))) bits.push(String(Math.max(0, Math.floor(Number(ls.count)))) + "件");
  return bits.join("／");
}
function sameCustomerWhy(
  cur: string,
  tier: string,
  resetPos: string | null | undefined,
  ls: BulkPanelGraspInput["lastSearch"],
): string {
  if (resetPos !== "pre_fill" || !cur || !ls) return "";
  if (nm(ls.name) !== cur) return "";
  if (tier === "第2希望") return "同じお客さんの第2希望";
  const prevTier = String(ls.tier || "").trim();
  if (prevTier === "第1希望" || prevTier === "第2希望") {
    return "前回と同じお客さんの" + prevTier + "の入れ直し（第2希望の切り替えではない）";
  }
  return "前回と同じお客さんの入れ直し";
}
function playbookMove(m: string): string {
  const t = String(m || "");
  if (/次ページ|送付済み|客完了|リセット|API/.test(t)) return t;
  if (/外す|外して|物件取得完了/.test(t)) return PANEL_PHASE_WORDS.done.next;
  if (/新しいお客さんの条件|条件を1つ/.test(t)) return PANEL_PHASE_WORDS.reset.next;
  return t;
}

/**
 * ★ 2.8.402 竹内さん「全部完了した後も『物件取得してる最中』が出る・検索完了後も『条件を入れている最中』が出る」:
 *   動きは合っていても、最終客（nextName なし・第2希望でない）に「次のお客さんへ／次へ／次客へ／新しいお客さん」
 *   のつぎ文言が遅れて届くと、全員完了の表示（nextMove=一括完了）を潰していた。
 *   → その文言を「一括完了」に読み替える（動きは変えず、表示だけ全員完了へ揃える）。
 */
export function guardBulkNextMove(
  nm: string | null | undefined,
  nextName?: string | null,
  nextIsTier2?: boolean | null,
): string {
  const n = String(nm || "");
  if (!n) return n;
  if (/一括完了|第2希望|希望が完了/.test(n)) return n;
  if (nextIsTier2) return n;
  if (nextName) return n;
  if (/次のお客さん|次客|客切替|新しいお客さん|次へ|リセットで空にして次/.test(n)) return "一括完了";
  return n;
}

export type BulkPanelGraspInput = {
  total: number;
  /** 1始まり。0=まだ誰も始めていない */
  index: number;
  currentName?: string | null;
  nextName?: string | null;
  waitingFor?: string | null;
  /** ★ 2.8.219: 次の動き（外す／賃料1つ／検索 等） */
  nextMove?: string | null;
  /** ★ 2.8.227: いまの行動（外している最中 等） */
  currentAction?: string | null;
  /** ★ 2.8.228: いまの1タスク（間取外:2LDK／入れる:賃料 等） */
  taskNow?: string | null;
  /** ★ 2.8.329: リセットの位置（pre_fill＝入れる前・post_send＝送付のあと） */
  resetPos?: string | null;
  /** ★ 2.8.330: 条件の段（第1希望／第2希望） */
  tierLabel?: string | null;
  /** ★ 2.8.372: 直前に検索した内容（誰・第何希望・条件・件数） */
  lastSearch?: {
    name?: string | null;
    tier?: string | null;
    summary?: string | null;
    count?: number | null;
  } | null;
  /** ★ 2.8.386: 第1希望のあと、つぎは第2希望。次のお客さんは第2希望の次 */
  nextIsTier2?: boolean | null;
  /** ★ 2.8.388: どの希望が完了したか。完了が分からないと次の行動がずれる */
  doneTier?: string | null;
  doneCount?: number | null;
  lastDone?: string | null;
};

export type BulkPanelGraspLines = {
  now: string;
  next: string;
  grasp: string;
  graspOk: boolean;
};

function nm(s: string | null | undefined): string {
  const t = String(s || "").replace(/\s+/g, "").trim();
  if (!t) return "";
  return /さん$/.test(t) ? t : t + "さん";
}

function actionFromMove(move: string): string | null {
  const m = String(move || "");
  // ★ 2.8.335: 押したあとの文（settle／空確認）を『押す最中』にしない
  //   「APIから読み直して入れる」は下の /入れ/ で fill.now にする（読み直し単体は null にしない）
  if (/リセットを押して|落ち着|空を確か|空確認/.test(m)) return null;
  if (/リセット/.test(m)) return PANEL_PHASE_WORDS.reset.now;
  if (/次ページ|送付済み/.test(m)) return PANEL_PHASE_WORDS.all_sent.now;
  if (/外す/.test(m)) return PANEL_PHASE_WORDS.reset.now;
  if (/入れ|条件を1つ/.test(m)) return PANEL_PHASE_WORDS.fill.now;
  if (/並べ替え/.test(m)) return PANEL_PHASE_WORDS.sort.now;
  if (/検索を押/.test(m)) return PANEL_PHASE_WORDS.search.now;
  if (/物件|取得/.test(m)) return PANEL_PHASE_WORDS.list.now;
  return null;
}

/** パネル「いま／つぎ／把握」の3行を作る */
export function formatBulkPanelGrasp(g: BulkPanelGraspInput | null | undefined): BulkPanelGraspLines | null {
  if (!g || !(Number(g.total) > 0)) return null;
  const total = Math.floor(Number(g.total));
  const index = Math.max(0, Math.floor(Number(g.index) || 0));
  const cur = nm(g.currentName);
  const nxt = nm(g.nextName);
  const tier = String(g.tierLabel || "").trim().slice(0, 8);
  const graspOk = !!(cur || index === 0) && total > 0;
  // 2.8.333: settle＋empty_check のつぎ文が40字を超える（切りすぎると地図の言葉が出ず試験が赤）
  const move = playbookMove(String(g.nextMove || "").trim().slice(0, 80)).slice(0, 80);
  const taskNow = playbookAction(String(g.taskNow || "").trim().slice(0, 28)).slice(0, 28);
  let act =
    taskNow ||
    playbookAction(String(g.currentAction || "").trim().slice(0, 28)).slice(0, 28) ||
    actionFromMove(move) ||
    (g.waitingFor ? String(g.waitingFor).slice(0, 28) : "");

  let now = "";
  if (index <= 0) {
    now = "一括" + total + "人を把握（開始前）";
  } else if (act) {
    now = (cur ? cur + "／" : "") + (tier ? tier + "／" : "") + act + "（" + index + "/" + total + "）";
  } else if (cur) {
    now = cur + (tier ? "／" + tier : "") + "を検索中（" + index + "/" + total + "）";
  } else {
    now = "一括 " + index + "/" + total + "（客名未把握）";
  }

  // ★ 2.8.335: 落ち着き／空確認の「いま」もリセット中（つぎ＝条件読み直し）として扱う
  const resetting =
    /外して/.test(act) ||
    /外す/.test(act) ||
    /外:/.test(act) ||
    /間取外/.test(act) ||
    /リセットを押/.test(act) ||
    /リセット後/.test(act) ||
    /空確認後/.test(act);
  const nextIsTier2 = !!g.nextIsTier2;
  const doneTier = String(g.doneTier || "").trim().slice(0, 8);
  const doneKnown = doneTier === "第1希望" || doneTier === "第2希望";
  // 送付完了の合図が裏に届く前に、頁だけが「いま＝リセット」と書く。希望の完了が無いリセットは、次客の読み直しにしない
  // 間取外などの外す作業は、送付完了待ちにしない（入れる途中の表示を残す）
  // つぎ＝第2希望の印がある時は、2.8.386 のまま第2希望を出す
  const resetPhaseAwait = /リセットを押/.test(act) || /リセット後/.test(act) || /空確認後/.test(act);
  const resetAwaitingDone = resetPhaseAwait && !doneKnown && !nextIsTier2 && g.resetPos !== "pre_fill";
  if (resetAwaitingDone) {
    act = "送付完了の合図を待っている";
    if (index > 0) now = (cur ? cur + "／" : "") + (tier ? tier + "／" : "") + act + "（" + index + "/" + total + "）";
  }
  const afterName = resetAfterName(cur, nxt, g.resetPos, nextIsTier2);
  let next = "";
  if (nextIsTier2) {
    // ★ 2.8.386 竹内さん「第二希望あればつぎは第二希望で第二希望の次が次のお客さん」
    next = "次は 第2希望";
    if (nxt) next += "／第2希望の次は " + nxt;
    if (resetting) {
      next += "／次の動き:" + fillAfter(PANEL_PHASE_WORDS.reset.next, afterName);
    } else if (move) {
      next += "／次の動き:" + fillAfter(move, afterName);
    }
  } else if (resetAwaitingDone) {
    next = "送付完了の合図のあと、第2希望か次へ進むかを判断する";
  } else if (resetting && g.resetPos === "pre_fill") {
    // 入れる前のリセット: 次に入れるのはいまの客。列の次の客は「その次」として言う（「次は 次の客」と言わない）
    next = "次の動き:" + fillAfter(PANEL_PHASE_WORDS.reset.next, afterName) + (nxt ? "／その次の客は " + nxt : "");
  } else {
    if (nxt) next = "次は " + nxt;
    else if (index >= total && index > 0) next = "一括の最後（次の客なし）";
    else if (index <= 0) next = nxt ? "次は " + nxt : "最初の客へ";
    else next = "次の客を把握中…";
    if (move || resetting) {
      // いまの行動が外す・リセットなら、次の動きは「（誰の）条件を読み直して入れる」を優先表示
      if (resetting) {
        next += (next ? "／" : "") + "次の動き:" + fillAfter(PANEL_PHASE_WORDS.reset.next, afterName);
      } else {
        next += (next ? "／" : "") + "次の動き:" + fillAfter(move, afterName);
      }
    }
  }
  // ★ 2.8.388: 完了した希望を、つぎの行動の前に言う
  if (doneTier === "第1希望" || doneTier === "第2希望") {
    const doneBit = doneTier + "が完了" + (g.doneCount != null && Number.isFinite(Number(g.doneCount)) ? "・" + Math.max(0, Math.floor(Number(g.doneCount))) + "件" : "");
    next = doneBit + (next ? "／" + next : "");
  }
  // ★ 2.8.372: つかみに直前の検索と、同じ客が続く理由（第2希望／入れ直し）を残す
  const prevLine = lastSearchLine(g.lastSearch);
  const whySame = (resetting && !resetAwaitingDone) ? sameCustomerWhy(cur, tier, g.resetPos, g.lastSearch) : "";
  if (whySame) next += (next ? "／" : "") + whySame;
  if (prevLine) next += (next ? "／" : "") + prevLine;
  else if (resetting && !resetAwaitingDone) next += (next ? "／" : "") + "直前の検索:未把握";

  // ★ 2.8.397 竹内さん「全部のお客さん完了したらちゃんと完了したってことを分かるように」:
  //   最終客で、つぎが第2希望でない（＝全希望が完了）なら「いま／つぎ」を完了にする。
  // ★ 2.8.398 竹内さん「1人目完了→2人目昇格で『全員完了』と誤表示」:
  //   index=total は「いま最後の客を処理中」でも成り立ち、doneTier は「直前に完了した希望（別の客の物）」が残る。
  //   → 最後の客の全希望が完了した印（nextMove=一括完了）がある時だけ「全員完了」にする。
  if (index >= total && index > 0 && doneKnown && !nextIsTier2 && /一括完了/.test(move)) {
    now = "一括" + total + "人 全員完了";
    next = "完了";
  }

  const lsName = g.lastSearch && typeof g.lastSearch === "object" ? nm(g.lastSearch.name) : "";
  const lsTier = g.lastSearch && typeof g.lastSearch === "object" ? String(g.lastSearch.tier || "").trim().slice(0, 8) : "";
  const grasp =
    "一括" + total + "人" + (graspOk ? " ✓把握" : " ✗未把握") +
    (cur ? "／いま" + cur.replace(/さん$/, "") : "") +
    (act ? "／行" + act.slice(0, 10) : "") +
    (nextIsTier2 ? "／次 第2希望" + (nxt ? "／その次" + nxt.replace(/さん$/, "") : "") : nxt ? "／次" + nxt.replace(/さん$/, "") : index >= total && index > 0 ? "／次なし" : "") +
    (move ? "／動" + fillAfter(move, afterName).slice(0, 12) : "") +
    (doneTier ? "／完了" + doneTier : "") +
    (lsName ? "／直前" + lsName.replace(/さん$/, "") + (lsTier || "") : "");

  return { now, next, grasp, graspOk };
}

/** キュー配列から現在行の把握入力を作る */
export function bulkGraspFromQueue(
  names: ReadonlyArray<string>,
  index0: number,
  waitingFor?: string | null,
  nextMove?: string | null,
  currentAction?: string | null,
  taskNow?: string | null,
): BulkPanelGraspInput {
  const total = names.length;
  const i = Math.max(0, Math.min(index0, total));
  return {
    total,
    index: i + 1,
    currentName: names[i] || "",
    nextName: i + 1 < total ? names[i + 1] || "" : "",
    waitingFor: waitingFor || null,
    nextMove: nextMove || null,
    currentAction: currentAction || null,
    taskNow: taskNow || null,
  };
}
