// 台帳 #2222（2027-01-01 作業員W2）: 資料の期間・時期・日時を種類ごとに決まった手で読む（純関数）。資料の文は全部作った物。
// 実行: npx tsx app/lib/__tests__/doc-dates.test.ts（偽の DB の env で）
import assert from "node:assert/strict";
import { docDatesOf, docYmdOf, docDateCountOf, docDatesLine, docDatesOn, DOC_DATE_KINDS, DOC_DATE_KIND_JA, type DocDate, type DocDateKind } from "../doc-dates";

let n = 0;
const eq = <T>(a: T, b: T, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const JAN1 = Date.parse("2027-01-01T03:00:00Z");   // 資料の日 2027-01-01（JST）
const AUG1 = Date.parse("2026-08-01T03:00:00Z");
const by = (ds: DocDate[], k: DocDateKind) => ds.find((d) => d.kind === k)!;

// ── 日付の形 ───────────────────────────────
eq(docYmdOf("2027年3月20日", JAN1), { ymd: "2027-03-20", part: "日" }, "年月日");
eq(docYmdOf("3/20", JAN1), { ymd: "2027-03-20", part: "日" }, "年なし＝資料の年");
eq(docYmdOf("2027/3/中旬", JAN1), { ymd: "2027-03-11", part: "中旬" }, "旬は始まりの日");
eq(docYmdOf("3月下", JAN1), { ymd: "2027-03-21", part: "下旬" }, "「下」は下旬");
eq(docYmdOf("2月末", JAN1), { ymd: "2027-02-28", part: "末" }, "末は月の末日");
eq(docYmdOf("2028年2月末", JAN1), { ymd: "2028-02-29", part: "末" }, "うるう年の末");
eq(docYmdOf("4月", JAN1), { ymd: "2027-04-01", part: "月" }, "月だけ");
eq(docYmdOf("12月20日", JAN1), { ymd: "2026-12-20", part: "日" }, "年の初めの資料の 12月は去年");
eq(docYmdOf("2月10日", AUG1), { ymd: "2027-02-10", part: "日" }, "資料の月より3か月以上前の月は翌年");
eq(docYmdOf("6月10日", AUG1), { ymd: "2026-06-10", part: "日" }, "2か月前は同じ年（退去済みの日付などはそのまま）");
eq(docYmdOf("令和9年3月1日", JAN1), { ymd: "2027-03-01", part: "日" }, "和暦");
eq(docYmdOf("2月30日", JAN1), null, "無い日は読まない");
eq(docYmdOf("13月", JAN1), null, "無い月は読まない");
eq(docYmdOf("相談", JAN1), null, "日付でない");

// ── 1件の資料（作った物）───────────────────────
const SHEET1 = [
  "物件名 テスト荘 101",
  "現況/入居時期 退去予定 / 2027年3月中旬",
  "退去予定日 2月28日",
  "内覧可能日：2027年3月1日〜",
  "フリーレント1ヶ月（2027年4月30日までにご契約の方）",
  "キャンペーン 2027年1月31日までのお申込みで仲介手数料無料",
  "賃料発生日 2027/3/20",
].join("\n");
const d1 = docDatesOf(SHEET1, JAN1);
eq(d1.map((d) => d.kind), [...DOC_DATE_KINDS], "種類は決まった順で全部");
eq([by(d1, "move_in").state, by(d1, "move_in").ymd, by(d1, "move_in").part], ["read", "2027-03-11", "中旬"], "入居可能日＝入居時期の欄（/ の後ろ）");
eq([by(d1, "vacate").state, by(d1, "vacate").ymd], ["read", "2027-02-28"], "退去予定日＝退去予定日の欄");
eq([by(d1, "viewing_from").state, by(d1, "viewing_from").ymd], ["read", "2027-03-01"], "内覧できる日");
eq([by(d1, "free_rent").state, by(d1, "free_rent").ymd, by(d1, "free_rent").months], ["read", "2027-04-30", 1], "フリーレントの期間（〜まで）と月数");
eq([by(d1, "deadline").state, by(d1, "deadline").ymd], ["read", "2027-01-31"], "特典の期限");
eq([by(d1, "rent_start").state, by(d1, "rent_start").ymd], ["read", "2027-03-20"], "賃料発生日");
eq(by(d1, "completion").state, "absent", "竣工の字が無い＝書いていない");

// ── 新築・即入・日付でない値 ───────────────────
const SHEET2 = ["物件名 テストハイツ 203", "入居時期 即入可", "竣工予定 2027年9月下旬", "フリーレント2ヶ月", "賃料発生：申込から2週間以内"].join("\n");
const d2 = docDatesOf(SHEET2, JAN1);
eq([by(d2, "move_in").state, by(d2, "move_in").ymd], ["not_date", null], "即入＝日付でない値（分かっている）");
ok(/即入/.test(by(d2, "move_in").raw ?? ""), "字は残す");
eq([by(d2, "completion").state, by(d2, "completion").ymd, by(d2, "completion").part], ["read", "2027-09-21", "下旬"], "竣工予定");
eq([by(d2, "free_rent").state, by(d2, "free_rent").months, by(d2, "free_rent").ymd], ["not_date", 2, null], "期間の無いフリーレントは月数だけ");
eq(by(d2, "rent_start").state, "not_date", "申込から2週間以内＝日付でない値");
eq(by(d2, "deadline").state, "absent", "期限なし");
eq(by(d2, "viewing_from").state, "absent", "内覧の日なし");

const SHEET3 = ["物件名 テストコート", "現況 建築中", "2027年3月完成予定", "入居時期 2027年4月上旬"].join("\n");
const d3 = docDatesOf(SHEET3, JAN1);
eq([by(d3, "completion").state, by(d3, "completion").ymd], ["read", "2027-03-01"], "「2027年3月完成予定」も竣工予定");
eq([by(d3, "move_in").state, by(d3, "move_in").ymd], ["read", "2027-04-01"], "入居時期の上旬");
const d3b = docDatesOf("物件名 テストコート\n現況 建築中", JAN1);
eq(by(d3b, "completion").state, "not_date", "建築中だけ＝日付でない値");

// ── 同じ順位の欄が食い違う＝出さない（作らない）・分からないの側に残す ─────
const dc = docDatesOf("入居時期 2027年3月上旬\n入居可能日 2027年4月上旬\n退去予定日 2月28日\n解約予定日 3月15日", JAN1);
eq([by(dc, "move_in").state, by(dc, "move_in").ymd], ["conflict", null], "入居時期の欄が2つで違う＝conflict");
eq([by(dc, "vacate").state, by(dc, "vacate").ymd], ["conflict", null], "退去予定日の欄が2つで違う＝conflict");
ok(docDatesLine(dc).includes(`${DOC_DATE_KIND_JA.move_in}（欄が食い違う）`), "食い違いは分からない側に印つきで出す");
eq(docDateCountOf(dc).conflict, 2, "食い違いの数");

// ── 一覧の資料は決めない ─────────────────────
const LIST = ["101号室：空室 即入", "102号室：退去予定 3月末", "103号室：居住中"].join("\n");
eq(docDatesOf(LIST, JAN1).map((d) => d.state), DOC_DATE_KINDS.map(() => "multi_room"), "2部屋以上の一覧は全部 multi_room");

// ── 何も書いていない・空 ─────────────────────
eq(docDatesOf("", JAN1).map((d) => d.state), DOC_DATE_KINDS.map(() => "absent"), "空の書き写し＝全部書いていない");
eq(docDatesOf(null, JAN1).length, DOC_DATE_KINDS.length, "null でも種類は全部返す（分からないを残す）");

// ── 数と1行 ───────────────────────────────
eq(docDateCountOf(d1), { kinds: 7, read: 6, notDate: 0, absent: 1, conflict: 0, multiRoom: 0 }, "資料1の数");
eq(docDateCountOf(d2), { kinds: 7, read: 1, notDate: 3, absent: 3, conflict: 0, multiRoom: 0 }, "資料2の数");
const line = docDatesLine(d2);
ok(line.startsWith("資料の日付: ") && line.includes("｜資料で分からない: "), "読めた物と分からない物を1行に");
ok(line.includes(`${DOC_DATE_KIND_JA.completion} 2027年9月下旬`) && line.includes(DOC_DATE_KIND_JA.deadline), "竣工予定は字のまま・期限は分からない側");
eq(docDatesLine([]), "", "種類が無ければ空");

// ── スイッチ ─────────────────────────────
eq(docDatesOn({}), false, "DOC_DATES は既定 off");

console.log(`doc-dates: ${n} ok`);
