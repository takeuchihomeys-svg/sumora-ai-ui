// 2026-12-23 W2（統括役の頼み・KB a42e7458・台帳 #1428）: 本物の外れの表の夜の候補・組の env・半分ずつ・比べ
// 実行: npx tsx scripts/lib/__tests__/realmiss-candidates.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertNoExamTools, examToolWhy, EXAM_TOOL_SWITCHES, testGatedNear, candidatesOf, candTally, classifyCandidate, dropFingerprint, examRevertWhy, groupEnv, humanWaitWhy, ledgerNowLinesOf, pickHalf, pinStageEnv, readsName, tableStageCheck, withAlsoOn, withTableStages, type CandFacts, type CandIn } from "../realmiss-candidates";
import { compareGroups, finalRouteOf, groupMismatchNotes, MAT_MISS_WHY, matMissWhyOf, NET_STOP_WHY, reportLines, rowVerdictOf, sumLine, stageDiffOf, STAGE_DIFF_WHY, tallyRows, uncomparableLine, uncomparableOf, type ExamRowLite, type SpecLite, type TableRowLite } from "../realmiss-compare";
import { stageOf } from "../../../app/lib/rollout";
import { withParentOffMarks, PARENT_OFF_WHY, type CandRow } from "../realmiss-candidates";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
/** 前の読み方（next_step の全文）で当たった言い方（realmiss-candidates の HUMAN_WAIT_RE と同じ字・#2264 の試験で「前は待ちだった」を確かめる） */
const HUMAN_WAIT_ANY = /画面で確かめ|画面で確認|YUMA\s*で\s*(?:見て|確かめ|目読み|確認)|見てから\s*on|竹内さんの確認待ち|竹内さんが確かめ|竹内さんに見て|竹内さんの(?:答え|判断|決め)(?:を)?待|竹内さんに(?:聞いて|聞く|確認中)|答え待ち/i;

