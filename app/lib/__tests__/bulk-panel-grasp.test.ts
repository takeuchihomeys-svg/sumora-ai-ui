/**
 * 一括パネル把握文（決定論）
 * npx tsx app/lib/__tests__/bulk-panel-grasp.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PANEL_PHASE_WORDS, bulkGraspFromQueue, fillAfter, formatBulkPanelGrasp, guardBulkNextMove } from "../bulk-panel-grasp";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

console.log("■ 決定表");
{
  assert(formatBulkPanelGrasp(null) === null, "null");
  assert(formatBulkPanelGrasp({ total: 0, index: 0 }) === null, "total0");
  const start = formatBulkPanelGrasp({ total: 11, index: 0, nextName: "てん" });
  assert(!!start && /一括11人を把握/.test(start.now), "開始前 now=" + start?.now);
  assert(!!start && /次は てんさん/.test(start.next), "開始前 next");
  assert(!!start && start.graspOk && /✓把握/.test(start.grasp), "開始前 grasp");

  const mid = formatBulkPanelGrasp({ total: 11, index: 3, currentName: "てん", nextName: "やまだ" });
  assert(!!mid && /てんさんを検索中（3\/11）/.test(mid.now), "途中 now=" + mid?.now);
  assert(!!mid && mid.next === "次は やまださん", "途中 next");
  assert(!!mid && /いまてん/.test(mid.grasp) && /次やまだ/.test(mid.grasp), "途中 grasp");

  const withMove = formatBulkPanelGrasp({
    total: 2, index: 1, currentName: "てん", nextName: "やまだ", nextMove: "条件を1つずつ入れる",
  });
  assert(!!withMove && withMove.next.includes("次の動き:" + fillAfter(PANEL_PHASE_WORDS.reset.next, "やまださん")), "nextMove=" + withMove?.next);
  assert(!!withMove && /動やまださんの条件/.test(withMove.grasp), "grasp move=" + withMove?.grasp);
  assert(!!withMove && !/\{after\}/.test(withMove.next + withMove.grasp), "{after} が残らない");
  assert(!!withMove && withMove.now.includes(PANEL_PHASE_WORDS.fill.now), "now action from move=" + withMove?.now);

  const clearing = formatBulkPanelGrasp({
    total: 2, index: 2, currentName: "やまだ", nextName: "",
    nextMove: "リセットで空にして次のお客さんへ", currentAction: "外している最中",
  });
  assert(!!clearing && /送付完了の合図を待っている/.test(clearing.now) && !/外している最中/.test(clearing.now), "外す中・完了なし now=" + clearing?.now);
  assert(!!clearing && /送付完了の合図のあと/.test(clearing.next) && !/条件をAPIから読み直して入れる/.test(clearing.next), "外す中・完了なし next=" + clearing?.next);

  const taskClear = formatBulkPanelGrasp({
    total: 2, index: 1, currentName: "てん", nextName: "やまだ",
    nextMove: "次の間取を外す", taskNow: "間取外:2LDK",
  });
  assert(!!taskClear && /間取外:2LDK/.test(taskClear.now), "taskNow now=" + taskClear?.now);
  assert(!!taskClear && taskClear.next.includes(fillAfter(PANEL_PHASE_WORDS.reset.next, "やまださん")), "taskNow next=" + taskClear?.next);

  const last = formatBulkPanelGrasp({ total: 2, index: 2, currentName: "最終", nextName: "" });
  assert(!!last && /一括の最後/.test(last.next), "最後 next");
  console.log("  ✓ 決定表OK");
}

// ★ 2.8.398 竹内さん「1人目完了→2人目昇格で『全員完了』と誤表示」: 最後の客の全希望完了（nextMove=一括完了）だけ
console.log("■ 全員完了は最後の客の完了の印（一括完了）の時だけ");
{
  const allDone = formatBulkPanelGrasp({ total: 2, index: 2, currentName: "やまだ", nextName: "", doneTier: "第1希望", doneCount: 5, nextIsTier2: false, nextMove: "一括完了" });
  assert(!!allDone && /一括2人 全員完了/.test(allDone.now) && allDone.next === "完了", "最後の客の全希望完了 now=" + allDone?.now);
  const promoted = formatBulkPanelGrasp({ total: 2, index: 2, currentName: "やまだ", nextName: "", doneTier: "第1希望", doneCount: 5, nextIsTier2: false, nextMove: "条件を1つずつ入れる" });
  assert(!!promoted && !/全員完了/.test(promoted.now) && /やまださん/.test(promoted.now), "1人目完了→2人目昇格は全員完了にしない now=" + promoted?.now);
  const tier2Next = formatBulkPanelGrasp({ total: 2, index: 2, currentName: "やまだ", nextName: "", doneTier: "第1希望", nextIsTier2: false, tierLabel: "第2希望", nextMove: "リセットで空にして第2希望の条件を入れる" });
  assert(!!tier2Next && !/全員完了/.test(tier2Next.now), "最終客でも第2希望へ進む最中は全員完了にしない now=" + tier2Next?.now);
  console.log("  ✓ 全員完了OK");
}

// ★ 2.8.402 竹内さん「全部完了後も『物件取得してる最中』・検索完了後も『条件を入れている最中』」:
//   動きは合っている。最終客に遅れて届く「次のお客さんへ／次へ／次客へ／新しいお客さん」を
//   「一括完了」に読み替えて全員完了の表示を守る（表示のみ・動きは変えない）。
console.log("■ 最終客のつぎ文言を一括完了へ読み替え");
{
  const last = { nextName: "", nextIsTier2: false };
  assert(guardBulkNextMove("リセットで空にして次のお客さんへ", "", false) === "一括完了", "次のお客さんへ→一括完了");
  assert(guardBulkNextMove("リセットで空にして次へ", "", false) === "一括完了", "次へ→一括完了");
  assert(guardBulkNextMove("次客へ切り替える", "", false) === "一括完了", "次客へ→一括完了");
  assert(guardBulkNextMove("客切替を把握", "", false) === "一括完了", "客切替→一括完了");
  assert(guardBulkNextMove("新しいお客さんの条件を1つずつ入れる", "", false) === "一括完了", "新しいお客さん→一括完了");
  assert(guardBulkNextMove("一括完了", "", false) === "一括完了", "一括完了はそのまま");
  assert(guardBulkNextMove("空を確かめてから第2希望へ", "", true) === "空を確かめてから第2希望へ", "第2希望はそのまま");
  assert(guardBulkNextMove("検索を押す", "", false) === "検索を押す", "検索を押すはそのまま");
  assert(guardBulkNextMove("リセットで空にして次のお客さんへ", "やまだ", false) === "リセットで空にして次のお客さんへ", "次の客がいる時はそのまま");
  assert(guardBulkNextMove("リセットで空にして次へ", "", true) === "リセットで空にして次へ", "第2希望フラグ時はそのまま");
  assert(guardBulkNextMove("", "", false) === "", "空はそのまま");
  assert(guardBulkNextMove(null, "", false) === "", "nullは空のまま");
  console.log("  ✓ 読み替えOK");
}

// ★ 2.8.329 竹内さん「表記にずれのない内容にする」: リセットの「つぎ」は位置で誰の条件かが変わる（構造で見る）
console.log("■ リセットの位置で つぎ の名前が変わる");
{
  const base = { total: 3, index: 2, currentName: "たなか", nextName: "すずき", currentAction: "リセットを押す最中" };
  const pre = formatBulkPanelGrasp({ ...base, resetPos: "pre_fill" });
  assert(!!pre && pre.next.startsWith("次の動き:たなかさんの条件"), "入れる前＝いまの客 next=" + pre?.next);
  assert(!!pre && /その次の客は すずきさん/.test(pre.next) && !/^次は /.test(pre.next), "入れる前は「次は 次の客」と言わない next=" + pre?.next);
  const post = formatBulkPanelGrasp({ ...base, resetPos: "post_send" });
  assert(!!post && /送付完了の合図を待っている/.test(post.now) && /送付完了の合図のあと/.test(post.next), "送付のあと・完了なしは合図待ち next=" + post?.next);
  assert(!!post && !/条件をAPIから読み直して入れる/.test(post.next), "送付のあと・完了なしは次客読み直しにしない next=" + post?.next);
  const postDone = formatBulkPanelGrasp({ ...base, resetPos: "post_send", doneTier: "第1希望", doneCount: 5 });
  assert(!!postDone && /^第1希望が完了・5件／次は すずきさん／次の動き:すずきさんの条件/.test(postDone.next), "送付のあと・完了あり＝次の客 next=" + postDone?.next);
  const unknown = formatBulkPanelGrasp({ ...base });
  assert(!!unknown && /送付完了の合図のあと/.test(unknown.next) && !/条件をAPIから読み直して入れる/.test(unknown.next), "位置不明・完了なしは合図待ち next=" + unknown?.next);
  for (const r of [pre, post, unknown]) assert(!!r && !/\{after\}/.test(r.now + r.next + r.grasp), "{after} が残らない");
  console.log("  ✓ 位置OK");
}

// ★ 2.8.372 直前の検索と、同じ客が続く理由（第2希望／入れ直し）
console.log("■ 直前の検索と希望段");
{
  const last = { name: "はるか", tier: "第1希望", summary: "広げて・1K・家賃4〜8.5万・徒歩5分", count: 24 };
  const retry = formatBulkPanelGrasp({
    total: 5, index: 1, currentName: "はるか", nextName: "いんにー",
    currentAction: "リセット後に空を確かめている最中", resetPos: "pre_fill",
    tierLabel: "第2希望", lastSearch: last,
  });
  assert(!!retry && /第2希望/.test(retry.now), "いまに第2希望 now=" + retry?.now);
  assert(!!retry && /同じお客さんの第2希望/.test(retry.next), "第2希望の理由 next=" + retry?.next);
  assert(!!retry && /直前の検索:はるかさん／第1希望/.test(retry.next) && /24件/.test(retry.next), "直前は第1希望 next=" + retry?.next);
  assert(!!retry && /直前はるか第1希望/.test(retry.grasp), "把握行にも直前 grasp=" + retry?.grasp);
  const redo = formatBulkPanelGrasp({
    total: 5, index: 1, currentName: "はるか", nextName: "いんにー",
    currentAction: "リセット後に空を確かめている最中", resetPos: "pre_fill",
    lastSearch: last,
  });
  assert(!!redo && /第1希望の入れ直し/.test(redo.next) && /第2希望の切り替えではない/.test(redo.next), "入れ直し next=" + redo?.next);
  const blank = formatBulkPanelGrasp({
    total: 5, index: 1, currentName: "はるか", nextName: "いんにー",
    currentAction: "リセット後に空を確かめている最中", resetPos: "pre_fill",
  });
  assert(!!blank && /直前の検索:未把握/.test(blank.next), "未把握 next=" + blank?.next);
  console.log("  ✓ 直前の検索OK");
}

// ★ 2.8.386 竹内さん「第二希望あればつぎは第二希望で第二希望の次が次のお客さん」
console.log("■ つぎが第2希望");
{
  const post = formatBulkPanelGrasp({
    total: 4, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "リセットを押す最中", resetPos: "post_send",
    nextIsTier2: true, nextMove: "空を確かめてから第2希望へ",
  });
  assert(!!post && /^次は 第2希望／第2希望の次は すずきさん/.test(post.next), "送付のあと つぎ=" + post?.next);
  assert(!!post && /たなかさんの第2希望の条件/.test(post.next), "第2希望の条件を入れる next=" + post?.next);
  assert(!!post && !/^次は すずきさん/.test(post.next), "次のお客さんを先に言わない next=" + post?.next);
  assert(!!post && /次 第2希望/.test(post.grasp) && /その次すずき/.test(post.grasp), "把握 grasp=" + post?.grasp);
  const pre = formatBulkPanelGrasp({
    total: 4, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "リセットを押す最中", resetPos: "pre_fill",
    nextIsTier2: true,
  });
  assert(!!pre && /次は 第2希望/.test(pre.next) && /第2希望の次は すずきさん/.test(pre.next), "入れる前もつぎは第2希望 next=" + pre?.next);
  assert(!!pre && !/その次の客は すずきさん/.test(pre.next), "入れる前でも次のお客さんを先に言わない next=" + pre?.next);
  const after = formatBulkPanelGrasp({
    total: 4, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "リセットを押す最中", resetPos: "post_send",
    nextIsTier2: false, tierLabel: "第2希望",
  });
  assert(!!after && /送付完了の合図のあと/.test(after.next) && !/^次は すずきさん/.test(after.next), "第2希望のあと・完了なしは合図待ち next=" + after?.next);
  const afterDone = formatBulkPanelGrasp({
    total: 4, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "リセットを押す最中", resetPos: "post_send",
    nextIsTier2: false, tierLabel: "第2希望", doneTier: "第2希望", doneCount: 3,
  });
  assert(!!afterDone && /第2希望が完了/.test(afterDone.next) && /次は すずきさん/.test(afterDone.next), "第2希望の完了のあとは次のお客さん next=" + afterDone?.next);
  console.log("  ✓ 第2希望のつぎOK");
}

// ★ 2.8.329 実測 #1677: 枠に「handoff」がそのまま出た。英字だけの段名は出さない
console.log("■ 英字の段名を出さない");
{
  for (const raw of ["handoff", "list_done", "ready_next", "next_clear", "zzz_unknown"]) {
    const r = formatBulkPanelGrasp({ total: 2, index: 1, currentName: "てん", nextName: "やまだ", currentAction: raw });
    assert(!!r && !/[a-z]{3,}/.test(r.now + r.next + r.grasp), raw + " が出た now=" + r?.now + " grasp=" + r?.grasp);
  }
  console.log("  ✓ 出ない");
}

// 拡張の写し（bulk-panel-grasp.js）が TS と同じ文を返す
console.log("■ JS の写しが同じ文");
{
  const src = readFileSync(join(process.cwd(), "chrome-extension/bulk-panel-grasp.js"), "utf8");
  const sandbox: Record<string, unknown> = {};
  new Function("window", "module", src)(sandbox, undefined);
  const js = (sandbox as { AxlxBulkPanelGrasp?: { formatBulkPanelGrasp: typeof formatBulkPanelGrasp; guardBulkNextMove: typeof guardBulkNextMove } }).AxlxBulkPanelGrasp;
  assert(!!js, "写しが読めない");
  const cases = [
    { total: 3, index: 2, currentName: "たなか", nextName: "すずき", currentAction: "リセットを押す最中", resetPos: "pre_fill" },
    { total: 3, index: 2, currentName: "たなか", nextName: "すずき", currentAction: "リセットを押す最中", resetPos: "post_send" },
    { total: 3, index: 2, currentName: "たなか", nextName: "すずき", currentAction: "リセットを押す最中", resetPos: "post_send", doneTier: "第1希望", doneCount: 5 },
    { total: 1, index: 1, currentName: "合成客B", currentAction: "リセットを押す最中", nextMove: "空を確かめてから次へ", waitingFor: "リセット" },
    { total: 2, index: 1, currentName: "てん", nextName: "やまだ", nextMove: "条件を1つずつ入れる" },
    { total: 2, index: 1, currentName: "てん", nextName: "やまだ", currentAction: "handoff" },
    { total: 5, index: 1, currentName: "はるか", nextName: "いんにー", currentAction: "リセット後に空を確かめている最中", resetPos: "pre_fill", tierLabel: "第2希望", lastSearch: { name: "はるか", tier: "第1希望", summary: "広げて・1K", count: 24 } },
    { total: 4, index: 1, currentName: "たなか", nextName: "すずき", currentAction: "リセットを押す最中", resetPos: "post_send", nextIsTier2: true, nextMove: "空を確かめてから第2希望へ" },
    { total: 2, index: 1, currentName: "てん", nextName: "やまだ", nextMove: "次の間取を外す", taskNow: "間取外:2LDK" },
    { total: 4, index: 1, currentName: "たなか", nextName: "すずき", currentAction: "リセットを押す最中", resetPos: "post_send", nextIsTier2: false, tierLabel: "第2希望" },
    { total: 4, index: 1, currentName: "たなか", nextName: "すずき", currentAction: "リセットを押す最中", resetPos: "post_send", nextIsTier2: false, tierLabel: "第2希望", doneTier: "第2希望", doneCount: 3 },
    { total: 2, index: 2, currentName: "やまだ", nextName: "", doneTier: "第1希望", doneCount: 5, nextIsTier2: false, nextMove: "一括完了" },
    { total: 2, index: 2, currentName: "やまだ", nextName: "", doneTier: "第1希望", doneCount: 5, nextIsTier2: false, nextMove: "条件を1つずつ入れる" },
  ];
  for (const c of cases) {
    const a = JSON.stringify(formatBulkPanelGrasp(c));
    const b = JSON.stringify(js!.formatBulkPanelGrasp(c));
    assert(a === b, "TS と JS が違う\n TS=" + a + "\n JS=" + b);
  }
  const guardCases: Array<[string | null, string | null, boolean | null]> = [
    ["リセットで空にして次のお客さんへ", "", false],
    ["リセットで空にして次へ", "", false],
    ["次客へ切り替える", "", false],
    ["新しいお客さんの条件を1つずつ入れる", "", false],
    ["一括完了", "", false],
    ["空を確かめてから第2希望へ", "", true],
    ["検索を押す", "", false],
    ["リセットで空にして次のお客さんへ", "やまだ", false],
    [null, "", false],
  ];
  for (const gc of guardCases) {
    const a = guardBulkNextMove(gc[0], gc[1], gc[2]);
    const b = js!.guardBulkNextMove(gc[0], gc[1], gc[2]);
    assert(a === b, "guardBulkNextMove TS と JS が違う\n TS=" + a + "\n JS=" + b);
  }
  console.log("  ✓ 同じ");
}

console.log("■ キューから");
{
  const g = bulkGraspFromQueue(["てん", "やまだ", "すずき"], 1);
  assert(g.index === 2 && g.currentName === "やまだ" && g.nextName === "すずき", JSON.stringify(g));
  console.log("  ✓ キューOK");
}

console.log("■ 拡張配線");
{
  const bulk = readFileSync(join(process.cwd(), "chrome-extension/bulk-dl.js"), "utf8");
  const bg = readFileSync(join(process.cwd(), "chrome-extension/background.js"), "utf8");
  const man = JSON.parse(readFileSync(join(process.cwd(), "chrome-extension/manifest.json"), "utf8"));
  assert(String(man.version) >= "2.8.219", "ver");
  assert(bulk.includes("axlx-grasp") && bulk.includes("_applyBulkGrasp"), "panel grasp");
  assert(bulk.includes("axlx-bulk-grasp"), "message");
  assert(bg.includes("_publishBulkGrasp") && bg.includes("bulk-panel-grasp.js"), "bg publish");
  assert(String(man.content_scripts || "").includes("bulk-panel-grasp.js") ||
    JSON.stringify(man).includes("bulk-panel-grasp.js"), "manifest loads grasp js");
  console.log("  ✓ 配線OK");
}

console.log("bulk-panel-grasp.test OK");
