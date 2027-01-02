// 2026-12-24 作業員W2（統括役 案2・BRAIN_KB_SIT_TURN_QUAL 既定 off）: 状況の表の番の側で作らない条件を作る部品の試験（純関数・DB/LLM なし）
//   実行: npx tsx app/lib/__tests__/kb-sit-turn-qual.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  kbSitTurnQualOn, kbSitTurnQualFacts, turnQualifiersOf, exhaustedTurn, vacatingTurn, oldMaterialTurn, resultsReadyTurn, resultsReadyKinds, refineForTurnQual, titleOutsideParens,
  TURN_QUALIFIERS, STALE_NOTE_RE, type TurnQualInput,
} from "../kb-sit-turn-qual";
import { turnSituationOf, qualifiersOf, triggersOf, matchOne, type KbSituation, type TurnFacts } from "../brain-kb-situation";
import { pickPulledRows, pullPriorityKb } from "../brain-priority-server";
import { staleMaterialLine } from "../stale-material";
import { STAGED_SWITCHES } from "../switch-stage";
import type { RagRow } from "../design-knowledge-rag";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info === undefined ? "" : JSON.stringify(info)); } };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ON = { BRAIN_KB_SIT_TURN_QUAL: "on", BRAIN_PRIORITY_KB_SITUATION: "on" };
const at = (min: number) => new Date(Date.parse("2026-12-20T03:00:00Z") + min * 60_000).toISOString();

console.log("① スイッチ（既定 off・段の表にある）");
t("既定 off", kbSitTurnQualOn({}) === false);
t("=on で on", kbSitTurnQualOn({ BRAIN_KB_SIT_TURN_QUAL: "on" }) === true);
t("段の表にある（既定 off）", STAGED_SWITCHES.some((s) => s.name === "BRAIN_KB_SIT_TURN_QUAL" && s.defaultStage.kind === "off"));
t("作る条件は4つ・引用（quoted）は作らない", same([...TURN_QUALIFIERS].sort(), ["exhausted", "old_material", "results_ready", "vacating"]) && !TURN_QUALIFIERS.includes("quoted"));

// 実物の形（言い換え・名前なし）
const EXHAUSTED: TurnQualInput = {
  messages: [
    { sender: "customer", text: "梅田まで20分以内で1Kを探しています", createdAt: at(0) },
    { sender: "staff", text: "ご条件に合うお部屋は全てピックアップさせて頂きました！！新着で募集に出ましたらお送りさせて頂きます！！", createdAt: at(10) },
    { sender: "customer", text: "ありがとうございます、バストイレ別も追加でお願いします", createdAt: at(60) },
  ],
  aixRows: [], pickupReady: false, status: "proposing", turnText: "ありがとうございます、バストイレ別も追加でお願いします",
};
const VACATING: TurnQualInput = {
  messages: [
    { sender: "staff", text: "メゾンサンプル 203号室\n現在募集中となります！！\n1月末退去予定のお部屋となります！！", createdAt: at(0) },
    { sender: "customer", text: "203号室はいつから入居できますか？", createdAt: at(30) },
  ],
  status: "proposing", turnText: "203号室はいつから入居できますか？",
};
const RESULT: TurnQualInput = {
  messages: [
    { sender: "customer", text: "こちらまだ空いてますか？", createdAt: at(0) },
    { sender: "staff", text: "確認させて頂きます！！", createdAt: at(5) },
    { sender: "staff", text: "お待たせ致しました！！確認させて頂きましたところ、現在募集中となります！！", createdAt: at(90), isAix: true },
    { sender: "customer", text: "ありがとうございます！内覧できますか？", createdAt: at(120) },
  ],
  aixRows: [{ aix_type: "property_check_result", sent_at: at(90) }], status: "proposing", turnText: "ありがとうございます！内覧できますか？",
};
const STALE_NOTE = `【🏠 物件ごとの状況（この会話の台帳・今の番の物件を先に）】\n▶ 今の番の物件: メゾンサンプル 203（空き・名指し）\n${staleMaterialLine({ days: 9.2, freshAt: at(-60 * 24 * 9), freshKind: "sent", asked: "空き" })}`;