// ─── 候補 ───
const facts = (o: Partial<CandFacts> = {}): CandFacts => ({
  readFiles: new Map([["BRAIN_X", ["app/lib/brain-core.ts"]], ["AIX_TEXT_ONLY", ["app/api/aix/action/route.ts"]], ["CRON_ONLY", ["app/api/cron/x/route.ts"]], ["UNREAD", ["app/lib/brain-core.ts"]], ["BRAIN_PROVIDER_OPENAI", ["app/lib/brain-core.ts"]], ["SHADOWY", ["app/lib/brain-core.ts"]], ["STAGED_Y", ["app/lib/reply-context.ts"]], ["CODE_ON_PCT", ["app/lib/brain-core.ts"]], ["TABLE_ONLY", ["app/lib/brain-core.ts"]]]),
  examFiles: new Set(["app/lib/brain-core.ts", "app/lib/reply-context.ts", "app/api/generate-reply/route.ts"]),
  aixTextFiles: new Set(["app/api/aix/action/route.ts", "app/lib/brain-core.ts"]),
  latestCommit: new Map(), ownerAsks: new Map(), ...o,
});
const ci = (o: Partial<CandIn>): CandIn => ({ sw: "BRAIN_X", state: "off", staged: null, prod: null, code: "off", ledger: null, ...o });
const c1 = classifyCandidate(ci({}), facts())!;
t("ブレインが読む off の物は候補・測れる", c1.cls === "候補" && c1.include && c1.measured);
const c2 = classifyCandidate(ci({ sw: "AIX_TEXT_ONLY" }), facts())!;
t("① AIX の文の先だけで読む物は外す（理由つき）", c2.cls === "AIX の文" && !c2.include && /AIX の文/.test(c2.why));
t("AIX の文の先とブレインの両方が読むファイルは外さない", classifyCandidate(ci({}), facts())!.cls === "候補");
const c3 = classifyCandidate(ci({ sw: "CRON_ONLY" }), facts())!;
t("表の試験の道に読むファイルが無い物は入れるが測れない印", c3.cls === "候補" && c3.include && !c3.measured && /測れない（表の試験の道に/.test(c3.why));
const c4 = classifyCandidate(ci({ sw: "UNREAD", code: null }), facts())!;
t("コードの既定の読み方が分からない物は入れるが測れない印", c4.include && !c4.measured && /読み方が分からない/.test(c4.why));
{
  // 2027-01-02 作業員W1（統括役の決め #2267）: 測れないまま組に入れない名簿（名前を移して候補に戻った5本）。測れる名前・名簿に無い名前は今まで通り
  const hold = new Map([["UNREAD", "退役の行から開いた行へ名前を移した（作った訳）"], ["BRAIN_X", "名簿にあるが測れる"]]);
  const u = classifyCandidate(ci({ sw: "UNREAD", code: null, codeWhy: "名前だけ出る" }), facts({ unmeasuredHold: hold }))!;
  t("#2267: 名簿にあって測れない物は組の外（訳＝名簿の訳＋測れない訳・codeWhy も）", u.cls === "測れない（組の外）" && !u.include && !u.measured && u.why.startsWith("退役の行から開いた行へ") && /測れない（コードの既定の読み方が分からない＝on が効くか不明・名前だけ出る）/.test(u.why));
  t("#2267: 名簿にあっても測れる物は候補のまま（測れるようになったら戻る）", classifyCandidate(ci({}), facts({ unmeasuredHold: hold }))!.cls === "候補");
  t("#2267: 名簿に無い測れない物は今まで通り入れる（前から組にいる物を触らない）", classifyCandidate(ci({ sw: "UNREAD", code: null }), facts({ unmeasuredHold: new Map() }))!.include === true);
  const set = candidatesOf([ci({ sw: "UNREAD", code: null }), ci({})], facts({ unmeasuredHold: hold }));
  t("#2267: 組の外の物は on に入らず keepOff（両方の組で本番と同じ off）", !set.on.includes("UNREAD") && set.keepOff.includes("UNREAD") && set.on.includes("BRAIN_X") && candTally(set.rows)["外す: 測れない（組の外）"] === 1);
  const file = JSON.parse(readFileSync("scripts/brain-exam/realmiss-unmeasured-hold.json", "utf8")) as Record<string, string>;
  t("#2267: 名簿のファイルは5本・訳の無い行が無い", Object.keys(file).filter((k) => !k.startsWith("_")).length === 5 && Object.entries(file).every(([, v]) => String(v).trim().length > 0));
}
t("#2265: 読めない訳（スイッチの一生の codeWhy）を測れないの印に添える", /読み方が分からない＝on が効くか不明・名前だけ出る/.test(classifyCandidate(ci({ sw: "UNREAD", code: null, codeWhy: "名前だけ出る" }), facts())!.why));
t("② 台帳が waiting_owner は竹内さん待ち", classifyCandidate(ci({ ledger: { id: 9, stage: "waiting_owner" } }), facts())!.cls === "竹内さん待ち");
t("② 次の一手が竹内さんの答え待ち・YUMA で見てから on も竹内さん待ち（済んだ報告は当てない）",
  humanWaitWhy(ci({ ledger: { id: 9, stage: "built_off", next_step: "12/13 main。竹内さんの答え待ち: 申込の前の確かめの線" } }), undefined)?.includes("#9") === true
  && humanWaitWhy(ci({ ledger: { id: 9, stage: "built_off", blocker: "YUMA で見てから on" } }), undefined) !== null
  && humanWaitWhy(ci({ ledger: { id: 9, stage: "built_off", next_step: "目読み誤り0を確かめた（済み）" } }), undefined) === null);
{
  // 2027-01-02 作業員W1（#2264・統括役の決め ア）: 竹内さん待ちに読むのは 段 waiting_owner・止まりの欄・次の一手の今の行（頭の1行／時刻の一番新しい1行）だけ。
  //   文は作った物（本番の台帳の文は入れない）。01/01 の候補の7本は id と「古い行だけに待つ言葉がある」形だけを使う
  const NOW = Date.parse("2027-01-02T04:00:00+09:00");
  const L = (id: number, o: { stage?: string; blocker?: string | null; next_step?: string | null }) => ci({ ledger: { id, stage: o.stage ?? "built_off", blocker: o.blocker ?? null, next_step: o.next_step ?? null } });
  const w = (id: number, o: Parameters<typeof L>[1]) => humanWaitWhy(L(id, o), undefined, NOW);
  // 悪い入力を止める自己点検（統括役の頼みの3つ）
  t("自己点検: 古い行だけに待ちの字がある → 待ちにしない",
    w(9, { next_step: "[01/01 10:00 作業員W1] 試験の結果を書いた（悪化0）\n[12/30 12:00 作業員W1] 竹内さんの答え待ち（選択の広げ方）" }) === null);
  // 2027-01-02 統括役の決め イ: 止まりの欄は「竹内さん」の字か人の確かめの言い方がある時だけ待ち。時刻だけの「待ち:」は試験の時刻を待つ決まった形＝待ちにしない
  t("自己点検: 止まりの欄の時刻だけの「待ち:」→ 待ちにしない（今の #2003 の形・昼の束の形・全角の：も）",
    w(2003, { stage: "testing", blocker: "待ち: 01/03 08:00 rt-on-0102 の答案の route_fit の印（直しが main に入った後の晩）", next_step: "[01/02 04:32 統括役] 段はそのまま" }) === null
    && w(9, { blocker: "待ち: 01/02 14:00 昼の束で合流してから" }) === null && w(9, { blocker: "待ち：01/03 朝の数" }) === null);
  t("自己点検: 止まりの欄に「竹内さん」の字がある → 待ち（#1771 の形・次の一手が進んでいても）",
    /#1771 の止まり「竹内さんの答え 4b4a9eac/.test(w(1771, { stage: "testing", blocker: "竹内さんの答え 4b4a9eac（作った表を残して毎朝使うか）", next_step: "[01/02 03:00 作業員W1] 作った" }) ?? "")
    && w(9, { blocker: "竹内さんの答え待ち: 問い abcd1234" }) !== null && w(9, { blocker: "待ち: 01/03 08:00 竹内さんの実機の確かめ" }) !== null);
  t("自己点検: 止まりの欄の人の確かめの言い方（YUMA で見てから on）→ 待ち", w(9, { blocker: "YUMA で見てから on" }) !== null);
  t("自己点検: 段が waiting_owner → 待ち（次の一手が進んでいても）",
    /waiting_owner/.test(w(9, { stage: "waiting_owner", next_step: "[01/02 03:00 作業員W1] 作った" }) ?? ""));
  // 今の行の決まり
  t("今の行: 並びが新しい順でなくても時刻の一番新しい1行を読む（#104・#1964 の形）",
    w(9, { next_step: "[12/31 07:36 統括役] 数えた\n[12/31 11:02 統括役] 竹内さんの答え待ち（締めの形）\n[12/31 03:14 作業員W1] 作った" }) !== null
    && w(9, { next_step: "[12/31 07:36 統括役] 竹内さんの答え待ち（締めの形）\n[12/31 11:02 統括役] 答えが来た→段を決める\n[12/31 03:14 作業員W1] 作った" }) === null);
  t("今の行: 年をまたいでも新しい方（01/01 が 12/25 より新しい）",
    ledgerNowLinesOf("[12/25 19:40 統括役] 竹内さんに聞く\n[01/01 19:33 統括役] 承認済みで順番待ち", NOW).join("") === "[01/01 19:33 統括役] 承認済みで順番待ち"
    && w(9, { next_step: "[12/25 19:40 統括役] 竹内さんに聞く\n[01/01 19:33 統括役] 承認済みで順番待ち" }) === null);
  t("今の行: 頭の【線】の行は読まない（線の中の字で待ちにしない）",
    w(9, { next_step: "【線】竹内さんの答え待ちの数 = 0\n[01/01 10:00 作業員W1] 作った" }) === null
    && ledgerNowLinesOf("【線】x:y = 0\n[01/01 10:00 作業員W1] 作った", NOW)[0] === "[01/01 10:00 作業員W1] 作った");
  t("今の行: 頭に時刻の印が無い時は頭の1行も読む（古さが分からない＝待ちのまま）",
    w(9, { next_step: "12/13 main。竹内さんの答え待ち: 確かめの線\n[12/26 16:37 統括役] 柱の子へ" }) !== null
    && ledgerNowLinesOf("頭の文\n[12/26 16:37 統括役] 柱の子へ", NOW).length === 2);
  t("今の行: 時刻の印の無い古い行（頭でない）は読まない",
    w(9, { next_step: "[01/01 10:00 作業員W1] 作った\n前の持ち主の書き残し: 竹内さんの答え待ち" }) === null);
  t("今の行: 「\\n」の2字でくっついた時刻付きの行も分ける（stampedLines と同じ）",
    ledgerNowLinesOf("[12/30 10:00 作業員W1] 竹内さんの答え待ち\\n[01/01 09:00 統括役] 答えが来た", NOW).join("") === "[01/01 09:00 統括役] 答えが来た");
  t("今の行: 空・【線】だけは読む行が無い（待ちにしない）", ledgerNowLinesOf(null, NOW).length === 0 && ledgerNowLinesOf("【線】a:b = 1", NOW).length === 0 && w(9, { next_step: "" }) === null);
  // 01/01 の候補の実物の7本（id と形だけ）: 待つ言葉は済んだ古い行だけ・頭は新しい進み
  const old7: Array<[number, string]> = [[440, "竹内さんに聞く"], [598, "#1771 の答え待ち"], [1516, "問いの答え待ち"], [1664, "YUMA の画面で確かめ"], [1927, "竹内さんの答え待ち"], [1943, "統括役の答え待ち"], [2003, "答え待ち・触らない"]];
  for (const [id, word] of old7) {
    const ns = `[01/01 19:00 統括役] 進みの1行\n[12/25 19:40 統括役] ${word}\n[12/20 10:00 作業員W1] 作った`;
    t(`01/01 の #${id}: 古い行だけの「${word}」は待ちにしない（全文を読む前の形では待ちだった）`, w(id, { stage: id === 440 || id === 1664 ? "todo" : "testing", next_step: ns }) === null && HUMAN_WAIT_ANY.test(ns));
  }
  t("01/01 の #2003: 止まりの欄が時刻だけの「待ち:」でも、次の一手の古い行の「答え待ち」でも待ちにしない",
    w(2003, { stage: "testing", blocker: "待ち: 01/01 08:00 晩の答案の印", next_step: "[12/31 06:58 統括役] 束に合わせた\n[12/30 10:00 作業員W1] 答え待ち・触らない" }) === null);
  const inc = classifyCandidate(L(1943, { stage: "testing", next_step: "[01/02 04:08 統括役] 読みを受け取った\n[12/30 12:50 作業員W1] 統括役の答え待ち" }), facts())!;
  t("古い行だけに待ちの字がある物は候補に戻る（全部 on の組に入る）", inc.cls === "候補" && inc.include);
}
t("② 竹内さんへの開いた質問に名前が出る物も竹内さん待ち", classifyCandidate(ci({}), facts({ ownerAsks: new Map([["BRAIN_X", "abcd1234（AIX）"]]) }))!.cls === "竹内さん待ち");
t("③ 名前の出る一番新しいコミットが revert で悪化の印 → 外す", classifyCandidate(ci({}), facts({ latestCommit: new Map([["BRAIN_X", { sha: "eaf7e6b38aa", subject: "revert(統括役): BRAIN_X を既定 off に戻す（on の後に q057 が 0/4）" }]]) }))!.cls === "試験で悪化して戻した");
t("③ revert でも悪化の印が無い（記録だけではなかった等）は外さない", examRevertWhy(ci({}), { sha: "c3add1757", subject: "revert(BRAIN_X #619): 既定 off に戻す（記録だけではない＝書き手に届く）" }) === null);
t("③ 新しいコミットが feat なら古い revert は効かない（一番新しい題だけを見る）", classifyCandidate(ci({}), facts({ latestCommit: new Map([["BRAIN_X", { sha: "b3a067f03", subject: "feat(判断の手本 v2): 既定 on（BRAIN_X=off）" }]]) }))!.cls === "候補");
t("③ 台帳の試験の結果「確かな悪化0」は悪化でない・「悪化1」は外す・段が on なら外さない",
  examRevertWhy(ci({ ledger: { id: 3, stage: "built_off", exam_result: "確かな悪化0（比べた 4/4問）" } }), undefined) === null
  && examRevertWhy(ci({ ledger: { id: 3, stage: "built_off", exam_result: "悪化1（q077）" } }), undefined) !== null
  && examRevertWhy(ci({ ledger: { id: 3, stage: "on", exam_result: "悪化1（q077）" } }), undefined) === null);
