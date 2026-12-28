// app/lib/__tests__/conductor-turn-vectors.test.ts — 近い過去の番の表の1行（状況の文・一手・当たり・書き手）
//   実行: npx tsx app/lib/__tests__/conductor-turn-vectors.test.ts
import { maskContactBits, turnSituationText, actualOf, hitsOf, turnVectorRow, conductorTurnVectorsOn, APPLY_DOCS_RE, SITUATION_CUSTOMER_MAX, stripLoneSurrogates, APPLY_DOCS_PREV, applyDocsPrevOf, applyDocsGateOf, writerLabelOf, TURN_VECTOR_WRITER, WRITER_LABEL_SURE, WRITER_LABEL_MISSING, WRITER_LABEL_OTHER, TURN_VECTOR_PREV_DAYS, TURN_VECTOR_PREV_DAYS_V1, prevOutsideTurnWindowOf } from "../conductor-turn-vectors";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { turnSituationTextV2 } from "../conductor-focus";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const s = turnSituationText({ scene: "AIX:property_check_result", stage: "proposing", customerMasked: "あ".repeat(300), lastStaffKind: "AIX:property_send" });
t("状況の文: 場面・段階・直前のこちら・お客様（120字まで）", s.startsWith("場面: AIX:property_check_result\n段階: proposing\n直前のこちら: AIX:property_send\nお客様: ") && s.split("お客様: ")[1].length === SITUATION_CUSTOMER_MAX);
t("無い物は「不明」「なし」", turnSituationText({ scene: null, stage: null, customerMasked: "x", lastStaffKind: null }).includes("場面: 不明") && turnSituationText({ scene: null, stage: null, customerMasked: "x", lastStaffKind: null }).includes("直前のこちら: なし"));
t("一手: AIX は種類とピッカー・返信は route だけ", JSON.stringify(actualOf({ isAix: true, aixType: "property_check_result", checkPattern: "available" })) === JSON.stringify({ route: "aix", aix: "property_check_result", picker: "available" }) && actualOf({ isAix: false, aixType: null, checkPattern: null }).route === "reply");
const a = actualOf({ isAix: true, aixType: "estimate_sheet", checkPattern: null });
t("当たり: 見張りの番が無ければ空・道と種類", Object.keys(hitsOf(a, null)).length === 0 && hitsOf(a, { brainMode: "aix", brainAction: "estimate_sheet" }).aix === true && hitsOf(a, { brainMode: "auto_reply", brainAction: "" }).judge === false);
const r = turnVectorRow({ sendId: "m1", conversationId: "c1", propertyCustomerId: null, scene: null, stage: null, customerMasked: "x", lastStaffKind: null, fp: [], actual: a, hits: {}, writer: "takeuchi", turnAt: "2026-11-01T00:00:00Z" });
t("行: source_key は msg:<送信の id>・書き手は takeuchi/employee/unknown", r.source_key === "msg:m1" && r.source === "messages" && r.writer === "takeuchi" && turnVectorRow({ ...{ sendId: "m2", conversationId: "c", propertyCustomerId: null, scene: null, stage: null, customerMasked: "x", lastStaffKind: null, fp: [], actual: a, hits: {}, turnAt: "x" }, writer: null }).writer === "unknown");
t("申込の書類の手前まで（免許証・申込書 等の番は入れない）", APPLY_DOCS_RE.test("免許証の写真送ります") && APPLY_DOCS_RE.test("申込書") && !APPLY_DOCS_RE.test("内覧したいです"));
t("URL・電話・〒は残さない（SUUMO は〔物件のURL〕・他は〔URL〕）", maskContactBits("https://suumo.jp/chintai/bc_100519230025/ こちらの物件も") === "〔物件のURL〕 こちらの物件も" && maskContactBits("見て https://example.com/a") === "見て 〔URL〕");
t("電話（090-1234-5678・0612345678）と〒（〒530-0001・530-0001）", maskContactBits("090-1234-5678 か 0612345678") === "〔電話〕 か 〔電話〕" && maskContactBits("〒530-0001 大阪") === "〔〒〕 大阪" && maskContactBits("530-0001") === "〔〒〕");
t("家賃や号室の数字は消さない（6.5万・203号室・10月2日）", maskContactBits("6.5万で203号室、10月2日") === "6.5万で203号室、10月2日");
t("状況の文にも効く", turnSituationText({ scene: null, stage: null, customerMasked: "https://suumo.jp/x 電話 080-1111-2222", lastStaffKind: null }).includes("お客様: 〔物件のURL〕 電話 〔電話〕"));
t("2026-11-04 既定 on・=off で止まる", conductorTurnVectorsOn({}) === true && conductorTurnVectorsOn({ CONDUCTOR_TURN_VECTORS: "off" }) === false);
// 2026-11-11 作業員4: 絵文字の片割れ（11/08 から夜の書き込みが json で落ちていた）
{
  const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
  const cut = "あ".repeat(59) + "😊"; // 60字で切ると片割れが残る
  t("片割れ: 単体で外し、対の絵文字は残す", stripLoneSurrogates(cut.slice(0, 60)) === "あ".repeat(59) && stripLoneSurrogates("ok😊！") === "ok😊！");
  t("片割れ: 入れ子の値も外す・数はそのまま", JSON.stringify(stripLoneSurrogates({ a: [cut.slice(0, 60), 1], b: { c: "\udc00x" }, n: 3 })) === JSON.stringify({ a: ["あ".repeat(59), 1], b: { c: "x" }, n: 3 }));
  const v2 = turnSituationTextV2({ scene: "other", hist: [{ sender: "staff", text: "あ".repeat(59) + "😊 続き", created_at: "2026-11-01T00:00:00Z", aixType: null }], customerMasked: "い".repeat(119) + "😊", nowMs: Date.parse("2026-11-02T00:00:00Z") });
  t("状況の文 v2 に片割れが残らない（直前のこちら60字・お客様120字）", !lone.test(v2));
  t("状況の文 v1 に片割れが残らない", !lone.test(turnSituationText({ scene: null, stage: null, customerMasked: "う".repeat(SITUATION_CUSTOMER_MAX - 1) + "😊", lastStaffKind: null })));
}
// ─── #1966 ⓪-4（2026-12-28 作業員W2）: 申込の書類の門と書き手の札は、表の作り手と記録の印で同じ関数（正本 1つ・統括役「物差しの側に書き直さない」）───
{
  const at = (min: number) => new Date(Date.UTC(2026, 9, 2, 10, 0) + min * 60_000).toISOString();
  const M = (min: number, sender: string, text: string | null) => ({ sender, text, created_at: at(min) });
  const conv = [M(0, "customer", "免許証の写真です"), ...Array.from({ length: 12 }, (_, i) => M(1 + i, i % 2 ? "staff" : "customer", `通${i}`)), M(20, "staff", "送信"), M(20, "customer", "同じ時刻の通"), M(21, "customer", "申込書")];
  const send = conv[13];
  const pv = applyDocsPrevOf(conv, send.created_at);
  t("直前の通: 送信より前の最後の12通（古い順のまま・同じ時刻の通と後の通は入らない）", APPLY_DOCS_PREV === 12 && pv.length === 12 && pv[0] === conv[1] && pv[11] === conv[12] && !pv.includes(send) && !pv.includes(conv[14]) && !pv.includes(conv[15]));
  t("申込の書類の門: 13通前の語・同じ時刻の通・後の通の語は見ない", applyDocsGateOf(pv, send.text) === false);
  t("申込の書類の門: 直前12通の語・送信の文の語で止める", applyDocsGateOf(applyDocsPrevOf(conv, conv[12].created_at), "x") === true && applyDocsGateOf(pv, "勤務先を教えてください") === true && applyDocsGateOf([{ text: "源泉徴収票" }], null) === true);
  t("申込の書類の門: 文が null・空の通は止めない", applyDocsGateOf([{ text: null }, {}], null) === false && applyDocsGateOf([], undefined) === false);
  t("申込の書類の門: 語は APPLY_DOCS_RE のまま（語ごと）・申込の語だけでは止めない", ["申込書", "申込フォーマット", "本人確認書類", "免許証", "マイナンバー", "源泉徴収", "給与明細", "生年月日", "勤務先"].every((w) => applyDocsGateOf([], w) && APPLY_DOCS_RE.test(w)) && !applyDocsGateOf([], "申込したいです"));
  t("書き手の札: takeuchi・sure だけ sure・staff_writer が空は missing・ほかは other", writerLabelOf({ staff_writer: "takeuchi", staff_writer_confidence: "sure" }) === WRITER_LABEL_SURE && writerLabelOf({ staff_writer: null, staff_writer_confidence: null }) === WRITER_LABEL_MISSING && writerLabelOf({}) === WRITER_LABEL_MISSING && writerLabelOf({ staff_writer: "", staff_writer_confidence: "sure" }) === WRITER_LABEL_MISSING && writerLabelOf({ staff_writer: "takeuchi", staff_writer_confidence: "unsure" }) === WRITER_LABEL_OTHER && writerLabelOf({ staff_writer: "takeuchi", staff_writer_confidence: null }) === WRITER_LABEL_OTHER && writerLabelOf({ staff_writer: "employee", staff_writer_confidence: "sure" }) === WRITER_LABEL_OTHER);
  t("書き手の札の名は3つで別々・作り手の選びの札は takeuchi・sure", new Set([WRITER_LABEL_SURE, WRITER_LABEL_MISSING, WRITER_LABEL_OTHER]).size === 3 && TURN_VECTOR_WRITER.writer === "takeuchi" && TURN_VECTOR_WRITER.confidence === "sure");
  // 構造: 作り手と記録の印は同じ関数を呼ぶ（門の語・12・札の字をほかに書かない）
  const srv = readFileSync(join(__dirname, "..", "conductor-turn-vectors-server.ts"), "utf8");
  const rec = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "full-record-turns.ts"), "utf8");
  t("作り手: 直前の通と書類の門は正本の関数・選びの札は TURN_VECTOR_WRITER（字の書き直しが無い）", /applyDocsPrevOf\(all, s\.created_at\)\.reverse\(\)/.test(srv) && /if \(applyDocsGateOf\(pv, s\.text\)\) \{ res\.skippedApplyDocs\+\+; continue; \}/.test(srv) && /\.eq\("staff_writer", TURN_VECTOR_WRITER\.writer\)\.eq\("staff_writer_confidence", TURN_VECTOR_WRITER\.confidence\)/.test(srv) && !/APPLY_DOCS_RE/.test(srv) && !/slice\(-12\)/.test(srv) && !/"staff_writer", "takeuchi"/.test(srv));
  t("記録の印: 正本の関数を import して呼ぶ（書類の語・12・札の字を書かない）", /import \{ applyDocsGateOf, applyDocsPrevOf, prevOutsideTurnWindowOf, writerLabelOf, type WriterLabel \} from "\.\.\/\.\.\/app\/lib\/conductor-turn-vectors"/.test(rec) && /applyDocsGateOf\(applyDocsPrevOf\(asc, at\), send\.text\)/.test(rec) && /writerLabelOf\(send\)/.test(rec) && !/APPLY_DOCS_RE|免許証|マイナンバー|slice\(-12\)|"sure"/.test(rec));
}
// ─── #1975（2026-12-28 作業員W2・統括役の OK 案 A）: 作り手の窓の日数と窓の外の判定は正本1つ（作り手と記録の印が同じ数を読む）───
{
  const D = 86_400_000, S = Date.UTC(2026, 9, 6, 10, 0);
  const iso = (ms: number) => new Date(ms).toISOString();
  t("窓の日数: v2 は 30日・v1 は 3日（作り手の今の数のまま）", TURN_VECTOR_PREV_DAYS === 30 && TURN_VECTOR_PREV_DAYS_V1 === 3);
  t("窓の外: 直前の通が送信の前 30日ちょうどは窓の内（作り手の読みは gte）・1ms でも前なら外", prevOutsideTurnWindowOf(iso(S - 30 * D), iso(S)) === false && prevOutsideTurnWindowOf(iso(S - 30 * D - 1), iso(S)) === true);
  t("窓の外: 12/28 の dry の形（直前のお客様の通が 123〜130日前）は外・前の日・同じ時刻・後の通は内", prevOutsideTurnWindowOf(iso(S - 123.4 * D), iso(S)) === true && prevOutsideTurnWindowOf(iso(S - 130.4 * D), iso(S)) === true && prevOutsideTurnWindowOf(iso(S - D), iso(S)) === false && prevOutsideTurnWindowOf(iso(S), iso(S)) === false && prevOutsideTurnWindowOf(iso(S + D), iso(S)) === false);
  t("窓の外: 日数を渡せば v1 の 3日でも同じ境目（既定は v2 の 30日）", prevOutsideTurnWindowOf(iso(S - 3 * D), iso(S), TURN_VECTOR_PREV_DAYS_V1) === false && prevOutsideTurnWindowOf(iso(S - 3 * D - 1), iso(S), TURN_VECTOR_PREV_DAYS_V1) === true && prevOutsideTurnWindowOf(iso(S - 4 * D), iso(S)) === false);
  t("窓の外（悪い入力）: 直前の通が無い・時刻が読めない・送信の時刻が読めない時は外と決めない", [null, undefined, "", "not-a-date"].every((p) => prevOutsideTurnWindowOf(p, iso(S)) === false) && prevOutsideTurnWindowOf(iso(S - 200 * D), "x") === false && prevOutsideTurnWindowOf(iso(S - 200 * D), null) === false);
  const srv2 = readFileSync(join(__dirname, "..", "conductor-turn-vectors-server.ts"), "utf8");
  const rec2 = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "full-record-turns.ts"), "utf8");
  t("作り手: 窓の日数は正本の定数（30・3 の字を書かない）・束の窓の作り（束の一番古い送信から）は変えない（#1995 で決める）", /Math\.min\(\.\.\.chunk\.map\(\(s\) => Date\.parse\(s\.created_at\)\)\) - \(v2 \? TURN_VECTOR_PREV_DAYS : TURN_VECTOR_PREV_DAYS_V1\) \* 86_400_000/.test(srv2) && !/\(v2 \? 30 : 3\)/.test(srv2));
  t("記録の印: 窓の外は正本の判定を呼ぶ（日数の字を書かない）", /prevOutsideTurnWindowOf\(prev\[prev\.length - 1\]\?\.created_at \?\? null, at\)/.test(rec2) && !/TURN_VECTOR_PREV_DAYS|30 \* 86_400_000|2_592_000_000/.test(rec2));
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
