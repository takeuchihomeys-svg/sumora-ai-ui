// 実行: npx tsx scripts/lib/__tests__/duty-table-of.test.ts
// 2027-01-02 作業員W2（#2253 の3歩目）: 受け持ち表に載っているかを段上げの本当の関所と同じ表で読み、載っていない訳を分ける（scripts/lib/duty-table-of.ts）。中身はつくった字だけ
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dutyTableOf, dutyTableCounts, DUTY_TABLE_KIND_JA, DUTY_TABLE_OK_KINDS, type DutyTableOpts, type DutyTableKind } from "../duty-table-of";
import { switchDutyOf } from "../switch-duty-gate";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const base: DutyTableOpts = {
  targetMark: { SW_PART: "m_part", SW_NODUTY: "m_noduty", SW_NOOWN: "m_noown" },
  writerMark: { SW_WRITER: "w_mark" },
  ownRows: [
    { key: "k_part", name: "部品（SW_PART）", mark: "m_part" },
    { key: "k_noduty", name: "土台の下に無い部品", mark: "m_noduty" },
  ],
  duty: [
    { id: "d.one", partKeys: ["k_part"], parts: ["SW_LISTED"], have: ["read.x"], use: [], reflect: [] },
    { id: "d.two", partKeys: [], have: [], use: ["conductor.y"], reflect: [] },
  ],
  exempt: { SW_EXEMPT: "ブレインの材料ではない（つくった理由）" },
  foundations: [{ id: "d.one", parts: ["SW_FOUND"] }],
  links: [{ id: "read.x", switches: ["SW_LINK_OK"] }, { id: "writer.z", switches: ["SW_LINK_CUT"] }],
  inApp: (sw) => sw !== "SW_TOOL",
};
const kindOf = (sw: string) => dutyTableOf(sw, base).kind;

t("載っている: 関所の外・部品の表の行が土台の下・受け持ち表の部品の名", () => {
  assert.equal(kindOf("SW_EXEMPT"), "exempt");
  assert.equal(kindOf("SW_PART"), "part");
  assert.equal(dutyTableOf("SW_PART", base).duty, "d.one");
  assert.equal(kindOf("SW_LISTED"), "duty_parts");
  for (const sw of ["SW_EXEMPT", "SW_PART", "SW_LISTED"]) assert.equal(dutyTableOf(sw, base).ok, true, sw);
});
t("関所の外は本当の関所（switchDutyOf）と同じく通る＝前の読みが数えていた欠けが消える", () => {
  assert.equal(switchDutyOf("SW_EXEMPT", base).ok, true);
  assert.equal(dutyTableOf("SW_EXEMPT", base).gate, true);
});
t("受け持ち表の部品の名だけの物は通すが、本当の関所は通らない事を gate に残す", () => {
  const d = dutyTableOf("SW_LISTED", base);
  assert.equal(d.ok, true);
  assert.equal(d.gate, false);
});
t("載っていない訳: 部品の表に行はあるが土台の下に無い／材料の印はあるが部品の表に行が無い／書き手の印だけ", () => {
  assert.equal(kindOf("SW_NODUTY"), "own_no_duty");
  assert.equal(kindOf("SW_NOOWN"), "mark_no_own");
  assert.equal(kindOf("SW_WRITER"), "writer_mark");
});
t("載っていない訳: 印が無い物は 土台の表の名 → 連携の地図（土台の段に無い）→ app に無い → app にある の順", () => {
  assert.equal(kindOf("SW_FOUND"), "foundation_only");
  assert.equal(dutyTableOf("SW_FOUND", base).duty, "d.one");
  assert.equal(kindOf("SW_LINK_CUT"), "link_no_duty");
  assert.equal(kindOf("SW_LINK_OK"), "markless_app"); // 連携の地図の行が土台の段にある＝表に無いのは印（問1）
  assert.equal(kindOf("SW_TOOL"), "not_in_app");
  assert.equal(kindOf("SW_NOWHERE"), "markless_app");
});
t("inApp・links が無い時は app に無い・連携の切れを出さない", () => {
  const o = { ...base, inApp: undefined, links: undefined };
  assert.equal(dutyTableOf("SW_TOOL", o).kind, "markless_app");
  assert.equal(dutyTableOf("SW_LINK_CUT", o).kind, "markless_app");
});
t("載っていない物の種類ごとの数（多い順・載っている物は数えない）", () => {
  const ts = ["SW_PART", "SW_EXEMPT", "SW_TOOL", "SW_NOWHERE", "SW_LINK_OK", "SW_NOOWN"].map((sw) => dutyTableOf(sw, base));
  assert.deepEqual(dutyTableCounts(ts), [{ kind: "markless_app", n: 2 }, { kind: "mark_no_own", n: 1 }, { kind: "not_in_app", n: 1 }]);
});
t("種類の字は全部ある・載っている種類は3つ", () => {
  const all: DutyTableKind[] = ["exempt", "part", "duty_parts", "own_no_duty", "mark_no_own", "writer_mark", "foundation_only", "link_no_duty", "markless_app", "not_in_app"];
  for (const k of all) assert.ok(DUTY_TABLE_KIND_JA[k].length > 0, k);
  assert.deepEqual([...DUTY_TABLE_OK_KINDS].sort(), ["duty_parts", "exempt", "part"]);
});

// 連携の点検（構造）: ② と段上げの本当の関所が同じ表を読む
t("連携: off-backlog の受け持ち表の読みが dutyTableOf を通り、関所と同じ4つの表（SWITCH_TARGET_MARK・OWN_ROWS・CONDUCTOR_DUTY・MARK_EXEMPT）を渡す", () => {
  const ob = readFileSync("scripts/off-backlog.ts", "utf8");
  assert.match(ob, /dutyTableOf\(sw, dutyOpts\)/);
  for (const x of ["targetMark: SWITCH_TARGET_MARK", "ownRows: OWN_ROWS", "duty: CONDUCTOR_DUTY", "exempt: MARK_EXEMPT"]) assert.ok(ob.includes(x), x);
  const an = readFileSync("scripts/audit-night-results.ts", "utf8");
  assert.match(an, /const dutyOpt = \{ targetMark: SWITCH_TARGET_MARK, ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: MARK_EXEMPT \}/);
});
t("連携: on-ready が②の欠けの字に訳を入れ、種類ごとの数を出す", () => {
  const src = readFileSync("scripts/on-ready.ts", "utf8");
  assert.match(src, /dutyWhy:/);
  assert.match(src, /dutyTableCounts\(/);
});

console.log(`duty-table-of: ${ok} ok`);