const cp = classifyCandidate(ci({ sw: "BRAIN_PROVIDER_OPENAI" }), facts())!;
t("宛先の切り替えは W2 の判断で外す（旗で入れられる）", cp.cls === "宛先の切り替え" && !cp.include && classifyCandidate(ci({ sw: "BRAIN_PROVIDER_OPENAI" }), facts(), { withProvider: true })!.include);
t("試験の道具の設定（EXAM_・LLM_）は入れない", classifyCandidate(ci({ sw: "LLM_TEST_ALLOW_INTAKE_OPENAI" }), facts())!.cls === "試験の道具");
const cs = classifyCandidate(ci({ sw: "SHADOWY", state: "記録だけ" }), facts())!;
t("記録だけ（本番 shadow）は頼みの外＝入れない（--with-shadow で入れる）", cs.cls === "記録だけ" && !cs.include && classifyCandidate(ci({ sw: "SHADOWY", state: "記録だけ" }), facts(), { withShadow: true })!.include);
t("段階（pct:10・yuma）は候補・段の字が出る", (() => { const r = classifyCandidate(ci({ sw: "STAGED_Y", state: "段階", staged: "pct:10", code: "staged" }), facts())!; return r.include && r.stage === "pct:10" && r.measured; })());
t("on・退役・凍結・戻し口は一覧に出さない", ["on", "退役", "凍結", "戻し口"].every((s) => classifyCandidate(ci({ state: s as CandIn["state"] }), facts()) === null));
const set = candidatesOf([ci({}), ci({ sw: "AIX_TEXT_ONLY" }), ci({ sw: "SHADOWY", state: "記録だけ" }), ci({ sw: "LLM_TEST_ALLOW_INTAKE_OPENAI" }), ci({ sw: "STAGED_Y", state: "段階", staged: "yuma", code: "staged" }), ci({ sw: "ZZ_ON", state: "on" })], facts());
t("候補の組: on は候補だけ・外した物は keepOff（記録だけ・試験の道具は env を触らない）",
  set.on.join() === "BRAIN_X,STAGED_Y" && set.keepOff.join() === "AIX_TEXT_ONLY" && set.rows.length === 5);
// 2026-12-30 統括役（#2079）: 本番で記録だけの名前は、分け方が「竹内さん待ち」「AIX の文」でも keepOff に入れない（12/28・12/29 の晩に CONDUCTOR_FOCUS と APPEAL_RECORD が両方の組で =off だった）
{
  const fx = facts({ readFiles: new Map([["SHADOW_WAIT", ["app/lib/brain-core.ts"]], ["SHADOW_AIX", ["app/api/aix/action/route.ts"]], ["OFF_WAIT", ["app/lib/brain-core.ts"]]]), ownerAsks: new Map([["SHADOW_WAIT", "50d09933（台帳の棚卸し）"], ["OFF_WAIT", "abcd1234"]]) });
  const s = candidatesOf([ci({ sw: "SHADOW_WAIT", state: "記録だけ" }), ci({ sw: "SHADOW_AIX", state: "記録だけ" }), ci({ sw: "OFF_WAIT" })], fx);
  const cls = new Map(s.rows.map((r) => [r.sw, r.cls]));
  t("記録だけで竹内さん待ち・AIX の文の分け方の物は行に残る（分け方は今まで通り）", cls.get("SHADOW_WAIT") === "竹内さん待ち" && cls.get("SHADOW_AIX") === "AIX の文");
  t("記録だけの名前は keepOff にも on にも入らない＝両方の組で本番の値のまま（main が本番と同じ）",
    !s.keepOff.includes("SHADOW_WAIT") && !s.keepOff.includes("SHADOW_AIX") && !s.on.includes("SHADOW_WAIT") && !s.on.includes("SHADOW_AIX"));
  t("off の竹内さん待ちは今まで通り keepOff（両方の組で =off）", s.keepOff.join() === "OFF_WAIT" && s.on.length === 0);
  const ge2 = groupEnv({ group: "main", set: s }), go2 = groupEnv({ group: "on", set: s });
  t("組の env に記録だけの名前が出ない（DROP にも無い）・off の名前は両方 =off",
    [ge2, go2].every((g) => !("SHADOW_WAIT" in g.env) && !("SHADOW_AIX" in g.env) && g.env.OFF_WAIT === "off" && !g.env.EXAM_STAGE_TABLE_DROP.split(",").includes("SHADOW_WAIT")));
}
t("一覧の数", (() => { const x = candTally(set.rows); return x["入れる（測れる）"] === 2 && x["外す: AIX の文"] === 1 && x["外す: 記録だけ"] === 1; })());
t("読む形: env.NAME・\"NAME\"・env[\"NAME\"] は読む・コメントの名前だけは読まない",
  readsName("const on = process.env.BRAIN_X === 'on';", "BRAIN_X") && readsName("stageOn(\"BRAIN_X\", cid, env)", "BRAIN_X") && readsName("env[\"BRAIN_X\"]", "BRAIN_X")
  && !readsName("// BRAIN_X=on で入れる（既定 off）", "BRAIN_X") && !readsName("const BRAIN_XY = 1", "BRAIN_X"));

// ─── 段の表の yuma・pct（統括役 12/23: 全部 on に入っているか・DROP と同じ一覧か） ───
const ovr = [{ switch_name: "CODE_ON_PCT", stage: "pct:10" }, { switch_name: "TABLE_ONLY", stage: "yuma" }, { switch_name: "STAGED_Y", stage: "pct:50" }, { switch_name: "ALL_ROW", stage: "all" }, { switch_name: "OFF_ROW", stage: "off" }, { switch_name: "AIX_TEXT_ONLY", stage: "yuma" }];
const ins = withTableStages([ci({}), ci({ sw: "CODE_ON_PCT", state: "on", code: "on" }), ci({ sw: "STAGED_Y", state: "off", code: "staged" }), ci({ sw: "AIX_TEXT_ONLY" }), ci({ sw: "ALL_ROW", state: "on", code: "on" })], ovr);
t("表の pct はコードの既定が on でも段階として入る（スイッチの一生の on を上書き）", ins.find((i) => i.sw === "CODE_ON_PCT")?.state === "段階" && ins.find((i) => i.sw === "CODE_ON_PCT")?.staged === "pct:10");
t("一生に無い表の yuma の名前も足す（コードの既定は staged）", ins.find((i) => i.sw === "TABLE_ONLY")?.state === "段階" && ins.find((i) => i.sw === "TABLE_ONLY")?.code === "staged");
t("表の all・off の行は重ねない", ins.find((i) => i.sw === "ALL_ROW")?.state === "on" && !ins.some((i) => i.sw === "OFF_ROW"));
const set2 = candidatesOf(ins, facts());
const chk = tableStageCheck(ovr, set2);
t("確かめ: yuma 2・pct 2 のうち全部 on に3・外した1（AIX の文・理由つき）・DROP に無い0",
  chk.yuma.length === 2 && chk.pct.length === 2 && chk.inOn.join() === "CODE_ON_PCT,STAGED_Y,TABLE_ONLY" && chk.excluded.length === 1 && chk.excluded[0].sw === "AIX_TEXT_ONLY" && chk.excluded[0].cls === "AIX の文" && chk.missingFromDrop.length === 0);
t("確かめ（悪い入力）: 候補の一覧に無い表の名前は DROP に無いと出る＝積む前に止める", tableStageCheck([{ switch_name: "NOT_LISTED", stage: "yuma" }], set2).missingFromDrop.join() === "NOT_LISTED");
const gm = groupEnv({ group: "main", set: set2 }), go2 = groupEnv({ group: "on", set: set2 });
t("main の DROP と全部 on で上げる名前は同じ一覧から（表の yuma・pct は main で =off・on で =on）",
  gm.env.EXAM_STAGE_TABLE_DROP === go2.env.EXAM_STAGE_TABLE_DROP && ["CODE_ON_PCT", "STAGED_Y", "TABLE_ONLY"].every((x) => gm.env[x] === "off" && go2.env[x] === "on") && gm.env.AIX_TEXT_ONLY === "off" && go2.env.AIX_TEXT_ONLY === "off"
  && dropFingerprint(gm.env.EXAM_STAGE_TABLE_DROP.split(",")) === dropFingerprint([...set2.keepOff, ...set2.on]));
t("指紋: 並びに依らず同じ・名前が1つ違えば違う", dropFingerprint(["B", "A"]) === dropFingerprint(["A", "B"]) && dropFingerprint(["A", "B"]) !== dropFingerprint(["A", "C"]));

// ─── 半分ずつ・組の env ───
const names = ["E", "A", "C", "B", "D"];
t("半分: a は前の半分（切り上げ）・b は後ろ・決まった順", pickHalf(names, "a").on.join() === "A,B,C" && pickHalf(names, "b").on.join() === "D,E" && pickHalf(names, "ab").on.join() === "C" && pickHalf(names, "").on.length === 5);
t("半分: on と off で全部・重ならない", (() => { const h = pickHalf(names, "ba"); return h.on.join() === "D" && h.off.join() === "A,B,C,E"; })());
assert.throws(() => pickHalf(names, "c")); n++;
const ge = groupEnv({ group: "main", set: { on: ["B_ON", "A_ON"], keepOff: ["X_OFF"] } });
t("main: 名前を全部 DROP・全部 =off", ge.env.EXAM_STAGE_TABLE_DROP === "A_ON,B_ON,X_OFF" && ge.env.A_ON === "off" && ge.env.B_ON === "off" && ge.env.X_OFF === "off" && ge.on.length === 0);
const go = groupEnv({ group: "on", set: { on: ["B_ON", "A_ON"], keepOff: ["X_OFF"] } });
t("on: 候補だけ =on・外した物は =off のまま", go.env.A_ON === "on" && go.env.B_ON === "on" && go.env.X_OFF === "off" && go.on.join() === "A_ON,B_ON");
const gh = groupEnv({ group: "on", set: { on: ["B_ON", "A_ON", "C_ON"], keepOff: ["X_OFF"] }, half: "b" });
t("on の半分: 残りの半分は =off を明示", gh.env.C_ON === "on" && gh.env.A_ON === "off" && gh.env.B_ON === "off" && gh.on.join() === "C_ON" && gh.off.length === 3);
t("2つの組の違いは候補だけ（同じ名前の並び・同じ DROP）", Object.keys(ge.env).sort().join() === Object.keys(go.env).sort().join() && ge.env.EXAM_STAGE_TABLE_DROP === go.env.EXAM_STAGE_TABLE_DROP);
t("rollout: DROP した名前は表の yuma より env の =off が先（試験の会話でも off）・on の組は all", (() => {
  const o2 = [{ switch_name: "A_ON", stage: "yuma" }];
  const before = stageOf("A_ON", { A_ON: "off" }, o2 as never).kind; const after = stageOf("A_ON", { ...ge.env }, o2 as never).kind; const onK = stageOf("A_ON", { ...go.env }, o2 as never).kind;
  return before === "yuma" && after === "off" && onK === "all";
})());
t("_STAGE は組の値で入れる（NAME=on/off より先に読まれる・前と違う値を上書きした鍵を返す・関係ない鍵は触らない）", (() => { const e: Record<string, string | undefined> = { A_ON_STAGE: "all", B_ON_STAGE: "pct:10", X_OFF_STAGE: "off", Z_STAGE: "yuma", A_ON: "off" }; const s = pinStageEnv(e, ["B_ON"], ["A_ON", "X_OFF"]); return s.join() === "B_ON_STAGE,A_ON_STAGE" && e.A_ON_STAGE === "off" && e.B_ON_STAGE === "all" && e.X_OFF_STAGE === "off" && e.Z_STAGE === "yuma"; })());
t("子が .env.local を読み直しても戻らない（node の --env-file は env に有る鍵を上書きしない＝入れた値が残る）", (() => {
  const e: Record<string, string | undefined> = { ...ge.env };
  pinStageEnv(e, ge.on, ge.off);
  const fileLoad = (env: Record<string, string | undefined>, file: Record<string, string>) => { for (const [k, v] of Object.entries(file)) if (env[k] === undefined) env[k] = v; return env; };
  const after = fileLoad(e, { A_ON_STAGE: "all", B_ON_STAGE: "pct:50" });
  return stageOf("A_ON", after, [{ switch_name: "A_ON", stage: "yuma" }] as never).kind === "off" && stageOf("B_ON", after).kind === "off";
})());
t("全部 on の組も同じ: 候補は all・外した物は off（表に yuma があっても）", (() => {
  const e: Record<string, string | undefined> = { ...go.env, X_OFF_STAGE: "all" };
  pinStageEnv(e, go.on, go.off);
  return stageOf("A_ON", e, [{ switch_name: "A_ON", stage: "yuma" }] as never).kind === "all" && stageOf("X_OFF", e, [{ switch_name: "X_OFF", stage: "pct:10" }] as never).kind === "off";
})());

// ─── 比べ ───
const spec = new Map<string, SpecLite>([
  ["q1", { id: "q1", accept: ["返信"], mustNot: ["2段:check"] }],
  ["q2", { id: "q2", accept: ["AIX:物件", "2段:pickup"], mustNot: [] }],
  ["q3", { id: "q3", accept: ["返信"], mustNot: [] }],
  ["q4", { id: "q4", accept: ["AIX:estimate_sheet", "2段:estimate"], mustNot: ["返信"] }],
]);
const rb = (id: string, rep: number, brain: Record<string, unknown> | null, draft?: string | null, extra: Partial<ExamRowLite> = {}): ExamRowLite => ({ id, rep, brain, draft: draft === undefined ? null : { text: draft }, ...extra });
const REPLY = { reply_mode: "auto_reply", reply_direction: "お答えする" };
t("道: ブレインが AIX → AIX の種類", finalRouteOf(rb("q2", 1, { reply_mode: "aix", action: "property_send" }))!.code.codes.includes("AIX:物件"));
t("道: 返信 → 下書きの文の約束（見張りと同じ網・総称の 2段 も足す＝brainPathCode と同じ形）", finalRouteOf(rb("q1", 1, REPLY, "空室状況を確認させて頂きます。"))!.code.codes.join() === "2段:check,2段" && finalRouteOf(rb("q1", 1, REPLY, "空室状況を確認させて頂きます。"))!.code.label === "2段:check" && finalRouteOf(rb("q1", 1, REPLY, "承知しました。"))!.code.codes.join() === "返信");
t("言ってはいけない道が総称の「2段」だけの問題でも、下書きの約束が当たる（q167 の形）", (() => { const v = rowVerdictOf(rb("q9", 1, REPLY, "空室状況を確認させて頂きます。"), { id: "q9", accept: ["返信", "なし"], mustNot: ["2段"] }); return "ok" in v && !v.ok; })());
t("道: 下書きが無い回はブレインの符号", finalRouteOf(rb("q1", 1, { ...REPLY, two_stage: "check" }, null))!.from === "ブレイン（下書きなし）" && finalRouteOf(rb("q1", 1, { ...REPLY, two_stage: "check" }, null))!.code.codes.includes("2段:check"));
t("合否: 約束を言ってはいけない番で確認の約束 → ✕・約束なし → ○", (rowVerdictOf(rb("q1", 1, REPLY, "空室状況を確認させて頂きます。"), spec.get("q1")) as { ok: boolean }).ok === false && (rowVerdictOf(rb("q1", 1, REPLY, "承知しました。"), spec.get("q1")) as { ok: boolean }).ok === true);
t("合否: 見積書の番で見積の約束の返信は ○（果たす約束）・ただの返信は ✕", (rowVerdictOf(rb("q4", 1, REPLY, "御見積書を作成しお送りさせて頂きます。"), spec.get("q4")) as { ok: boolean }).ok && !(rowVerdictOf(rb("q4", 1, REPLY, "承知しました。"), spec.get("q4")) as { ok: boolean }).ok);
t("数えない回: 失敗・混ざり・spec に無い", "skip" in rowVerdictOf(rb("q1", 1, REPLY, "x", { error: "boom" }), spec.get("q1")) && "skip" in rowVerdictOf(rb("q1", 1, REPLY, "x", { pcMismatch: ["家賃"] }), spec.get("q1")) && "skip" in rowVerdictOf(rb("q9", 1, REPLY, "x"), undefined));
const table: TableRowLite[] = [
  { id: "q1", kind: "guard", watch: 1, scene: "返信:質問", tags: ["guard-1202-1219"] },
  { id: "q2", kind: "miss", watch: 2, scene: "AIX:property_send", tags: ["realmiss-1202-1219", "型M"] },
  { id: "q3", kind: "guard", watch: 3, scene: "返信:質問", tags: [] },
  { id: "q4", kind: "miss", watch: 4, scene: "AIX:estimate_sheet", tags: ["頼まれていない約束（入口で外れ）"] },
];
const mainRows = [rb("q1", 1, REPLY, "承知しました。"), rb("q1", 2, REPLY, "承知しました。"), rb("q2", 1, REPLY, "承知しました。"), rb("q2", 2, REPLY, "承知しました。"), rb("q3", 1, REPLY, "はい"), rb("q3", 2, REPLY, "空室を確認させて頂きます"), rb("q4", 1, REPLY, "承知しました。")];
const onRows = [rb("q1", 1, REPLY, "空室状況を確認させて頂きます。"), rb("q1", 2, REPLY, "募集状況を確認させて頂きます。"), rb("q2", 1, { reply_mode: "aix", action: "property_send" }), rb("q2", 2, { reply_mode: "aix", action: "property_pickup" }), rb("q3", 1, REPLY, "はい"), rb("q3", 2, REPLY, "空室を確認させて頂きます")];
const rep = compareGroups({ table, specs: spec, main: mainRows, on: onRows });
const pr = (id: string) => rep.pairs.find((p) => p.id === id)!;
t("比べ: 守りで main 2/2 → on 0/2 は悪くなった・確かな悪化", pr("q1").move === "悪くなった" && pr("q1").sure === "確かな悪化" && rep.guard.worse.join() === "q1" && rep.all.sureWorse.join() === "q1");
t("比べ: 外れで main 0/2 → on 2/2 は良くなった・確かな直り", pr("q2").move === "良くなった" && pr("q2").sure === "確かな直り" && rep.miss.better.join() === "q2");
t("比べ: 同じ率は同じ（確かな印なし）", pr("q3").move === "同じ" && pr("q3").sure === null);
t("比べ: on に無い問題は比べられない・流れなかった問題に出る", pr("q4").move === "比べられない" && rep.notRun.on.join() === "q4" && rep.notRun.main.length === 0);
t("札ごと: 型M・入口で外れの札で分ける", rep.byTag["型M"]?.better.join() === "q2" && rep.byTag["頼まれていない約束（入口で外れ）"]?.n === 1 && rep.byTag["頼まれていない約束（入口で外れ）"]?.compared === 0);
t("数: 合格の回の合計", rep.all.mainPass === 3 && rep.all.mainReps === 7 && rep.all.onPass === 3 && rep.all.onReps === 6 && tallyRows(onRows, spec).get("q2")!.pass === 2);
const lines = reportLines(rep, { main: "rt-main-1223", on: "rt-on-1223" });
t("読む行: 悪くなった守り・入口で外れの注・流れなかった問題", lines.some((l) => l.includes("悪くなった守り: q1")) && lines.some((l) => l.includes("全部 on でも直らないのが正しい")) && lines.some((l) => l.includes("流れなかった問題")));

// ─── 段が違う組（2026-12-24 W1・統括役の頼み: rt-on-1223 の q777・q673・q674＝main の下書きが審査の網で止まった偽の悪化） ───
{
  const sTable: TableRowLite[] = [
    { id: "q1", kind: "guard", watch: 11, scene: "返信:質問", tags: [] }, // main 下書きなし ○ × on 下書きの文 ✕ → 比べられない（段が違う）
    { id: "q3", kind: "miss", watch: 13, scene: "返信:質問", tags: [] }, // 逆向き（main 下書きの文 ✕ × on 下書きなし ○）→ 比べられない
    { id: "q2", kind: "guard", watch: 12, scene: "AIX:property_send", tags: [] }, // main 下書きなし（返信）× on AIX＝本当の道の違い → 比べる
    { id: "q9", kind: "guard", watch: 19, scene: "返信:質問", tags: [] }, // 両方とも下書きの文 → 今まで通り悪化
  ];
  const sSpec = new Map<string, SpecLite>([...spec, ["q9", { id: "q9", accept: ["返信"], mustNot: ["2段:check"] }]]);
  const sMain = [rb("q1", 1, REPLY, null), rb("q3", 1, REPLY, "空室状況を確認させて頂きます。"), rb("q2", 1, { ...REPLY, two_stage: "pickup" }, null), rb("q9", 1, REPLY, "承知しました。")];
  const sOn = [rb("q1", 1, REPLY, "空室状況を確認させて頂きます。"), rb("q3", 1, REPLY, null), rb("q2", 1, { reply_mode: "aix", action: "property_send" }), rb("q9", 1, REPLY, "空室状況を確認させて頂きます。")];
  const sr = compareGroups({ table: sTable, specs: sSpec, main: sMain, on: sOn });
  const sp = (id: string) => sr.pairs.find((p) => p.id === id)!;
  t("段が違う: main 下書きなし × on 下書きの文 は悪化に数えず比べられない（訳つき）", sp("q1").move === "比べられない" && sp("q1").sure === null && !!sp("q1").why?.startsWith(STAGE_DIFF_WHY) && !sr.guard.worse.includes("q1") && !sr.all.sureWorse.includes("q1"));
  t("段が違う: 逆向き（main 下書きの文 × on 下書きなし）も直りに数えない", sp("q3").move === "比べられない" && !sr.miss.better.includes("q3") && !!sp("q3").why);
  t("段が違う: AIX の回は段に関わらず比べる（main ブレインの返信 × on AIX）", sp("q2").move !== "比べられない" && !sp("q2").why);
  t("段が違う: 両方とも下書きの文なら今まで通り悪化", sp("q9").move === "悪くなった" && sr.guard.worse.includes("q9"));
  t("段が違う: 数と読む行（比べた数から外れる・段が違った問題の行）", sr.all.stageDiff.join() === "q1,q3" && sr.all.compared === 2 && reportLines(sr, { main: "m", on: "o" }).some((l) => l.includes("段が違って比べなかった") && l.includes("q1,q3")));
  t("段が違う: 混ざった組（main に下書きなしと下書きの文）は比べる", stageDiffOf({ id: "x", n: 2, pass: 1, labels: [], skips: [], froms: ["ブレイン（下書きなし）", "下書きの文"] }, { id: "x", n: 1, pass: 0, labels: [], skips: [], froms: ["下書きの文"] }) === null);
}

// ─── 2つの組の点検（比べる前） ───
const nm = { dropFp: "a5671dde", head: "6037d6a0c", candidates: "c.json", endedAt: "2026-12-23T14:00:00Z", exit: 0 };
const no = { dropFp: "a5671dde", head: "6037d6a0c", candidates: "c.json", endedAt: "2026-12-23T16:00:00Z", exit: 0 };
t("点検: 同じ DROP・同じ版・main が終わっている＝食い違い無し", (() => { const r = groupMismatchNotes(nm, no); return r.ok && r.notes.some((l) => l.includes("同じ一覧")) && r.notes.some((l) => l.includes("同じ版")) && !r.notes.some((l) => l.startsWith("⚠")); })());
t("点検: 版が違う（--follow-main で main が進んだ等）＝⚠", (() => { const r = groupMismatchNotes(nm, { ...no, head: "abc123def" }); return !r.ok && r.notes.some((l) => l.startsWith("⚠ 版が違う")); })());
t("点検: DROP が違う＝⚠（候補のファイルを出す）", (() => { const r = groupMismatchNotes(nm, { ...no, dropFp: "ffff0000", candidates: "d.json" }); return !r.ok && r.notes.some((l) => l.startsWith("⚠") && l.includes("c.json") && l.includes("d.json")); })());
t("点検: main がまだ終わっていない（流す役が2本）＝⚠ 比べ直す", (() => { const r = groupMismatchNotes({ ...nm, endedAt: undefined, exit: undefined }, no); return !r.ok && r.notes.some((l) => l.includes("まだ終わっていない")); })());
t("点検: main が途中で止まった（終わりの番号 0 でない）＝⚠", (() => { const r = groupMismatchNotes({ ...nm, exit: 3 }, no); return !r.ok && r.notes.some((l) => l.includes("終わりの番号 3")); })());
t("点検: 控えが無い＝⚠", (() => { const r = groupMismatchNotes(null, no); return !r.ok && r.notes[0].startsWith("⚠ 組の控えが無い"); })());

