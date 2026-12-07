// 統括の受け持ち表（scripts/lib/conductor-duty.ts）
// 実行: npx tsx scripts/lib/__tests__/conductor-duty.test.ts（全 PASS で exit 0）
import { DUTY_PENDING_ROWS, CONDUCTOR_DUTY, conductorDutyOf, conductorDutySummary, conductorDutyGapsToAdd, dutyGapPrefix, dutyGapLinks, dutyDoneCount, dutyChanges, dutyCoverageGaps, materialMarkKeysOf, dutyCoverageLine, PART_KEYS_1130, type DutyRow } from "../conductor-duty";
import { LINKAGE_MAP } from "../../../app/lib/linkage-map";
import { OWN_ROWS as OWN_ROWS_REAL } from "../../../app/lib/conductor-ownership";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };

const known = new Set(LINKAGE_MAP.map((r) => r.id));
ok("表の行はどれも連携の地図にある（足してもらう予定の行を除く）", CONDUCTOR_DUTY.every((r) => [...r.have, ...r.use, ...r.reflect].every((x) => known.has(x) || DUTY_PENDING_ROWS.has(x))), CONDUCTOR_DUTY.flatMap((r) => [...r.have, ...r.use, ...r.reflect]).filter((x) => !known.has(x)));
ok("決めに行くの申込予測の行は地図に入った（11/24 作業員L）＝持つは未確認でない", known.has("read.apply_readiness") && conductorDutyOf(CONDUCTOR_DUTY.filter((r) => r.id === "n.closing"), known, { cut: new Set(), off: new Set(), unmeasured: new Set() })[0].stages.have.state !== "未確認");
const T: DutyRow[] = [
  { id: "a", name: "A", owner: "作業員A", have: ["r1"], use: ["c1"], reflect: ["w1"] },
  { id: "b", name: "B", owner: "作業員L", have: ["r1"], use: ["c2"], reflect: ["w1"], parts: ["X_ON"] },
  { id: "c", name: "C", owner: "作業員N", have: ["r9"], use: ["c1"], reflect: ["w1"] },
];
const k = new Set(["r1", "c1", "c2", "w1"]);
const res = conductorDutyOf(T, k, { cut: new Set(), off: new Set(["c2"]), unmeasured: new Set() });
ok("全部つながっていれば反映まで", res[0].reach === "reflect" && res[0].stages.reflect.state === "済");
ok("使うの行が親 off なら 持つまで・使うが欠け", res[1].reach === "have" && res[1].stages.use.state === "欠け" && res[1].stages.use.bad[0] === "c2");
ok("地図に無い行は未確認（持つが未）", res[2].reach === null && res[2].stages.have.state === "未確認");
ok("見張りの結果が無ければ全部未確認", conductorDutyOf(T, k, null).every((r) => r.reach === null));
ok("測れない行は未確認", conductorDutyOf(T, k, { cut: new Set(), off: new Set(), unmeasured: new Set(["w1"]) })[0].stages.reflect.state === "未確認");
const sm = conductorDutySummary(res);
ok("毎朝の1行", sm.line.startsWith("統括の受け持ち: 持つ 2/3・使う 1/3・反映 1/3") && sm.notReflected.length === 2 && sm.line.includes("使うが欠け c2"), sm.line);
const g = conductorDutyGapsToAdd(res, [`${dutyGapPrefix("C")} 前の行`]);
ok("欠けのある土台だけ台帳へ・部品を先につなぐ案", g.length === 1 && g[0].title.startsWith(dutyGapPrefix("B")) && g[0].next.includes("X_ON") && g[0].owner === "作業員L");
ok("同じ土台の行が開いていれば足さない", conductorDutyGapsToAdd(res, [`${dutyGapPrefix("B")} 前の行`]).length === 0);

{
  // 2026-11-24 作業員A（#662）: 欠けた段を台帳に結ぶ・昨日からの変わり
  const res = conductorDutyOf([{ id: "x", name: "X", owner: "作業員A", have: ["r1"], use: ["conductor.compose_plan"], reflect: ["w1"] }], new Set(["r1", "conductor.compose_plan", "w1"]), { cut: new Set(["r1", "conductor.compose_plan"]), off: new Set(), unmeasured: new Set() });
  const links = dutyGapLinks(res, [{ id: "r1", switches: ["R1_ON"], readerSwitches: [] }, { id: "conductor.compose_plan", switches: [], readerSwitches: [] }], [{ id: 5, switch_name: "R1_ON", stage: "built_off", title: "r1" }, { id: 673, switch_name: "COMPOSE_PLAN_REUSE", stage: "built_off", title: "設計図" }, { id: 9, switch_name: "R1_ON", stage: "done", title: "済" }]);
  ok("欠けた段を台帳の開いている行に結ぶ（設計図は #673）", links.find((l) => l.row === "r1")?.items.join(",") === "5" && links.find((l) => l.row === "conductor.compose_plan")?.items.join(",") === "673", links);
  ok("済んだ段の数と昨日からの変わり", dutyDoneCount(res[0]) === 1 && dutyChanges(res, { x: 0 }).up[0] === "X（0→1）" && dutyChanges(res, { x: 2 }).down[0] === "X（2→1）" && dutyChanges(res, {}).up.length === 0);
}
// 2026-11-30 #662 の続き: 受け持ち表そのものの抜け
{
  const cov = dutyCoverageGaps({ foundations: ["f.a", "f.b", "f.a"], duty: [{ id: "f.a", partKeys: ["p1", "p9"] }], ownRows: [{ key: "p1", mark: "m1" }, { key: "p2", mark: null }], marks: ["m1", "m2", "m2_skew", "m3_mismatch"] });
  ok("土台の表にあって受け持ち表に無い土台", cov.noDuty.join() === "f.b", cov);
  ok("土台の下に無い部品", cov.orphanParts.join() === "p2", cov);
  ok("部品の表に無い材料の印（脇の印は数えない）", cov.unlistedMarks.join() === "m2", cov);
  ok("名前の無い部品", cov.undefinedParts.join() === "p9", cov);
  ok("印の名前の読み", materialMarkKeysOf("if (x) materialMarks.a_b = 1;\n materialMarks.c2 = n; materialMarks[k] = 1; materialMarks.a_b = 2").join() === "a_b,c2");
  ok("1行", dutyCoverageLine(cov).startsWith("受け持ち表の抜け: 表に行の無い土台 1（f.b）"), dutyCoverageLine(cov));
}
// 2026-11-30: 本物の表で、土台の下の部品はどれも部品の表にあり、部品の表の部品はどれかの土台の下にある（A の分を振り分けた後）
{
  const OWN_ROWS = OWN_ROWS_REAL;
  const real = dutyCoverageGaps({ foundations: CONDUCTOR_DUTY.map((d) => d.id), duty: CONDUCTOR_DUTY, ownRows: OWN_ROWS, marks: [] });
  // 土台の行がまだこの作業ツリーに無い（L の土台 l.* は今夜の合わせで入る）PART_KEYS_1130 の部品は、行が入るまで「土台の下に無い」に出てよい
  const ids = new Set(CONDUCTOR_DUTY.map((d) => d.id));
  const pending = new Set(Object.entries(PART_KEYS_1130).filter(([d]) => !ids.has(d)).flatMap(([, ks]) => ks));
  ok("本物の表: 名前の無い部品 0・土台の下に無い部品 0（土台の行が入る前の分を除く）", real.undefinedParts.length === 0 && real.orphanParts.every((k) => pending.has(k)), real);
  ok("L の直しの案3つ: ack_confirm→約束・pickup_fit_now→要件・our_parts_wide→信頼", PART_KEYS_1130["n.promise"].includes("ack_confirm") && PART_KEYS_1130["n.asks"].includes("pickup_fit_now") && PART_KEYS_1130["n.trust"].includes("our_parts_wide") && !PART_KEYS_1130["n.flex"].includes("ack_confirm") && !PART_KEYS_1130["n.promise"].includes("pickup_fit_now") && !PART_KEYS_1130["n.promise"].includes("our_parts_wide"));
  ok("土台の行の partKeys と PART_KEYS_1130 が重なっても1回だけ数える", CONDUCTOR_DUTY.every((d) => new Set(d.partKeys ?? []).size === (d.partKeys ?? []).length));
}
console.log(`conductor-duty: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
