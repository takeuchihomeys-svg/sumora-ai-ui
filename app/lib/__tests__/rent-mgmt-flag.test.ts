// npx tsx app/lib/__tests__/rent-mgmt-flag.test.ts
// 2026-12-11 作業員F（竹内さんの答え Q5・KB 8f6b32df）: 家賃の上限が管理費込みか。文は 90日の実物の条件の欄の言い方（名前なし）
import assert from "node:assert/strict";
import { rentMgmtFlagFromText, withRentMgmtFlagFill, rentForMaxCompare, rentMgmtExtraColumns, RENT_MGMT_COLUMN } from "../rent-mgmt-flag";
import { addedText } from "../cond-text-numeric";
import { withCompanionsDropped } from "../pref-map-arbiter-paths";
import { buildCustomerProfile, judgeProperty, parsePropertyFacts } from "../property-brain";

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const V = (t: string) => rentMgmtFlagFromText(t)?.value ?? null;

// 込み（実物）
eq(V("家賃は管理費込み"), true, "家賃は管理費込み");
eq(V("管理費込みで10万までに抑えたい"), true, "管理費込みで10万まで");
eq(V("家賃は管理費込みで7.5万円以下"), true, "7.5万円以下");
eq(V("共益費込み、できれば60000円程度"), true, "共益費込み");
eq(V("家賃・共益費込みで7.5万円まで"), true, "家賃・共益費込み（・で割れても）");
eq(V("家賃は管理費・共益費込みで希望"), true, "管理費・共益費込み");
eq(V("家賃9万円は管理費込"), true, "管理費込（み無し）");
eq(V("家賃は管理費込みで駐車場と併せて13万円(駐車場は近隣でも可)"), true, "駐車場と併せて");
eq(V("会社の家賃上限が決まっているため安く抑えたい(管理費込で8万〜12万)"), true, "括弧の中");
// 別・家賃だけ
eq(V("家賃8万(管理費別)"), false, "管理費別");
eq(V("管理費は別で7万まで"), false, "管理費は別");
eq(V("家賃のみで6万以内"), false, "家賃のみで〇万");
// 読まない
eq(V("初期費用が家賃と2980円だけの物件"), null, "初期費用の節は見ない");
eq(V("初期費用は管理費込みで30万"), null, "初期費用の節の込みは見ない");
eq(V("家賃8万以内"), null, "言い方が無い");
eq(V("管理費込みで8万・管理費別で7万"), null, "両方ある＝言い切れない");
eq(V(""), null, "空");

// 書く口（off は触らない・on は新しく足された文字から）
const cur = { other_requests: "駅近" };
const conds = { other_requests: "駅近・家賃は管理費込みで7.5万円以下", rent_max: 75_000 };
eq(withRentMgmtFlagFill(conds, cur, addedText, { env: {} }), conds, "off は今のまま");
eq(withRentMgmtFlagFill(conds, cur, addedText, { env: { RENT_MAX_MGMT_FLAG_STORE: "on" } })[RENT_MGMT_COLUMN], true, "on: 足された文から true");
eq(withRentMgmtFlagFill(conds, { ...cur, [RENT_MGMT_COLUMN]: true }, addedText, { env: { RENT_MAX_MGMT_FLAG_STORE: "on" } }), conds, "同じ値なら書かない");
eq(withRentMgmtFlagFill({ other_requests: "駅近" }, cur, addedText, { env: { RENT_MAX_MGMT_FLAG_STORE: "on" } }), { other_requests: "駅近" }, "足された文字が無い");
eq(withRentMgmtFlagFill({ ...conds, [RENT_MGMT_COLUMN]: false }, cur, addedText, { env: { RENT_MAX_MGMT_FLAG_STORE: "on" } })[RENT_MGMT_COLUMN], false, "書き込みが列を持つ時は触らない");
// 関所: 家賃の上限を止めたら言い方も外す
eq(withCompanionsDropped({ rent_max: 1, [RENT_MGMT_COLUMN]: true }, { [RENT_MGMT_COLUMN]: true }), {}, "rent_max を止めたら連れ添う列も外す");

// 読む側
eq(rentForMaxCompare(70_000, 5_000, false, false), 75_000, "off は 家賃＋管理費");
eq(rentForMaxCompare(70_000, 5_000, false, true), 70_000, "on・家賃だけ＝家賃で比べる");
eq(rentForMaxCompare(70_000, 5_000, true, true), 75_000, "on・込み＝今まで通り");
eq(rentForMaxCompare(70_000, 5_000, null, true), 75_000, "on・言い方なし＝今まで通り");
eq(rentMgmtExtraColumns({}), "", "off は列を読まない（DDL の前でも select が壊れない）");
eq(rentMgmtExtraColumns({ RENT_MAX_MGMT_FLAG_READ: "on" }), ", rent_max_includes_mgmt", "on は列を読む");

// judgeProperty への配線（env の =on で効く・テストは段の表が無い）
const facts = { ...parsePropertyFacts("【1】テスト\n1K\n徒歩5分"), rentYen: 70_000, adminFeeYen: 5_000 };
const prof = buildCustomerProfile({ rent_max: 72_000, rent_max_includes_mgmt: false });
eq(prof.rentMaxIncludesMgmt, false, "列を profile へ");
const before = process.env.RENT_MAX_MGMT_FLAG_READ;
delete process.env.RENT_MAX_MGMT_FLAG_READ;
eq(judgeProperty(facts, prof, 0).reasonCodes.includes("RENT_OK"), false, "off: 75,000 ＞ 72,000＝上限内でない");
process.env.RENT_MAX_MGMT_FLAG_READ = "on";
eq(judgeProperty(facts, prof, 0).reasonCodes.includes("RENT_OK"), true, "on・家賃だけ: 70,000 ≦ 72,000");
eq(judgeProperty(facts, buildCustomerProfile({ rent_max: 72_000, rent_max_includes_mgmt: true }), 0).reasonCodes.includes("RENT_OK"), false, "on・込み: 今まで通り 75,000 で比べる");
if (before == null) delete process.env.RENT_MAX_MGMT_FLAG_READ; else process.env.RENT_MAX_MGMT_FLAG_READ = before;

console.log(`rent-mgmt-flag: ${n} ok`);