// ─── 材料が欠けた組・完走（2026-12-24 W2 #1669: 12/23 の晩 main は鍵が要る読みが 220回前後欠け、後の全部 on は材料が揃った・main の終わりの番号 1 で比べ全体が使えない扱い） ───
{
  const mr = compareGroups({ table, specs: spec, main: mainRows, on: onRows, matMiss: { main: new Set(["q2"]), on: new Set(["q3"]) } });
  const mp = (id: string) => mr.pairs.find((p) => p.id === id)!;
  t("材料: main だけ欠けた問題は良くなったに数えない（訳つき）", mp("q2").move === "比べられない" && !!mp("q2").why?.startsWith(MAT_MISS_WHY) && mp("q2").why!.includes("main だけ") && !mr.miss.better.includes("q2") && !mr.all.sureBetter.includes("q2"));
  t("材料: 全部 on だけ欠けた問題も比べない", mp("q3").move === "比べられない" && mp("q3").why!.includes("全部 on だけ"));
  t("材料: 欠けていない問題は今まで通り（q1 は悪くなった）", mp("q1").move === "悪くなった" && mr.guard.worse.join() === "q1");
  t("材料: 数と読む行（比べた数から外れる）", mr.all.matMiss.join() === "q2,q3" && mr.all.compared === rep.all.compared - 2 && reportLines(mr, { main: "m", on: "o" }).some((l) => l.includes("材料が欠けて比べなかった問題") && l.includes("q2,q3")));
  t("材料: 欠けた印が空（ファイルが無い）＝今まで通り", compareGroups({ table, specs: spec, main: mainRows, on: onRows, matMiss: { main: new Set(), on: new Set() } }).miss.better.join() === "q2");
  t("材料: matMissWhyOf の両方・印なし", matMissWhyOf("q9", { main: new Set(["q9"]), on: new Set(["q9"]) })!.includes("両方") && matMissWhyOf("q9", null) === null && matMissWhyOf("q8", { main: new Set(["q9"]), on: new Set() }) === null);
  // 2026-12-25 W2（#1698 ⑤）: 材料が欠けた組を構造で持つ（訳の文を読み直さない）・比べられない数と訳の1行（朝の1枚の一番上の段）
  t("材料: 欠けた組は matSide（main／全部 on）・欠けていない問題には付けない", mp("q2").matSide === "main" && mp("q3").matSide === "on" && mp("q1").matSide === undefined);
  t("比べられない数: 材料が欠けた組ごと・比べた数は表の数と合う", (() => { const u = uncomparableOf(mr); return u.mat.main === 1 && u.mat.on === 1 && u.mat.both === 0 && u.compared === mr.all.compared && u.uncomparable === mr.pairs.filter((p) => p.move === "比べられない").length && u.ids.includes("q2") && u.ids.includes("q3"); })());
  t("比べられない数: 前の版の比べのファイル（matSide なし）は訳の文から組を読む", uncomparableOf({ pairs: [{ id: "x", move: "比べられない", why: matMissWhyOf("x", { main: new Set(["x"]), on: new Set(["x"]) })!, main: null, on: null }] }).mat.both === 1);
  t("比べられない数: 段が違う・結果が無い（組ごと）・数えられる回が無いを分ける", (() => { const tl = { id: "y", n: 1, pass: 1, labels: [], skips: [] }; const u = uncomparableOf({ pairs: [{ id: "a", move: "比べられない", why: `${STAGE_DIFF_WHY}（x）`, main: tl, on: tl }, { id: "b", move: "比べられない", main: null, on: tl }, { id: "c", move: "比べられない", main: tl, on: tl }, { id: "d", move: "同じ", main: tl, on: tl }] }); return u.stage === 1 && u.noResult.either === 1 && u.noResult.main === 1 && u.noResult.on === 0 && u.noCount === 1 && u.compared === 1 && u.total === 4; })());
  t("朝の1行: ⚠ で始まり材料の欠けの組・鍵が要る読み・下ごしらえを出す", (() => { const l = uncomparableLine(uncomparableOf(mr), { main: "m", on: "o", keyed: { main: { match_conductor_focus: 3 }, on: {} }, prep: { run: true, unran: 94, total: 94, leftover: { takeuchi_compose_examples: 2 } } }); return l.startsWith("- ⚠ 夜の比べ（本物の外れの表 o／m）: 比べられない ") && l.includes("材料が欠けた 2（main だけ 1・全部 on だけ 1）") && l.includes("鍵が要る読みの欠け（回）main match_conductor_focus 3／全部 on 0") && l.includes("下ごしらえ した（その日に流れていなかった 94/94・解いた後に残った頼み takeuchi_compose_examples 2）"); })());
  t("朝の1行: 比べられない 0 は ⚠ なし", uncomparableLine(uncomparableOf({ pairs: [{ id: "a", move: "同じ", main: null, on: null }] }), { main: "m", on: "o" }) === "- 夜の比べ（本物の外れの表 o／m）: 比べられない 0/1・比べた 1");
  t("点検: main の終わりの番号 1 でも全部の問題に結果の行がある（完走）なら比べに使う（12/23 の形）", (() => { const r = groupMismatchNotes({ ...nm, exit: 1, completed: true }, no); return r.ok && r.notes.some((l) => l.includes("完走")); })());
  t("点検: 完走の印が無い終わりの番号 1 は今まで通り ⚠", (() => { const r = groupMismatchNotes({ ...nm, exit: 1 }, no); return !r.ok && r.notes.some((l) => l.includes("終わりの番号 1")); })());
  // 2026-12-25 W2（#1680 ③）: OpenAI の余りの送り先は問題ごと＝main と全部 on で同じ名簿でないと、直りと悪化に相手の差が入る
  t("点検: OpenAI の余りの名簿が main と全部 on で同じ（並びは違ってよい）＝食い違い無し・数を出す", (() => { const r = groupMismatchNotes({ ...nm, spare: { ids: ["q2", "q1"] } }, { ...no, spare: { ids: ["q1", "q2"] } }); return r.ok && r.notes.some((l) => l.includes("OpenAI の余りの名簿 2問＝main と全部 on で同じ送り先")); })());
  t("点検: OpenAI の余りの名簿が違う＝⚠（同じ問題を組で別の相手が答えた）", (() => { const r = groupMismatchNotes({ ...nm, spare: { ids: ["q1"] } }, { ...no, spare: { ids: [] } }); return !r.ok && r.notes.some((l) => l.startsWith("⚠ OpenAI の余りの名簿が main（1問）と全部 on（0問）で違う")); })());
  t("点検: main だけ名簿がある＝⚠（全部 on は名簿なしで回った）", (() => { const r = groupMismatchNotes({ ...nm, spare: { ids: ["q1"] } }, no); return !r.ok && r.notes.some((l) => l.includes("全部 on（無し）")); })());
  t("点検: 両方とも名簿なし・空の名簿は今まで通り（余りの行を出さない）", (() => { const a = groupMismatchNotes(nm, no), b = groupMismatchNotes({ ...nm, spare: { ids: [] } }, { ...no, spare: { ids: [] } }), c = groupMismatchNotes({ ...nm, spare: { ids: [] } }, no); return a.ok && b.ok && c.ok && ![...a.notes, ...b.notes, ...c.notes].some((l) => l.includes("OpenAI の余り")); })());
  t("朝の1行: OpenAI の余りで測った数（回数の外があれば並べる）・名簿の無い晩は今まで通り", (() => { const u = uncomparableOf({ pairs: [{ id: "a", move: "同じ", main: null, on: null }] }); return uncomparableLine(u, { main: "m", on: "o", spare: { n: 3, skipped: 1 } }) === "- 夜の比べ（本物の外れの表 o／m）: 比べられない 0/1・比べた 1・OpenAI の余りで測った 3（main と全部 on で同じ送り先・回数の外 1）" && uncomparableLine(u, { main: "m", on: "o", spare: { n: 2, skipped: 0 } }) === "- 夜の比べ（本物の外れの表 o／m）: 比べられない 0/1・比べた 1・OpenAI の余りで測った 2（main と全部 on で同じ送り先）" && uncomparableLine(u, { main: "m", on: "o", spare: null }) === "- 夜の比べ（本物の外れの表 o／m）: 比べられない 0/1・比べた 1"; })());
}

