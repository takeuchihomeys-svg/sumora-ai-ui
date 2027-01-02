// 2026-09-13: 会話のセーブデータ（checkpoint）の出力の読み取り — 途中で切れた出力は保存しない・軽い崩れは直して読む
// 実行: npx tsx app/lib/__tests__/checkpoint-format.test.ts（自己完結ハーネス。全 PASS で exit 0）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCheckpointOutput, escapeControlCharsInStrings, repairJsonLoose, clipSummary, CHECKPOINT_FACTS_MAX, parseBrainJsonText } from "../checkpoint-format";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function expect<T>(actual: T) {
  return { toBe(exp: T) { if (actual !== exp) throw new Error(`expected ${JSON.stringify(exp)} but got ${JSON.stringify(actual)}`); } };
}

const GOOD = `{"summary":"【確認済み事実】家賃: 6〜7万（9/6顧客）\\n【物件】LIVIAZ NAMBA KRASS 1201号室: 初期費用199,500円（24,000円割引・9/12 AIX見積）・ペット敷金1ヶ月","key_facts":[{"type":"confirmed_fact","value":"LIVIAZ NAMBA KRASS 1201号室 初期費用199,500円（9/12見積）"}],"stage":"proposing"}`;

it("正しい出力はそのまま読む", () => {
  const r = parseCheckpointOutput(GOOD, "end_turn");
  expect(r.ok).toBe(true);
  if (r.ok) { expect(r.value.stage).toBe("proposing"); expect(r.value.key_facts.length).toBe(1); expect(r.repaired).toBe(false); }
});
it("本番の失敗: 出力が途中で切れた（stop_reason=max_tokens）→ 保存しない", () => {
  const cut = GOOD.slice(0, 180) + '"},{"type":"confirmed_fact","value":"途中';
  const r = parseCheckpointOutput(cut, "max_tokens");
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.reason).toBe("truncated");
});
it("途中で切れて最後の } が key_facts の中にある形（旧コードで Expected ',' or ']' になった形）→ 読めないので保存しない", () => {
  const cut = `{"summary":"【確認済み事実】家賃6万","key_facts":[{"type":"confirmed_fact","value":"a"},{"type":"confirmed_fact","value":"b"}`;
  const r = parseCheckpointOutput(cut, "end_turn");
  expect(r.ok).toBe(false);
});
it("文字列の中の生の改行（Bad control character）→ 直して読む", () => {
  const raw = `{"summary":"【確認済み事実】家賃6万\n【未解決事項】なし","key_facts":[],"stage":"hearing"}`;
  const r = parseCheckpointOutput(raw, "end_turn");
  expect(r.ok).toBe(true);
  if (r.ok) { expect(r.repaired).toBe(true); expect(r.value.summary).toBe("【確認済み事実】家賃6万\n【未解決事項】なし"); }
});
it("コードブロックで囲まれていても読む", () => {
  expect(parseCheckpointOutput("```json\n" + GOOD + "\n```", "end_turn").ok).toBe(true);
});
it("summary が空 → 保存しない", () => {
  const r = parseCheckpointOutput(`{"summary":"  ","key_facts":[]}`, "end_turn");
  expect(r.ok).toBe(false);
});
it("key_facts は種類の決まった物だけ・最大10件・各80字まで", () => {
  const facts = Array.from({ length: 15 }, (_, i) => ({ type: i === 0 ? "bogus" : "confirmed_fact", value: "あ".repeat(100) }));
  const r = parseCheckpointOutput(JSON.stringify({ summary: "x", key_facts: facts, stage: "viewing" }), "end_turn");
  expect(r.ok).toBe(true);
  if (r.ok) { expect(r.value.key_facts.length).toBe(CHECKPOINT_FACTS_MAX); expect(r.value.key_facts[0].value.length).toBe(80); expect(r.value.stage).toBe(null); }
});
it("エスケープ済みの \\\" や \\n は壊さない", () => {
  const s = `{"summary":"a\\"b\\nc"}`;
  expect(escapeControlCharsInStrings(s)).toBe(s);
});
// 2027-01-01 作業員W1（#2193 案1）: ブレインの答えの読みの正本（brain-core の tryParseBrainJson・試験の録音の「1番目に固定」の読めるか・brain-read-first が同じ物を使う）
it("ブレインの答えの読み（parseBrainJsonText）: 前後の文は外して最初の { 〜 最後の } を読む・文字列の中の生の改行は直して読む", () => {
  expect(JSON.stringify(parseBrainJsonText('前置き {"a": 1, "b": "x"} 後ろ'))).toBe('{"a":1,"b":"x"}');
  expect(JSON.stringify(parseBrainJsonText('{"a": "改\n行"}'))).toBe('{"a":"改\\n行"}');
});
it("ブレインの答えの読み: 読めない形は null（波かっこ無し・閉じていない・JSON が2つ・空）", () => {
  expect(parseBrainJsonText("波かっこ無し")).toBe(null);
  expect(parseBrainJsonText('{"a": {"b": 1}')).toBe(null);
  expect(parseBrainJsonText('{"a":1}{"b":2}')).toBe(null);
  expect(parseBrainJsonText("")).toBe(null);
});
it("長すぎる summary は行の途中で切らない", () => {
  const long = Array.from({ length: 40 }, (_, i) => `行${i}: ${"事実".repeat(30)}`).join("\n");
  const c = clipSummary(long, 500);
  expect(c.length <= 500).toBe(true);
  expect(c.split("\n").every((l) => /^行\d+: (事実)+$/.test(l))).toBe(true);
});

