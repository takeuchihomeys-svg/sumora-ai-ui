// scripts/lib/__tests__/nanisotsu-compare.test.ts — 何卒の決めの2通りの比べ（#1833・統括役の頼み）の構造の試験（作り物の文だけ・お客様の文は使わない）
//   見る物: 分かれ道（初回／お手数／付けない終わり方／付ける終わり方／長さで分かれる探す約束／決めに無い）ごとの on の結果と動いた向き・
//   悪くなる番の内訳（外す・足す・文の中の何卒）・決めの無い番を分母に入れない事・悪い入力を止める・束ねの数の揃いの自己点検・鍵が ASCII
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nanisotsuByEndRole } from "../../../app/lib/nanisotsu-end-role";
import { NANI_ROLES, PS_COND_EXIT_NAME, aggregateNani, naniCompareOf, naniDecisionMisses, naniFirstEntranceLine, naniMetricRows, naniPsCondLine, naniSummaryLine, selfCheckNani, type NaniTurn, type NaniTurnIn } from "../nanisotsu-compare";

let ok = 0;
function t(name: string, fn: () => void): void { fn(); ok++; console.log(`ok ${ok} - ${name}`); }

// 作り物の文
const NAME = "テストさん";
const NANI = "何卒よろしくお願い致します！！";
const HEAD = `${NAME}\n\nかしこまりました😊！！\n\n`;
const CHECK = "管理会社に確認させて頂きます！！";
const KEEP = "新着のお部屋が出ましたらすぐにお送りさせて頂きます！！";
const SEARCH_SHORT = "梅田周辺でお部屋お探しさせて頂きます！！";
const FACT = "家賃は8万円です！！";
const TASK = "お手数ですがご記入の程お願い致します！！";
const LONG_ECHO = "エリアは梅田・中津・福島・野田・西梅田の周辺全域、家賃は管理費込みで9万円以内、間取りは1LDK以上、築年数は15年以内、駅からの徒歩は10分以内、2階以上でバストイレ別と独立洗面台ありのご条件で承りました！！";
const SEARCH_LONG = "上記のご条件で梅田周辺全域からしっかりお部屋お探しさせて頂きます！！";
const CLOSER_FALSE = { closerNanisotsu: false, closerReason: "具体宣言を伴う節目→見つかるまで伴走宣言（hearing86/proposing84/first_reply13）", closerKind: "commit_until_found" };
const CLOSER_TRUE = { closerNanisotsu: true, closerReason: "直前で全力サポート済み→約束宣言＋何卒のみ（PRIOR_CLOSING_RE）", closerKind: "none" };
const turn = (draft: string, sent: string, o: Partial<NaniTurnIn> = {}): NaniTurn => naniCompareOf({ draft, sent, isFirstContact: false, ...CLOSER_FALSE, ...o });
const asciiOnly = (x: unknown) => /^[\x20-\x7e]*$/.test(JSON.stringify(x));

t("確認の約束で終える通: on は最後の何卒の行を外す・竹内さんが付けていなければ良くなる", () => {
  const r = turn(`${HEAD}${CHECK}\n${NANI}`, `${HEAD}${CHECK}`, CLOSER_TRUE);
  assert.equal(r.ok, true);
  assert.equal(r.role, "check_promise");
  assert.equal(r.want, false);
  assert.equal(r.change, "remove");
  assert.deepEqual([r.tk, r.now, r.draft, r.on], [false, true, true, false]);
  assert.ok(asciiOnly(r), JSON.stringify(r));
});

t("確認の約束で終える通: 竹内さんが最後の行に付けていれば on は悪くなる（外す）", () => {
  const a = aggregateNani([turn(`${HEAD}${CHECK}\n${NANI}`, `${HEAD}${CHECK}\n${NANI}`)]);
  assert.deepEqual([a.decided, a.worse, a.worseRemove, a.worseAdd, a.worseMid, a.better], [1, 1, 1, 0, 0, 0]);
  assert.deepEqual([a.nowFit, a.draftFit, a.onFit], [0, 1, 0]);
});

t("竹内さんの何卒が文の中（最後の行が何卒だけでない）なら外した悪化を mid にも数える", () => {
  const sent = `${HEAD}管理会社に確認させて頂きますので何卒よろしくお願い致します！！`;
  const r = turn(`${HEAD}${CHECK}\n${NANI}`, sent);
  assert.deepEqual([r.tk, r.tkLine], [true, false]);
  const a = aggregateNani([r]);
  assert.deepEqual([a.worse, a.worseRemove, a.worseMid], [1, 1, 1]);
});

