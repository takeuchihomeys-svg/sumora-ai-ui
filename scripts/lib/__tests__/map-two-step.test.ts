// 地図の2段の一手（判断書の sg.mt）の後の2段目の AIX の数え（台帳 #2068・作業員W2・2026-12-31・LLM 0・DB 0）
// 実行: npx tsx scripts/lib/__tests__/map-two-step.test.ts
//   ① 鍵の読み: sg.mt は「+」で分ける・AIX は aix_type の「/」の前（conductor-decision-hand の moveOfKind と同じ読み）
//   ② 数える番の門: 判断書が TWO_STEP_FROM（#2055 を含む最初の本番の版 80480eb の最初の判断）の後で、sg.mt の鍵がある番だけ
//   ③ 1つの番の行き先: 同じ番（返信の後・前・返信なし）・次の番・3番以内・その後・まだ・待ち／72時間の内・過ぎた・窓が開いている（境目を両側から）
//      ／別の駅へ移った（2段目の番まで・無ければ全部・同じ番の時は見ない）
//   ④ 集まり: 判断書の前の番を混ぜない（【線】の「混ぜた数 0」）・sg.mt の無い番を混ぜない・竹内さんの番だけ（takeuchi）・n は決まった番だけ・n が 20 を超えてから値を読む
//   ⑤ quality_daily の行: 毎日必ず takeuchi と all の2行（番が0でも＝欠けた日を作らない）・scope の CHECK と照らして問題なし・列は表にある物だけ
//   ⑥ 朝の1行: 累計・内訳・値を読むかどうか・昨日の番
//   ⑦ 台本の形: 読む欄は時刻・判断の id・書き手・一手の種類・押した AIX と判断書の sg.mt・駅だけ（本文の欄を読まない）・YUMA を除く
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TWO_STEP_FROM, TWO_STEP_METRIC, TWO_STEP_HOURS, TWO_STEP_READ_N, TWO_STEP_SCOPES, TWO_STEP_WHENS,
  twoStepKeysOf, aixKeyOf, isTwoStepTurn, twoStepOutcomeOf, twoStepAggOf, twoStepRowsOf, twoStepLineOf, jstDayOf,
  type TwoStepTurn, type TwoStepAix, type TwoStepLater,
} from "../map-two-step";
import { qualityDailyRowProblems, QUALITY_DAILY_SCOPES } from "../quality-daily-scope";
export {};
let passed = 0, failed = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`, extra ?? ""); } };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const H = 3_600_000;
const T0 = Date.parse("2026-12-30T01:00:00.000Z");
const at = (h: number) => new Date(T0 + h * H).toISOString();
const K = "property_check_result";
const mk = (o: Partial<TwoStepTurn> = {}): TwoStepTurn => ({
  turnAt: at(0), decisionAt: at(0.01), writer: "takeuchi", firstMove: "reply", replyAt: at(0.1), aix: [], mt: K, node: "estimate", later: [], ...o,
});
const ax = (k: string | null, h: number): TwoStepAix => ({ aixType: k, at: at(h) });
const lt = (h: number, aix: TwoStepAix[] = [], node: string | null = "estimate"): TwoStepLater => ({ turnAt: at(h), aix, node });
const NEAR = T0 + 10 * H;
const FAR = T0 + 30 * 24 * H;

// ① 鍵の読み
t("sg.mt は「+」で分ける（2つ）", eq(twoStepKeysOf("property_check_result+property_send"), ["property_check_result", "property_send"]));
t("sg.mt の空白・空・同じ鍵は除く", eq(twoStepKeysOf(" a + a +  "), ["a"]) && eq(twoStepKeysOf("+"), []) && eq(twoStepKeysOf(""), []) && eq(twoStepKeysOf(null), []) && eq(twoStepKeysOf(undefined), []));
t("AIX の鍵は aix_type の「/」の前", aixKeyOf("property_send/空き確認") === "property_send" && aixKeyOf("property_check_result") === "property_check_result" && aixKeyOf(" viewing_invite ") === "viewing_invite");
t("種類の分からない AIX は鍵なし（合うに数えない）", aixKeyOf(null) === null && aixKeyOf("") === null && aixKeyOf("  ") === null && aixKeyOf("/x") === null);

// ② 数える番の門
const FROM_MS = Date.parse(TWO_STEP_FROM);
t("TWO_STEP_FROM は 80480eb の最初の判断（12/31 に brain_version と git の祖先で確かめた値・動かす時は確かめ直す）", TWO_STEP_FROM === "2026-12-29T06:33:59.813Z");
t("判断書が TWO_STEP_FROM ちょうどなら数える（以上）", isTwoStepTurn({ decisionAt: new Date(FROM_MS).toISOString(), mt: K }));
t("判断書が TWO_STEP_FROM の 1ms 前なら数えない", !isTwoStepTurn({ decisionAt: new Date(FROM_MS - 1).toISOString(), mt: K }));
t("判断書の時刻が無い・読めないなら数えない", !isTwoStepTurn({ decisionAt: null, mt: K }) && !isTwoStepTurn({ decisionAt: "x", mt: K }));
t("sg.mt が無い・空なら数えない", !isTwoStepTurn({ decisionAt: at(0), mt: null }) && !isTwoStepTurn({ decisionAt: at(0), mt: " + " }));

// ③ 1つの番の行き先
{
  const o = twoStepOutcomeOf(mk({ aix: [ax(K, 0.5)], later: [lt(5, [], "viewing_arrange")] }), FAR);
  t("同じ番・返信の後（時間は返信の時刻から）・72時間の内・同じ番の時は移った駅を見ない", o.when === "same_turn" && o.order === "after_reply" && o.hours === 0.4 && o.h72 === "ok" && o.movedTo === null && o.hitAt === at(0.5), o);
}
{
  const o = twoStepOutcomeOf(mk({ aix: [ax(K, 0.1)] }), FAR);
  t("同じ番・返信と同じ時刻は返信の後", o.when === "same_turn" && o.order === "after_reply" && o.hours === 0, o);
}
{
  const o = twoStepOutcomeOf(mk({ aix: [ax(K, 0.05)] }), FAR);
  t("同じ番・返信の前（時間は 0 より下にしない）", o.when === "same_turn" && o.order === "before_reply" && o.hours === 0 && o.h72 === "ok", o);
}
{
  const o = twoStepOutcomeOf(mk({ replyAt: null, firstMove: "aix", aix: [ax(K, 0.5)] }), FAR);
  t("同じ番・返信なし（時間はお客様の通の時刻から）", o.when === "same_turn" && o.order === "no_reply" && o.hours === 0.5, o);
}
{
  const o = twoStepOutcomeOf(mk({ aix: [ax("viewing_invite", 0.2), ax(K, 0.9), ax(K, 0.6)] }), FAR);
  t("同じ番に合う AIX が2つなら早い方・鍵の違う AIX は見ない", o.when === "same_turn" && o.hitAt === at(0.6) && o.hours === 0.5, o);
}
{
  const o1 = twoStepOutcomeOf(mk({ aix: [ax("viewing_invite", 0.5)] }), NEAR), o2 = twoStepOutcomeOf(mk({ aix: [ax("viewing_invite", 0.5)] }), FAR);
  t("鍵の違う AIX だけ・後の番なし＝待ち（窓の内は開いている・過ぎたら行っていない）", o1.when === "waiting" && o1.h72 === "open" && o1.hitAt === null && o1.hours === null && o2.when === "waiting" && o2.h72 === "miss", [o1, o2]);
}
{
  const o = twoStepOutcomeOf(mk({ aix: [ax(null, 0.5), { aixType: K, at: null }] }), NEAR);
  t("種類の分からない AIX・時刻の無い AIX は合うに数えない", o.when === "waiting" && o.hitAt === null, o);
}
{
  const o = twoStepOutcomeOf(mk({ later: [lt(5, [ax(K, 6)])] }), FAR);
  t("次の番（時間は返信の時刻から 5.9）・同じ番でない時は order なし", o.when === "next_turn" && o.order === null && o.hours === 5.9 && o.h72 === "ok", o);
}
{
  const o1 = twoStepOutcomeOf(mk({ later: [lt(5), lt(10, [ax(K, 11)])] }), FAR);
  const o2 = twoStepOutcomeOf(mk({ later: [lt(5), lt(10), lt(20, [ax(K, 21)])] }), FAR);
  const o3 = twoStepOutcomeOf(mk({ later: [lt(5), lt(10), lt(20), lt(30, [ax(K, 31)])] }), FAR);
  t("後の2番目・3番目＝3番以内・4番目から＝その後", o1.when === "within3" && o2.when === "within3" && o3.when === "later" && o3.hours === 30.9, [o1.when, o2.when, o3.when, o3.hours]);
}
{
  const o1 = twoStepOutcomeOf(mk({ later: [lt(5), lt(8)] }), NEAR), o2 = twoStepOutcomeOf(mk({ later: [lt(5), lt(8)] }), FAR);
  t("後の番はあるが2段目なし＝まだ（窓の内は開いている・過ぎたら行っていない）", o1.when === "not_yet" && o1.h72 === "open" && o2.when === "not_yet" && o2.h72 === "miss", [o1, o2]);
}
{
  const o = twoStepOutcomeOf(mk({ later: [lt(10, [ax(K, 11)]), lt(5)] }), FAR);
  t("後の番は時刻の順に並べてから数える（入ってきた順によらない）", o.when === "within3" && o.hitAt === at(11), o);
}
{
  const o = twoStepOutcomeOf(mk({ later: [lt(5, [ax(K, 6)]), { turnAt: "x", aix: [ax(K, 1)], node: "estimate" }] }), FAR);
  t("時刻の読めない後の番は見ない", o.when === "next_turn" && o.hitAt === at(6), o);
}
{
  const o = twoStepOutcomeOf(mk({ aix: [ax(K, 0.5)], later: [lt(5, [ax(K, 6)])] }), FAR);
  t("同じ番にあれば後の番より先", o.when === "same_turn" && o.hitAt === at(0.5), o);
}
{
  const o = twoStepOutcomeOf(mk({ mt: "property_check_result+property_send", later: [lt(5, [ax("property_send", 6)])] }), FAR);
  t("鍵が2つならどちらでも2段目", o.when === "next_turn" && eq(o.keys, ["property_check_result", "property_send"]), o);
}
{
  // 72時間の境目（返信の時刻 at(0.1) から）
  const okAt = twoStepOutcomeOf(mk({ later: [lt(5, [ax(K, 0.1 + TWO_STEP_HOURS)])] }), FAR);
  const missAt = twoStepOutcomeOf(mk({ later: [lt(5, [ax(K, 0.1 + TWO_STEP_HOURS + 1 / 60)])] }), FAR);
  const start = T0 + 0.1 * H;
  const openAt = twoStepOutcomeOf(mk({ later: [lt(5)] }), start + TWO_STEP_HOURS * H - 1);
  const shutAt = twoStepOutcomeOf(mk({ later: [lt(5)] }), start + TWO_STEP_HOURS * H);
  t("72時間ちょうどは内・1分過ぎたら過ぎた", okAt.h72 === "ok" && okAt.hours === 72 && missAt.h72 === "miss", [okAt, missAt]);
  t("2段目なし: 72時間の 1ms 前は開いている・ちょうどで行っていない", openAt.h72 === "open" && shutAt.h72 === "miss", [openAt.h72, shutAt.h72]);
}
{
  const o = twoStepOutcomeOf(mk({ later: [lt(5, [], "estimate"), lt(10, [], "viewing_arrange"), lt(20, [ax(K, 21)], "interested")] }), FAR);
  t("移った: 2段目の番までで最初に元と違った駅", o.when === "within3" && o.movedTo === "viewing_arrange", o);
}
{
  const o1 = twoStepOutcomeOf(mk({ later: [lt(5, [ax(K, 6)], "interested")] }), FAR);
  const o2 = twoStepOutcomeOf(mk({ later: [lt(5, [ax(K, 6)], "estimate"), lt(10, [], "interested")] }), FAR);
  t("移った: 2段目の番の駅は見る・2段目の後の番は見ない", o1.movedTo === "interested" && o2.movedTo === null, [o1.movedTo, o2.movedTo]);
}
{
  const o1 = twoStepOutcomeOf(mk({ later: [lt(5, [], "estimate"), lt(10, [], "interested")] }), FAR);
  const o2 = twoStepOutcomeOf(mk({ later: [lt(5, [], null), lt(10, [], "interested")] }), FAR);
  const o3 = twoStepOutcomeOf(mk({ node: null, later: [lt(5, [], "interested")] }), FAR);
  t("移った: 2段目なしなら後の番の全部・駅の無い番は飛ばす・元の駅が無いなら見ない", o1.movedTo === "interested" && o2.movedTo === "interested" && o3.movedTo === null, [o1.movedTo, o2.movedTo, o3.movedTo]);
}

// ④ 集まり
{
  const turns: TwoStepTurn[] = [
    mk({ aix: [ax(K, 0.5)] }),                                                            // 竹内・同じ番・内
    mk({ writer: "employee", later: [lt(5, [ax(K, 80)])] }),                               // 従業員・次の番・過ぎた
    mk({ writer: null, firstMove: null, node: null, later: [] }),                          // 書き手なし・待ち（FAR で行っていない）
    mk({ decisionAt: new Date(FROM_MS - 86_400_000).toISOString(), aix: [ax(K, 0.5)] }),  // 判断書の前（sg.mt があっても混ぜない）
    mk({ decisionAt: null, aix: [ax(K, 0.5)] }),                                           // 判断書の時刻なし
    mk({ mt: null, aix: [ax(K, 0.5)] }),                                                   // 2段の一手でない
    mk({ firstMove: "aix", mt: "property_check_result+property_send", later: [lt(5, [], "interested"), lt(9, [ax("property_send", 10)], "interested")] }), // 竹内・3番以内・移った
  ];
  const all = twoStepAggOf(turns, FAR, "all"), tk = twoStepAggOf(turns, FAR, "takeuchi");
  t("判断書の前の番・時刻の無い番を混ぜない（【線】の混ぜた数 0）・別に数える", all.beforeFrom === 2 && all.turns === 4 && tk.beforeFrom === 2, [all.beforeFrom, all.turns]);
  t("sg.mt の無い番を混ぜない・別に数える", all.noTwoStep === 1 && tk.noTwoStep === 1);
  t("竹内さんの番だけ（takeuchi）・全部（all）", tk.turns === 2 && all.turns === 4, [tk.turns, all.turns]);
  t("いつの内訳の和＝番の数", Object.values(all.when).reduce((s, x) => s + x, 0) === all.turns && eq(all.when, { same_turn: 1, next_turn: 1, within3: 1, later: 0, not_yet: 0, waiting: 1 }), all.when);
  t("返信の後・前・なしは同じ番の時だけ", eq(all.order, { after_reply: 1, before_reply: 0, no_reply: 0 }), all.order);
  t("72時間: 内 2・過ぎた 2・開いている 0／n＝内＋過ぎた・値＝内÷n", eq(all.h72, { ok: 2, miss: 2, open: 0 }) && all.n === 4 && all.value === 50 && tk.n === 2 && tk.value === 100, [all.h72, all.n, all.value, tk.value]);
  t("最初の一手（返信・AIX・なし・分からない）", eq(all.first, { reply: 2, aix: 1, none: 0, unknown: 1 }), all.first);
  t("駅ごと（駅の無い番は「駅なし」）", eq(all.byNode, { estimate: { n: 3, hit: 3, ok72: 2 }, 駅なし: { n: 1, hit: 0, ok72: 0 } }), all.byNode);
  t("鍵ごと（鍵が2つの番は両方に数える）", eq(all.byKey, { property_check_result: { n: 4, hit: 3 }, property_send: { n: 1, hit: 1 } }), all.byKey);
  t("移った（2段目が出た・出ない・移った先）", eq(all.moved, { n: 1, hit: 1, noHit: 0, to: { interested: 1 } }), all.moved);
  const open = twoStepAggOf([mk({ later: [lt(5)] })], NEAR, "all");
  t("窓が開いている番は n に入れない（値は null）", open.turns === 1 && open.h72.open === 1 && open.n === 0 && open.value === null && !open.readValue, open);
}
{
  const many = (k: number) => Array.from({ length: k }, () => mk({ aix: [ax(K, 0.5)] }));
  const a20 = twoStepAggOf(many(TWO_STEP_READ_N), FAR, "takeuchi"), a21 = twoStepAggOf(many(TWO_STEP_READ_N + 1), FAR, "takeuchi");
  t("n が 20 の時は値を読まない・21 から読む（統括役 12/31「n が 20 を超えてから」）", TWO_STEP_READ_N === 20 && a20.n === 20 && !a20.readValue && a21.n === 21 && a21.readValue, [a20.readValue, a21.readValue]);
}

// ⑤ quality_daily の行
{
  const empty = twoStepRowsOf([], FAR, "2026-12-31", "2026-12-30");
  t("番が0でも takeuchi と all の2行（欠けた日を作らない）", empty.length === 2 && eq(empty.map((r) => r.scope), ["takeuchi", "all"]) && empty.every((r) => r.n === 0 && r.value === null && r.metric === TWO_STEP_METRIC), empty);
  t("scope は quality_daily の CHECK の名簿の中・照らして問題なし", TWO_STEP_SCOPES.every((s) => (QUALITY_DAILY_SCOPES as readonly string[]).includes(s)) && eq(qualityDailyRowProblems(empty), { badScope: [], dupKeys: [] }), qualityDailyRowProblems(empty));
  t("行の列は quality_daily にある物だけ（day・metric・scope・value・n・source・detail）", empty.every((r) => eq(Object.keys(r).sort(), ["day", "detail", "metric", "n", "scope", "source", "value"])), Object.keys(empty[0]));
  t("行の名前は根を動かさない別の行（統括役 12/31 の答え (a)）", TWO_STEP_METRIC === "map:promise:kept_true:two_step");
  const day30 = mk({ turnAt: "2026-12-30T14:59:00.000Z", decisionAt: "2026-12-30T14:59:30.000Z", replyAt: null, aix: [{ aixType: K, at: "2026-12-30T15:10:00.000Z" }] });
  const day31 = mk({ turnAt: "2026-12-30T15:00:00.000Z", decisionAt: "2026-12-30T15:00:30.000Z", replyAt: null, writer: "employee", later: [lt(40, [ax(K, 41)])] });
  const rows = twoStepRowsOf([day30, day31, mk({ decisionAt: null })], FAR, "2026-12-31", "2026-12-30");
  const tk = rows.find((r) => r.scope === "takeuchi"), all = rows.find((r) => r.scope === "all");
  const yd = (all?.detail.yesterday ?? {}) as { day?: string; turns?: number };
  t("JST の日の境目（15:00Z から次の日）", jstDayOf("2026-12-30T14:59:00.000Z") === "2026-12-30" && jstDayOf("2026-12-30T15:00:00.000Z") === "2026-12-31");
  t("昨日の分は JST の日で切る（累計とは別）", yd.day === "2026-12-30" && yd.turns === 1 && all?.detail.turns === 2, all?.detail);
  t("detail に線の決まりと混ぜなかった数を残す（from・72時間・20・値を読むか・判断書の前の番）",
    all?.detail.from === TWO_STEP_FROM && all?.detail.hours === 72 && all?.detail.read_n === 20 && all?.detail.read_value === false && all?.detail.before_from === 1 && all?.detail.no_two_step === 0 && tk?.n === 1 && all?.n === 2, [tk?.detail, all?.detail]);
}

// ⑥ 朝の1行
{
  const small = twoStepAggOf([mk({ aix: [ax(K, 0.5)] }), mk({ later: [lt(5)] })], FAR, "all");
  const line = twoStepLineOf(small, twoStepAggOf([], FAR, "takeuchi"), { day: "2026-12-30", agg: small });
  t("朝の1行: 12/29 からの累計・いつの内訳の6つ・n が小さい間は値を読まない", line.includes("12/29 からの累計") && TWO_STEP_WHENS.length === 6 && ["同じ番", "次の番", "3番以内", "その後", "まだ", "待ち"].every((w) => line.includes(w)) && line.includes("値は読まない（n 2・20 を超えてから）") && !line.includes("%（n"), line);
  t("朝の1行: 区切りは「｜」で6つ（見出し・いつ・72時間・値・移った・昨日）・昨日の日", line.split("｜").length === 6 && line.split("｜")[3].startsWith("竹内さんの値 ") && line.includes("昨日（12/30）の番 2"), line);
  const big = twoStepAggOf(Array.from({ length: 21 }, () => mk({ aix: [ax(K, 0.5)] })), FAR, "all");
  const line2 = twoStepLineOf(big, big, { day: "2026-12-30", agg: big });
  t("朝の1行: n が 20 を超えたら値を出す", line2.includes("100%（n 21）") && !line2.includes("値は読まない"), line2);
}

// ⑦ 台本の形（本文の欄を読まない・YUMA を除く・書き方の門は exam-night-jobs.test が見る）
{
  const src = readFileSync(join(__dirname, "..", "..", "map-two-step-daily.ts"), "utf8").replace(/\r\n/g, "\n");
  const sels = [...src.matchAll(/\.select\("([^"]*)"\)/g)].map((m) => m[1]);
  t("読む欄は3つの select だけ（欄を足したら止まる＝本文の欄を読まないか確かめてから直す）", eq(sels, [
    "conversation_id, customer_turn_at, decision_id, writer:verdict_detail->>staff_writer, fm_kind:verdict_detail->first_move->>kind, t0:staff_texts->0->>at, staff_aix",
    "conversation_id, customer_turn_at, decision_id, staff_aix",
    "id, created_at, mt:digest->cdv->sg->>mt, node:digest->cdv->>n",
  ]), sels);
  t("本文・状況の欄の名を読まない", !/situation|focus|digest->st|->>text|staff_texts->0->>text|message_text|body/.test(src));
  t("YUMA を除く", /r\.conversation_id !== YUMA_CONVERSATION_ID/.test(src));
  t("押した AIX から持つのは鍵と時刻だけ", /\.map\(\(p\) => \(\{ aixType: typeof p\.aix_type === "string" \? p\.aix_type : null, at: typeof p\.at === "string" \? p\.at : null \}\)\);/.test(src));
}

console.log(`\nmap-two-step: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