// ─── 2027-01-01 作業員W1（台帳 #2191）: repairJsonLoose＝brain-core の tryParseBrainJson の2回目の読み ───
//   統括役 01/01 の守り「文字列の中のカンマは消さない・} と ] の直前のカンマだけ外す」を、試験と壊す試しで止める。
//   文は作り文（お客様の文・録音の本文は入れない）。形は se1964 の q353（ai_summary_json の末尾のカンマ1つ）に合わせた。
/** brain-core の tryParseBrainJson そのもの（#2193 で読みの正本 parseBrainJsonText に1つ・写しを作らない）＝最初の { 〜 最後の } → そのまま → repairJsonLoose */
const tryParseLikeBrain = parseBrainJsonText;
const parses = (s: string) => { try { JSON.parse(s); return true; } catch { return false; } };
const Q353_LIKE = [
  "以下が判断です。",
  "```json",
  `{"situation":"条件を伺っている途中","ai_summary_json":{"stage":"hearing","next":"希望の駅を聞く","facts":["家賃は7万まで","2月中に入居"],},"recommendation":"reply","reasoning":"駅が決まっていない"}`,
  "```",
].join("\n");

it("#2191 q353 の形（ai_summary_json の末尾のカンマ1つ）→ 読める・中身はカンマが無い時と同じ", () => {
  const r = tryParseLikeBrain(Q353_LIKE);
  expect(r !== null).toBe(true);
  const want = { situation: "条件を伺っている途中", ai_summary_json: { stage: "hearing", next: "希望の駅を聞く", facts: ["家賃は7万まで", "2月中に入居"] }, recommendation: "reply", reasoning: "駅が決まっていない" };
  expect(JSON.stringify(r)).toBe(JSON.stringify(want));
});
it("#2191 } の直前のカンマ・] の直前のカンマを外す（間の空白・改行は残す）", () => {
  expect(repairJsonLoose(`{"a":1,}`)).toBe(`{"a":1}`);
  expect(repairJsonLoose(`[1,2,]`)).toBe(`[1,2]`);
  expect(repairJsonLoose(`{"a":[1,2,],"b":{"c":3,},}`)).toBe(`{"a":[1,2],"b":{"c":3}}`);
  expect(repairJsonLoose(`{"a":1 ,\n  }`)).toBe(`{"a":1 \n  }`);
  expect(repairJsonLoose(`{"a":[1,\r\n\t]}`)).toBe(`{"a":[1\r\n\t]}`);
});
it("#2191 文字列の中のカンマは消さない（\", }\" も \", ]\" も・\\\" の後も・\\\\ の後で文字列が閉じる時も）", () => {
  expect(repairJsonLoose(`{"a":"x, }","b":"y, ]"}`)).toBe(`{"a":"x, }","b":"y, ]"}`);
  expect(repairJsonLoose(`{"a":"x, }","b":"y, ]",}`)).toBe(`{"a":"x, }","b":"y, ]"}`);
  expect(repairJsonLoose(`{"a":"彼は\\"いいえ, }\\"と言った",}`)).toBe(`{"a":"彼は\\"いいえ, }\\"と言った"}`);
  expect(repairJsonLoose(`{"a":"末尾は\\\\","b":[1,]}`)).toBe(`{"a":"末尾は\\\\","b":[1]}`);
  const r = tryParseLikeBrain(`{"note":"候補は A, B, ]と C, }","list":["x, ]",],}`);
  expect(JSON.stringify(r)).toBe(JSON.stringify({ note: "候補は A, B, ]と C, }", list: ["x, ]"] }));
});
it("#2191 要素の間のカンマは消さない（} と ] の直前でないカンマ）", () => {
  const s = `{"a":[1, 2 ,3],"b":{"c":"d", "e":[{"f":1},{"g":2}]}, "h":null}`;
  expect(repairJsonLoose(s)).toBe(s);
  expect(repairJsonLoose(`{"a":[1,2,],"b":3}`)).toBe(`{"a":[1,2],"b":3}`);
});
it("#2191 正しい JSON・制御字の直しで読める答えは1字も変わらない（escapeControlCharsInStrings と同じ字）", () => {
  const samples = [
    GOOD,
    `{"a":"x\ny","b":[1,2],"c":{"d":"e\tf"}}`,
    `{"a":"絵文字😀, ]","b":"改行\r\nあり","c":[{"d":[]},{}]}`,
    `{"a":"\\\\","b":"\\"","c":", }"}`,
    JSON.stringify({ summary: "【確認済み事実】家賃6万, 駅近]", key_facts: [{ type: "confirmed_fact", value: "a, }" }], stage: "hearing" }),
  ];
  for (const s of samples) {
    const ctrl = escapeControlCharsInStrings(s);
    expect(parses(ctrl)).toBe(true);
    expect(repairJsonLoose(s)).toBe(ctrl);
  }
});
it("#2191 直さない形は読めないまま（カンマが2つ・カンマが抜けた・途中で切れた・最後にカンマだけ）", () => {
  expect(parses(repairJsonLoose(`[1,,]`))).toBe(false);
  expect(parses(repairJsonLoose(`{"a":1 "b":2}`))).toBe(false);
  expect(tryParseLikeBrain(`{"a":{"b":1,"c":[1,2`)).toBe(null);
  expect(repairJsonLoose(`{"a":1},`)).toBe(`{"a":1},`);
  expect(repairJsonLoose(`[1,2`)).toBe(`[1,2`);
});
it("#2191 文字列の中の生の改行と末尾のカンマが両方ある → 両方直して読む", () => {
  const r = tryParseLikeBrain(`{"a":"一行目\n二行目","b":[1,],}`);
  expect(JSON.stringify(r)).toBe(JSON.stringify({ a: "一行目\n二行目", b: [1] }));
});
it("#2191 配線: 読みの正本（parseBrainJsonText）の2回目だけ repairJsonLoose・brain-core と brain-read-first はその名前だけ・セーブデータの読みと brain-core のほかの使い手は escapeControlCharsInStrings のまま", () => {
  const cf = readFileSync(join(__dirname, "..", "checkpoint-format.ts"), "utf8").replace(/\r\n/g, "\n");
  const fn = cf.slice(cf.indexOf("export function parseBrainJsonText("), cf.indexOf("\n}\n", cf.indexOf("export function parseBrainJsonText(")));
  expect(fn.includes("try { return JSON.parse(repairJsonLoose(body)) as Record<string, unknown>; } catch { return null; }")).toBe(true);
  expect(fn.includes("escapeControlCharsInStrings(")).toBe(false);
  expect(cf.includes("parsed = JSON.parse(escapeControlCharsInStrings(body));")).toBe(true);
  const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
  expect(bc.includes("repairJsonLoose")).toBe(false);
  expect(bc.includes("const tryParseBrainJson = parseBrainJsonText;")).toBe(true);
  expect(bc.includes("try { p = JSON.parse(escapeControlCharsInStrings(raw.slice(fb, lb + 1))); } catch { p = null; }")).toBe(true);
  const rf = readFileSync(join(__dirname, "..", "brain-read-first.ts"), "utf8");
  expect(rf.includes("return parseBrainJsonText(text);")).toBe(true);
  expect(rf.includes("repairJsonLoose")).toBe(false);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }
