// npx tsx scripts/lib/__tests__/default-note-drift.test.ts
// 2027-01-02 作業員W1（台帳 #2252）: 注の「既定 on／off」とコードの本当の既定のずれ（純関数・作った文のファイル＋この repo のコードを読むだけ・DB 0・LLM 0）
//   見る物（構造）: 本当の既定は段の名簿が先・無ければ env の読みの形（割れる・分からない形は比べない）／注の言い分は名前の後の幅の内で次の名前の前まで／
//   移り変わりを書いた注は数えない／実物 CONDUCTOR_COMBINE（名簿に無い・off でなければ on）の古い注の形を候補に出し、直した後の repo では 0
import assert from "node:assert/strict";
import { join } from "node:path";
import { codeDefaultsOf, defaultDriftOf, driftSummaryOf, envDefaultOfName, envReadDefaultOf, noteClaimsOf, DRIFT_WIN, type DriftFile } from "../default-note-drift";
import { termCodeFilesOf } from "../term-lookup-files";
import { lookupTermInFiles, termVerdictOf } from "../term-lookup";
import { STAGED_SWITCHES } from "../../../app/lib/switch-stage";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${n} ${name}`); };
const ROOT = join(__dirname, "..", "..", "..");

t("env の読みの形: off でなければ on／on の時だけ＝既定 off／分からない形は null", () => {
  assert.equal(envReadDefaultOf(` ?? "").trim().toLowerCase() !== "off"`), "on");
  assert.equal(envReadDefaultOf(` === "on"`), "off");
  assert.equal(envReadDefaultOf(` == "1"`), "off");
  assert.equal(envReadDefaultOf(`)`), null);
  assert.equal(envReadDefaultOf(`; x !== "off"`), null, "文の区切りの先は見ない");
});

// 作った文: 名簿に無いスイッチ A_ONE（off でなければ on）・B_TWO（on の時だけ）・C_SPLIT（読みが割れる）と名簿の S_STAGED（all）
const files: DriftFile[] = [
  { file: "app/lib/a.ts", text: [
    `// app/lib/a.ts — 作った文（既定の比べ）`,
    `// 切替: A_ONE=on（既定 off＝何も足さない）`,
    `export const aOn = (env: Env) => (env.A_ONE ?? "").trim().toLowerCase() !== "off";`,
    `export const bOn = (env: Env) => env.B_TWO === "on"; export const cOn = (env: Env) => env.C_SPLIT === "on";`,
  ].join("\n") },
  { file: "app/lib/b.ts", text: [
    `const c2 = process.env.C_SPLIT !== "off";`,
    `// A_ONE は 11/18 から既定 on（作った時は既定 off）`,
    `// B_TWO（既定 off）・A_ONE（既定 on）・S_STAGED（既定 off）`,
    `// A_ONE の読みの説明はとても長い文のあとで、ここで既定 off と書いた`,
  ].join("\n") },
];
const staged = [{ name: "S_STAGED", defaultStage: { kind: "all" } }, { name: "P_PCT", defaultStage: { kind: "pct" } }];

t("本当の既定: 名簿が先（all＝on）・env の読みの形・割れる物は入れない", () => {
  const d = codeDefaultsOf(files, staged);
  assert.equal(d.get("S_STAGED")?.d, "on");
  assert.equal(d.get("S_STAGED")?.how, "staged");
  assert.equal(d.get("A_ONE")?.d, "on");
  assert.equal(d.get("A_ONE")?.at, "app/lib/a.ts:3");
  assert.equal(d.get("B_TWO")?.d, "off");
  assert.equal(d.get("C_SPLIT"), undefined, "読みが割れる（on の時だけ と off でなければ）＝比べない");
  assert.equal(d.get("P_PCT")?.d, "pct");
  // 1つの名前だけ引く時も同じ答え（term.ts の1つ引き）
  const one = codeDefaultsOf(files, staged, ["A_ONE"]);
  assert.deepEqual(one.get("A_ONE"), d.get("A_ONE"));
  assert.equal(envDefaultOfName(files, "C_SPLIT"), null);
});

