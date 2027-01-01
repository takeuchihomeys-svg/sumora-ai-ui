/**
 * 2.8.385: 送付の途中で裏が落ちても、第1希望が足りなければ同じ客の第2希望へ進む。
 *   本番 12/23 #1781: 第1希望・送れた2・検索19・finished。段は2・線5。
 *   送付完了の直後に回が閉じ、第2希望の回は始まらず、入れる前のリセットが繰り返された。
 *   線の5と段の作り方は変えない。第2希望の前に次のお客さんへ飛ばさない。
 *   node tests/chrome-extension/bulk-handoff-reset-repeat-v28385.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const bulkDl = read("chrome-extension/bulk-dl.js");
const rules = read("app/lib/auto-procedure-rules.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");
const tiers = read("chrome-extension/condition-tiers-ext.js");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ bulk-handoff-reset-repeat-v28385");
ok("版 ≥2.8.385", man.version >= "2.8.385");
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

const g = {};
vm.runInNewContext(tiers, { self: g, module: { exports: {} }, console });
const CT = g.AxlxConditionTiers;
const base = { rank: 1, hasRetry: true, minResults: 5, countUnknown: false, alreadyTier2: false };
const sent2 = CT.decideRetry(Object.assign({}, base, { sentCount: 2, searchCount: 19 }));
ok("第1希望で送れた2 → 第2希望（検索19では見ない）", sent2.needTier2 && sent2.branch === "tier2" && sent2.countFrom === "sent");
ok("線は5のまま", !CT.decideRetry(Object.assign({}, base, { sentCount: 5 })).needTier2);

const batchFn = bg.slice(bg.indexOf("function _auditOnBatchDone"), bg.indexOf("function _auditOnBatchDone") + 1800);
ok("一括の送付完了では回をすぐ閉じない",
  /if \(run\.trigger === "bulk_manual"\) return;/.test(batchFn)
  && batchFn.indexOf('if (run.trigger === "bulk_manual") return;') < batchFn.indexOf('if (run.trigger === "single" || run.restored'));
ok("送付済みの回は loop_lost にしない（送付完了の合図 batch_done が正本）",
  /送付済みのあと一括ループが途切れていた/.test(bg)
  && /var sentDone = !!\(r\.result && r\.result\.batch_done\)/.test(bg)
  && /res\.batch_done = true;/.test(batchFn));

ok("1人目の再開でも、この客のリセット済みなら入れる前に押さない",
  /_thisResetOkPre = await _thisCidResetOk/.test(bg)
  && /if \(_thisResetOkPre\) _prevResetOk = true/.test(bg)
  && /else if \(_thisResetOkPre && !_dirtyBeforeApi\)/.test(bg)
  && /この客のリセットが空と確かめ済み（第2希望もそのまま入れる）/.test(bg));
ok("前客のリセット済みも session の印で見る",
  /_prevOkFill = await _thisCidResetOk/.test(bg));
ok("第2希望の入れ前も、この客のリセット済みなら押さない",
  /_t2ResetOk = await _thisCidResetOk/.test(bg));

ok("リセット中は見張りがまた起こさない",
  /handoff_reset_wait/.test(bulkDl)
  && /pre_fill_reset\|post_send_clear/.test(bulkDl));
ok("状態の問い合わせは session の段を読む",
  /裏が起き直すと段の記憶が空/.test(bg)
  && /chrome\.storage\.session\.get\("axlx_bulk_phase"\)/.test(bg));
ok("リセットで止めたあとは再開しない",
  /function _resetStopNotify[\s\S]{0,220}batchStopRequested: true/.test(bg)
  && /reason: "stopped"/.test(bg));
ok("第2希望のリセットでは枠に第2希望と出す",
  /空を確かめてから第2希望の条件を読み直して入れる/.test(bg));

ok("キックは第2希望なら同じ客のまま",
  /start = \(_finPlan\.finished && _finPlan\.needTier2\) \? idx : \(idx \+ 1\)/.test(bg));
ok("手順書は裏が落ちてもリセットを繰り返さないと言う",
  /この客のリセットが済んでいれば、入れる前のリセットは繰り返さない/.test(rules));

ok("bn と層", /bulk_handoff_reset_repeat/.test(bn) && /bulk_handoff_reset_repeat:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /bulk-handoff-reset-repeat-v28385\.test\.js/.test(verify));
ok("取りこぼし型", /入れる前のリセットを繰り返し、第2希望の検索が始まらなかった（2\.8\.385）/.test(deep));

if (fail) {
  console.log("NG " + fail);
  process.exit(1);
}
console.log("OK");