t("新着で続ける通: 何卒が無ければ on は足す（竹内さんが付けていれば良くなる・付けていなければ悪くなる）", () => {
  const better = turn(`${HEAD}${KEEP}`, `${HEAD}${KEEP}\n${NANI}`);
  assert.deepEqual([better.role, better.want, better.change, better.on], ["keep", true, "add", true]);
  const worse = turn(`${HEAD}${KEEP}`, `${HEAD}${KEEP}`);
  const a = aggregateNani([better, worse]);
  assert.deepEqual([a.better, a.worse, a.worseAdd, a.worseRemove], [1, 1, 1, 0]);
  assert.equal(a.roles.keep?.n, 2);
});

t("了承だけの返事: 付ける（足す）", () => {
  const r = turn(`${NAME}\n\nかしこまりました😊！！`, `${NAME}\n\nかしこまりました😊！！\n${NANI}`);
  assert.deepEqual([r.role, r.want, r.change, r.on, r.tk], ["uke", true, "add", true, true]);
});

t("探す約束は長さで分かれる: 140字以上は足す・短い通は外す", () => {
  const longDraft = `${HEAD}${LONG_ECHO}\n${SEARCH_LONG}`;
  assert.ok(nanisotsuByEndRole(longDraft).chars >= 140, `chars=${nanisotsuByEndRole(longDraft).chars}`);
  const long = turn(longDraft, `${longDraft}\n${NANI}`);
  assert.deepEqual([long.role, long.want, long.change, long.on], ["search_promise", true, "add", true]);
  const short = turn(`${HEAD}${SEARCH_SHORT}\n${NANI}`, `${HEAD}${SEARCH_SHORT}`);
  assert.deepEqual([short.role, short.want, short.change, short.on], ["search_promise", false, "remove", false]);
});

t("初回は出口が触らない（on＝今の下書き・道は first）", () => {
  const r = turn(`${HEAD}${CHECK}\n${NANI}`, `${HEAD}${CHECK}`, { isFirstContact: true });
  assert.deepEqual([r.role, r.change, r.on, r.draft], ["first", null, true, true]);
  const a = aggregateNani([r]);
  assert.deepEqual([a.first, a.better, a.worse, a.undecided], [1, 0, 0, 0]);
});

t("お手数・依頼の何卒は出口が触らない（道は task）", () => {
  const r = turn(`${HEAD}${TASK}\n${NANI}`, `${HEAD}${TASK}`);
  assert.deepEqual([r.role, r.change, r.on], ["task", null, true]);
  assert.equal(aggregateNani([r]).task, 1);
});

t("決めに無い終わり方（事実）: 出口は触らない＝決めに無い番に数え、竹内さんが付けた番も別に数える", () => {
  const r = turn(`${HEAD}${FACT}`, `${HEAD}${FACT}\n${NANI}`);
  assert.deepEqual([r.role, r.want, r.change, r.on], ["other", null, null, false]);
  const a = aggregateNani([r, turn(`${HEAD}${FACT}`, `${HEAD}${FACT}`)]);
  assert.deepEqual([a.undecided, a.undecidedTk, a.better, a.worse], [2, 1, 0, 0]);
});

t("最後の行を外しても文の中の何卒が残る番は動いていない（changeSame・良くも悪くもしない）", () => {
  const draft = `${HEAD}ご条件承りましたので何卒よろしくお願い致します！！\n${CHECK}\n${NANI}`;
  const r = turn(draft, `${HEAD}${CHECK}`);
  assert.deepEqual([r.change, r.draft, r.on], ["remove", true, true]);
  const a = aggregateNani([r]);
  assert.deepEqual([a.changeSame, a.better, a.worse], [1, 0, 0]);
});

