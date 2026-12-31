// npx tsx app/lib/__tests__/hold-brain-move-first.test.ts
// HOLD_BRAIN_MOVE_FIRST（2026-12-23 W2・外れの型G「言うべき一手が抜ける」13番・KB 246945a7・台帳 #1460）
// 実物（本番の下書きの時の記録 ai_reply_examples.reply_context_snapshot・名前と物件名は伏せた）:
//   20732（12/07 PS_THINKING）: ブレインは2件の見積の約束＋内覧 → 下書きは内覧の扉だけ（スタッフは2件の見積の約束）
//   25700（12/19 APPLY_THINKING）: ブレインは新着の続き＋サポートで締める → 下書きは2文で閉じた（竹内さんの実送信は「全力でサポート…新しく出次第お送り」）
//   25635（12/19 PS_THINKING）: ブレインの方向に一手が無い（W1 の HOLD_NEW_ARRIVAL_PIERCE の番）＝ここでは変わらない
//   ほか 13番の残り（22179・23218・25133 ほか）の方向の文でも一手を読み違えないか
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  brainMovesOf, holdBrainMoveFirst, holdBrainMoveFirstOn, holdPiercedOf, mustNotForBrainMoves, brainAvoidsMove,
  HOLD_BRAIN_MOVE_FIRST_CELLS, type RecentMsgLite,
} from "../hold-brain-move-first";
import {
  analyzeSubstance, classifyLastStaffTurn, classifyCustomerResponse, resolveTurnPair, mergeBrainEvidence,
  toBrainMessageLocal, toBrainConversationScope, detectCellConflicts, buildPairDirection, buildTurnPairNote, PAIR_MATRIX,
  type PairContext, type CustomerResponse,
} from "../reply-context";
import { STAGED_SWITCHES } from "../switch-stage";
import { setWriterMarkHook } from "../writer-mark";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${name}`); };
const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ── 実物の方向の文（ブレインの reply_direction・伏せ字だけ） ──
const DIR_20732 = "絞った2件の最大限割引した初期費用の御見積書をお送りし、お気に召されたお部屋をご内覧にご案内する";
const DIR_25700 = "お礼を1行で受け止め、新着ピックアップ継続の姿勢と引き続きのサポートで穏やかに締める";
const DIR_25700_B = "お礼を受け止め、新着が出次第お送りする姿勢で穏やかに会話を締める"; // 同じ番の 12:24 の判断
const DIR_25635 = "ご相談の上でお選び頂く旨を受け止め、気になる点が出たらいつでも連絡頂ける姿勢で締める";
const DIR_22179 = "了承を受けて、〇/〇（〇）の内覧を何卒よろしくお願いする旨で締める";
const DIR_23218 = "1ヶ月後に契約する形でも大丈夫かを受け止め、同じ部屋が1ヶ月後も募集に残りそうか営業開始次第管理会社に確認すると約束する";
const DIR_25133_B = "今回はお礼のみ。直前の返信で受け止め済みのため追加返信せず、約束した見積書とピックアップの履行を進める";
const DIR_21626 = "お礼を受け、希望のリビング8畳のお部屋が募集に出次第お送りする約束で閉じる"; // CR_ANY（型の外）
const AVOID_20732 = ["〇〇", "新着の物件ピックアップ", "申込誘導"];
const AVOID_25700 = ["見積書", "初期費用", "申込誘導", "内覧日の打診"];

t("名簿: HOLD_BRAIN_MOVE_FIRST は既定 off・スイッチは段で読む", () => {
  assert.ok(STAGED_SWITCHES.some((s) => s.name === "HOLD_BRAIN_MOVE_FIRST" && s.defaultStage.kind === "off"));
  assert.equal(holdBrainMoveFirstOn({}), false);
  assert.equal(holdBrainMoveFirstOn({ HOLD_BRAIN_MOVE_FIRST: "on" }), true);
});

t("検討中の4型は表にあり・お客様=検討中・after_wait（型の名簿と表がずれない）", () => {
  for (const id of HOLD_BRAIN_MOVE_FIRST_CELLS) {
    const r = PAIR_MATRIX.find((x) => x.id === id);
    assert.ok(r, id);
    assert.equal(r!.customer, "thinking", id);
    assert.equal(r!.precedence, "after_wait", id);
  }
});

t("一手の読み: 実物の方向の文", () => {
  assert.deepEqual(brainMovesOf(DIR_20732).moves, ["estimate"]);
  assert.deepEqual(brainMovesOf(DIR_25700).moves, ["pickup"], "「受け止め」の「止め」は打ち消しではない");
  assert.deepEqual(brainMovesOf(DIR_25700_B).moves, ["pickup"]);
  assert.deepEqual(brainMovesOf(DIR_25635).moves, [], "一手の無い締め");
  assert.deepEqual(brainMovesOf(DIR_22179).moves, []);
  assert.deepEqual(brainMovesOf(DIR_23218).moves, [], "管理会社への確認は見積・新着ではない");
  assert.deepEqual(brainMovesOf(DIR_25133_B).moves, [], "「返信せず」の句と「履行を進める」（スタッフが進める物）は数えない");
  assert.deepEqual(brainMovesOf(DIR_21626).moves, ["pickup"]);
  assert.deepEqual(brainMovesOf(DIR_20732).clauses, ["絞った2件の最大限割引した初期費用の御見積書をお送りし、"]);
});

t("一手の読み: お客様が選んだら・望んだらの扉は一手に数えない（試験の問題 q109・実送信は内覧の扉だけ）", () => {
  assert.deepEqual(brainMovesOf("帰宅後にゆっくり見て頂く旨を受け止め、気になるお部屋があれば空室確認・割引見積を作成する姿勢で待つ").moves, []);
  assert.deepEqual(brainMovesOf("お気に召されましたら御見積書を作成しお送りする旨で締める").moves, []);
  assert.deepEqual(brainMovesOf("ご希望でしたら新着もピックアップしてお送りする").moves, []);
  assert.deepEqual(brainMovesOf("もし必要であれば見積書をお送りする").moves, []);
  assert.deepEqual(brainMovesOf(DIR_25700_B).moves, ["pickup"], "「出次第」はお客様の選びに依らない＝一手のまま");
  assert.deepEqual(brainMovesOf(DIR_20732).moves, ["estimate"], "「お気に召された」（もう選んだ）は扉ではない");
});

t("一手の読み: 打ち消し・話題の並び・空", () => {
  assert.deepEqual(brainMovesOf("新規のピックアップはせず、気になる点はいつでもご連絡頂ける姿勢で締める").moves, []);
  assert.deepEqual(brainMovesOf("御見積書の金額には触れず、内覧の扉を開ける").moves, []);
  assert.deepEqual(brainMovesOf("新着の物件ピックアップ、申込誘導").moves, [], "約束の形でない話題の並び");
  assert.deepEqual(brainMovesOf("見積書を送るのではなく、ご都合を伺う").moves, []);
  assert.deepEqual(brainMovesOf("").moves, []);
  assert.deepEqual(brainMovesOf(null).moves, []);
  assert.deepEqual(brainMovesOf("御見積書を作成しお送りし、新着のお部屋も出次第お送りする").moves.sort(), ["estimate", "pickup"]);
});

t("門: off・型の外・古い判断・方向が無い・一手が無い は入れない", () => {
  const base = { ruleId: "PS_THINKING", brainFresh: true, brainDirection: DIR_20732 };
  assert.equal(holdBrainMoveFirst({ ...base, on: false }).reason, "off");
  assert.equal(holdBrainMoveFirst({ ...base, on: true, ruleId: "CR_ANY", brainDirection: DIR_21626 }).reason, "not_hold_cell");
  assert.equal(holdBrainMoveFirst({ ...base, on: true, ruleId: null }).reason, "not_hold_cell");
  assert.equal(holdBrainMoveFirst({ ...base, on: true, brainFresh: false }).reason, "stale");
  assert.equal(holdBrainMoveFirst({ ...base, on: true, brainDirection: "" }).reason, "no_direction");
  assert.equal(holdBrainMoveFirst({ ...base, on: true, brainDirection: DIR_25635 }).reason, "no_move");
});

t("門: 実物 20732・25700 は入る（ブレインの避ける話題は一手とぶつからない）", () => {
  const a = holdBrainMoveFirst({ on: true, ruleId: "PS_THINKING", brainFresh: true, brainDirection: DIR_20732, brainAvoid: AVOID_20732 });
  assert.equal(a.applies, true); assert.deepEqual(a.moves, ["estimate"]);
  const b = holdBrainMoveFirst({ on: true, ruleId: "APPLY_THINKING", brainFresh: true, brainDirection: DIR_25700, brainAvoid: AVOID_25700, pierced: null });
  assert.equal(b.applies, true); assert.deepEqual(b.moves, ["pickup"]);
});

t("門: ブレイン自身が一手を避けている時は入れない（同じ判断の中の食い違い＝避ける方）", () => {
  assert.equal(brainAvoidsMove("estimate", AVOID_25700), true);
  assert.equal(brainAvoidsMove("pickup", AVOID_20732), true);
  assert.equal(brainAvoidsMove("estimate", AVOID_20732), false);
  assert.equal(holdBrainMoveFirst({ on: true, ruleId: "PS_THINKING", brainFresh: true, brainDirection: DIR_20732, brainAvoid: ["見積書"] }).reason, "brain_avoids_move");
  const mixed = holdBrainMoveFirst({ on: true, ruleId: "PS_THINKING", brainFresh: true, brainDirection: "御見積書を作成しお送りし、新着のお部屋も出次第お送りする", brainAvoid: ["新規物件の提案"] });
  assert.equal(mixed.applies, true); assert.deepEqual(mixed.moves, ["estimate"], "避けている新着だけ外す");
});

t("門: 刺さっている保留で新着だけの一手は入れない（470df100・W1 の読み）・見積があれば入れる", () => {
  const p = { on: true, ruleId: "PS_THINKING", brainFresh: true };
  assert.equal(holdBrainMoveFirst({ ...p, brainDirection: DIR_25700_B, pierced: true }).reason, "pierced_pickup_only");
  assert.equal(holdBrainMoveFirst({ ...p, brainDirection: DIR_25700_B, pierced: false }).applies, true);
  assert.equal(holdBrainMoveFirst({ ...p, brainDirection: DIR_25700_B, pierced: () => true }).reason, "pierced_pickup_only");
  assert.equal(holdBrainMoveFirst({ ...p, brainDirection: "御見積書を作成しお送りし、新着のお部屋も出次第お送りする", pierced: true }).applies, true);
});

t("門: 方向・刺さりの読みは要る時だけ呼ぶ（off の番は何も計算しない）", () => {
  let dirCalls = 0, pierceCalls = 0;
  const dir = () => { dirCalls++; return DIR_20732; };
  const pierced = () => { pierceCalls++; return true; };
  holdBrainMoveFirst({ on: false, ruleId: "PS_THINKING", brainFresh: true, brainDirection: dir, pierced });
  holdBrainMoveFirst({ on: true, ruleId: "CR_ANY", brainFresh: true, brainDirection: dir, pierced });
  holdBrainMoveFirst({ on: true, ruleId: "PS_THINKING", brainFresh: false, brainDirection: dir, pierced });
  assert.equal(dirCalls, 0);
  assert.equal(holdBrainMoveFirst({ on: true, ruleId: "PS_THINKING", brainFresh: true, brainDirection: dir, pierced }).applies, true);
  assert.equal(dirCalls, 1);
  assert.equal(pierceCalls, 0, "見積の一手は刺さりの読みが要らない");
});

t("型の禁止: 一手とぶつかる所だけ外す（実物の4型）", () => {
  const mn = (id: string) => [...PAIR_MATRIX.find((x) => x.id === id)!.mustNot];
  const apply = mn("APPLY_THINKING");
  const ap = mustNotForBrainMoves(apply, ["pickup"]);
  assert.ok(apply.includes("別物件の提案・物件の比較の説明"));
  assert.ok(ap.includes("物件の比較の説明") && !ap.some((x) => x.includes("別物件")), JSON.stringify(ap));
  assert.equal(ap.length, apply.length, "項目の数は変わらない（ぶつかる所だけ外す）");
  assert.ok(ap.includes("申込の再度の促し・希少性の煽り"));
  assert.ok(!mustNotForBrainMoves(mn("VI_THINKING"), ["pickup"]).includes("物件追加提案"));
  assert.ok(!mustNotForBrainMoves(mn("ES_THINKING"), ["pickup"]).includes("別物件提案"));
  assert.ok(!mustNotForBrainMoves(mn("ES_THINKING"), ["estimate"]).includes("初期費用割引の再掲"));
  assert.deepEqual(mustNotForBrainMoves(mn("PS_THINKING"), ["estimate"]), mn("PS_THINKING"), "PS_THINKING の禁止は見積とぶつからない");
  assert.deepEqual(mustNotForBrainMoves(apply, []), apply);
});

// ── 刺さりの読み（W1 の readHoldPierce と同じ渡し方・古い順） ──
const R = (sender: string, text: string, createdAt: string): RecentMsgLite => ({ sender, text, createdAt });
const PIERCED: RecentMsgLite[] = [
  R("staff", "〇〇さん\nお待たせいたしました！！\n〇〇・〇〇周辺全域から〇〇さんにオススメできる広めの1LDKのお部屋ピックアップさせて頂きました😊！！", "2026-12-22T09:07:00Z"),
  R("staff", "🌟〇〇 0308号室", "2026-12-22T09:11:00Z"),
  R("staff", "お送りさせて頂きましたお部屋の中でも特に〇〇 0308号室が築年数浅く、〇〇さんにかなりオススメ出来るお部屋となります！！\nお手隙の際にご査収ください😌！！", "2026-12-22T09:11:30Z"),
  R("customer", "ありがとうございます！お送り頂いた中だとこちらが1番ありです！オール電化でWiFi込なのありがたいですね...", "2026-12-22T10:12:10Z"),
  R("customer", "〇〇\n〇〇\n〇〇\nの順で検討したいです🙇🏻‍♀️", "2026-12-22T10:12:40Z"),
];
const NOT_PIERCED: RecentMsgLite[] = [
  R("staff", "[画像]", "2026-12-16T06:52:00Z"),
  R("staff", "〇〇さん\nお待たせいたしました！！\n〇〇周辺と〇〇駅〇〇さん達にオススメできる1LDKのお部屋ピックアップさせて頂きました！！\nお手隙の際にご査収ください😌！！", "2026-12-16T06:52:30Z"),
  R("customer", "ありがとうございます！\n仕事終わりに拝見させていただきます！", "2026-12-16T06:57:00Z"),
  R("staff", "🌟〇〇 603号室\n家賃管理費込95,000円・1LDKで、〇〇さんにかなりオススメ出来るお部屋となります！！", "2026-12-16T06:59:30Z"),
  R("staff", "お送りさせて頂きましたお部屋の中でも特に〇〇 603号室が、築年数浅く、〇〇さんにかなりオススメ出来るお部屋となります😊！！\nお仕事終わりのお手隙の際にご査収ください😌！！", "2026-12-16T07:00:00Z"),
  R("customer", "お返事できてなくてすみません！\n彼女とも一緒に見てみて、\nまた他の物件もサイトで見た中で気になるものがあれば随時連携させていただきます🙇", "2026-12-19T09:47:00Z"),
];
const R25700: RecentMsgLite[] = [
  R("staff", "はい😊！！\nごゆっくりご検討頂けますと幸いです！！\nお気に召されましたら、お申込みでお部屋を押さえることもできますので、気になる点がございましたらいつでもご連絡ください。\n新着でオススメできるお部屋も、ピックアップ出来次第お送りさせて頂きます😌！！\n引き続き何卒よろしくお願い致します！！", "2026-12-19T12:09:00Z"),
  R("customer", "とっても助かります！！\nこちらこそ引き続き\n宜しくお願い致します", "2026-12-19T12:13:00Z"),
];

t("刺さりの読み: 刺さっている／刺さっていない／保留の番でない／物件を送っていない", () => {
  assert.equal(holdPiercedOf({ recent: PIERCED, postApply: false }), true);
  assert.equal(holdPiercedOf({ recent: NOT_PIERCED, postApply: false }), false);
  assert.equal(holdPiercedOf({ recent: R25700, postApply: false }), null, "25700 は保留の言葉ではない＝読めない");
  assert.equal(holdPiercedOf({ recent: PIERCED, postApply: false, propertiesSentCount: 0 }), null);
  assert.equal(holdPiercedOf({ recent: PIERCED, postApply: true }), null, "申込以降は読まない");
  assert.equal(holdPiercedOf({ recent: [...PIERCED, R("customer", "[画像]", "2026-12-22T10:13:00Z")], postApply: false }), null, "画像の番は読まない");
});

// ── 生成の入口（方向・往復文脈）: off は今まで通り・on はブレインの方向が主・ぶつかる禁止は外す ──
type StaffKind = ReturnType<typeof classifyLastStaffTurn>["kind"];
type CustKind = ReturnType<typeof classifyCustomerResponse>["kind"];
const build = (staffText: string, staffKind: StaffKind | null, cust: string, custKind: CustKind, brainDir: string, avoid: string[]) => {
  const BM: Record<string, unknown> = { reply_direction: brainDir, avoid_topics: avoid, customer_questions: [] };
  const st = classifyLastStaffTurn(staffText, {});
  const staff = staffKind ? { ...st, kind: staffKind } : st;
  const local = toBrainMessageLocal(BM), strategy = toBrainConversationScope(BM);
  const sub = mergeBrainEvidence(analyzeSubstance(cust, undefined, { staffAskedQuestion: false }), local, true);
  // 本番の分け（LLM・ブレイン）は試験では再現しないので、実物の型になる分けを渡す（pair-brain-first-wide.test と同じ）
  const customer = { ...classifyCustomerResponse(sub, staff, { brain: local }), kind: custKind } as CustomerResponse;
  const pair = resolveTurnPair(staff, customer, sub, staffText, {});
  pair.conflicts = detectCellConflicts(pair, strategy, true);
  return { pair, strategy };
};
const STAFF_20732 = "お送りさせて頂きましたお部屋の中でも特に〇〇 〇〇号室が敷金礼金なしで初期費用を抑える事ができ、〇〇さんにかなりオススメ出来るお部屋となります😊！！\nお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！";
const CUST_20732 = "ありがとうございます。この中でしたら〇〇か〇〇がいいなぁと思いました";
const STAFF_25700 = R25700[0].text!;
const CUST_25700 = R25700[1].text!;
const forGen = (pair: PairContext, moves: Parameters<typeof mustNotForBrainMoves>[1]): PairContext =>
  ({ ...pair, rule: { ...pair.rule!, mustNot: mustNotForBrainMoves(pair.rule!.mustNot, moves) } });

const CASES = [
  { id: "20732", rule: "PS_THINKING", staff: STAFF_20732, staffKind: "property_send" as StaffKind, cust: CUST_20732, dir: DIR_20732, avoid: AVOID_20732 },
  { id: "25700", rule: "APPLY_THINKING", staff: STAFF_25700, staffKind: null, cust: CUST_25700, dir: DIR_25700, avoid: AVOID_25700 },
];
for (const c of CASES) {
  t(`${c.id}: 型は ${c.rule}`, () => {
    assert.equal(build(c.staff, c.staffKind, c.cust, "thinking", c.dir, c.avoid).pair.ruleId, c.rule);
  });
  t(`${c.id}: off は型が先頭・ブレインは末尾の参考（今まで通り）`, () => {
    const { pair, strategy } = build(c.staff, c.staffKind, c.cust, "thinking", c.dir, c.avoid);
    const g = holdBrainMoveFirst({ on: false, ruleId: pair.ruleId, brainFresh: true, brainDirection: c.dir, brainAvoid: c.avoid });
    assert.equal(g.applies, false);
    const d = buildPairDirection(pair, { brainReplyDirection: c.dir, brainFresh: true, strategy })!;
    assert.ok(!d.startsWith("ブレインの方向"), d.slice(0, 60));
    assert.ok(d.endsWith(`brain方向性（参考）:「${c.dir}」`));
  });
  t(`${c.id}: on はブレインの方向が先頭・型は参考・往復文脈も主が入れ替わる`, () => {
    const { pair, strategy } = build(c.staff, c.staffKind, c.cust, "thinking", c.dir, c.avoid);
    const g = holdBrainMoveFirst({ on: true, ruleId: pair.ruleId, brainFresh: true, brainDirection: c.dir, brainAvoid: c.avoid, pierced: null });
    assert.equal(g.applies, true, g.reason);
    const hp = forGen(pair, g.moves);
    const d = buildPairDirection(hp, { brainReplyDirection: c.dir, brainFresh: true, strategy, brainFirst: true, mark: false })!;
    assert.ok(d.startsWith(`ブレインの方向（主・この番の本質）:「${c.dir}」`), d.slice(0, 80));
    assert.ok(d.indexOf("場面の型（参考") > d.indexOf(c.dir));
    assert.ok(d.includes("禁止: "));
    const note = buildTurnPairNote(hp, c.cust, "〇〇", { strategy, brainFresh: true, brainFirst: true, brainDir: c.dir });
    const iRole = note.indexOf("この返信の役割（ブレインの方向が主）"), iType = note.indexOf("場面の型（参考");
    assert.ok(iRole >= 0 && iType > iRole, note.slice(0, 300));
    assert.ok(!note.includes("必須要素（それぞれ本文で1文以上"), "型の必須要素は渡さない（PAIR_BRAIN_FIRST と同じ）");
  });
}

t("25700: on の方向・往復文脈の禁止に「別物件の提案」が無い（新着の一手と書け・書くなを並べない）・他の禁止は残る", () => {
  const c = CASES[1];
  const { pair, strategy } = build(c.staff, c.staffKind, c.cust, "thinking", c.dir, c.avoid);
  const hp = forGen(pair, ["pickup"]);
  const d = buildPairDirection(hp, { brainReplyDirection: c.dir, brainFresh: true, strategy, brainFirst: true, mark: false })!;
  const ban = d.slice(d.lastIndexOf("禁止: "));
  assert.ok(!ban.includes("別物件の提案"), ban);
  assert.ok(ban.includes("物件の比較の説明") && ban.includes("申込の再度の促し"), ban);
  const note = buildTurnPairNote(hp, c.cust, "〇〇", { strategy, brainFresh: true, brainFirst: true, brainDir: c.dir });
  const banLine = note.split("\n").find((l) => l.startsWith("- 禁止: "))!;
  assert.ok(!banLine.includes("別物件の提案") && banLine.includes("物件の比較の説明"), banLine);
  // off（元の型）は今まで通り「別物件の提案」を禁止に持つ
  assert.ok(buildPairDirection(pair, { brainReplyDirection: c.dir, brainFresh: true, strategy })!.includes("別物件の提案"));
});

t("書き手の印: mark=false は pair_brain_first を付けない・既定は今まで通り付ける", () => {
  const seen: string[] = [];
  setWriterMarkHook((k) => { seen.push(k); });
  try {
    const c = CASES[0];
    const { pair, strategy } = build(c.staff, c.staffKind, c.cust, "thinking", c.dir, c.avoid);
    buildPairDirection(pair, { brainReplyDirection: c.dir, brainFresh: true, strategy, brainFirst: true, mark: false });
    assert.ok(!seen.includes("pair_brain_first"));
    buildPairDirection(pair, { brainReplyDirection: c.dir, brainFresh: true, strategy, brainFirst: true });
    assert.ok(seen.includes("pair_brain_first"));
  } finally { setWriterMarkHook(undefined); }
  assert.equal(SWITCH_WRITER_MARK.HOLD_BRAIN_MOVE_FIRST?.mark, "hold_brain_move_first");
  assert.equal(SWITCH_WRITER_MARK.HOLD_BRAIN_MOVE_FIRST?.path, "draft");
});

t("配線: generate-reply（after_wait の行の中・検討中の型の後・往復文脈・避ける話題・印）", () => {
  const r = read("app/api/generate-reply/route.ts");
  assert.ok(r.includes('from "@/app/lib/hold-brain-move-first"'));
  assert.ok(r.includes("on: holdBrainMoveFirstOn() && !pairBrainFirst && !isFollowUp && !isTemplateOptimize"));
  assert.ok(r.includes("brainAvoid: brainLocalFresh ? (brainStrategy?.avoid_topics ?? []) : []"));
  assert.ok(r.includes("pierced: () => holdNa ? holdNa.state === \"pierced\" : holdPiercedOf("));
  const iOverride = r.indexOf('if (pairContext.rule?.precedence === "override_wait" && pairDirection) return pairDirection;');
  const iThinking = r.indexOf("if (isThinkingMsg) return (consideringCloseOn");
  const iHm = r.indexOf("const hm = holdMovePair ? buildPairDirection(holdMovePair, {");
  assert.ok(iOverride > 0 && iThinking > iOverride && iHm > iThinking, "override_wait → 検討中の決まり → after_wait の行の中（検討中の決まりの番は変えない）");
  assert.ok(r.includes("if (hm) { holdMoveInDirection = true; return hm; }"));
  assert.ok(r.includes('if (holdMoveInDirection) { noteWriterMark("hold_brain_move_first");'));
  assert.ok(r.includes("buildTurnPairNote((holdMoveInDirection ? holdMovePair : null) ?? pairContext,"));
  assert.ok(r.includes("brainFirst: pairBrainFirst || holdMoveInDirection"));
  assert.ok(r.includes("...((holdMoveInDirection ? holdMovePair?.rule : null) ?? pairContext.rule).mustNot"));
});

console.log(`\nhold-brain-move-first: ${n} pass`);
