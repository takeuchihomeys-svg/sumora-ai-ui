/**
 * 直す前に「前提と流れ」を出す道具（2.8.319 の後の土台強化）。
 *   竹内さん 2026-11-27「なんで改善する際に前提や流れを理解せずに変更したのか／根本的な部分を理解して改善できる仕組みを」
 *
 * 使い方（拡張の流れ・手順書・パネルの言葉を直す前に必ず）:
 *   npx tsx --env-file=.env.local scripts/change-premise.ts --area=list     # 一覧（並べ替え→物件取得→次頁→客完了）
 *   npx tsx --env-file=.env.local scripts/change-premise.ts --area=reset    # リセット→次客
 *   npx tsx --env-file=.env.local scripts/change-premise.ts --area=all      # お客さん1人ぶんの全部
 *   npx tsx --env-file=.env.local scripts/change-premise.ts --check         # 地図の形・手順書の③④・パネルの言葉（終了コード 0/1）
 *
 * 出す物: ① 流れの地図（順に行う手／分かれ道／合流）と、コードの目印の場所（ファイル:行）
 *         ①e 待ちの鎖（LOOP_WAITS・1段ずらすと全体がずれる）※reset/all
 *         ② その場面の決まり（AUTO_RULES）③ 理解の書面（形〜連鎖）④ 設計知見
 *         ⑥ 深く考える・原因発見（症状の層→時計・見送り門→本質→連鎖）※毎回
 *         ⑦ 改善完了→拡張が最新になるまで（ext-release→main取込→--all→再読込→ext-reflect-ready）※毎回
 * ここに出た「形」を読まずに、手順書の文や番号を足さない。
 * 竹内さん 2026-12-07「本質から直し／連鎖影響も確認／全部連動」— 表面1か所だけの修正はしない。
 * 竹内さん 2026-12-07「深く考える／本質を見つけられる／影響がわかる／原因が見つけられる仕組み」— ⑤の前に層と門を洗う。
 * 竹内さん 2026-12-07「更新したら最新になるように／ボトルネック残存も確認／仕組みとして」— 直しだけで止めず⑦まで閉じる。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOOP_FLOW_NODES, LOOP_INTERRUPTS, LOOP_WAITS, checkFlowMap, checkInterrupts, checkListPlaybookStrength, checkPanelWords, checkWaits, panelPhases, branchesOf, flowNode, type FlowNode } from "../app/lib/loop-flow-map";
import { AUTO_RULES } from "../app/lib/auto-procedure-rules";
import { PLAYBOOK_LIST_AD_SORT_STEPS } from "../app/lib/action-playbook";
import { RESET_AFTER_PRESS_CHAIN, RESET_EMPTY_CHECK_RANGE, RESET_WAIT_RANGE } from "../app/lib/reset-facts";
import { renderDeepCauseChecklist } from "../app/lib/deep-cause-checklist";
import { checkPanelNowClosure, renderPanelNowClosureGuide } from "../app/lib/panel-now-closure";
import { checkUpstreamBottlenecksInCode, renderUpstreamSweepGuide } from "../app/lib/layer-upstream-sweep";
import { checkImproveLinkCoverage, checkImproveUntilDoneWiring, renderImproveUntilDoneGuide } from "../app/lib/improve-until-done";

const args = process.argv.slice(2);
const arg = (k: string) => (args.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);

if (args.includes("--check")) {
  const p = checkFlowMap();
  const s = checkListPlaybookStrength(PLAYBOOK_LIST_AD_SORT_STEPS);
  const pw = checkPanelWords();
  const deepSrc = readFileSync(join(process.cwd(), "app/lib/deep-cause-checklist.ts"), "utf8");
  const deepOk = /DEEP_CAUSE_QUESTIONS/.test(deepSrc) && /DEEP_CAUSE_LAYERS/.test(deepSrc) && /renderDeepCauseChecklist/.test(deepSrc);
  const reflectSrc = readFileSync(join(process.cwd(), "scripts/ext-reflect-ready.ts"), "utf8");
  const reflectOk = /昔のボトルネック/.test(reflectSrc) && /search_audits/.test(reflectSrc) && /origin\/main/.test(reflectSrc) && /ext-reflect-bottlenecks/.test(reflectSrc);
  const releaseSrc = readFileSync(join(process.cwd(), "scripts/ext-release.ts"), "utf8");
  const releaseOk = /ext-reflect-ready\.ts/.test(releaseSrc) && /■ ⑪|⑪ /.test(releaseSrc);
  const bnSrc = readFileSync(join(process.cwd(), "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
  const bnOk = /EXT_REFLECT_BOTTLENECKS/.test(bnSrc) && /findMissingBottleneckFixes/.test(bnSrc) && /auditBad/.test(bnSrc);
  const discSrc = readFileSync(join(process.cwd(), "app/lib/ext-gap-discover.ts"), "utf8");
  const discOk = /discoverGapsFromAudits/.test(discSrc) && /AUDIT_SYMPTOM_WATCHERS/.test(discSrc) && /scaffoldBottleneckLine/.test(discSrc);
  const bestSrc = readFileSync(join(process.cwd(), "scripts/ext-improve-best.ts"), "utf8");
  const bestOk =
    /ext-improve-best|discoverGapsFromAudits/.test(bestSrc) &&
    /findMissingBottleneckFixes/.test(bestSrc) &&
    /checkPanelNowClosure/.test(bestSrc) &&
    /checkUpstreamBottlenecksInCode|planUpstreamSweep/.test(bestSrc);
  const closureSrc = readFileSync(join(process.cwd(), "app/lib/panel-now-closure.ts"), "utf8");
  const closureOk = /checkPanelNowClosure/.test(closureSrc) && /PANEL_NOW_WRITERS/.test(closureSrc);
  const upSrc = readFileSync(join(process.cwd(), "app/lib/layer-upstream-sweep.ts"), "utf8");
  const upOk = /planUpstreamSweep/.test(upSrc) && /checkUpstreamBottlenecksInCode/.test(upSrc) && /BOTTLENECK_LAYER/.test(upSrc);
  const verifySrc = readFileSync(join(process.cwd(), "app/lib/ext-latest-improve-verify.ts"), "utf8");
  const verifyScriptOk = (() => {
    try {
      return /LATEST_IMPROVE_GATES/.test(readFileSync(join(process.cwd(), "scripts/ext-verify-latest-improve.ts"), "utf8"));
    } catch {
      return false;
    }
  })();
  const verifyOk =
    /LATEST_IMPROVE_GATES/.test(verifySrc) &&
    /evaluateLatestVerify/.test(verifySrc) &&
    /now-wait-sync-v28335/.test(verifySrc) &&
    /layer-upstream-sweep-v28335/.test(verifySrc) &&
    /panel-now-closure-v28335/.test(verifySrc) &&
    verifyScriptOk;
  const softRulesOk = (() => {
    try {
      const r = readFileSync(join(process.cwd(), "app/lib/now-wait-sync-rules.ts"), "utf8");
      return /NOW_PRESS_SOFT_MIN_MS\s*=\s*50_000/.test(r) && /softSyncTargetId/.test(r);
    } catch {
      return false;
    }
  })();
  const parityOk = (() => {
    try {
      const p = readFileSync(join(process.cwd(), "app/lib/improve-parity-with-claude.ts"), "utf8");
      return /IMPROVE_PARITY_ITEMS/.test(p) && /checkImproveParityWiringGaps/.test(p) && /supervisor-talk/.test(p);
    } catch {
      return false;
    }
  })();
  const untilGaps = (() => {
    try {
      return [
        ...checkImproveUntilDoneWiring({
          canon: readFileSync(join(process.cwd(), "app/lib/improve-until-done.ts"), "utf8"),
          script: readFileSync(join(process.cwd(), "scripts/improve-until-done.ts"), "utf8"),
          premise: readFileSync(join(process.cwd(), "scripts/change-premise.ts"), "utf8"),
          rules: readFileSync(join(process.cwd(), ".cursor/rules/sumora-ai-ui.mdc"), "utf8"),
          claude: readFileSync(join(process.cwd(), "CLAUDE.md"), "utf8"),
          best: readFileSync(join(process.cwd(), "scripts/ext-improve-best.ts"), "utf8"),
          deep: readFileSync(join(process.cwd(), "app/lib/deep-cause-checklist.ts"), "utf8"),
        }),
        ...checkImproveLinkCoverage({
          linkTest: readFileSync(join(process.cwd(), "tests/chrome-extension/bulk-tier-link-v28389.test.js"), "utf8"),
          graspTest: readFileSync(join(process.cwd(), "tests/chrome-extension/bulk-tier-done-grasp-v28388.test.js"), "utf8"),
          chainTest: readFileSync(join(process.cwd(), "tests/chrome-extension/bulk-tier2-chain-v28387.test.js"), "utf8"),
          sim: readFileSync(join(process.cwd(), "tests/chrome-extension/lib/bulk-sim.js"), "utf8"),
        }),
      ];
    } catch {
      return ["improve-until-done の配線ファイルが読めない"];
    }
  })();
  const deepQ9 = /ボトルネックとなる前まで/.test(deepSrc);
  const nowGaps = checkPanelNowClosure({
    bulkDl: readFileSync(join(process.cwd(), "chrome-extension/bulk-dl.js"), "utf8"),
    graspJs: readFileSync(join(process.cwd(), "chrome-extension/bulk-panel-grasp.js"), "utf8"),
    graspTs: readFileSync(join(process.cwd(), "app/lib/bulk-panel-grasp.ts"), "utf8"),
  });
  const deepQ8 = /いまの書き手・潰し手/.test(deepSrc);
  const upCodeBundle = {
    background: readFileSync(join(process.cwd(), "chrome-extension/background.js"), "utf8"),
    page: readFileSync(join(process.cwd(), "chrome-extension/page-script.js"), "utf8"),
    map: readFileSync(join(process.cwd(), "app/lib/loop-flow-map.ts"), "utf8"),
    "bulk-dl": readFileSync(join(process.cwd(), "chrome-extension/bulk-dl.js"), "utf8"),
    "deep-cause": deepSrc,
    "search-audit": readFileSync(join(process.cwd(), "chrome-extension/search-audit.js"), "utf8"),
  };
  const upGaps = checkUpstreamBottlenecksInCode("settle_empty", upCodeBundle);
  if (p.length || s.length || pw.length || !deepOk || !deepQ8 || !deepQ9 || !reflectOk || !releaseOk || !bnOk || !discOk || !bestOk || !closureOk || !upOk || !verifyOk || !softRulesOk || !parityOk || nowGaps.length || upGaps.length || untilGaps.length) {
    if (pw.length) console.log("❌ パネルの言葉が地図と合っていない:\n  - " + pw.join("\n  - "));
    if (p.length) console.log("❌ 流れの地図に問題:\n  - " + p.join("\n  - "));
    if (s.length) console.log("❌ 手順書の手が地図より弱い:\n  - " + s.join("\n  - "));
    if (!deepOk) console.log("❌ 深く考える正本（app/lib/deep-cause-checklist.ts）が欠けている");
    if (!deepQ8) console.log("❌ 深く考えるに Q8（いまの書き手・潰し手）が無い");
    if (!deepQ9) console.log("❌ 深く考えるに Q9（ボトルネックとなる前まで）が無い");
    if (!reflectOk) console.log("❌ 最新点検（scripts/ext-reflect-ready.ts）が欠けている／ボトルネック正本・監査・main の関所が無い");
    if (!releaseOk) console.log("❌ ext-release に ext-reflect-ready／⑪ が無い");
    if (!bnOk) console.log("❌ ボトルネック正本（auditBad 付き）が欠けている");
    if (!discOk) console.log("❌ 抜け発見正本（app/lib/ext-gap-discover.ts）が欠けている");
    if (!bestOk) console.log("❌ 最善チェック（scripts/ext-improve-best.ts）が欠けている／いま閉じ・前段ウォーク未配線");
    if (!closureOk) console.log("❌ いま閉じ正本（app/lib/panel-now-closure.ts）が欠けている");
    if (!upOk) console.log("❌ 前段ウォーク正本（app/lib/layer-upstream-sweep.ts）が欠けている");
    if (!verifyOk) console.log("❌ 最新改善の一括試験（ext-latest-improve-verify／ext-verify-latest-improve）が欠けている");
    if (!softRulesOk) console.log("❌ 軟保険の契約正本（now-wait-sync-rules.ts）が欠けている");
    if (!parityOk) console.log("❌ Cursor×Claude 改善完了線の抜け点検（improve-parity-with-claude.ts）が欠けている");
    if (nowGaps.length) console.log("❌ 枠のいまチャネルが閉じていない:\n  - " + nowGaps.join("\n  - "));
    if (upGaps.length) console.log("❌ 症状層の前段ボトルネックが閉じていない:\n  - " + upGaps.join("\n  - "));
    if (untilGaps.length) console.log("❌ 原因のあと改善まで閉じる土台が欠けている:\n  - " + untilGaps.join("\n  - "));
    process.exit(1);
  }
  console.log("✅ 流れの地図の形は正しい。手順書の③④は地図の完了の文をそのまま載せている。パネルの言葉は地図と合っている。深く考える・反映鎖・抜け発見・いま閉じ・前段ウォーク・最新改善試験・Claude完了線突合（improve-best）・原因のあと改善まで閉じる土台あり");
  process.exit(0);
}

const AREAS: Record<string, { ids: string[]; scenes: string[]; kb: string }> = {
  list: { ids: ["sort", "list_press", "b_all_sent_next", "b_all_sent_last", "b_zero", "customer_done"], scenes: ["list", "next"], kb: "一覧 全部送付済み 次ページ 0件 客完了" },
  reset: { ids: ["customer_done", "reset_front", "reset", "b_reset_late", "b_reset_insure", "b_reset_stop", "api_reload", "b_api_skip", "fill"], scenes: ["clear", "switch"], kb: "改善は本質から連鎖影響を確認して全部連動 リセット 次客" },
  all: { ids: LOOP_FLOW_NODES.map((n) => n.id), scenes: ["clear", "switch", "cond", "search", "list", "next"], kb: "改善は本質から連鎖影響を確認して全部連動 お客さん1人ぶんの流れ" },
};
const area = arg("area") || "all";
const def = AREAS[area];
if (!def) { console.log("--area は list / reset / all"); process.exit(2); }

const root = process.cwd();
const cache: Record<string, string[]> = {};
function whereIs(n: FlowNode): string {
  const f = n.evidence.file;
  cache[f] ??= readFileSync(join(root, "chrome-extension", f), "utf8").split(/\r?\n/);
  const i = cache[f].findIndex((l) => l.includes(n.evidence.token));
  return i >= 0 ? `chrome-extension/${f}:${i + 1}（${n.evidence.token}）` : `⚠ ${f} に ${n.evidence.token} が無い`;
}
const KIND_JA: Record<string, string> = { step: "順に行う手", branch: "分かれ道（順に行う手ではない）", join: "合流点", stop: "止まり（次の手へ行かない）" };

console.log(`■ ① 流れの地図（${area}）\n`);
for (const id of def.ids) {
  const n = flowNode(id)!;
  const kids = branchesOf(n.id);
  console.log(`・${n.id}［${KIND_JA[n.kind]}］${n.label}`);
  if (n.when) console.log(`    いつ: ${n.when}`);
  if (n.parent) console.log(`    親の手: ${n.parent}`);
  console.log(`    次: ${n.next.join(" / ") || "（なし）"}${kids.length ? `   分かれ道: ${kids.map((k) => k.id).join(", ")}` : ""}`);
  console.log(`    コード: ${whereIs(n)}`);
  console.log(`    点検の印: ${n.audit.join(", ") || "（なし）"}`);
  if (n.note) console.log(`    補足: ${n.note}`);
}
const prob = checkFlowMap();
console.log(prob.length ? `\n❌ 地図に問題:\n  - ${prob.join("\n  - ")}` : "\n✅ 地図の形は正しい（分かれ道は全部 客完了→リセットへ合流）");

// 割り込み（どの段でも起きうる回復）。流れの途中の分岐ではなく、ここに別に並ぶ
console.log(`\n■ ①b 割り込み（どの段からも起きうる・止まった段へ戻って続ける）\n`);
for (const i of LOOP_INTERRUPTS) {
  console.log(`・${i.id} ${i.label}`);
  console.log(`    どの段で: ${i.applies}　／　起きた後: ${i.resume}`);
  console.log(`    コード: chrome-extension/${i.evidence.file}（${i.evidence.token}）　実測: ${i.seen}`);
}
const probI = checkInterrupts();
if (probI.length) console.log(`❌ 割り込みに問題:\n  - ${probI.join("\n  - ")}`);

if (area === "list" || area === "all") {
  console.log("\n■ ①c 手順書の一覧の手（地図の文が③④に載っているか）\n");
  for (const step of PLAYBOOK_LIST_AD_SORT_STEPS) console.log("・" + step);
  const weak = checkListPlaybookStrength(PLAYBOOK_LIST_AD_SORT_STEPS);
  console.log(weak.length ? "\n❌ 手順書の手が地図より弱い:\n  - " + weak.join("\n  - ") : "\n✅ ③④は地図の完了の文をそのまま載せている（決まり1行だけでは終わっていない）");
}

// パネル（拡張の枠の「いま／つぎ」）。正本は地図の panel。直す時は 地図 → npx tsx scripts/gen-panel-words.ts → 試験
console.log("\n■ ①d パネルの言葉（拡張の枠の「いま／つぎ」・正本は地図の panel）\n");
for (const p of panelPhases()) {
  console.log(`・${p.phase}［${p.nodeId}］いま「${p.now}」／つぎ「${p.next}」　次の段: ${p.then.join(", ")}${p.switchTo ? `　押した時点で ${p.switchTo} の言葉へ` : ""}`);
}
for (const n of LOOP_FLOW_NODES.filter((x) => x.noPanel && def.ids.includes(x.id))) console.log(`・（${n.id} は専用の言葉なし）${n.noPanel}`);
const probP = checkPanelWords();
console.log(probP.length ? "\n❌ パネルの言葉に問題:\n  - " + probP.join("\n  - ") : "\n✅ パネルの言葉は地図と合っている。直したら: 地図の panel → npx tsx scripts/gen-panel-words.ts → 試験 panel-from-flow-map");

console.log(`\n■ ② この場面の決まり（AUTO_RULES・scene = ${def.scenes.join("/")}）\n`);
for (const r of AUTO_RULES.filter((x) => def.scenes.includes(x.scene))) {
  console.log(`・${r.id}（${r.since}）${String(r.text).replace(/\s+/g, " ").slice(0, 90)}…`);
}

if (area === "reset" || area === "all") {
  console.log("\n■ ①e 待ちの鎖（LOOP_WAITS＝秒数の正本・1段ずらすと枠・決まり・手順書が全部ずれる）\n");
  for (const w of LOOP_WAITS) {
    const sec = w.minMs === w.maxMs ? `${Math.round(w.minMs / 1000)}秒` : `${Math.round(w.minMs / 1000)}〜${Math.round(w.maxMs / 1000)}秒`;
    console.log(`・${w.id}［${w.nodeId}］${sec}　${w.label}`);
  }
  const badW = checkWaits();
  console.log(badW.length ? "\n❌ 待ちの地図に問題:\n  - " + badW.join("\n  - ") : "\n✅ 待ちの形は正しい");
  console.log(`  正本の文（reset-facts）: 押したあと「${RESET_AFTER_PRESS_CHAIN}」`);
  console.log(`  settle=${RESET_WAIT_RANGE}／empty_check=${RESET_EMPTY_CHECK_RANGE}`);
  console.log("  連鎖の当て先: background の ms → WAIT_WORDS（gen-panel-words）→ AUTO_RULES → PLAYBOOK_EXTRA_GUIDES → search-audit KEEP/RULE → 試験 reset-facts-single-source / wait-words-from-map");
  console.log("  ⚠ 表面だけ（コードの秒だけ・手順書の1行だけ）直さない。正本を直してから全部連動させる（2026-12-07）。");
}

console.log(`
■ ③ 理解の書面（直す前に書く・曖昧なら竹内さんに1つだけ聞く）
  1. 形: 今回の変更は 順に行う手／分かれ道（どの手の？）／繰り返し／合流 のどれか。（上の地図のどこ？）
  2. 前提: その手の前と後は何か。入口（どこから来る）と出口（どこへ行く）。例外（最初の客・最後の客・失敗）は？
  3. 入れ物: 手順書・パネル・点検の入れ物（文字の一列／next が1つ）は、その形を表せるか。表せないなら入れ物を先に直す。
     パネルの言葉も地図の panel から作る（①d）。手を足したら panel か noPanel（理由）を地図に書く。
  4. 言い直し: 竹内さんの言葉を、自分の言葉で言い直して合っているか。ずれる所があれば1つ聞く。
  5. 本質と連鎖（2026-12-07）: 直す正本は何か。その1段をずらすと何が全部ずれるか（コード／決まり／手順書／枠／点検／試験）。全部連動するまで完了にしない。表面1か所だけのパッチは禁止。
  ※ 流れを変える時は、コードや手順書の文より先に app/lib/loop-flow-map.ts を直す（手順書の④から先は地図から作られる）。待ち秒は LOOP_WAITS／reset-facts が正本。
  ※ ⑤の前に下の⑥（層・時計・見送り門）を埋める。層を決めずに連鎖だけやると取りこぼす。
`);

console.log(renderDeepCauseChecklist({ area }));

if (area === "reset" || area === "all") {
  console.log("");
  console.log(renderPanelNowClosureGuide());
  const nowGapsLive = checkPanelNowClosure({
    bulkDl: readFileSync(join(process.cwd(), "chrome-extension/bulk-dl.js"), "utf8"),
    graspJs: readFileSync(join(process.cwd(), "chrome-extension/bulk-panel-grasp.js"), "utf8"),
    graspTs: readFileSync(join(process.cwd(), "app/lib/bulk-panel-grasp.ts"), "utf8"),
  });
  console.log(nowGapsLive.length
    ? "\n❌ いまチャネルが閉じていない（直す／直した直後に必ず緑）:\n  - " + nowGapsLive.join("\n  - ")
    : "\n✅ いまチャネル（書き手・潰し手・待ち表）は閉じている");

  console.log("");
  console.log(renderUpstreamSweepGuide("settle_empty"));
  const upLive = checkUpstreamBottlenecksInCode("settle_empty", {
    background: readFileSync(join(process.cwd(), "chrome-extension/background.js"), "utf8"),
    page: readFileSync(join(process.cwd(), "chrome-extension/page-script.js"), "utf8"),
    map: readFileSync(join(process.cwd(), "app/lib/loop-flow-map.ts"), "utf8"),
    "bulk-dl": readFileSync(join(process.cwd(), "chrome-extension/bulk-dl.js"), "utf8"),
    "deep-cause": readFileSync(join(process.cwd(), "app/lib/deep-cause-checklist.ts"), "utf8"),
    "search-audit": readFileSync(join(process.cwd(), "chrome-extension/search-audit.js"), "utf8"),
  });
  console.log(upLive.length
    ? "\n❌ 前段ボトルネックが開いたまま:\n  - " + upLive.join("\n  - ")
    : "\n✅ 症状層（settle_empty）の前までの bn はコードに残っている");
}

console.log(`
■ ④ 設計知見を引く
  npx tsx --env-file=.env.local scripts/kb.ts --q="${def.kb}" --max-p=1
  npx tsx --env-file=.env.local scripts/kb.ts --q="直す前に前提と流れを理解する 流れの地図"
  npx tsx --env-file=.env.local scripts/kb.ts --q="改善は本質から連鎖影響を確認して全部連動" --max-p=1
  npx tsx --env-file=.env.local scripts/kb.ts --q="深く考える 本質 層 時計 見送り いま 潰し手" --max-p=1
  npx tsx --env-file=.env.local scripts/kb.ts --q="拡張 再読込 最新 反映 ボトルネック" --max-p=1
`);

console.log(`
■ ⑦ 改善完了→拡張が最新になるまで（ここまで閉じて初めて「更新した」）
  なぜ今まで足りなかったか: 再読込＝このPCのディスクだけ／push・attach・main取込が抜けても「更新した」つもりになれた／監査版とボトルネック残存を見なかった。
  1. npx tsx --env-file=.env.local scripts/ext-release.ts
  2. ⑥ NG なら: git fetch origin main && git merge origin/main（衝突を直してから再点検）
  3. 竹内さん OK の後: npx tsx --env-file=.env.local scripts/ext-release.ts --all
  4. chrome 再読込 → 自動2客以上 → check-playbook-sync ＋
     npx tsx --env-file=.env.local scripts/ext-reflect-ready.ts --fix=<版> --audit-hours=2
  5. 抜けを見つける（最善）: npx tsx --env-file=.env.local scripts/ext-improve-best.ts --hours=48
     → 当たったら層を⑥で決め、直して bottlenecks に1行（--scaffold）。auditBad も書く。
  ※ 反映済みと言う前に: ディスク版一致・監査 ext_version＝版・C（昔のボトルネック）が緑。
`);

// ⑧ 原因のあと、改善まで閉じる（原因の報告で止めない）
console.log("");
console.log(renderImproveUntilDoneGuide());
