// app/lib/__tests__/quality-daily-scope.test.ts — 2027-01-02 作業員W1（台帳 #2282・#2217 の子）quality_daily の scope の決まりの写しと、書く行の形
//   実行: npx tsx app/lib/__tests__/quality-daily-scope.test.ts
//   値は全部つくり物。見る事: ①コードの決まり（QD_SCOPES）が migrate-schema の CHECK quality_daily_scope_chk と同じ ②外れの層・事実の根・土台の穴の
//   行を作って決まりに当てる（01/01 の晩に断られた形＝試験の組の scope exam が外・本番の組は内）③案イの形（scope を名前に入れる）が決まりの内に収まり、
//   本番の行と鍵がぶつからない ④書く台本が1回の upsert に戻っていない（組ごとに書く所を通る）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QD_SCOPES, QD_SCOPE_CHECK, isQdScope, qdScopeSplit, qdScopeIntoMetric, qdScopesInDdl } from "../quality-daily-scope";
import { missLayerOf, missLayerTally, missLayerQdRows, missLayerOwnedQdRows, type LayerFlag, type MissLayerId } from "../miss-layer";
import { foundationGapQdRow } from "../foundation-gap";
import { factRootQdRows, factRootTally } from "../fact-root";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const root = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(root, p), "utf8");

console.log("■ ① 決まりの写し＝migrate-schema の CHECK");
const ddl = qdScopesInDdl(src("app/api/migrate-schema/route.ts"));
t(`migrate-schema の ${QD_SCOPE_CHECK} を読める`, Array.isArray(ddl) && ddl.length > 0);
t(`QD_SCOPES（${QD_SCOPES.join("・")}）が DDL（${(ddl ?? []).join("・")}）と同じ（決まりを変える時は DDL・migrate-schema・QD_SCOPES を同じ変更で）`, JSON.stringify(ddl) === JSON.stringify([...QD_SCOPES]));
t("後から足した ALTER の決まりがあれば最後の物を読む", JSON.stringify(qdScopesInDdl(`CONSTRAINT ${QD_SCOPE_CHECK} CHECK (scope IN ('takeuchi', 'all'))\nALTER TABLE quality_daily ADD CONSTRAINT ${QD_SCOPE_CHECK} CHECK (scope IN ('takeuchi','all','exam'));`)) === JSON.stringify(["takeuchi", "all", "exam"]));
t("決まりの無い本文は null", qdScopesInDdl("CREATE TABLE x (a int);") === null);
t("isQdScope: 4つは内・exam と all_staff（12/15〜12/28 の実物）は外・空と数は外", QD_SCOPES.every(isQdScope) && !isQdScope("exam") && !isQdScope("all_staff") && !isQdScope("") && !isQdScope(1));

console.log("■ ② 行を作って決まりに当てる（01/01 の晩の形）");
const F = (layer: MissLayerId, sub: string, part: string, stage: LayerFlag["stage"]): LayerFlag => ({ layer, sub, part, stage });
const marks = [
  missLayerOf({ ok: false, flags: [F("tree", "not_delivered", "木", "delivered")], seen: ["no_decision", "station", "tree", "parts", "exit_writer"] }),
  missLayerOf({ ok: false, flags: [], seen: ["no_decision"] }),
  missLayerOf({ ok: true, flags: [F("tree", "not_delivered", "木", "delivered")], seen: ["no_decision", "station", "tree"] }),
];
const tally = missLayerTally(marks);
const day = "2027-01-01", source = "scripts/audit-miss-layer.ts";
const prodRows = [
  ...missLayerQdRows(tally, { day, scope: "takeuchi", source }),
  ...missLayerOwnedQdRows({ day, owned: false, days: 0, source }),
  foundationGapQdRow({ day, source: "miss_layer", types: [], script: source }),
];
const examRows = missLayerQdRows(tally, { day, scope: "exam", source });
const one = qdScopeSplit([...prodRows, ...examRows]);
t(`1回にまとめると試験の行 ${examRows.length} が決まりの外（Postgres は1行でも外なら丸ごと断る＝本番の ${prodRows.length}行も0行になった形）`, one.refused.length === examRows.length && examRows.length > 0 && one.refusedScopes.join() === "exam");
t("本番の組（takeuchi・all）は全部決まりの内", qdScopeSplit(prodRows).refused.length === 0);
const frExam = factRootQdRows(factRootTally([]), { day, scope: "exam", source: "scripts/audit-exam-writer-match.ts" });
t(`事実の根の試験の行（audit-exam-writer-match・scope exam）も ${frExam.length}行とも外＝同じ晩に同じ断り`, frExam.length > 0 && qdScopeSplit(frExam).refused.length === frExam.length);
t("scope の無い行は DDL の既定 all＝内", qdScopeSplit([{ scope: undefined }, { scope: null }]).refused.length === 0);

console.log("■ ③ 案イの形（scope を名前に入れて all で書く・統括役 01/02 の決め）");
const asAll = qdScopeIntoMetric([...prodRows, ...examRows]);
t("案イの後は全部決まりの内", qdScopeSplit(asAll).refused.length === 0);
t("試験の行は miss_layer:exam:<名> に（例 miss_layer:coverage → miss_layer:exam:coverage・detail に元の scope）",
  asAll.some((r) => r.metric === "miss_layer:exam:coverage" && r.scope === "all" && (r.detail as Record<string, unknown>).scope_in_metric === "exam")
  && asAll.some((r) => r.metric === "miss_layer:exam:layer:tree"));
t("本番の行はそのまま（同じ物）", prodRows.every((r) => asAll.includes(r)));
const keys = asAll.map((r) => `${r.day}|${r.metric}|${r.scope}`);
t("鍵（day・metric・scope）がぶつからない＝1回の upsert に同じ鍵が2つにならない", new Set(keys).size === keys.length);
t("「:」の無い名前は後ろに :<scope>", qdScopeIntoMetric([{ metric: "x_rate", scope: "exam" }])[0].metric === "x_rate:exam");

console.log("■ ④ 書く台本が組ごとに書く所を通る（1回の upsert に戻っていない）");
for (const p of ["scripts/audit-miss-layer.ts", "scripts/audit-exam-writer-match.ts"]) {
  const s = src(p);
  t(`${p}: upsertQdGroups を使い、quality_daily へ直の upsert が無い`, s.includes("upsertQdGroups(") && !/from\("quality_daily"\)\s*\.upsert\(/.test(s));
  t(`${p}: 試験の組は案イの形（qdScopeIntoMetric）で書く`, /qdScopeIntoMetric\(/.test(s));
}
const ml = src("scripts/audit-miss-layer.ts");
t("audit-miss-layer: 本番の組と試験の組が別の組", /label: `本番・/.test(ml) && /label: `試験・/.test(ml));

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
