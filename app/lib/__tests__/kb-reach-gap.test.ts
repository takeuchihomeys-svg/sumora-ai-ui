// 2026-12-23 W2（KB_REACH_GAP_MORNING）: 竹内さんの P1 の決めにブレインへ届く道があるかの点検。行は 12/15・12/23 の実物の題と適用の欄の形
// 実行: npx tsx app/lib/__tests__/kb-reach-gap.test.ts
import assert from "node:assert/strict";
import { codeMarksOf, codeMarksSplit, NAME_ONLY_MARK_RE, markPlaceOf, weakCodeOf, reachKindOf, kbReachSummary, kbReachMorningLine, kbReachGapMorningOn, kbReachVerdict, kbReachDetailOf, kbSitWatchOf, KB_REACH_METRIC, type ReachRow, type CodeNames } from "../kb-reach-gap";
let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

const names: CodeNames = { files: new Set(["hold-soft-next", "check-result-aims", "two-stage"]), switches: new Set(["HOLD_SOFT_1015", "TWO_STAGE_BROUGHT_BOTH"]) };
const row = (id: string, title: string, applied_to: string, created_at: string, insight = ""): ReachRow => ({ id, title, applied_to, created_at, insight, rationale: null, context: null });

// 12/15 の決め（適用の欄が「ブレイン・返信」だけ＝コードの印なし）
const r216 = row("216ef0bb-0000", "【決定】送った部屋が「募集なし」と返した後のお礼だけの番は「都度確認＋引き続きピックアップ」で締める", "ブレイン・返信（物件確認の結果の後のお礼）", "2026-12-15T05:00:00Z");
// 10/15 の決め（適用の欄にファイルとスイッチ）
const ra7a = row("a7a7ae4c-0000", "【決定】送った物件が刺さっているかはブレインが読む", "app/lib/hold-soft-next.ts（isThanksOnly）・戻す HOLD_SOFT_1015=off", "2026-10-15T05:00:00Z");
// 12/15 の決め（適用の欄にファイルの名前だけ＝コードにある basename）
const r735 = row("73fac451-0000", "【決定】物件確認した で入居できる日を伝えた後は内覧へ", "check-result-aims・ブレイン", "2026-12-15T06:00:00Z");
// コードに無い kebab の語・スイッチに見える大文字の語（コードに無い）は印にしない
const rfake = row("0b82e4b1-0000", "【決定】質を上げるのが最優先", "統括役の見回り・self-improve-dream・ANY_THING_NEW", "2026-12-20T06:00:00Z");
// 状況の表にだけある決め
const rsit = row("9b8dbfca-0000", "【決定】お客様の時期の質問には今の状況を整理し不動産の知識で答える", "ブレイン・返信", "2026-11-20T06:00:00Z");
// 本文の道でもコードの印
const rbody = row("44fd05d5-0000", "【決定】持ち込み物件の約束は確認＋見積の両方", "two-stage", "2026-10-07T06:00:00Z", "→ app/lib/two-stage.ts に brought。戻す: TWO_STAGE_BROUGHT_BOTH=off");

t("ブレイン・返信だけは印なし", codeMarksOf(r216, names).length === 0);
t("ファイルの道とスイッチは印", codeMarksOf(ra7a, names).includes("HOLD_SOFT_1015") && codeMarksOf(ra7a, names).some((x) => x.includes("hold-soft-next")));
t("コードにある basename は印", codeMarksOf(r735, names).includes("check-result-aims"));
t("コードに無い名前は印にしない", codeMarksOf(rfake, names).length === 0);
t("本文の道も印", reachKindOf(rbody, new Set(), names) === "code");

// コードの注記が id8 を引いている決めは、欄に印が無くてもコードの印（216ef0bb は 12/15 に CHECK_PARTIAL_ACK_CLOSE で作られた）
t("注記の id8 は印", reachKindOf(r216, new Set(), { ...names, cited: new Set(["216ef0bb"]) }) === "code" && codeMarksOf(r216, { ...names, cited: new Set(["216ef0bb"]) })[0] === "kb:216ef0bb");

const sit = new Set(["9b8dbfca-0000", "a7a7ae4c-0000", "retired-0000"]);
t("216ef0bb は道なし", reachKindOf(r216, sit, names) === "none");
t("状況の表だけ", reachKindOf(rsit, sit, names) === "situation");
t("コードの印は状況の表より先", reachKindOf(ra7a, sit, names) === "code");

const now = Date.parse("2026-12-23T00:00:00Z");
const s = kbReachSummary([r216, ra7a, r735, rfake, rsit, rbody], sit, names, { nowMs: now, sitStage: "off" });
t("数", s.n === 6 && s.code === 3 && s.situation === 1 && s.none === 2);
t("14日の内の道なし（12/15・12/20）", s.noneRecent === 2);
t("表の古い行（写しに無い）", s.sitStale === 1);
t("道なしは新しい順", s.noneTop[0].id8 === "0b82e4b1" && s.noneTop[1].id8 === "216ef0bb");
t("題の【決定】は外す", !s.noneTop[0].title.startsWith("【"));
const line = kbReachMorningLine(s);
t("1行", !line.includes("\n") && line.startsWith("- 決めがブレインに届く道"));
t("off の時は届かないと書く", line.includes("off の間は状況の表も届かない") && line.includes("道なし 2"));
t("段が on なら段を書く", kbReachMorningLine({ ...s, sitStage: "pct:50" }).includes("BRAIN_PRIORITY_KB_SITUATION=pct:50"));
t("段が読めない", kbReachMorningLine({ ...s, sitStage: null }).includes("=読めない"));
t("既定 on・=off で止まる", kbReachGapMorningOn({}) === true && kbReachGapMorningOn({ KB_REACH_GAP_MORNING: "off" }) === false);
// 2026-12-24 W1（統括役 12/24・KB 246945a7）: 竹内さんの考え方の本（owner-thinking-book・BRAIN_OWNER_BOOK）の名前だけの印はコードに数えない
{
  const nb: CodeNames = { files: new Set([...names.files, "owner-thinking-book", "owner-thinking-book-server"]), switches: new Set([...names.switches, "BRAIN_OWNER_BOOK", "BRAIN_OWNER_BOOK_ONLY_BASE"]) };
  const rBook = row("8569c584-0000", "【決定】物件ごとに状況を把握できていたら出来る", "app/lib/owner-thinking-book.ts（竹内さんの考え方の本）・BRAIN_OWNER_BOOK=on で引く", "2026-11-11T05:00:00Z", "owner-thinking-book-server が場面で引く");
  const rBookAnd = row("1cbe81a4-0000", "【決定】状況を読み取る", "app/lib/owner-thinking-book.ts・app/lib/hold-soft-next.ts（isThanksOnly）", "2026-11-11T06:00:00Z");
  const rBookSit = row("9b8dbfca-1111", "【決定】時期の質問に答える", "owner-thinking-book・BRAIN_OWNER_BOOK_ONLY_BASE", "2026-11-20T06:00:00Z");
  t("本の道・basename・スイッチ名は印にしない（名前だけの側へ）", codeMarksOf(rBook, nb).length === 0 && codeMarksSplit(rBook, nb).nameOnly.length >= 3 && codeMarksSplit(rBook, nb).nameOnly.every((m) => NAME_ONLY_MARK_RE.test(m)));
  t("本だけの行は道なし・状況の表にあれば状況の表だけ", reachKindOf(rBook, new Set(), nb) === "none" && reachKindOf(rBookSit, new Set(["9b8dbfca-1111"]), nb) === "situation");
  t("道は1つ目だけでなく全部見る（1つ目が本の道でも後ろの道は印）", codeMarksOf(rBookAnd, nb).includes("app/lib/hold-soft-next.ts") && !codeMarksOf(rBookAnd, nb).some((m) => NAME_ONLY_MARK_RE.test(m)) && reachKindOf(rBookAnd, new Set(), nb) === "code");
  t("注記の id8 は本の名前が並んでも印", reachKindOf(rBook, new Set(), { ...nb, cited: new Set(["8569c584"]) }) === "code");
  t("本に似た名前でも別のファイル・スイッチは今まで通り印", codeMarksOf(ra7a, nb).includes("HOLD_SOFT_1015") && codeMarksOf(r735, nb).includes("check-result-aims"));
  const sb2 = kbReachSummary([rBook, rBookAnd, rBookSit, ra7a, r216], new Set(["9b8dbfca-1111"]), nb, { nowMs: now, sitStage: "off" });
  t("数: 本の名前だけで数えなかった行（道なし1・状況の表1）", sb2.nameOnly === 2 && sb2.code === 2 && sb2.situation === 1 && sb2.none === 2);
  t("1行に本の名前だけの数が出る・0 なら出さない", kbReachMorningLine(sb2).includes("考え方の本の名前だけの印は数えない 2") && !kbReachMorningLine(s).includes("考え方の本"));
}
// 2026-12-24 W1（統括役の決め 12/24 05:48）: 印が全部本番で動かない所の行は、道なしに混ぜずコードの印の内訳（scripts だけ・off のスイッチだけ）に数える
{
  const nl: CodeNames = {
    files: new Set(["hold-soft-next", "kb-eval-set", "audit-foo-bar"]), switches: new Set(["HOLD_SOFT_1015", "OLD_SWITCH_OFF"]), cited: new Set(["aaaa0001", "bbbb0002"]),
    liveFiles: new Set(["hold-soft-next"]), liveCited: new Set(["aaaa0001"]), liveFileNames: new Set(["hold-soft-next.ts"]),
    paths: new Set(["app/lib/hold-soft-next.ts", "scripts/audit-foo-bar.ts", "app/lib/__tests__/hold-soft-next.test.ts"]), fileNames: new Set(["hold-soft-next.ts", "audit-foo-bar.ts", "hold-soft-next.test.ts"]),
    offSwitches: new Set(["OLD_SWITCH_OFF"]),
  };
  t("注記の id8: 本番の所にあれば live・scripts だけなら scripts", markPlaceOf("kb:aaaa0001", nl) === "live" && markPlaceOf("kb:bbbb0002", nl) === "scripts");
  t("道: app の今ある道は live・scripts の道／試験の道／今は無い道は scripts", markPlaceOf("app/lib/hold-soft-next.ts", nl) === "live" && markPlaceOf("scripts/audit-foo-bar.ts", nl) === "scripts" && markPlaceOf("app/lib/__tests__/hold-soft-next.test.ts", nl) === "scripts" && markPlaceOf("app/lib/gone-file.ts", nl) === "scripts");
  t("ファイルの名前だけ: 本番の所にあれば live・scripts だけ／今は無い名前は scripts", markPlaceOf("hold-soft-next.ts", nl) === "live" && markPlaceOf("audit-foo-bar.ts", nl) === "scripts" && markPlaceOf("gone-file.ts", nl) === "scripts");
  t("kebab の basename: 本番の所にあれば live・scripts だけなら scripts", markPlaceOf("hold-soft-next", nl) === "live" && markPlaceOf("kb-eval-set", nl) === "scripts");
  t("スイッチ: 本番の段が off なら off・それ以外（読めないも）は live", markPlaceOf("OLD_SWITCH_OFF", nl) === "off" && markPlaceOf("HOLD_SOFT_1015", nl) === "live");
  t("材料の欄が無ければ分けない（今まで通り live）", markPlaceOf("kb:bbbb0002", names) === "live" && markPlaceOf("scripts/audit-foo-bar.ts", names) === "scripts" && markPlaceOf("app/lib/gone-file.ts", names) === "live" && markPlaceOf("OLD_SWITCH_OFF", names) === "live");
  const rLive = row("aaaa0001-0000", "【決定】本番の所に注記", "scripts/audit-foo-bar.ts・kb-eval-set", "2026-12-20T00:00:00Z");
  const rScr = row("bbbb0002-0000", "【決定】scripts だけ", "scripts/audit-foo-bar.ts・kb-eval-set・app/lib/gone-file.ts", "2026-12-20T00:00:00Z");
  const rOff = row("cccc0003-0000", "【決定】off のスイッチだけ", "戻す OLD_SWITCH_OFF=off", "2026-12-20T00:00:00Z");
  const rMix = row("dddd0004-0000", "【決定】scripts と off", "kb-eval-set・OLD_SWITCH_OFF", "2026-12-20T00:00:00Z");
  const rNone = row("eeee0005-0000", "【決定】印なし", "ブレイン・返信", "2026-12-20T00:00:00Z");
  t("行の弱さ: 本番の印が1つでもあれば null・scripts だけ・off だけ・混ざれば scripts・印なしは null", weakCodeOf(rLive, nl) === null && weakCodeOf(rScr, nl) === "scripts" && weakCodeOf(rOff, nl) === "off" && weakCodeOf(rMix, nl) === "scripts" && weakCodeOf(rNone, nl) === null);
  t("scripts だけ・off だけの行も届く道はコードのまま（道なしに混ぜない）", [rScr, rOff, rMix].every((r) => reachKindOf(r, new Set(), nl) === "code"));
  const s3 = kbReachSummary([rLive, rScr, rOff, rMix, rNone], new Set(), nl, { nowMs: now, sitStage: "off" });
  t("数: コードの印 4（うち scripts だけ 2・off だけ 1）・道なし 1", s3.code === 4 && s3.scriptsOnly === 2 && s3.offOnly === 1 && s3.none === 1);
  const l3 = kbReachMorningLine(s3);
  t("1行に別の数で出る・材料が無い時（0・0）は出さない", l3.includes("コードの印 4（うち scripts だけの印 2・off のスイッチだけ 1）") && l3.includes("道なし 1") && !kbReachMorningLine(s).includes("scripts だけの印"));
}
{ // 2027-01-01 統括役（#2243）: 朝の数を残す形と流れの点検の判定
  const NOW = Date.parse("2027-01-02T00:00:00Z"); // JST 01/02 09:00
  const s = kbReachSummary([r216, ra7a, rsit], new Set([rsit.id]), names, { nowMs: NOW, sitStage: "off" });
  const det = kbReachDetailOf(s);
  t("detail に内訳と段と道なしの上位", det.none === 1 && det.situation === 1 && det.code === 1 && det.sitStage === "off" && det.noneTop?.[0]?.id8 === "216ef0bb");
  t("物差しの名前", KB_REACH_METRIC === "core:kb_reach_gap");
  const day = (d: string, none: number, sitStage: string | null, situation = 1) => ({ day: d, value: none, n: 3, detail: { none, situation, code: 1, sitStage } });
  t("読んでいない＝？", kbReachVerdict(undefined, null, NOW).state === "unknown");
  t("記録が無い＝赤", kbReachVerdict(null, null, NOW).state === "bad");
  t("状況の表だけの決めがあるのに off＝赤", kbReachVerdict(day("2027-01-02", 1, "off"), null, NOW).why.startsWith("状況の表だけで届く決め 1行が、BRAIN_PRIORITY_KB_SITUATION=off"));
  t("状況の表だけが 0 なら off でも赤にしない", kbReachVerdict(day("2027-01-02", 1, "off", 0), null, NOW).state === "ok");
  t("段が読めない時は段の赤にしない", kbReachVerdict(day("2027-01-02", 1, null), null, NOW).state === "ok");
  t("道なしが増えた＝赤", /道なしが7日で 0→1 に増えた/.test(kbReachVerdict(day("2027-01-02", 1, "all"), day("2026-12-26", 0, "all"), NOW).why));
  t("減った・同じ＝緑", kbReachVerdict(day("2027-01-02", 1, "all"), day("2026-12-26", 1, "all"), NOW).state === "ok");
  t("2日古い＝赤", /記録が 2日古い/.test(kbReachVerdict(day("2026-12-31", 1, "all"), null, NOW).why) && kbReachVerdict(day("2027-01-01", 1, "all"), null, NOW).state === "ok");
  // 2027-01-02 統括役（#2304）: 夜の札付けの数（決めを生んだ番に届く割合・札待ち）
  const q = (d: string, m: string, value: number, detail?: unknown) => ({ day: d, metric: `kb_sit:${m}`, value, detail });
  const D = { untagged: 12, waiting: 3, review: 2, oldestDays: 1, hold: false }, w = kbSitWatchOf([q("2027-01-01", "reach", 40), q("2027-01-02", "reach", 38.5, D), q("2027-01-02", "fit", 58.8), q("2027-01-01", "fit", 10)])!;
  t("札の数: 一番新しい日・同じ日の合う割合・7日の一番・内訳", w.day === "2027-01-02" && w.reach === 38.5 && w.fit === 58.8 && w.best7d === 40 && w.untagged === 12 && w.waiting === 3 && w.oldestDays === 1);
  t("札の数: 行が無ければ null・判定は今までと同じ", kbSitWatchOf([]) === null && kbSitWatchOf([q("2027-01-02", "fit", 1)]) === null && kbReachVerdict(day("2027-01-02", 1, "all"), null, NOW, null).state === "ok");
  const v = (x: Partial<typeof w>) => kbReachVerdict(day("2027-01-02", 1, "all"), null, NOW, { ...w, ...x });
  t("緑の時も届く割合と目標が出る", v({}).state === "ok" && /決めを生んだ番に届く 38\.5%（目標 60%・01-02）・引いた決めの向きが合う 58\.8%・札の無い決め 12/.test(v({}).why));
  t("札待ちが3日を超えた＝赤（3日ちょうどは緑）", /札待ちの決めが 4日進んでいない/.test(v({ oldestDays: 4 }).why) && v({ oldestDays: 4 }).state === "bad" && v({ oldestDays: 3 }).state === "ok" && v({ oldestDays: null }).state === "ok");
  t("止めのまま待つと赤に止めの訳が出る", /関所で止め/.test(v({ oldestDays: 5, hold: true }).why));
  t("届く割合が7日の一番から3ポイント下がった＝赤", /7日で 41\.5%→38\.5% に下がった/.test(v({ best7d: 41.5 }).why) && v({ best7d: 41.4 }).state === "ok");
}
console.log(`ok ${n}`);