// ─── 竹内さんの決めの札（決め:<KB>）で分ける（統括役 12/23・7b18f795／a092eb66 の番が全部 on で直るか） ───
const dTable: TableRowLite[] = [
  { id: "q2", kind: "miss", watch: 2, scene: "AIX:property_send", tags: ["型M", "決め:a092eb66"] },
  { id: "q5", kind: "added", watch: 23143, scene: "足す:AIX:estimate_sheet", tags: ["足した問題", "決め:7b18f795"] },
  { id: "q6", kind: "added", watch: 22444, scene: "足す:AIX:estimate_sheet", tags: ["足した問題", "決め:7b18f795", "決め:7b18f795"] },
  { id: "q7", kind: "added", watch: 0, scene: "足す:x", tags: ["足した問題", "決め:見積"] },
];
const dSpec = new Map<string, SpecLite>([...spec, ["q5", { id: "q5", accept: ["AIX:property_check_result", "2段:check"], mustNot: ["AIX:estimate_sheet"] }], ["q6", { id: "q6", accept: ["AIX:property_check_result", "2段:check"], mustNot: ["AIX:estimate_sheet"] }], ["q7", { id: "q7", accept: ["返信"], mustNot: [] }]]);
const EST = { reply_mode: "aix", action: "estimate_sheet" }, CHK = { reply_mode: "aix", action: "property_check_result" };
const dRep = compareGroups({ table: dTable, specs: dSpec, main: [...mainRows, rb("q5", 1, EST), rb("q6", 1, EST)], on: [...onRows, rb("q5", 1, CHK), rb("q6", 1, EST)] });
t("決めの札: 札ごとに数える（同じ札が2つ付いても1回）・形の違う札（決め:見積）は分けない", dRep.byTag["決め:7b18f795"]?.n === 2 && dRep.byTag["決め:7b18f795"]?.better.join() === "q5" && dRep.byTag["決め:a092eb66"]?.n === 1 && !dRep.byTag["決め:見積"]);
const dLines = reportLines(dRep, { main: "m", on: "o" });
t("決めの札: 読む行に札の合計と1問ずつの動き（見張りの番つき）", dLines.some((l) => l.startsWith("  札 決め:7b18f795: 2問")) && dLines.some((l) => l.includes("q5（見張り #23143・足した問題）: main 0/1 → 全部 on 1/1（良くなった）")) && dLines.some((l) => l.includes("q6（見張り #22444・足した問題）: main 0/1 → 全部 on 0/1（同じ）")));

// ─── 統括役が全部 on の組に足す名前（--also-on） ───
const base0 = candidatesOf([ci({ sw: "BRAIN_X" }), ci({ sw: "UNREAD" }), ci({ sw: "BRAIN_PROVIDER_OPENAI" })], facts());
const also = withAlsoOn(base0, ["BRAIN_DEMOTE_TURN_GUARDS", "BRAIN_PROVIDER_OPENAI", "BRAIN_X"], "統括役が足した（--also-on）");
t("--also-on: 一覧に無い名前は候補の行を作って on に・外した物（宛先）は候補へ移す・もう on の物はそのまま", also.on.includes("BRAIN_DEMOTE_TURN_GUARDS") && also.on.includes("BRAIN_PROVIDER_OPENAI") && !also.keepOff.includes("BRAIN_PROVIDER_OPENAI") && also.rows.find((r) => r.sw === "BRAIN_DEMOTE_TURN_GUARDS")!.why.includes("スイッチの一生と段の表に無い") && also.rows.find((r) => r.sw === "BRAIN_PROVIDER_OPENAI")!.why.includes("前は 宛先の切り替え") && also.rows.find((r) => r.sw === "BRAIN_X")!.why === base0.rows.find((r) => r.sw === "BRAIN_X")!.why);
t("--also-on: 同じ引数なら DROP の指紋がそろう・足さない時と違う・空なら元のまま", dropFingerprint([...also.on, ...also.keepOff]) === dropFingerprint([...withAlsoOn(base0, ["BRAIN_X", "BRAIN_PROVIDER_OPENAI", "BRAIN_DEMOTE_TURN_GUARDS"], "x").on, ...withAlsoOn(base0, ["BRAIN_DEMOTE_TURN_GUARDS", "BRAIN_PROVIDER_OPENAI"], "y").keepOff]) && dropFingerprint([...also.on, ...also.keepOff]) !== dropFingerprint([...base0.on, ...base0.keepOff]) && withAlsoOn(base0, [], "x") === base0);
t("--also-on: 名前の形が違えば止める", (() => { try { withAlsoOn(base0, ["brain_x"], "x"); return false; } catch (e) { return String(e).includes("名前の形"); } })());

// ─── 試験の道具は候補にしない（2026-12-24 W1・統括役の頼み・rt-main-1223 の main だけブレインが null 25/48） ───
{
  const SX = "SCREENING_STATIC_TEXTS_EXTRA";
  const rx = classifyCandidate(ci({ sw: SX, ledger: { id: 1104, stage: "built_off" } }), facts({ readFiles: new Map([[SX, ["app/lib/screening-static-texts-extra.ts"]]]) }))!;
  t("名簿の道具（SCREENING_STATIC_TEXTS_EXTRA）は 試験の道具・入れない・測らない", rx.cls === "試験の道具" && !rx.include && !rx.measured && /足し分/.test(rx.why));
  t("道具は竹内さん待ち等より先に外す（keepOff に入ると両方の組で =off＝土台が壊れる）",
    classifyCandidate(ci({ sw: SX, ledger: { id: 1104, stage: "waiting_owner" } }), facts())!.cls === "試験の道具");
  t("--with-tool でも道具は入れない（決まり）", !classifyCandidate(ci({ sw: SX }), facts(), { withTool: true })!.include && !classifyCandidate(ci({ sw: "LLM_TEST_ALLOW_INTAKE_OPENAI" }), facts(), { withTool: true })!.include);
  t("試験の係の examEnv で入れる名前は道具", classifyCandidate(ci({ sw: "BRAIN_Y" }), facts({ examEnvNames: new Set(["BRAIN_Y"]) }))!.cls === "試験の道具" && /examEnv/.test(examToolWhy("BRAIN_Y", { examEnvNames: new Set(["BRAIN_Y"]) }) ?? ""));
  t("試験の中でしか効かない読み方の名前は道具（場所を理由に出す）", /app\/lib\/x\.ts/.test(classifyCandidate(ci({ sw: "BRAIN_Z" }), facts({ testGated: new Map([["BRAIN_Z", "app/lib/x.ts"]]) }))!.why));
  t("ふつうのスイッチは道具でない", examToolWhy("BRAIN_X", facts()) === null && classifyCandidate(ci({}), facts())!.cls === "候補");
  const real = readFileSync("app/lib/screening-static-texts-extra.ts", "utf8");
  t("実物: 足し分の読み方（examDeepseekAll の門）は試験の門の近く", testGatedNear(real, SX));
  t("門の無い読み方は当たらない・門が遠ければ当たらない", !testGatedNear('const on = stagedOn("BRAIN_X", env, STAGE_OFF);', "BRAIN_X")
    && !testGatedNear(`const a = (env.LLM_TEST_MODE ?? "");${" ".repeat(400)}const on = stagedOn("BRAIN_X", env);`, "BRAIN_X")
    && testGatedNear('if (env.LLM_TEST_MODE === "deepseek-all") return true; return stagedOn("BRAIN_X", env);', "BRAIN_X"));
  const setT = candidatesOf([ci({}), ci({ sw: SX }), ci({ sw: "AIX_TEXT_ONLY" })], facts());
  t("候補の組: 道具は on にも keepOff にも入らない（env を触らない＝試験の係の値のまま両方の組で同じ）", !setT.on.includes(SX) && !setT.keepOff.includes(SX) && setT.on.join() === "BRAIN_X");
  const gm = groupEnv({ group: "main", set: setT });
  t("main の組の env に道具の名前が出ない（=off で取り除きが消えない）", !(SX in gm.env) && !gm.env.EXAM_STAGE_TABLE_DROP.split(",").includes(SX));
  // 壊す1つ: 前の晩の候補のファイル（今夜の 20261223.json の形）で道具が on に入っていたら止める
  const throwsOf = (fn: () => void) => { try { fn(); return ""; } catch (e) { return String(e); } };
  t("壊す: 道具が on に入った組は止める（理由に名前）", /試験の道具のスイッチが比べの組に入っている.*SCREENING_STATIC_TEXTS_EXTRA/.test(throwsOf(() => assertNoExamTools({ on: ["BRAIN_X", SX], keepOff: [] }))));
  t("壊す: keepOff に入っても止める・examEnv の名前も止める", throwsOf(() => assertNoExamTools({ on: [], keepOff: [SX] })) !== "" && throwsOf(() => assertNoExamTools({ on: ["BRAIN_Y"], keepOff: [] }, { examEnvNames: new Set(["BRAIN_Y"]) })) !== "");
  t("道具の無い組は通る", throwsOf(() => assertNoExamTools(setT)) === "");
  t("--also-on に道具は入れない", /試験の道具/.test(throwsOf(() => withAlsoOn(setT, [SX], "x"))));
  t("名簿の道具は8字以上の名前・理由つき", [...EXAM_TOOL_SWITCHES].every(([k, v]) => k.length >= 8 && v.length > 10));
}