t("同じ行に2つの読み: 後ろの読みを食べない（B_TWO と C_SPLIT の両方を見る）", () => {
  const onlyA = [{ file: "x.ts", text: `const a = env.B_TWO === "on" || env.D_FOUR === "on";` }];
  const d = codeDefaultsOf(onlyA, []);
  assert.equal(d.get("B_TWO")?.d, "off");
  assert.equal(d.get("D_FOUR")?.d, "off");
});

t("注の言い分: 名前の後の幅の内・次の名前の前まで・移り変わりは数えない", () => {
  const known = (x: string) => ["A_ONE", "B_TWO", "S_STAGED"].includes(x);
  assert.deepEqual(noteClaimsOf(`// 切替: A_ONE=on（既定 off＝何も足さない）`, known), [{ name: "A_ONE", said: "off" }]);
  assert.deepEqual(noteClaimsOf(`// A_ONE は 11/18 から既定 on（作った時は既定 off）`, known), [], "移り変わり");
  assert.deepEqual(noteClaimsOf(`// B_TWO（既定 off）・A_ONE（既定 on）`, known), [{ name: "B_TWO", said: "off" }, { name: "A_ONE", said: "on" }], "次の名前の前で切る");
  assert.deepEqual(noteClaimsOf(`// A_ONE の読みの説明はとても長い文のあとで、ここで既定 off と書いた`, known, DRIFT_WIN), [], "幅の外");
  assert.deepEqual(noteClaimsOf(`// NOT_KNOWN（既定 off）`, known), [], "既定の分からない名前は見ない");
});

t("ずれの候補: 注は off・本当は on の A_ONE（a.ts:2）と S_STAGED（b.ts:3）。合っている B_TWO・A_ONE（既定 on）は出さない", () => {
  const c = defaultDriftOf(files, codeDefaultsOf(files, staged));
  assert.deepEqual(c.map((x) => `${x.name}@${x.file}:${x.line}:${x.said}->${x.real}`).sort(), ["A_ONE@app/lib/a.ts:2:off->on", "S_STAGED@app/lib/b.ts:3:off->on"]);
  assert.deepEqual(driftSummaryOf(c), { places: 2, switches: 2, saidOffRealOn: 2, saidOnRealOff: 0 });
  assert.deepEqual(defaultDriftOf(files, new Map()), []);
});

const repo = termCodeFilesOf(ROOT);

t("実物: CONDUCTOR_COMBINE は名簿に無く env の読みで既定 on・直した後の repo では注のずれ 0", () => {
  assert.ok(!STAGED_SWITCHES.some((s) => s.name === "CONDUCTOR_COMBINE"));
  const d = codeDefaultsOf(repo, STAGED_SWITCHES, ["CONDUCTOR_COMBINE"]);
  assert.equal(d.get("CONDUCTOR_COMBINE")?.d, "on");
  assert.ok(d.get("CONDUCTOR_COMBINE")?.at?.startsWith("app/lib/conductor-combine.ts:"), d.get("CONDUCTOR_COMBINE")?.at ?? "");
  assert.deepEqual(defaultDriftOf(repo, d).map((x) => `${x.file}:${x.line}`), []);
  // 直す前の形（01/02 まで conductor-combine.ts の7行目）は候補に出る
  const old = [...repo.filter((f) => f.file === "app/lib/conductor-combine.ts"), { file: "old.ts", text: `// 切替: CONDUCTOR_COMBINE=on（既定 off＝meta に何も足さない＝今と同じ）` }];
  assert.equal(defaultDriftOf(old, d).length, 1);
});

t("term-lookup: env.名前 で読む所をスイッチの読む所に数える（CONDUCTOR_COMBINE が定義なしにならない）", () => {
  const v = termVerdictOf("CONDUCTOR_COMBINE", lookupTermInFiles("CONDUCTOR_COMBINE", repo));
  assert.notEqual(v.state, "none");
  assert.ok(v.hits.some((h) => h.kind === "switch_reader" && h.file === "app/lib/conductor-combine.ts"), JSON.stringify(v.hits.map((h) => `${h.kind}@${h.file}`)));
  assert.ok(v.hits.some((h) => h.kind === "eq_comment" && /既定 on/.test(h.def)), "注の定義も既定 on");
});

console.log(`default-note-drift: ${n} 件 OK`);
