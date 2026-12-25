/**
 * 2.8.384: 一括は第1希望→（足りなければ）第2希望→次のお客さん。
 *   本番 12/23 #1779 個別・送れた3・検索5・第2希望なし。その後 #1780 が同じ客を第1希望から再開（batch_done_no_loop）。
 *   印は session の1人分・20分。手順書の連続ループは第2希望の分かれ道を書いていなかった。
 *   線の5と段の作り方は変えない。
 *   node tests/chrome-extension/bulk-tier2-handoff-v28384.test.js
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
const map = read("app/lib/loop-flow-map.ts");
const playbook = read("app/lib/action-playbook.ts");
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

console.log("■ bulk-tier2-handoff-v28384");
ok("版 ≥2.8.384", man.version >= "2.8.384");
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

const g = {};
vm.runInNewContext(tiers, { self: g, module: { exports: {} }, console });
const CT = g.AxlxConditionTiers;
const base = { rank: 1, hasRetry: true, minResults: 5, countUnknown: false, alreadyTier2: false };

const t1 = CT.decideRetry(Object.assign({}, base, { sentCount: 3, searchCount: 5 }));
ok("第1希望で送れた3 → 第2希望", t1.needTier2 && t1.branch === "tier2" && t1.countFrom === "sent");
const t2 = CT.decideRetry(Object.assign({}, base, { rank: 2, alreadyTier2: true, sentCount: 1 }));
ok("第2希望のあと → 繰り返さない", !t2.needTier2 && t2.branch === "already_tier2");
const t5 = CT.decideRetry(Object.assign({}, base, { sentCount: 5, searchCount: 9 }));
ok("第1希望で送れた5 → 次のお客さん（第2希望にしない）", !t5.needTier2 && t5.branch === "enough");
ok("線は5のまま", CT.decideRetry(Object.assign({}, base, { sentCount: 4 })).needTier2
  && !CT.decideRetry(Object.assign({}, base, { sentCount: 5 })).needTier2);

ok("一括ループは第2希望のあと次客へ進む印を残す",
  /_stampLastSearchDone\(String\(_bc\.id\), _bulkPropN, 2\)/.test(bg)
  && /第2希望が終わった→次のお客さんへ/.test(bg)
  && /handledCids: _bulkHandledCidsWith\(String\(_bc\.id\)\)/.test(bg));
ok("再開は済んだ第1希望が足りなければ第2希望から",
  /if \(_finRank\.finished && _finRank\.needTier2\) _startRank = 2/.test(bg)
  && /_bulkKick\(/.test(bg)
  && /resume: true/.test(bg));
ok("個別の完了では古い一括を再開しない",
  /_doneTrig === "bulk_manual"/.test(bg) && /batch_done_no_loop/.test(bg));

ok("一括の印を local に残す",
  /axlx_bulk_tier_keep/.test(bg)
  && /function _bulkTierKeepPut/.test(bg)
  && /async function _bulkTierKeepGet/.test(bg)
  && /await _bulkTierKeepBegin\(_bornNow, _resume\)/.test(bg));
ok("session が切れても一括の印で読む",
  /_bulkTierKeepGet\(cid, "last"\)/.test(bg)
  && /_bulkTierKeepGet\(cid, "done"\)/.test(bg)
  && /_bulkTierKeepGet\(cid, "progress"\)/.test(bg)
  && /_bulkTierKeepGet\(cid, "reset"\)/.test(bg));
ok("止めてリセットで一括の印を消す",
  /"axlx_bulk_tier_keep"/.test(bg)
  && /self\._axlxBulkTierKeep = null/.test(bg)
  && /axlx_bulk_tier_keep/.test(bulkDl));
ok("個別検索では local の印を使わない（一括の bornAt が無い時は書かない）",
  /if \(!born\) return;/.test(bg));

ok("送れた件数が分かっている時は件数不明で第2希望を止めない",
  /送れた件数が分かっている時は、件数不明で第2希望を止めない/.test(bg)
  && /_unkBulk && isFinite\(Number\(_bulkPropN\)\) && Number\(_bulkPropN\) > 0/.test(bg));

ok("手順書の連続ループに第2希望の分かれ道がある",
  /第1希望で送れた件数が5未満で第2希望の段があれば/.test(rules)
  && /第2希望が終わったら、また客完了から次へ/.test(rules)
  && /⑤次のお客さんがいれば①へ戻る/.test(rules));
ok("地図の第2希望は5件と、終わったら次客を言う",
  /retry\.minResults（既定5）未満/.test(map)
  && /そのあとは次のお客さんへ移る/.test(map)
  && /件数が分からない時は第2希望へ進まない/.test(map));
ok("地図は段に家賃・エリアがあれば差し替えると言う",
  /家賃上限・エリアを差し替え/.test(map)
  && !/エリア・家賃・ピンポイント／広げては変えない/.test(map));
ok("客完了の手順は5未満なら第2希望、そのあと次客",
  /第1希望で送れた件数が retry\.minResults（既定5）未満/.test(map)
  && /そのあとは次のお客さんへ移る/.test(map));
ok("枠の言葉も5未満なら第2希望",
  /第1希望で送れた件数が5未満で第2希望があれば同じ客でもう1回/.test(page)
  && /第1希望で送れた件数が5未満で第2希望があれば同じ客でもう1回/.test(read("chrome-extension/bulk-panel-grasp.js")));
ok("手順書の作り方の番号が上がっている", Number((playbook.match(/PLAYBOOK_BUILD_V = (\d+)/) || [])[1] || 0) >= 42);
ok("受け渡しの言葉も5未満なら第2希望、終わったら次客",
  /第1希望で送れた件数が5未満で第2希望があれば/.test(playbook)
  && /第2希望が終わったら次のお客さんへ/.test(playbook));

ok("bn と層", /bulk_tier2_then_next/.test(bn) && /bulk_tier2_then_next:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /bulk-tier2-handoff-v28384\.test\.js/.test(verify));
ok("取りこぼし型", /一括の第1希望のあと第2希望へ進まず、同じ客を第1希望から繰り返していた（2\.8\.384）/.test(deep));

if (fail) {
  console.log("NG " + fail);
  process.exit(1);
}
console.log("OK");