t("初回×セルの決めで今の決めが「付けない」・竹内さんが付けた番を first.<理由>.<セル> に外れとして数える（on でも初回は変わらない）", () => {
  const r = turn(`${HEAD}${SEARCH_SHORT}\n${NANI}`, `${HEAD}${SEARCH_SHORT}\n${NANI}`, { isFirstContact: true, cell: "ANY_CONDITION_CHANGE" });
  assert.deepEqual([r.role, r.now, r.tk, r.draft, r.on, r.cell, r.reasonKey], ["first", false, true, true, true, "ANY_CONDITION_CHANGE", "milestone_commit"]);
  const later = turn(`${HEAD}${KEEP}`, `${HEAD}${KEEP}`, { cell: "PS_THINKING" });
  const a = aggregateNani([r, later]);
  const k = "first.milestone_commit.ANY_CONDITION_CHANGE";
  assert.deepEqual(a.decisionCells[k], { n: 1, tk: 1, nowTrue: 0, nowFit: 0, draftFit: 1, onFit: 1, better: 0, worse: 0 });
  assert.ok(a.decisionCells["later.milestone_commit.PS_THINKING"]);
  const miss = naniDecisionMisses(a);
  assert.equal(miss[0]?.key, k);
  assert.deepEqual(selfCheckNani(a), []);
  // セルが ASCII でない（本文の欠片の恐れ）なら鍵に入れず点検の問題にする
  const badCell = turn(`${HEAD}${KEEP}`, `${HEAD}${KEEP}`, { cell: "セルの名前" });
  assert.equal(badCell.cell, "-");
  assert.ok(badCell.problems.includes("cell_not_ascii"));
});

t("控えに締めの決めが無い番は決めの比べの分母に入れない（all にだけ入る）", () => {
  const r = turn(`${HEAD}${KEEP}`, `${HEAD}${KEEP}\n${NANI}`, { closerNanisotsu: undefined, closerReason: undefined, closerKind: undefined });
  assert.equal(r.decided, false);
  const a = aggregateNani([r]);
  assert.deepEqual([a.turns, a.decided, a.all.n, a.all.better], [1, 0, 1, 1]);
  assert.deepEqual(selfCheckNani(a), []);
});

t("悪い入力は ok にせず点検の問題にする（文でない・空・初回が分からない・決めが真偽でない）", () => {
  const notStr = naniCompareOf({ draft: 123, sent: `${HEAD}${CHECK}`, isFirstContact: false });
  assert.equal(notStr.ok, false);
  assert.ok(notStr.problems.includes("draft_not_string"));
  const empty = naniCompareOf({ draft: "  ", sent: `${HEAD}${CHECK}`, isFirstContact: false });
  assert.ok(!empty.ok && empty.problems.includes("draft_empty"));
  const unknownFirst = naniCompareOf({ draft: `${HEAD}${CHECK}`, sent: `${HEAD}${CHECK}` });
  assert.ok(!unknownFirst.ok && unknownFirst.problems.includes("first_unknown"));
  const strBool = naniCompareOf({ draft: `${HEAD}${CHECK}`, sent: `${HEAD}${CHECK}`, isFirstContact: false, closerNanisotsu: "true" });
  assert.ok(strBool.ok && !strBool.decided && strBool.problems.includes("closer_nanisotsu_not_boolean"));
  const a = aggregateNani([notStr, empty, unknownFirst, strBool]);
  assert.deepEqual([a.bad, a.turns, a.decided], [3, 1, 0]);
  assert.equal(a.problems.first_unknown, 1);
  assert.deepEqual(selfCheckNani(a), []);
});

// 全部の道を1つずつ含む束
const ALL: NaniTurn[] = [
  turn(`${HEAD}${CHECK}\n${NANI}`, `${HEAD}${CHECK}`, CLOSER_TRUE),
  turn(`${HEAD}${CHECK}\n${NANI}`, `${HEAD}${CHECK}\n${NANI}`),
  turn(`${HEAD}${KEEP}`, `${HEAD}${KEEP}\n${NANI}`),
  turn(`${HEAD}${KEEP}`, `${HEAD}${KEEP}`),
  turn(`${NAME}\n\nかしこまりました😊！！`, `${NAME}\n\nかしこまりました😊！！\n${NANI}`),
  turn(`${HEAD}${SEARCH_SHORT}\n${NANI}`, `${HEAD}${SEARCH_SHORT}`),
  turn(`${HEAD}ご条件承りました！！\nお部屋ご案内させて頂きます！！\n${NANI}`, `${HEAD}お部屋ご案内させて頂きます！！`),
  turn(`${HEAD}${CHECK}\n${NANI}`, `${HEAD}${CHECK}`, { isFirstContact: true }),
  turn(`${HEAD}${TASK}\n${NANI}`, `${HEAD}${TASK}`),
  turn(`${HEAD}${FACT}`, `${HEAD}${FACT}\n${NANI}`),
];

t("束ねの数が揃う（道の和＝決めのある番・理由の和＝決めのある番・悪化の内訳の和＝悪化）", () => {
  const a = aggregateNani(ALL);
  assert.deepEqual(selfCheckNani(a), [], JSON.stringify(a));
  assert.equal(a.decided, ALL.length);
  assert.equal(Object.values(a.roles).reduce((s, x) => s + x.n, 0), a.decided);
  assert.equal(a.worseRemove + a.worseAdd, a.worse);
  assert.ok(a.roles.viewing_invite && a.roles.viewing_invite.n === 1);
  for (const k of Object.keys(a.roles)) assert.ok((NANI_ROLES as readonly string[]).includes(k), k);
  assert.ok(asciiOnly(a), "束ねに ASCII 以外");
});

t("壊れた束ねを自己点検が止める（道の和・悪化の内訳・知らない道・ASCII でない鍵）", () => {
  const a = aggregateNani(ALL);
  const b1 = JSON.parse(JSON.stringify(a)) as typeof a;
  const keep = b1.roles.keep;
  assert.ok(keep);
  keep.n += 1;
  assert.ok(selfCheckNani(b1).includes("roles_sum"));
  const b2 = JSON.parse(JSON.stringify(a)) as typeof a;
  b2.worseAdd += 1;
  assert.ok(selfCheckNani(b2).includes("worse_split"));
  const b3 = JSON.parse(JSON.stringify(a)) as typeof a;
  b3.roles.mystery = { n: 0, tk: 0, nowTrue: 0, nowFit: 0, draftFit: 0, onFit: 0, better: 0, worse: 0 };
  assert.ok(selfCheckNani(b3).includes("unknown_role:mystery"));
  const b4 = JSON.parse(JSON.stringify(a)) as typeof a;
  b4.problems["何卒"] = 1;
  assert.ok(selfCheckNani(b4).some((x) => x.startsWith("key_not_ascii_or_long:")));
  // 初回の型の数が初回の番と揃わない
  const b5 = JSON.parse(JSON.stringify(a)) as typeof a;
  b5.first += 1;
  assert.ok(selfCheckNani(b5).includes("first_cells"));
  // 型ごとの数の和が決めのある番と揃わない
  const b6 = JSON.parse(JSON.stringify(a)) as typeof a;
  const anyCell = Object.values(b6.decisionCells)[0];
  assert.ok(anyCell);
  anyCell.nowFit += 1;
  assert.ok(selfCheckNani(b6).includes("roles_cells_nowFit"));
});

t("quality_daily の行: 名は phrase_nanisotsu: で始まる ASCII・重ならない・率は 0〜1", () => {
  const rows = naniMetricRows(aggregateNani(ALL));
  const names = rows.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length);
  for (const r of rows) {
    assert.ok(/^phrase_nanisotsu:[\x21-\x7e]{1,100}$/.test(r.metric), r.metric);
    assert.ok(Number.isFinite(r.value) && Number.isFinite(r.n), r.metric);
  }
  for (const r of rows.filter((x) => x.metric.endsWith("_fit") || x.metric.includes(":role.") || x.metric.includes(":reason."))) assert.ok(r.value >= 0 && r.value <= 1, r.metric);
  assert.ok(names.includes("phrase_nanisotsu:on_worse") && names.includes("phrase_nanisotsu:now_fit") && names.includes("phrase_nanisotsu:on_fit"));
  assert.ok(asciiOnly(rows));
  // 番が0の束でも割り算で壊れない
  const zero = naniMetricRows(aggregateNani([]));
  assert.ok(zero.every((r) => Number.isFinite(r.value)));
});

t("報告の1行に 今の決め・今の下書き・on・悪くなる数（外す・足す）が入る", () => {
  const a = aggregateNani(ALL);
  const line = naniSummaryLine(a);
  assert.ok(line.includes(`今の決め ${a.nowFit}/${a.decided}`) && line.includes(`on ${a.onFit}/${a.decided}`) && line.includes(`on で悪くなる ${a.worse}`), line);
  assert.ok(line.includes(`付けたのに外す ${a.worseRemove}`) && line.includes(`付けていないのに足す ${a.worseAdd}`), line);
});

// 2026-12-26 作業員W1（#1833・NANISOTSU_FIRST_ENTRANCE）: 初回の入口の数え（本番と同じ関数を控えの決めに当てる・竹内さんの手の直しで見る）
const FE_COMMIT = { closerNanisotsu: false, closerReason: CLOSER_FALSE.closerReason, closerKind: "commit_until_found" };
const FE_BODY = `${HEAD}${SEARCH_SHORT}`;
const feTurns = [
  turn(FE_BODY, `${FE_BODY}\n${NANI}`, { ...FE_COMMIT, isFirstContact: true, at: "2026-09-10T01:00:00Z" }), // 下書きに無い何卒を手で足した（合う）
  turn(FE_BODY, FE_BODY, { ...FE_COMMIT, isFirstContact: true, at: "2026-09-11T01:00:00Z" }), // 付けずにそのまま送った
  turn(FE_BODY, `${FE_BODY}\n${FACT}`, { ...FE_COMMIT, isFirstContact: true, at: "2026-11-11T01:00:00Z" }), // 付けずにほかを直した
  turn(`${FE_BODY}\n${NANI}`, `${FE_BODY}\n${NANI}`, { ...FE_COMMIT, isFirstContact: true, at: "2026-12-01T01:00:00Z" }), // 下書きにあり残した
  turn(`${FE_BODY}\n${NANI}`, FE_BODY, { ...FE_COMMIT, isFirstContact: true, at: "2026-12-02T01:00:00Z" }), // 下書きの何卒を手で外した（逆）
  turn(FE_BODY, `${FE_BODY}\n${NANI}`, { ...FE_COMMIT, isFirstContact: false, at: "2026-12-03T01:00:00Z" }), // 2回目以降: 変えない
  turn(FE_BODY, `${FE_BODY}\n${NANI}`, { ...CLOSER_TRUE, isFirstContact: true, at: "2026-12-04T01:00:00Z" }), // 別の分かれ道（理由の鍵が違う）: 変えない
  turn(FE_BODY, `${FE_BODY}\n${NANI}`, { ...FE_COMMIT, closerNanisotsu: true, isFirstContact: true, at: "2026-12-05T01:00:00Z" }), // 今の決めがもう付ける: 変えない
  turn(FE_BODY, `${FE_BODY}\n${NANI}`, { ...FE_COMMIT, closerNanisotsu: undefined, isFirstContact: true, at: "2026-12-06T01:00:00Z" }), // 決めの無い番: 数えない
];

t("初回の入口: 変えるのは 初回×節目の伴走宣言×今の決めが付けない の番だけ・下書きの見込みは何卒あり", () => {
  assert.deepEqual(feTurns.map((x) => x.feChanged), [true, true, true, true, true, false, false, false, false]);
  assert.deepEqual(feTurns.slice(0, 5).map((x) => [x.feNow, x.feDraft]), [[true, true], [true, true], [true, true], [true, true], [true, true]]);
  assert.equal(feTurns[5].feNow, false); // 2回目以降は今の決めのまま
  assert.equal(feTurns[6].feNow, true); // 別の分かれ道は今の決め（付ける）のまま
  assert.equal(feTurns[8].feNow, null); // 決めの無い番
  assert.deepEqual(feTurns.map((x) => x.month), ["2026-09", "2026-09", "2026-11", "2026-12", "2026-12", "2026-12", "2026-12", "2026-12", "2026-12"]);
  assert.deepEqual(feTurns.slice(0, 5).map((x) => x.edited), [true, false, true, false, true]);
});

t("初回の入口: 手の直しで分ける（合う・逆・下書きにあり残した・付けずに送った＝そのまま／ほかを直した）と月の和", () => {
  const a = aggregateNani(feTurns);
  assert.deepEqual(selfCheckNani(a), []);
  assert.deepEqual({ ...a.fe }, { nowFit: a.fe.nowFit, draftFit: a.fe.draftFit, changed: 5, agree: 1, against: 1, draftYes: 2, bothYes: 1, notAdded: 2, notAddedSame: 1, notAddedEdited: 1 });
  // 決め: 今は付けないで当たるのが 付けずに送った2＋外した1、on は 足した1＋残した1 が当たる（変えない番の当たりは同じ）
  assert.equal(a.fe.nowFit - a.nowFit, (1 + 1) - (1 + 2));
  // 下書きの見込み: 足した1 が当たりに・付けずに送った2 が外れに（下書きにあった番は同じ）
  assert.equal(a.fe.draftFit - a.draftFit, 1 - 2);
  assert.deepEqual(Object.keys(a.feMonths).sort(), ["2026-09", "2026-11", "2026-12"]);
  assert.equal(a.feMonths["2026-12"].against, 1);
  assert.equal(a.feMonths["2026-09"].changed, 2);
  const line = naniFirstEntranceLine(a);
  assert.ok(line.includes("変える番 5") && line.includes("合う 1・逆 1") && line.includes("外した 1/2") && line.includes("付けずに送った 2（そのまま 1・ほかを直した 1"), line);
  assert.ok(line.includes("2026-11〜2026-12"), line);
  const rows = naniMetricRows(a);
  const hand = rows.find((r) => r.metric === "phrase_nanisotsu:first_entrance_hand");
  assert.ok(hand && hand.value === 1 && hand.n === 5, JSON.stringify(hand));
  assert.ok(rows.some((r) => r.metric === "phrase_nanisotsu:first_entrance_month.2026-11") && rows.every((r) => r.metric.length <= 100));
  assert.ok(asciiOnly(rows.filter((r) => r.metric.includes("first_entrance"))));
});

t("初回の入口: 悪い入力（月の鍵・束ねの改ざん）を自己点検で止める", () => {
  const a = aggregateNani(feTurns);
  a.fe.agree += 1;
  assert.ok(selfCheckNani(a).includes("fe_split"));
  const b = aggregateNani(feTurns);
  b.feMonths["2026-12"].changed += 1;
  assert.ok(selfCheckNani(b).includes("fe_months_changed"));
  const c = aggregateNani(feTurns);
  c.fe.draftFit += 1;
  assert.ok(selfCheckNani(c).includes("fe_draft_delta"));
  const bad = naniCompareOf({ draft: FE_BODY, sent: FE_BODY, ...FE_COMMIT, isFirstContact: true, at: "そのうち" });
  assert.equal(bad.month, "-");
  const d = aggregateNani([bad]);
  assert.deepEqual(selfCheckNani(d), []);
  const e = aggregateNani([bad]);
  e.feMonths["x\u3042"] = e.feMonths["-"];
  delete e.feMonths["-"];
  assert.ok(selfCheckNani(e).some((x) => x.startsWith("fe_month_key:")));
  // 初回が分からない番は変えない（数えもしない）
  const u = naniCompareOf({ draft: FE_BODY, sent: FE_BODY, ...FE_COMMIT, isFirstContact: undefined });
  assert.equal(u.ok, false);
  assert.equal(u.feChanged, false);
});

