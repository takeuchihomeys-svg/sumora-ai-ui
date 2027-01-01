/**
 * 2.8.401 最終客のリセットで「つぎ＝一括完了」を潰さない（パネルが全員完了にならない実測 2027-01-01）
 *   node tests/chrome-extension/last-customer-done-grasp-v28401.test.js
 *
 * 実測（自動2客・2.8.400）: 最終客の送付完了で _publishHandoffNextGrasp が nextMove=一括完了 を書いた直後、
 *   _announceResetGrasp（背景）と _announcePhase/_markCustomerDoneForReset（ページ）が nextName を見ずに
 *   「空を確かめてから次のお客さんへ／次へ」で上書きし、パネルが「全員完了」にならなかった。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function assert(c, m) {
  if (!c) throw new Error("FAIL: " + m);
}

const root = path.join(__dirname, "../..");
const bg = fs.readFileSync(path.join(root, "chrome-extension/background.js"), "utf8");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");

// --- background: _announceResetGrasp は最終客（nextName なし）で「一括完了」を残す ---
const bgFn = bg.match(/function _announceResetGrasp\(phase\) \{[\s\S]*?\n\}/);
assert(!!bgFn, "bg _announceResetGrasp がある");

async function runAnnounce(grasp) {
  let published = null;
  const sandbox = {
    chrome: {
      storage: {
        session: {
          get: () => Promise.resolve({ axlx_bulk_grasp: grasp, axlx_box_live: {} }),
        },
      },
    },
    Date: { now: () => 1_700_000_000_000 },
    _publishBulkGrasp: (g) => { published = g; },
  };
  vm.createContext(sandbox);
  vm.runInContext(bgFn[0], sandbox);
  sandbox._announceResetGrasp("post_send_clear");
  await new Promise((r) => setTimeout(r, 10));
  return published;
}

(async () => {
  const last = await runAnnounce({ total: 2, index: 2, currentName: "やまだ", nextName: "", currentAction: "", nextIsTier2: false });
  assert(last && last.nextMove === "一括完了", "最終客 nextMove=" + (last && last.nextMove));
  assert(last && last.currentAction === "リセットを押す最中", "最終客でもいま=リセットは残す");

  const mid = await runAnnounce({ total: 2, index: 1, currentName: "てん", nextName: "やまだ", currentAction: "", nextIsTier2: false });
  assert(mid && mid.nextMove === "空を確かめてから次のお客さんへ", "途中客 nextMove=" + (mid && mid.nextMove));

  const tier2 = await runAnnounce({ total: 2, index: 1, currentName: "てん", nextName: "やまだ", currentAction: "", nextIsTier2: true });
  assert(tier2 && tier2.nextMove === "空を確かめてから第2希望へ", "第2希望 nextMove=" + (tier2 && tier2.nextMove));

  // すでに空確認・読み直しへ進んだ「いま」は遅れて届いた announce で押す最中へ戻さない（既存の門）
  const settled = await runAnnounce({ total: 2, index: 2, currentName: "やまだ", nextName: "", currentAction: "リセット後に空を確かめている最中", nextIsTier2: false });
  assert(settled === null, "settle 後は上書きしない");

  console.log("✓ bg 最終客は一括完了・途中客は次のお客さん・settle 後は不変");

  // --- bulk: ページ側の3箇所も最終客（nextName なし）は「一括完了」を残す ---
  const bulkMatches = bulk.match(/_bulkGraspState\.nextName \? "空を確かめてから次へ" : "一括完了"/g);
  assert(bulkMatches && bulkMatches.length >= 3, "bulk 3箇所が nextName を見る（" + (bulkMatches && bulkMatches.length) + "）");

  // 「次へ」固定（nextName を見ない）の旧形が残っていない
  assert(!/_bulkGraspState\.nextMove = _bulkGraspState\.nextIsTier2 \? "空を確かめてから第2希望へ" : "空を確かめてから次へ";/.test(bulk), "旧の次へ固定が残っている");

  // background も「次のお客さんへ」固定（nextName を見ない）の旧形が残っていない
  assert(/g\.nextName \? "空を確かめてから次のお客さんへ" : "一括完了"/.test(bg), "bg が nextName を見る");

  console.log("✓ bulk/bg の旧形（次へ固定）が残っていない");
  console.log("last-customer-done-grasp-v28401.test OK");
})().catch((e) => { console.error(e); process.exit(1); });
