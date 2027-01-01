// app/lib/__tests__/reply-match-map.test.ts — 返信の一致（reply_match_28d＝90% の数）の木（統括役・2027-01-01・台帳 #2190 ①）
//   実行: npx tsx app/lib/__tests__/reply-match-map.test.ts
//   本番の 57番（12/04〜12/31・竹内さん本人の番・見張りの判定の欄だけ＝本文・時刻・会話の id は持たない）で、
//   木の根が朝の 90% の数（68.4%＝57番中39番）と同じこと・場面ごとの外れ・約束の名前まで割った鍵・原因の当て方・
//   穴（場面の段で外れ3以上・場面の番5以上）・台本と毎朝の口のつながり・読む列（本文を読まない）を止める。
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildTree, sumMismatches, rankLeaves, holesOf, leafJa, missJaOf, MAP_ROOTS, MAP_MISS_JA, MAP_CAUSE_JA } from "../metric-map";
import { replyMatchTurnsOf, replyMatchMissOf, replyMatchCauseOf, REASON_MISS, REPLY_MATCH_OK, type ReplyMatchTreeRow } from "../reply-match-map";
import { replyMatchDaysOf } from "../../../scripts/lib/owner-model-metrics";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}${info === undefined ? "" : ` ${JSON.stringify(info)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const sortObj = (o: Record<string, unknown>) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));

// 本番の 57番（[id, 判定, 見張りの場面, ブレインの AIX, 理由, 抜けた約束, 足した約束, スタッフだけの事実の数]）
const REAL: Array<[number, string, string, string | null, string | null, string, string, number]> = [
  [20319,"same_meaning","返信:持ち込み物件",null,"two_stage_fulfilled","pickup_promise","",0],
  [20333,"same","返信:条件提示",null,"exact","","",0],
  [20572,"same_meaning","返信:条件提示",null,"acts_equal_close","","",0],
  [20598,"same_meaning","返信:検討中・一時保留",null,"acts_equal_close","","",1],
  [20613,"partial","AIX:property_check_result","property_check_result","acts_extra","","check_promise",0],
  [20912,"same_meaning","返信:条件提示",null,"acts_equal_close","","",1],
  [20959,"same","返信:条件提示",null,"exact","","",0],
  [20967,"partial","返信:検討中・一時保留",null,"acts_extra","","check_promise",0],
  [21004,"same","返信:質問",null,"exact","","",0],
  [21119,"same","AIX:estimate_sheet","estimate_sheet","aix_same","","",0],
  [21317,"different","AIX:estimate_sheet","estimate_sheet","aix_other","","",0],
  [21930,"partial","返信:質問",null,"fact_one_side","","",2],
  [21998,"same","返信:条件提示",null,"exact","","",0],
  [22003,"partial","返信:質問",null,"fact_one_side","","",1],
  [22012,"same_meaning","返信:条件提示",null,"acts_equal_close","","",0],
  [22041,"same","AIX:property_send","property_send","aix_same","","",0],
  [22145,"different","AIX:estimate_sheet","estimate_sheet","aix_other","","",0],
  [22160,"different","返信:質問",null,"text_but_aix","","",0],
  [22179,"partial","返信:内覧調整",null,"acts_missing","estimate_promise","",1],
  [22198,"same","返信:質問",null,"exact","","",0],
  [22221,"partial","返信:物件への反応",null,"acts_extra","","check_promise",1],
  [22230,"same_meaning","AIX:estimate_sheet","estimate_sheet","acts_equal_close","","",0],
  [22289,"different","AIX:viewing_invite","viewing_invite","aix_other","","",0],
  [22321,"partial","返信:内覧調整",null,"wording_far","","",0],
  [22371,"same","AIX:viewing_invite","viewing_invite","aix_same","","",0],
  [22386,"same","AIX:application_push","application_push","aix_same","","",0],
  [22411,"same_meaning","返信:条件提示",null,"acts_equal_close","","",0],
  [22482,"same_meaning","返信:条件提示",null,"acts_equal_close","","",0],
  [22882,"same","返信:条件提示",null,"exact","","",0],
  [23255,"same","返信:条件提示",null,"exact","","",0],
  [23263,"different","返信:短い了承・お礼",null,"text_but_aix","","",0],
  [23268,"same_meaning","返信:条件提示",null,"acts_equal_close","","",0],
  [24051,"different","返信:条件提示",null,"fact_conflict","","",0],
  [24519,"same","AIX:viewing_invite","viewing_invite","aix_same","","",0],
  [24535,"same","返信:短い了承・お礼",null,"exact","","",0],
  [24774,"same","AIX:viewing_invite","viewing_invite","aix_same","","",0],
  [24783,"same","AIX:property_check_result","property_check_result","aix_same","","",0],
  [25635,"partial","返信:検討中・一時保留",null,"acts_missing","pickup_promise","",0],
  [25647,"same_meaning","返信:内覧調整",null,"acts_equal_close","","",0],
  [25657,"same_meaning","返信:短い了承・お礼",null,"acts_equal_close","","",0],
  [25667,"same_meaning","返信:持ち込み物件",null,"acts_equal_close","","",0],
  [25676,"same_meaning","返信:検討中・一時保留",null,"acts_equal_close","","",0],
  [25700,"partial","返信:検討中・一時保留",null,"acts_missing","pickup_promise","",1],
  [25711,"same_meaning","返信:条件提示",null,"acts_equal_close","","",1],
  [25730,"different","返信:条件提示",null,"acts_conflict","pickup_promise","check_promise",0],
  [25735,"same","返信:条件提示",null,"exact","","",0],
  [25782,"same","返信:条件提示",null,"exact","","",0],
  [25800,"same","返信:条件提示",null,"exact","","",0],
  [25821,"same","AIX:viewing_invite","viewing_invite","aix_same","","",0],
  [27740,"same_meaning","返信:条件提示",null,"acts_equal_close","","",0],
  [27751,"partial","返信:短い了承・お礼",null,"acts_missing","pickup_promise","",1],
  [27761,"same_meaning","返信:条件提示",null,"text_same_plus_aix","","",0],
  [27773,"same","返信:条件提示",null,"exact","","",0],
  [27780,"same","返信:条件提示",null,"exact","","",0],
  [28117,"same_meaning","返信:質問",null,"acts_equal_close","","",1],
  [28124,"same","返信:質問",null,"exact","","",0],
  [28133,"different","返信:条件提示",null,"fact_conflict","","",0],
];
const rows: ReplyMatchTreeRow[] = REAL.map(([id, verdict, sceneKey, brainAix, reason, miss, extra, staffOnly]) => ({
  id, at: "2026-12-20T03:00:00.000Z", verdict, sceneKey, brainAix, reason, missingActs: miss ? miss.split("+") : [], extraActs: extra ? extra.split("+") : [], staffOnly }));
const def = MAP_ROOTS.find((x) => x.metric === "reply_match_28d")!;

// ① 根の定め
t("根の定め: reply_match_28d・builder reply_match・場面→外れの型→原因・竹内さんの範囲・文の癖の書き手・28日",
  !!def && def.builder === "reply_match" && def.dims.join(",") === "scene,miss,cause" && def.qdScope === "takeuchi" && def.writerSelect === "style" && def.windowDays === 28);

// ② 本番の 57番の木
const turns = replyMatchTurnsOf(rows);
const nodes = buildTree(turns, def);
const top = nodes[0];
t("根: 57番中39番が一致＝68.4%（朝の 90% の数 reply_match_28d・12/31 と同じ）", top.n === 57 && top.ok === 39 && top.misses === 18 && top.value === 68.4, { n: top.n, ok: top.ok, v: top.value });
const days = replyMatchDaysOf(rows.map((r) => ({ at: r.at, verdict: r.verdict, conv: null })));
const dHit = days.reduce((s, d) => s + d.hit, 0), dN = days.reduce((s, d) => s + d.n, 0);
t("90% の数の関数（replyMatchDaysOf）と同じ番・同じ一致", dN === top.n && dHit === top.ok, { dN, dHit });
t("子を足すと親に戻る（全部の親）", sumMismatches(nodes).length === 0);
const sceneMiss = Object.fromEntries(nodes.filter((x) => x.depth === 1).map((x) => [x.val, `${x.misses}/${x.n}`]));
t("場面ごとの外れ（条件 3/22・検討中 3/5・質問 3/7・内覧 3/8・お礼 2/4・費用 2/4・持ち込み 2/5・申込 0/1・物件を送る 0/1）",
  sortObj(sceneMiss) === sortObj({ conditions: "3/22", considering: "3/5", question: "3/7", viewing: "3/8", ack: "2/4", cost: "2/4", property_share: "2/5", apply: "0/1", property_send: "0/1" }), sceneMiss);
const kids = (scene: string) => Object.fromEntries(nodes.filter((x) => x.parent === `reply_match_28d/scene=${scene}` && x.val !== "ok").map((x) => [x.val, x.n]));
t("検討中: 物件を探す約束の抜け2・確認の約束の足し過ぎ1（約束の名前まで鍵に）", sortObj(kids("considering")) === sortObj({ "acts_missing:pickup_promise": 2, "acts_extra:check_promise": 1 }), kids("considering"));
t("条件: 事実の食い違い2・約束の取り違え（探す→確認）1", sortObj(kids("conditions")) === sortObj({ fact_conflict: 2, "acts_conflict:pickup_promise→check_promise": 1 }), kids("conditions"));
t("質問: 事実の片側だけ2・AIX の番を返信に1", sortObj(kids("question")) === sortObj({ fact_one_side: 2, reply_not_aix: 1 }), kids("question"));
t("内覧: 見積の約束の抜け1・AIX の種類違い1・言い回し1", sortObj(kids("viewing")) === sortObj({ "acts_missing:estimate_promise": 1, aix_kind: 1, wording_far: 1 }), kids("viewing"));
t("お礼・費用・持ち込み", sortObj(kids("ack")) === sortObj({ "acts_missing:pickup_promise": 1, reply_not_aix: 1 }) && sortObj(kids("cost")) === sortObj({ aix_kind: 2 })
  && sortObj(kids("property_share")) === sortObj({ "acts_extra:check_promise": 2 }), [kids("ack"), kids("cost"), kids("property_share")]);
// 原因の段（外れ18番: 読み違い7・スタッフだけの事実6・材料2・AIX を返信に2・言い回し1）
const causes: Record<string, number> = {};
for (const x of nodes) if (x.dim === "cause") causes[String(x.val)] = (causes[String(x.val)] ?? 0) + x.n;
t("原因の段: 読み違い7・スタッフだけの事実6・材料2・返信か AIX かの判断2・言い回し1（合わせて18）",
  sortObj(causes) === sortObj({ misread: 7, staff_only: 6, material: 2, aix_turn_as_reply: 2, style: 1 }), causes);
t("一致の番には原因の子が無い", !nodes.some((x) => x.dim === "cause" && String(x.parent ?? "").endsWith("/miss=ok")));

// ③ 穴（作業の無い木で）: 場面の段で外れ3以上・場面の番5以上の4つ（毎朝の台帳の行「地図の穴: <鍵>」になる）
const ranked = rankLeaves(nodes, []);
const holes = holesOf(ranked, nodes).filter((h) => !h.hold);
t("穴は 条件・検討中・質問・内覧 の4つ（外れ3ずつ・お礼／費用／持ち込みは外れ2で穴の線の下）",
  JSON.stringify(holes.map((h) => `${h.key}:${h.misses}`).sort()) === JSON.stringify(["reply_match_28d/scene=conditions:3", "reply_match_28d/scene=considering:3", "reply_match_28d/scene=question:3", "reply_match_28d/scene=viewing:3"]), holes);
t("穴の葉の次の一手は「外れの番を実物で読む」", ranked.filter((r) => r.hole).every((r) => r.nextStep.includes("外れの番を実物で読む")));

// ④ 外れの型（純関数）
t("約束の型は約束の名前まで（同じ名前は1つ・名前の順・区切りの字は _）",
  replyMatchMissOf({ reason: "acts_missing", missingActs: ["pickup_promise", "pickup_promise"] }) === "acts_missing:pickup_promise"
  && replyMatchMissOf({ reason: "acts_missing", missingActs: ["pickup_promise", "check_promise"] }) === "acts_missing:check_promise+pickup_promise"
  && replyMatchMissOf({ reason: "acts_extra", extraActs: ["a/b=c→d"] }) === "acts_extra:a_b_c_d");
t("約束の名前が無い時は型だけ・取り違えの片側が無い時は —",
  replyMatchMissOf({ reason: "acts_missing", missingActs: [] }) === "acts_missing" && replyMatchMissOf({ reason: "acts_extra" }) === "acts_extra"
  && replyMatchMissOf({ reason: "acts_conflict", missingActs: [], extraActs: ["check_promise"] }) === "acts_conflict:—→check_promise");
t("理由の当て: AIX を返信に（text_but_aix・text_but_staff_fact）・種類違い・言い回し v2・無い理由は watch_other",
  replyMatchMissOf({ reason: "text_but_aix" }) === "reply_not_aix" && replyMatchMissOf({ reason: "text_but_staff_fact" }) === "reply_not_aix"
  && replyMatchMissOf({ reason: "aix_other" }) === "aix_kind" && replyMatchMissOf({ reason: "wording_far_v2" }) === "wording_far"
  && replyMatchMissOf({ reason: "something_new" }) === "watch_other" && replyMatchMissOf({ reason: null }) === "watch_other");
t("理由の当ての行き先は全部、外れの型の言い方の表にある", Object.values(REASON_MISS).every((m) => !!MAP_MISS_JA[m]) && !!MAP_MISS_JA.watch_other);

// ⑤ 原因（純関数・auto-reply-map の missCauseOf と同じ当て方）
t("原因: AIX を返信に・事実の食い違い＝材料・言い回し（v2 も）・スタッフだけの事実の有無・種類違い＝読み違い・返信の番を AIX に",
  replyMatchCauseOf({ reason: "text_but_aix" }) === "aix_turn_as_reply" && replyMatchCauseOf({ reason: "fact_conflict" }) === "material"
  && replyMatchCauseOf({ reason: "wording_far" }) === "style" && replyMatchCauseOf({ reason: "wording_far_v2" }) === "style"
  && replyMatchCauseOf({ reason: "acts_missing", staffOnly: 1 }) === "staff_only" && replyMatchCauseOf({ reason: "acts_missing", staffOnly: 0 }) === "misread"
  && replyMatchCauseOf({ reason: "aix_other" }) === "misread"
  && replyMatchCauseOf({ reason: "aix_but_text" }) === "aix_turn_as_reply" && replyMatchCauseOf({ reason: "text_plus_aix" }) === "aix_turn_as_reply");
t("原因の言い方の表に新しい2つ（スタッフだけの事実・言い回しだけ）", !!MAP_CAUSE_JA.staff_only && !!MAP_CAUSE_JA.style);

// ⑥ 番の選び（reply_match_28d と同じ線）
const pick = replyMatchTurnsOf([
  { id: 1, at: "2026-12-20T00:00:00Z", verdict: "same", sceneKey: "返信:質問" },
  { id: 2, at: "2026-12-20T00:00:00Z", verdict: "same_meaning", sceneKey: "返信:質問" },
  { id: 3, at: "2026-12-20T00:00:00Z", verdict: "partial", sceneKey: "返信:質問", reason: "wording_far" },
  { id: 4, at: "2026-12-20T00:00:00Z", verdict: "pending", sceneKey: "返信:質問" },
  { id: 5, at: "2026-12-20T00:00:00Z", verdict: "na", sceneKey: "返信:質問" },
  { id: 6, at: "2026-12-20T00:00:00Z", verdict: null, sceneKey: "返信:質問" },
  { id: 7, at: "2026-12-20T00:00:00Z", verdict: "", sceneKey: "返信:質問" },
  { id: 8, at: "2026-12-20T00:00:00Z", verdict: "same", sceneKey: "返信:質問", conv: YUMA_CONVERSATION_ID },
]);
t("判定なし・na・試しの会話（YUMA）は外す・same／same_meaning は一致・ほかの判定は外れ（replyMatchDaysOf と同じ）",
  JSON.stringify(pick.map((x) => `${x.id}:${x.miss}`)) === JSON.stringify(["1:ok", "2:ok", "3:wording_far", "4:watch_other"]) && REPLY_MATCH_OK.size === 2, pick);
const pickDays = replyMatchDaysOf([1, 2, 3, 4, 5, 6].map((i) => ({ at: "2026-12-20T00:00:00Z", verdict: ["same", "same_meaning", "partial", "pending", "na", null][i - 1] })));
t("番の数は replyMatchDaysOf と同じ（4番・一致2）", pickDays.length === 1 && pickDays[0].n === 4 && pickDays[0].hit === 2, pickDays);

// ⑦ 言い方（毎朝の1枚・台帳の行）
t("約束の葉の言い方: 型＋約束の名前（取り違えは 抜け → 足し・無い名前は字のまま）",
  missJaOf("acts_missing:pickup_promise") === `${MAP_MISS_JA.acts_missing}：物件を探す約束`
  && missJaOf("acts_conflict:pickup_promise→check_promise") === `${MAP_MISS_JA.acts_conflict}：物件を探す約束 → 確認してご連絡する約束`
  && missJaOf("acts_extra:new_act") === `${MAP_MISS_JA.acts_extra}：new_act`);
t("葉の鍵の日本語（場面 › 型：約束 › 原因）",
  leafJa("reply_match_28d/scene=considering/miss=acts_missing:pickup_promise/cause=staff_only") === `検討中 › ${MAP_MISS_JA.acts_missing}：物件を探す約束 › スタッフだけの事実`,
  leafJa("reply_match_28d/scene=considering/miss=acts_missing:pickup_promise/cause=staff_only"));
t("前からの型と鍵の言い方は変わらない", missJaOf("reply_not_aix") === MAP_MISS_JA.reply_not_aix && missJaOf("what_is_this") === "what_is_this"
  && leafJa("core:conductor_aix_60d/kind=estimate_sheet/scene=cost/miss=reply_not_aix/cause=material") === "見積書 › 費用 › AIX の番を返信にした › 材料が届いていない");

// ⑧ つながり（毎朝の口・台本・読む列）
const server = src("scripts/lib/metric-map-server.ts"), script = src("scripts/audit-reply-match-tree.ts"), om = src("scripts/lib/owner-model-metrics.ts");
t("毎朝の口: JSON_SOURCES に台本・buildTreeFromJson の口が replyMatchTurnsOf", server.includes('reply_match: "scripts/audit-reply-match-tree.ts"') && server.includes('def.builder === "reply_match"')
  && server.includes("turns = replyMatchTurnsOf(rows as ReplyMatchTreeRow[]);") && existsSync(join(ROOT, "scripts/audit-reply-match-tree.ts")));
const FILTER = '.eq("verdict_detail->>staff_writer", "takeuchi").not("verdict", "is", null).neq("verdict", "na")';
t("台本の絞りは 90% の数の読み（readReplyMatchTurns）と同じ字・試しの会話を外す・窓は replyCompletionFrom", script.includes(FILTER) && om.includes(FILTER)
  && script.includes("isTestConversation(r.conversation_id)") && script.includes("replyCompletionFrom(mainDay, days)"));
const sel = /const SELECT = "([^"]+)"/.exec(script)?.[1] ?? "";
t("台本が読む列は判定の欄だけ（verdict_detail は欄を指して読む・later_texts・下書き・本文は読まない）",
  !!sel && sel.split(",").every((c) => !/verdict_detail\s*$/.test(c.trim()) && (!c.includes("verdict_detail") || c.includes("verdict_detail->"))) && !/later_texts|draft|text|message/.test(sel), sel);

console.log(`\nreply-match-map: ${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