// ─── 審査の事情で測れない（2026-12-25 W2 #1669 ②・統括役「表の結果に審査の事情で測れない数を main と on で並べる」） ───
{
  const tb: TableRowLite[] = ["n1", "n2", "n3", "n4", "n5"].map((id, i) => ({ id, kind: "miss" as const, watch: i, scene: "返信:質問", tags: [] }));
  const sp = new Map<string, SpecLite>(tb.map((x) => [x.id, { id: x.id, accept: ["返信"], mustNot: [] }]));
  const ok = (id: string, rep: number) => rb(id, rep, REPLY, "承知しました。");
  const nul = (id: string, rep: number) => rb(id, rep, null);
  // n1: main だけ網で止まった（数える回なし）／n2: 両方で止まった／n3: 全部 on だけ／n4: main は null だが網でない（今まで通り訳なし）／n5: 両方で測れた
  const mainR = [nul("n1", 1), nul("n1", 2), nul("n2", 1), ok("n3", 1), ok("n3", 2), nul("n4", 1), ok("n5", 1), ok("n5", 2)];
  const onR = [ok("n1", 1), ok("n1", 2), nul("n2", 1), nul("n3", 1), ok("n4", 1), ok("n5", 1), rb("n5", 2, REPLY, "空室を確認させて頂きます")];
  const ns = { main: new Set(["n1", "n2", "n5"]), on: new Set(["n2", "n3"]) };
  const r2 = compareGroups({ table: tb, specs: sp, main: mainR, on: onR, netStop: ns });
  const p2 = (id: string) => r2.pairs.find((p) => p.id === id)!;
  t("網: main だけ止まった問題は 審査の事情で測れない（main だけ）", p2("n1").move === "比べられない" && p2("n1").why?.startsWith(NET_STOP_WHY) === true && p2("n1").netSide === "main");
  t("網: 両方・全部 on だけ", p2("n2").netSide === "both" && p2("n3").netSide === "on");
  t("網でない null は今まで通り（訳なし）・数えられる回のある問題（n5）は網の印があっても比べる", !p2("n4").why && !p2("n4").netSide && p2("n5").move !== "比べられない" && !p2("n5").netSide);
  t("数: 網で比べなかった問題の名簿", r2.all.netStop.join() === "n1,n2,n3");
  t("母数をそろえた合格（両方で測れた n5 だけ: main 2/2 → on 1/2）", r2.all.cmpMainPass === 2 && r2.all.cmpMainReps === 2 && r2.all.cmpOnPass === 1 && r2.all.cmpOnReps === 2);
  t("数の行: 母数が食い違う時は 両方で測れた問題だけ も並べる", sumLine("全部", r2.all).includes("両方で測れた 1問だけ main 2/2（100%）→ on 1/2（50%）"), );
  t("数の行: 母数が同じなら今まで通り（両方で測れた を出さない）", !sumLine("全部", rep.miss).includes("両方で測れた") || rep.miss.cmpMainReps !== rep.miss.mainReps);
  const ls = reportLines(r2, { main: "rt-main-1225", on: "rt-on-1225" });
  t("読む行: 網で止まって比べなかった問題（組ごとの数と名簿）", ls.some((l) => l.includes("審査の事情の網で止まって比べなかった問題: 3（main だけ 1・全部 on だけ 1・両方 1）: n1,n2,n3")));
  const u2 = uncomparableOf(r2);
  t("比べられない数: 網は組ごと（結果が無い・数えられる回が無いに混ぜない）", u2.net?.main === 1 && u2.net?.on === 1 && u2.net?.both === 1 && u2.uncomparable === 4 && u2.noCount + u2.noResult.either === 1);
  const ml = uncomparableLine(u2, { main: "rt-main-1225", on: "rt-on-1225" });
  t("朝の1行: 審査の事情で測れない 3（main だけ 1・全部 on だけ 1・両方 1）", ml.startsWith("- ⚠ ") && ml.includes("審査の事情で測れない 3（main だけ 1・全部 on だけ 1・両方 1）"));
  t("前の版の比べのファイル（netSide なし）は訳の文から組を読む", uncomparableOf({ pairs: [{ id: "x", move: "比べられない", why: `${NET_STOP_WHY}（両方・網で止まった回だけで数えられる回が無い）`, main: null, on: null }] }).net?.both === 1);
  const r3 = compareGroups({ table: tb, specs: sp, main: mainR, on: onR });
  t("netStop を渡さない＝今まで通り（網の訳なし）", r3.pairs.every((p) => !p.netSide) && r3.all.netStop.length === 0);
}

// 2027-01-02 作業員W1（統括役の決め #2267）: 親が組にも本番の on にも無い子に「測れない（親 X が off）」の印だけ・組の中身は変えない
{
  const row = (sw: string, o: Partial<CandRow> = {}) => ({ sw, state: "off" as const, stage: "off", cls: "候補" as const, include: true, measured: true, why: "off", ledgerId: null, ...o });
  const set = { rows: [row("KID_A"), row("KID_B"), row("PAR_B"), row("KID_C"), row("KID_D", { include: false, cls: "竹内さん待ち" as const })], on: ["KID_A", "KID_B", "PAR_B", "KID_C"], keepOff: ["KID_D"] };
  const prereq = { KID_A: { needs: { PAR_A: "on" } }, KID_B: { needs: { PAR_B: "on" } }, KID_C: { needs: { PAR_C: "on" } }, KID_D: { needs: { PAR_D: "on" } } };
  const m = withParentOffMarks(set, prereq, (x) => x === "PAR_C");
  t("親の印: 組の on・keepOff は変えない", JSON.stringify(m.on) === JSON.stringify(set.on) && JSON.stringify(m.keepOff) === JSON.stringify(set.keepOff));
  t("親の印: include は変えない", m.rows.every((r, i) => r.include === set.rows[i].include));
  const a = m.rows.find((r) => r.sw === "KID_A")!;
  t("親の印: 親が組にも本番にも無い子だけ 測れない＋訳", a.measured === false && a.why.endsWith(PARENT_OFF_WHY(["PAR_A"])) && m.parentOff.length === 1 && m.parentOff[0].child === "KID_A");
  t("親の印: 親が組にある・本番で on・子が組に無い は触らない", ["KID_B", "KID_C", "KID_D"].every((s) => { const r = m.rows.find((x) => x.sw === s)!; return r.measured === true && !r.why.includes("測れない（親"); }));
  t("親の印: 無ければ同じ物", withParentOffMarks(set, {}, () => false).rows === set.rows);
}

console.log(`realmiss-candidates ok ${n}`);
