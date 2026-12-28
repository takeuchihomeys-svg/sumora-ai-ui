// npx tsx scripts/lib/__tests__/exam-search-audits.test.ts
// 2026-12-28 作業員W1（#1759 ②）: 試験の横のファイル「問題ごとの前回の検索の写し」の形（値は全部作り物・名前や id は作り物の印だけ）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickSide, sideEntriesOf, sideFileJson, sideFileOf, sideKeysUsed, SIDE_DIR, SIDE_INTENDED_KEYS, SIDE_NAME, SIDE_OVERRIDE_KEYS, SIDE_SNAPSHOT_KEYS } from "../exam-search-audits";
import { conditionCutsOf, examSideAudits } from "../../../app/lib/condition-map-brain";
import type { AuditLike } from "../../../app/lib/condition-map-measure";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; void name; };
const AT = Date.parse("2026-12-20T03:00:00Z");
const A = (o: Partial<AuditLike> & Record<string, unknown>): AuditLike => ({ site: "realpro", area_mode: "ward", created_at: "2026-12-19T03:00:00Z", customer_snapshot: {}, intended: {}, ...o } as AuditLike);
const FORBIDDEN = ["conversation_id", "property_customer_id", "name", "customer_name", "line_name", "phone", "tel", "email", "memo", "notes", "staff_memo", "ai_summary", "preferences", "ng_points", "other_requests", "id", "run_id", "command_id", "page_url"];

t("名簿の欄だけを写す（名前・電話・メモ・id は入らない）", () => {
  const snap = { desired_area: "作り物区", floor_plan: "1LDK", rent_max: 90000, name: "作り物の名前", phone: "000-0000-0000", memo: "作り物のメモ", property_customer_id: "pc-x", conversation_id: "cv-x", ai_summary: "要約", preferences: "こだわり" };
  const got = pickSide(snap, SIDE_SNAPSHOT_KEYS)!;
  assert.deepEqual(Object.keys(got).sort(), ["desired_area", "floor_plan", "rent_max"]);
  assert.equal(pickSide(null, SIDE_SNAPSHOT_KEYS), null);
  assert.equal(pickSide(["x"], SIDE_SNAPSHOT_KEYS), null, "並びは行として読まない");
  assert.deepEqual(pickSide({ station_names: ["駅A", 3, null], rent_max: { x: 1 } }, SIDE_INTENDED_KEYS), { station_names: ["駅A", 3, null] }, "入れ子の物は写さない・文字と数の並びは写す");
  assert.deepEqual(pickSide({ desired_area: "作り物区 000-0000-0000" }, SIDE_SNAPSHOT_KEYS, (s) => s.replace(/\d{3}-\d{4}-\d{4}/, "[電話]")), { desired_area: "作り物区 [電話]" }, "文字は mask を通す");
});

t("1問ぶん: 元の番より前の14日・サイトごとの前回1回・何分前か・上書きは印だけ", () => {
  const rows = [
    A({ created_at: "2026-12-20T03:30:00Z" }), // 元の番より後＝入れない
    A({ created_at: "2026-12-19T23:00:00Z", intended: null }), // 入れようとした値が無い回は飛ばす（本番と同じ）
    A({ created_at: "2026-12-19T21:00:00Z", customer_snapshot: { rent_max: 90000, name: "作り物の名前", _search_override: { rent_max: 88000, walk_minutes: null, secret: "x" } }, intended: { rent_max: 80000, is_wide: false, notes: "x" } }),
    A({ created_at: "2026-12-19T20:00:00Z", customer_snapshot: { rent_max: 1 } }), // 同じサイトの古い回＝入れない
    A({ site: "itandi", area_mode: "station", created_at: "2026-12-10T03:00:00Z", customer_snapshot: { desired_area: "作り物駅" }, intended: { station_names: ["作り物駅"] } }),
    A({ site: "reins", created_at: "2026-12-05T02:59:00Z" }), // 14日と1分前＝窓の外
  ];
  const got = sideEntriesOf(rows, AT);
  assert.deepEqual(got.map((r) => [r.site, r.agoMin]), [["realpro", 360], ["itandi", 14400]]);
  assert.deepEqual(got[0].customer_snapshot, { rent_max: 90000, _search_override: { rent_max: true } }, "上書きは値を写さず true だけ・名簿の外の欄は入れない");
  assert.deepEqual(got[0].intended, { rent_max: 80000, is_wide: false });
  assert.deepEqual(got[1].area_mode, "station");
  const s = JSON.stringify(got);
  for (const k of FORBIDDEN) assert.ok(!s.includes(`"${k}"`), `欄 ${k} は入らない`);
  assert.ok(!s.includes("作り物の名前") && !s.includes("88000") && !s.includes("secret"), "名前・上書きの値・名簿の外は入らない");
  assert.deepEqual(sideEntriesOf([], AT), []);
});

t("写しを試験の読みに戻すと本番と同じ切れ目（場面の今から何分前）", () => {
  const rows = [A({ created_at: "2026-12-19T21:00:00Z", customer_snapshot: { rent_max: 90000, floor_plan: "1LDK" }, intended: { rent_max: 80000, floor_plan: "1K", is_wide: false } })];
  const prod = conditionCutsOf(rows, null, null);
  const side = sideEntriesOf(rows, AT);
  const sceneNow = Date.parse("2027-01-03T03:00:00Z"); // 場面の今（試験の時計で2週間ずらした）
  const back = examSideAudits({ problems: { q1: side } }, "q1", sceneNow);
  assert.equal(back[0].created_at, new Date(sceneNow - 360 * 60_000).toISOString(), "時刻は場面の今の360分前");
  assert.deepEqual(conditionCutsOf(back, null, null), prod, "切れ目は本番の読みと同じ");
  assert.ok(prod.length >= 2);
});

t("ファイルの形: 写しの無い問題は入れない・欄の名簿・場所", () => {
  const f = sideFileJson({ q1: sideEntriesOf([A({ customer_snapshot: { rent_max: 1 } })], AT), q2: [] }, { builtAt: "2026-12-28T00:00:00Z", problemsSha8: "abcd1234" });
  assert.deepEqual(Object.keys(f.problems), ["q1"]);
  assert.deepEqual([f.v, f.lookbackDays, f.problemsSha8], [1, 14, "abcd1234"]);
  assert.deepEqual(f.keys.customer_snapshot, [...SIDE_SNAPSHOT_KEYS, "_search_override"]);
  assert.deepEqual(f.keys.override, [...SIDE_OVERRIDE_KEYS]);
  assert.deepEqual(sideKeysUsed(f), { row: ["agoMin", "area_mode", "customer_snapshot", "intended", "site"], customer_snapshot: ["rent_max"], override: [], intended: [] });
  assert.equal(sideFileOf("/root/x"), join("/root/x", SIDE_DIR, SIDE_NAME));
});

t("scripts/brain-exam.ts の2行: 場所はこのファイルと同じ所・問題の id は元の会話の行の隣（変えたのはこの2行だけの印）", () => {
  const src = readFileSync("scripts/brain-exam.ts", "utf8").split(/\r?\n/);
  const loc = src.filter((l) => l.includes("process.env.EXAM_SEARCH_AUDITS_FILE ="));
  assert.equal(loc.length, 1);
  assert.ok(loc[0].includes(`join(examCacheRoot(), "${SIDE_DIR}", "${SIDE_NAME}")`) && loc[0].includes("existsSync("), "ファイルがある時だけ同じ場所を置く");
  const i = src.findIndex((l) => l.includes("process.env.EXAM_PROBLEM_ID = p.id;"));
  assert.ok(i > 0 && src[i - 1].includes("process.env.BRAIN_JUDGE_EXAMPLES_EXCLUDE_CONV = p.conv;"), "問題の id は元の会話の行の隣");
  assert.equal(src.filter((l) => l.includes("EXAM_PROBLEM_ID")).length, 1);
});

console.log(`exam-search-audits: ${pass} pass / 0 fail`);