console.log("② off は今と1字も変わらない（facts に何も足さない）");
for (const [name, i] of [["出し切り", EXHAUSTED], ["退去予定", VACATING], ["確認の結果", RESULT], ["古い資料", { ...RESULT, propertyThreadNote: STALE_NOTE }]] as const) {
  t(`off は {}: ${name}`, same(kbSitTurnQualFacts(i, {}), {}));
}
t("BRAIN_KB_SIT_TURN_QUAL=on でも状況の表が off なら {}（作らない）", same(kbSitTurnQualFacts(EXHAUSTED, { BRAIN_KB_SIT_TURN_QUAL: "on" }), {}));
t("on は条件を返す（出し切り）", same(kbSitTurnQualFacts(EXHAUSTED, ON), { turnQualifiers: ["exhausted"] }));
t("on で読めない入力でも投げない（{}）", same(kbSitTurnQualFacts({ messages: null as never }, ON), {}));

console.log("③ 出し切り（brain-core の出し切りの材料と同じ関数・強い印だけ）");
t("全てピックアップの後の条件の足し＝出し切り", exhaustedTurn(EXHAUSTED, {}) === true);
t("送れる候補がある時は作らない", exhaustedTurn({ ...EXHAUSTED, pickupReady: true }, {}) === false);
t("送付の報告だけ（弱い印）は作らない", exhaustedTurn({ ...EXHAUSTED, messages: EXHAUSTED.messages.map((m, k) => (k === 1 ? { ...m, text: "梅田周辺から5件ピックアップさせて頂きました！！" } : m)) }, {}) === false);
t("AIX の物件の送付だけ（弱い印）は作らない", exhaustedTurn({ ...EXHAUSTED, messages: [EXHAUSTED.messages[0], EXHAUSTED.messages[2]], aixRows: [{ aix_type: "property_send", sent_at: at(10) }] }, {}) === false);
t("AIX【全力サポート】の後＝出し切り", exhaustedTurn({ ...EXHAUSTED, messages: [EXHAUSTED.messages[0], EXHAUSTED.messages[2]], aixRows: [{ aix_type: "zenryoku_support", sent_at: at(10) }] }, {}) === true);
t("申込の後は作らない", exhaustedTurn({ ...EXHAUSTED, status: "applying" }, {}) === false);
t("SEARCH_EXHAUSTED_ZENRYOKU=off は作らない", exhaustedTurn(EXHAUSTED, { SEARCH_EXHAUSTED_ZENRYOKU: "off" }) === false);
t("印が無い会話は作らない", exhaustedTurn({ ...EXHAUSTED, messages: [EXHAUSTED.messages[0], EXHAUSTED.messages[2]] }, {}) === false);

console.log("④ 退去予定（move-out-context の見立て・今の話のお部屋）");
t("退去予定のお部屋を送った後のお客様の問い＝退去予定", vacatingTurn(VACATING) === true);
t("退去予定の話が無い会話は作らない", vacatingTurn({ ...VACATING, messages: [{ sender: "staff", text: "メゾンサンプル 203号室\n現在募集中となります！！", createdAt: at(0) }, VACATING.messages[1]] }) === false);
t("後で別のお部屋を送った（お客様が別のお部屋を指した）時は作らない", vacatingTurn({
  ...VACATING,
  messages: [VACATING.messages[0], { sender: "customer", text: "他にもありますか", createdAt: at(10) }, { sender: "staff", text: "ハイツテスト 105号室\n現在募集中となります！！", createdAt: at(20) }, { sender: "customer", text: "ハイツテスト 105号室は内覧できますか？", createdAt: at(40) }],
}) === false);
const OLD_MO = [VACATING.messages[0], { sender: "customer", text: "ありがとうございます", createdAt: at(10) }, { sender: "staff", text: "他にもご希望はございますか？", createdAt: at(20) }];
t("退去予定の話が古い（直前のこちらの通に無い）・お客様が名前で指さない時は作らない（試験 q669・q375 の形）", vacatingTurn({ messages: [...OLD_MO, { sender: "customer", text: "いつから入居できますか？", createdAt: at(40) }] }) === false);
t("古くてもお客様がそのお部屋を名前で指せば作る", vacatingTurn({ messages: [...OLD_MO, { sender: "customer", text: "メゾンサンプル 203号室はいつから入居できますか？", createdAt: at(40) }] }) === true);
t("お客様の今の家の退去（入居時期の話）だけでは作らない", vacatingTurn({ messages: [{ sender: "staff", text: "ご希望の時期はございますか？", createdAt: at(0) }, { sender: "customer", text: "今の家は3月末退去予定です", createdAt: at(10) }] }) === false);

console.log("⑤ 古い資料（物件ごとの状況の台帳の印＝stale-material の行の書き出し）");
t("stale-material の行の書き出しに当たる（書き方が変わったらここで止まる）", STALE_NOTE_RE.test(STALE_NOTE));
t("印のある台帳＝古い資料", oldMaterialTurn({ messages: [], propertyThreadNote: STALE_NOTE }) === true);
t("印の無い台帳・台帳なしは作らない", oldMaterialTurn({ messages: [], propertyThreadNote: STALE_NOTE.replace(/・資料が古い:[^\n]*/, "") }) === false && oldMaterialTurn({ messages: [] }) === false);

console.log("⑥ 確認の結果を伝えた直後（お客様の前の番の後に確認の結果の AIX）");
t("確認の結果の AIX の後のお客様の番＝確認の結果", resultsReadyTurn(RESULT) === true);
t("結果の AIX がお客様の前の番より前なら作らない", resultsReadyTurn({ ...RESULT, aixRows: [{ aix_type: "property_check_result", sent_at: at(-10) }] }) === false);
t("確認の結果でない AIX は作らない", resultsReadyTurn({ ...RESULT, aixRows: [{ aix_type: "property_send", sent_at: at(90) }] }) === false);
t("送っていない（sent_at なし）AIX は作らない", resultsReadyTurn({ ...RESULT, aixRows: [{ aix_type: "property_check_result", sent_at: null }] }) === false);
t("今の番の後に送った物は数えない", resultsReadyTurn({ ...RESULT, aixRows: [{ aix_type: "property_check_result", sent_at: at(130) }] }) === false);
t("こちらの通が無い（お客様だけ）は作らない", resultsReadyTurn({ messages: [RESULT.messages[0]], aixRows: RESULT.aixRows }) === false);
t("最後がこちらの通（お客様の番でない）は作らない", resultsReadyTurn({ messages: RESULT.messages.slice(0, 3), aixRows: RESULT.aixRows }) === false);
t("伝えた結果の種類（check_pattern・無ければ unknown）", same(resultsReadyKinds({ ...RESULT, aixRows: [{ aix_type: "property_check_result", sent_at: at(90), check_pattern: "available" }, { aix_type: "property_check_result", sent_at: at(91), check_pattern: null }] }), ["available", "unknown"]));
t("確認の結果の番は facts に種類も渡す（on の時だけ）", same(kbSitTurnQualFacts({ ...RESULT, aixRows: [{ aix_type: "property_check_result", sent_at: at(90), check_pattern: "exclusive" }] }, ON), { turnQualifiers: ["results_ready"], turnResultKinds: ["exclusive"] }));
t("4つまとめて（並びは固定）", same(turnQualifiersOf({ ...RESULT, propertyThreadNote: STALE_NOTE }, {}), ["old_material", "results_ready"]));

console.log("⑦ 番の状況に入る（facts.turnQualifiers がある時だけ・無ければ今と同じ）");
const F: TurnFacts = { text: "203号室はいつから入居できますか？", propertiesSent: 1, status: "proposing" };
const base = turnSituationOf(F);
t("無ければ今と同じ（qualifiersOf のまま）", same(base.qualifiers, qualifiersOf(F.text, triggersOf(F.text, F), F)));
t("空の配列も今と同じ", same(turnSituationOf({ ...F, turnQualifiers: [] }), base));
t("結果の種類は facts にある時だけ番の状況に入る（無ければ鍵も無い＝今と同じ形）", !("resultKinds" in base) && same(turnSituationOf({ ...F, turnResultKinds: ["available"] }).resultKinds, ["available"]));
t("あれば足す（重ねない）", same(turnSituationOf({ ...F, turnQualifiers: ["vacating", "vacating"] }).qualifiers, [...base.qualifiers, "vacating"]));
const sit = (o: Partial<KbSituation> & { id: string }): KbSituation => ({ general: false, about: "handling", match: "any", triggers: [], qualifiers: [], stages: [], requires: [], excludes: [], knower: "any", action: "reply", aix: null, summary: "", ...o });
const S3b0 = sit({ id: "3b053f2f-0000-4000-8000-000000000001", triggers: ["move_in_date"], qualifiers: ["vacating"], action: "promise" });
t("条件の付いた決めは、番に条件が無い時は当たらない（今と同じ）", matchOne(S3b0, base) === null);
t("番に条件がある時だけ当たる", matchOne(S3b0, turnSituationOf({ ...F, turnQualifiers: ["vacating"] })) !== null);

console.log("⑧ 決めの側（番の意味に合わない札は今まで通り引かない）");
const RR = sit({ id: "x", triggers: ["availability"], qualifiers: ["results_ready"], action: "aix" });
t("結果を送った後の決めは残す（種類を名指さない題）", refineForTurnQual(RR, RR, "【決定】物件確認した で結果を送った後はお客様の返事を待つ").general === false);
t("伝えた後・送っても・伝え済み も残す", ["【決定】物件確認した で空きを伝えた後は内覧へ", "【決定】確認の結果（物件確認した）を送っても、前の探す約束は閉じない", "【決定】伝え済みの確認の結果をお客様がもう一度聞いてきた番も送り直す"].every((x) => refineForTurnQual(RR, RR, x).general === false));
const T7e8 = "【決定】物件確認した の条件の確認は種類を問わず全部 合えば内覧・合わなければ代わりの物件";
t("条件の確認の決めは管理会社に確かめた結果（mgmt_*）の時だけ", refineForTurnQual(RR, RR, T7e8, { resultKinds: ["mgmt_pet"] }).general === false && refineForTurnQual(RR, RR, T7e8, { resultKinds: ["available"] }).general === true);
t("結果が揃ったがまだ送っていない・数分で済む・申込の前に確かめる は引かない", ["【決定】約束した確認の結果が手元に揃った後のお客様のお礼は AIX で送るタイミング", "【決定】探す・確かめるが数分で済む時は約束の返信を挟まず結果の AIX を送る", "【決定】申込の意思の番で、先に管理会社で空きを確かめて結果を送るのが基本"].every((x) => refineForTurnQual(RR, RR, x).general === true));
const TAFD = "【決定】物件確認した で専任物件（弊社からご紹介できない）と伝えた後は代わりの物件";
t("題が結果の種類を名指す決め: 番の結果が違う種類（募集中）なら引かない（表 q580・q801 の形）", refineForTurnQual(RR, RR, TAFD, { resultKinds: ["available"] }).general === true);
t("題が結果の種類を名指す決め: 同じ種類（専任）なら残す", refineForTurnQual(RR, RR, TAFD, { resultKinds: ["exclusive"] }).general === false);
t("題が結果の種類を名指す決め: 番の種類が分からない（渡らない）なら引かない", refineForTurnQual(RR, RR, TAFD).general === true);
t("押さえの結果は種類で分からない＝引かない", refineForTurnQual(RR, RR, "【決定】物件確認した で『申込で押さえられる』と結果を送った後はお客様の返事を待つ", { resultKinds: ["available"] }).general === true);
t("入居できる日は mgmt_move_in の時だけ", refineForTurnQual(RR, RR, "【決定】物件確認した で入居できる日を伝えた後は内覧へ", { resultKinds: ["mgmt_move_in"] }).general === false && refineForTurnQual(RR, RR, "【決定】物件確認した で入居できる日を伝えた後は内覧へ", { resultKinds: ["available"] }).general === true);
t("題が種類を名指さない決めは種類を問わない", refineForTurnQual(RR, RR, "【決定】確認の結果（物件確認した）を送っても、前の探す約束は閉じない", { resultKinds: ["unknown"] }).general === false);
const VQ = sit({ id: "y", triggers: ["move_in_date"], qualifiers: ["vacating"] });
const noBase = sit({ id: "y", triggers: ["move_in_date"], qualifiers: [] });
t("題の語で付いた退去予定: 括弧の中の列挙は引かない", refineForTurnQual(VQ, noBase, "資料に書いてある契約条件（礼金・敷金・入居時期/退去予定・駐車場）は返信の本文で答えてよい").general === true);
t("題の語で付いた退去予定: 否定（退去予定でない）は引かない", refineForTurnQual(VQ, noBase, "【決定】「いつ入居」は AIX【物件について】の入居日から送る（退去予定でない物件）").general === true);
t("題の語で付いた退去予定: 括弧の外で言っている物は残す", refineForTurnQual(VQ, noBase, "【決定】保留の番の柔らかい次の一手 — 空室は内覧のご案内・退去予定／遠方は申込で抑える").general === false);
t("表の札に退去予定がある決めは題によらず残す", refineForTurnQual(VQ, VQ, "【決定】「いつ入居」（退去予定でない物件は別）").general === false);
t("条件の無い決めは変えない（同じ物を返す）", refineForTurnQual(noBase, noBase, "【決定】何か") === noBase);
t("括弧を外す（入れ子も）", titleOutsideParens("A（B（C）D）E(F)G") === "AEG");

console.log("⑨ 引きの道（off は今と同じ・BRAIN_PRIORITY_KB_SITUATION が off なら何も変わらない）");
const row = (id: string, title: string, created: string): RagRow => ({ id, title, insight: "本文", tags: ["竹内さんの決定"], is_current: true, created_at: created, priority: 1 } as unknown as RagRow);
const R3b0 = row(S3b0.id, "【決定】退去予定の物件の「いつ入居」は今まで通り管理会社に確認の約束", "2026-12-01T00:00:00Z");
const Sfad = sit({ id: "fad739c4-0000-4000-8000-000000000002", triggers: ["move_in_date"], action: "aix", aix: "物件について" });
const Rfad = row(Sfad.id, "【決定】「いつ入居になりますか」は AIX【物件について】の入居日のピッカーから送る（退去予定でない物件・空室でも即入居でなければ念のため）", "2026-12-02T00:00:00Z");
const sits = new Map<string, KbSituation>([[S3b0.id, S3b0], [Sfad.id, Sfad]]);
const pick = (f: TurnFacts, tq: boolean) => pickPulledRows([R3b0, Rfad], null, f.text, "2026-12-24T00:00:00Z", { situation: turnSituationOf(f), sits, turnQual: tq ? { on: true } : null }).map((r) => r.id.slice(0, 8));
// 2027-01-02 統括役（#2304）: 番で確かめられない条件は「無い」でなく「分からない」＝点を下げて引き、ブレインに前提を見せる。on の番は計算して無い物は「無い」＝引かない
t("off（番の側の条件を計算していない）: 退去予定の決めは『番では確かめられない前提』つきで引く", same(pick(F, false).sort(), ["3b053f2f", "fad739c4"]) && pickPulledRows([R3b0, Rfad], null, F.text, "2026-12-24T00:00:00Z", { situation: turnSituationOf(F), sits }).every((r) => /番では確かめられない前提/.test(r.sit ?? "")));
t("on で退去予定でない番（計算して無い）: 退去予定の決めは引かない", same(pick(F, true), []));
t("on で退去予定の番: 退去予定の決めが入る・否定の題の決めは入らない", same(pick({ ...F, turnQualifiers: ["vacating"] }, true), ["3b053f2f"]));
t("on の決めの側の直しが無いと否定の題の決めが入る（当てすぎ）", same(pick({ ...F, turnQualifiers: ["vacating"] }, false).sort(), ["3b053f2f", "fad739c4"]));
// pullPriorityKb: BRAIN_PRIORITY_KB_SITUATION が off なら facts の条件は読まれない（同じ行・番の状況なし）
const p0: RagRow[] = [{ id: "p0000000-0000-4000-8000-000000000001", title: "P0 の決まり", insight: "本文", tags: ["AIX"], is_current: true, created_at: "2026-10-01T00:00:00Z", priority: 0 } as unknown as RagRow];
const fakeSb = { from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq", "order", "limit", "in"]) q[k] = () => q; (q as { then: unknown }).then = (res: (v: unknown) => unknown) => res({ data: p0, error: null }); return q; } } as never;
(async () => {
  const keep = { ...process.env };
  delete process.env.BRAIN_PRIORITY_KB_SITUATION; process.env.BRAIN_KB_SIT_TURN_QUAL = "on";
  const a = await pullPriorityKb(fakeSb, null, F.text, { propertiesSent: 1, status: "proposing" });
  const b = await pullPriorityKb(fakeSb, null, F.text, { propertiesSent: 1, status: "proposing", turnQualifiers: ["vacating", "results_ready"] });
  t("SITUATION off: 条件があっても同じ行・番の状況なし", same(a.rows, b.rows) && !a.situation && !b.situation && !a.err && !b.err, { a: a.rows.length, b: b.rows.length, err: b.err });
  process.env = keep;

  console.log("⑩ brain-core の配線（呼び出しの1行だけ・if と try を足さない）");
  const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
  const lines = bc.split("\n").filter((l) => l.includes("kb-sit-turn-qual"));
  t("brain-core で部品の名前が出るのは1行だけ", lines.length === 1, lines.length);
  t("その1行は facts に広げる呼び出し（if・try なし）", /^\s*\.\.\.\(await import\("@\/app\/lib\/kb-sit-turn-qual"\)\)\.kbSitTurnQualFacts\(\{ messages: brainLedgerInput\.messages, aixRows: brainLedgerInput\.recentAixRows, pickupReady: pickupReadyMaterial, propertyThreadNote: propertyThreadNoteText, status: convStatus, turnText: unrepliedTurn\.text \?\? "" \}\),/.test(lines[0] ?? "") && !/\bif\s*\(|\btry\b/.test((lines[0] ?? "").split("//")[0]));
  const callAt = bc.indexOf("await pullPriorityKb(supabase"), wireAt = bc.indexOf("kbSitTurnQualFacts(");
  t("配線は pullPriorityKb の facts の中（呼び出しの閉じの手前）", callAt > 0 && wireAt > callAt && wireAt < bc.indexOf("});", callAt));
  // 出し切りの入力が brain-core の出し切りの材料と同じ形か（変わったら exhaustedTurn を見直す）
  t("brain-core の出し切りの入力（AIX の送付・全力サポートの時刻・地名の格上げ）が同じ形", bc.includes('(r.aix_type === "property_send" || r.aix_type === "property_recommendation") && r.sent_at') && bc.includes('r.aix_type === "zenryoku_support" && r.sent_at') && bc.includes("areaAllExhaustUpgrade(exNow0, unrepliedTurn.text ?? \"\", undefined, exMsgs)") && bc.includes("pickupReady: exhaustedPickupReadyOn() ? pickupReadyMaterial : null"));
  t("brain-core の台帳の通は古い順（messages: [...typedMessages].reverse()）", bc.includes("messages: [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text ?? \"\", createdAt: m.created_at, isAix: !!m.is_aix_generated"));
  const bps = readFileSync(join(__dirname, "..", "brain-priority-server.ts"), "utf8").replace(/\r\n/g, "\n");
  t("決めの側の直しは on の時だけ（pullPriorityKb は SITUATION と BRAIN_KB_SIT_TURN_QUAL が on の時だけ turnQual を渡す）", bps.includes("const turnQual = situation && kbSitTurnQualOn() ? { on: true } : null;") && bps.includes("tqOn ? refineForTurnQual(s1, sits.get(r.id), r.title, situation) : s1"));

  console.log(`\nkb-sit-turn-qual: ${pass} OK / ${fail} NG`);
  if (fail) process.exit(1);
})();