// ── 2026-12-29 #2058: 2回目以降の PS_CONDITION_CHANGE の足すだけの出口（NANISOTSU_END_ROLE_PS_COND）と戻しの合図 ──────────
{
  const PS_ECHO = "エリアは梅田・中津・福島・野田・西梅田の周辺全域、家賃は管理費込みで9万円以内、間取りは1LDK以上、築年数は15年以内、駅からの徒歩は10分以内、2階以上でバストイレ別のご条件で";
  const PS_LONG = `かしこまりました！！\n${PS_ECHO}新たにピックアップしてお送りさせて頂きます😌！！\nテストさんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！`;
  const PS_CHECK = `かしこまりました！！\n${CHECK}\n${NANI}`;
  const ps = (draft: string, sent: string, o: Partial<NaniTurnIn> = {}) => turn(draft, sent, { cell: "PS_CONDITION_CHANGE", ...o });

  t("ps: このセルの2回目以降で付けるの通に足す・竹内さんも付けていれば合う", () => {
    const r = ps(PS_LONG, `${PS_LONG}\n${NANI}`);
    assert.equal(r.psCell, true);
    assert.equal(r.psAdded, true);
    assert.equal(r.ps, true);
    assert.equal(r.draft, false);
    const a = aggregateNani([r]);
    assert.deepEqual([a.ps.n, a.ps.tk, a.ps.added, a.ps.agree, a.ps.notAdded, a.ps.draftFit, a.ps.psFit], [1, 1, 1, 1, 0, 0, 1]);
    assert.deepEqual(selfCheckNani(a), []);
  });
  t("ps: 竹内さんが付けずに送った番は付けずに送った（そのまま／ほかを直した）に分ける", () => {
    const same = ps(PS_LONG, PS_LONG), edited = ps(PS_LONG, PS_LONG.replace("全力で", "精一杯"));
    const a = aggregateNani([same, edited]);
    assert.deepEqual([a.ps.added, a.ps.agree, a.ps.notAdded, a.ps.notAddedSame, a.ps.notAddedEdited], [2, 0, 2, 1, 1]);
    assert.equal(a.ps.psFit - a.ps.draftFit, -2);
    assert.deepEqual(selfCheckNani(a), []);
  });
  t("ps: 外さない（確認の約束で終える通の何卒の行はそのまま・全体の決めの on は外す）", () => {
    const r = ps(PS_CHECK, PS_CHECK);
    assert.equal(r.psCell, true);
    assert.equal(r.psAdded, false);
    assert.equal(r.ps, true);
    assert.equal(r.on, false);
  });
  t("ps: 初回・ほかのセル・セル無し・入力の問題の番は当たらない（今の下書きのまま）", () => {
    for (const r of [ps(PS_LONG, PS_LONG, { isFirstContact: true }), turn(PS_LONG, PS_LONG, { cell: "PS_CONDITION_CHANGE_SEARCHED" }), turn(PS_LONG, PS_LONG, { cell: "ANY_CONDITION_CHANGE" }), turn(PS_LONG, PS_LONG), ps(PS_LONG, "")]) {
      assert.equal(r.psCell, false);
      assert.equal(r.psAdded, false);
      assert.equal(r.ps, r.draft);
    }
  });
  t("ps: 締めのあいさつ（よろしくお願い の言い方の違い）がある通には足さない", () => {
    const r = ps(PS_LONG.replace("かしこまりました！！", "かしこまりました！！\n今後ともよろしくお願いいたします！！"), "x");
    assert.equal(r.psCell, true);
    assert.equal(r.psAdded, false);
    assert.equal(ps(PS_LONG, "x").psAdded, true);
  });
  t("戻しの合図: 本番の出口の控えに nanisotsuPsCond がある番で竹内さんの文に何卒が無い番だけ数える", () => {
    const added = `${PS_LONG}\n${NANI}`;
    const removed = ps(added, PS_LONG, { exitNames: ["tidy", PS_COND_EXIT_NAME] });
    const kept = ps(added, added, { exitNames: [PS_COND_EXIT_NAME] });
    const other = ps(added, PS_LONG, { exitNames: ["nanisotsuByEndRole"] });
    const none = ps(added, PS_LONG, { exitNames: "nanisotsuPsCond" as unknown as string[] });
    const a = aggregateNani([removed, kept, other, none]);
    assert.deepEqual([a.ps.prodAdded, a.ps.prodRemovedBySender], [2, 1]);
    assert.deepEqual(selfCheckNani(a), []);
    const rows = naniMetricRows(a);
    const fit = rows.find((x) => x.metric === "phrase_nanisotsu:ps_cond_fit"), sig = rows.find((x) => x.metric === "phrase_nanisotsu:ps_cond_removed_by_sender");
    assert.ok(fit && sig);
    assert.equal(sig!.value, 1);
    assert.equal(sig!.n, 2);
    assert.equal(fit!.n, a.ps.n);
    assert.ok(asciiOnly(rows.map((x) => x.metric)));
    assert.match(naniPsCondLine(a), /竹内さんが消して送った 1/);
    assert.match(naniPsCondLine(a), /外す 0/);
  });
  t("ps の自己点検: 足した番の内訳・当たりの差・戻しの合図の分母が崩れたら止める", () => {
    const base = [ps(PS_LONG, `${PS_LONG}\n${NANI}`), ps(PS_LONG, PS_LONG)];
    const a = aggregateNani(base); a.ps.added += 1;
    assert.ok(selfCheckNani(a).includes("ps_split"));
    const b = aggregateNani(base); b.ps.psFit += 1;
    assert.ok(selfCheckNani(b).includes("ps_fit_delta"));
    const c = aggregateNani(base); c.ps.prodRemovedBySender = 1;
    assert.ok(selfCheckNani(c).includes("ps_prod"));
    const d = aggregateNani(base); d.ps.notAddedSame += 1;
    assert.ok(selfCheckNani(d).includes("ps_not_added_split"));
  });
  t("ps の出口の控えの名前は本番の generate-reply と同じ字", () => {
    const route = readFileSync(join(__dirname, "..", "..", "..", "app", "api", "generate-reply", "route.ts"), "utf8");
    assert.equal((route.match(new RegExp(`"${PS_COND_EXIT_NAME}"`, "g")) ?? []).length, 2);
  });
}

console.log(`\n${ok} ok`);
