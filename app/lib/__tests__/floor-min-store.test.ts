// 2026-12-09 作業員D: 「〇階以上」の下限を列 floor_min に（floor-min-store.ts）と、点数の読み（listing-equipment・CONDITION_FLOOR_MIN_READ）
// 実行: npx tsx app/lib/__tests__/floor-min-store.test.ts（自己完結ハーネス。全 PASS で exit 0）
import { floorMinFromConditions, planFloorMin, floorMinStoreOn, floorMinReadOn } from "../floor-min-store";
import { parseEquipmentWants } from "../listing-equipment";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function expect<T>(actual: T) {
  return { toBe(exp: T) { if (JSON.stringify(actual) !== JSON.stringify(exp)) throw new Error(`expected ${JSON.stringify(exp)} but got ${JSON.stringify(actual)}`); } };
}

it("2階以上 → 2", () => expect(floorMinFromConditions({ preferences: "バストイレ別・2階以上・独立洗面台" })).toBe(2));
it("1階以外 → 2", () => expect(floorMinFromConditions({ preferences: "1階以外" })).toBe(2));
it("NG 欄の「1階」だけ → 2", () => expect(floorMinFromConditions({ ng_points: "和室・1階" })).toBe(2));
it("NG 欄の「1階NG」→ 2", () => expect(floorMinFromConditions({ ng_points: "1階NG" })).toBe(2));
it("二階以上（漢数字）→ 2", () => expect(floorMinFromConditions({ other_requests: "二階以上" })).toBe(2));
it("3階以上[必須] → 3", () => expect(floorMinFromConditions({ preferences: "3階以上[必須]" })).toBe(3));
it("2階以上と11階以上 → 大きい方 11", () => expect(floorMinFromConditions({ preferences: "2階以上・11階以上[必須]" })).toBe(11));
it("高層階・最上階（数なし）→ 書かない", () => expect(floorMinFromConditions({ preferences: "高層階希望・最上階" })).toBe(null));
it("「2階以上はエレベーター必須」（条件の節）→ 書かない", () => expect(floorMinFromConditions({ preferences: "2階以上はエレベーター必須" })).toBe(null));
it("「できれば2階以上」→ 書かない（検索の下限で1階を落とさない）", () => expect(floorMinFromConditions({ preferences: "できれば2階以上" })).toBe(null));
it("「なるべく2階以上」→ 書かない", () => expect(floorMinFromConditions({ preferences: "なるべく2階以上" })).toBe(null));
it("「4階以下NG」は下限にしない（上限の読み）", () => expect(floorMinFromConditions({ preferences: "4階以下NG" })).toBe(null));
// 2026-12-09 作業員D（backfill の目読みの誤り4行・見逃し2行の実物）
it("05c314a6 こだわり「ペット可（7階以下のみ）」NG「8階以上」→ 上限なので書かない", () => expect(floorMinFromConditions({ preferences: "ペット可（7階以下のみ）", ng_points: "8階以上" })).toBe(null));
it("4fe31f84 NG「4階以上NG」→ 上限なので書かない", () => expect(floorMinFromConditions({ ng_points: "4階以上NG" })).toBe(null));
it("28ddb74e こだわり「1階以上」NG「1階未満(2階以上を希望ではなく1階以上)」→ 書かない", () => expect(floorMinFromConditions({ preferences: "1階以上", ng_points: "1階未満(2階以上を希望ではなく1階以上)" })).toBe(null));
it("2bdae2b2 こだわり「1階またはエレベーター付き」NG「エレベーターなしの2階以上(階段での上り下りが難しい)」→ 書かない", () => expect(floorMinFromConditions({ preferences: "1階またはエレベーター付き", ng_points: "エレベーターなしの2階以上(階段での上り下りが難しい)" })).toBe(null));
it("8ab67bba NG「3階未満NG」→ 3", () => expect(floorMinFromConditions({ ng_points: "3階未満NG" })).toBe(3));
it("382d4296 NG「1階・2階NG[必須]」→ 3", () => expect(floorMinFromConditions({ ng_points: "1階・2階NG[必須]・環状線沿線[必須]" })).toBe(3));
it("守り: NG「1階NG(2階以上希望)」は 2 のまま", () => expect(floorMinFromConditions({ ng_points: "1階NG(2階以上希望)" })).toBe(2));
it("守り: こだわり「5階以上」NG「5階未満[必須]」「4階以下NG[必須]」は 5 のまま", () => expect(floorMinFromConditions({ preferences: "5階以上", ng_points: "5階未満[必須]・4階以下NG[必須]" })).toBe(5));
it("守り: 「13階以上」は 13 のまま（1階以上と取り違えない）", () => expect(floorMinFromConditions({ preferences: "猫OKな13階以上の部屋希望" })).toBe(13));
it("守り: NG「2階NG」だけ（1階が無い）は下限にしない", () => expect(floorMinFromConditions({ ng_points: "2階NG" })).toBe(null));
it("階の言葉が無い → null", () => expect(floorMinFromConditions({ preferences: "バストイレ別", ng_points: "和室" })).toBe(null));

it("今の列と同じ → 書かない", () => expect(planFloorMin({ preferences: "2階以上", floor_min: 2 })).toBe({ write: null, stale: false, computed: 2, current: 2 }));
it("今の列が空 → 書く", () => expect(planFloorMin({ preferences: "2階以上", floor_min: null }).write).toBe(2));
it("文から階が消えた → 列は消さず stale", () => expect(planFloorMin({ preferences: "バストイレ別", floor_min: 2 })).toBe({ write: null, stale: true, computed: null, current: 2 }));

it("スイッチは既定 off", () => { expect(floorMinStoreOn({})).toBe(false); expect(floorMinReadOn({})).toBe(false); });

const ENV_KEY = "CONDITION_FLOOR_MIN_READ";
function withEnv<T>(v: string | undefined, fn: () => T): T {
  const prev = process.env[ENV_KEY];
  if (v == null) delete process.env[ENV_KEY]; else process.env[ENV_KEY] = v;
  try { return fn(); } finally { if (prev == null) delete process.env[ENV_KEY]; else process.env[ENV_KEY] = prev; }
}
const floorWants = (c: Parameters<typeof parseEquipmentWants>[0]) => parseEquipmentWants(c).wants.filter((w) => w.key === "floor2" || w.key === "floor").map((w) => [w.key, w.minFloor, w.text]);
it("読む off: 列だけでは階の希望を足さない", () => withEnv(undefined, () => expect(floorWants({ preferences: "バストイレ別", floor_min: 2 })).toBe([])));
it("読む on: 文に階が無い時だけ列から足す（2 → floor2）", () => withEnv("on", () => expect(floorWants({ preferences: "バストイレ別", floor_min: 2 })).toBe([["floor2", 2, "2階以上（条件の列）"]])));
it("読む on: 3 → floor（3階以上）", () => withEnv("on", () => expect(floorWants({ preferences: "", floor_min: 3 })).toBe([["floor", 3, "3階以上（条件の列）"]])));
it("読む on: 文に階の希望があれば文の読みのまま（列は足さない）", () => withEnv("on", () => expect(floorWants({ preferences: "5階以上", floor_min: 2 })).toBe([["floor", 5, "5階以上"]])));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.join("\n")); process.exit(1); }
