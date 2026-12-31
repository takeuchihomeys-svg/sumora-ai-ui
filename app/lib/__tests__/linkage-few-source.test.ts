// app/lib/__tests__/linkage-few-source.test.ts — 連携の地図の見張りの読む元（last_brain_meta）・数が少ない（few）・台帳の入口（台帳 #992・LLM 0・DB 0）
// 2026-12-25 作業員W2（統括役の決め 12/25「(d) 連携の見張りは last_brain_meta を読む＋線未満は数が少ない＋topic_state_checked の印＋台帳の入口（1つの題に1行）」）
// 実行: npx tsx app/lib/__tests__/linkage-few-source.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LINKAGE_MAP, LINKAGE_MIN_DENOM, SPARSE_BELOW, STATUS_LABEL, metaFills, rowStatus, summaryLine, type LinkageRow, type SwitchState } from "../linkage-map";
import { compactResult, linkageMetaSource } from "../linkage-watch-server";
import { weakLinksOf, linkWeakLedgerItems } from "../../../scripts/check-linkage";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}${info !== undefined ? `  ${JSON.stringify(info).slice(0, 300)}` : ""}`); } };

console.log("■ 読む元（linkageMetaSource）");
t("既定は last_brain_meta（brain_full_analyzed_at）", JSON.stringify(linkageMetaSource({})) === JSON.stringify({ metaCol: "last_brain_meta", timeCol: "brain_full_analyzed_at" }));
t("LINKAGE_META_FROM_LAST=off で旧の suggested_aix_meta（brain_analyzed_at）", JSON.stringify(linkageMetaSource({ LINKAGE_META_FROM_LAST: " OFF " })) === JSON.stringify({ metaCol: "suggested_aix_meta", timeCol: "brain_analyzed_at" }));
t("on・空・ほかの値は既定のまま", linkageMetaSource({ LINKAGE_META_FROM_LAST: "on" }).metaCol === "last_brain_meta" && linkageMetaSource({ LINKAGE_META_FROM_LAST: "" }).metaCol === "last_brain_meta");

console.log("■ 数が少ない（few）");
const ON: (n: string) => SwitchState = (name) => ({ name, value: "on", from: "prod", on: true });
const byId = (id: string) => LINKAGE_MAP.find((r) => r.id === id)!;
const withDenom: LinkageRow = byId("read.ack_confirm");
const noDenom: LinkageRow = { ...byId("read.ack_confirm"), id: "x.no_denom", denomWhere: undefined };
const st = (row: LinkageRow, rate: number, n: number) => rowStatus(row, ON, { [row.id]: { rate, n } }).status;
t(`線は ${LINKAGE_MIN_DENOM} 番・空が多いの線は ${SPARSE_BELOW}`, LINKAGE_MIN_DENOM === 6 && SPARSE_BELOW === 0.3);
t("場面で絞った行で、その場面の番が 0 → 数が少ない（前は 切れている）", st(withDenom, 0, 0) === "few");
t("分母 3 番で全部空 → 数が少ない", st(withDenom, 0, 3) === "few" && st(noDenom, 0, 3) === "few");
t("分母 5 番で空でない 20% → 数が少ない（空が多いと言わない）", st(withDenom, 0.2, 5) === "few");
t("分母 3 番でも空でない 67% → つながっている（届いた番があれば道はある）", st(withDenom, 2 / 3, 3) === "connected");
t("分母 6 番以上で全部空 → 今まで通り 切れている", st(withDenom, 0, 6) === "broken" && st(noDenom, 0, 24) === "broken");
t("分母 10 番で 20% → 今まで通り 空が多い", st(withDenom, 0.2, 10) === "sparse");
t("絞りの無い行で記録が 0 番 → 今まで通り 切れている（記録そのものが無い）", st(noDenom, 0, 0) === "broken");
const tableRow = LINKAGE_MAP.find((r) => r.fill.src === "table")!;
t("表の行（src table）は数が少ないにしない", rowStatus(tableRow, ON, { [tableRow.id]: { rate: 0, n: 3 } }).status !== "few");
t("名札は「数が少ない」", STATUS_LABEL.few === "数が少ない");
{
  const res = [rowStatus(withDenom, ON, { [withDenom.id]: { rate: 0, n: 2 } }), rowStatus(noDenom, ON, { [noDenom.id]: { rate: 1, n: 24 } })];
  const line = summaryLine({ results: res, prevBroken: null });
  t("毎朝の1行に「数が少ない N行」", /数が少ない 1行/.test(line) && /つながっている 1行/.test(line), line);
  const cr = compactResult({ at: "x", results: res, prevBroken: null, switches: {}, summary: line, notes: [], metaSource: { col: "last_brain_meta", timeCol: "brain_full_analyzed_at", n: 24 } });
  t("cron の記録に few の数と読む元・件数", cr.few === 1 && cr.meta_src === "last_brain_meta" && cr.meta_n === 24, cr);
  t("数が少ない行は測れない行（unmeasured）に s=few で入る＝読む側が「つながっている」と見ない", cr.unmeasured.some((u) => u.id === withDenom.id && (u as { s?: string }).s === "few") && !cr.cut.some((c) => c.id === withDenom.id));
}

console.log("■ 弱い所（weakLinksOf）・台帳の入口（linkWeakLedgerItems）");
{
  const rows = [
    { id: "read.ack_confirm", status: "few", why: "分母が 2 番", fill: 0 },
    { id: "conductor.aix_desk", status: "broken", why: "欄が全部空（0/10）", fill: 0 },
    { id: "read.topic_state", status: "sparse", why: "空でない 10%（24 行）", fill: 0.1 },
    { id: "read.brain", status: "connected", why: "-", fill: 1 },
    { id: "x.unknown", status: "unknown", why: "読めない", fill: null },
  ];
  const r = weakLinksOf(rows, [], () => "作業員W2");
  t("数が少ない行は測れた行に数えない（つながり % の分母の外）", r.measured === 3 && r.score === Math.round((1 / 3) * 1000) / 10, r);
  t("数が少ない行は「記録に残らない（分母が無い）」にも数えない", !r.noDenominator.some((x) => x.id === "read.ack_confirm") && r.noDenominator.some((x) => x.id === "x.unknown"));
  t("数が少ない行は few に返る", r.few.length === 1 && r.few[0].id === "read.ack_confirm");
  const weak = [...r.weak, { kind: "not_delivered" as const, id: "writer.decided", label: "決めた事", rate: 10, owner: "作業員L", why: "書き手の注記に届いた 1/10" }];
  const open = ["連携: 届いていない3つ（read.topic_state・conductor.aix_desk・read.ack_confirm）", "別の題"];
  const items = linkWeakLedgerItems(weak, open, (o) => `今の${o}`);
  t("開いている行の題にその id があれば、その題に重ねる（1つの題に1行）", items.length === 1 && items[0].title === open[0], items);
  const items2 = linkWeakLedgerItems(weak, [], (o) => o);
  t("開いている行が無ければ「連携の地図: 届いていない <id>」で1行ずつ", items2.map((x) => x.title).join("|") === "連携の地図: 届いていない conductor.aix_desk|連携の地図: 届いていない read.topic_state", items2);
  t("書き手の欄（writer.*）は台帳に入れない（地図の行だけ）", !items2.some((x) => x.title.includes("writer.")));
  t("次の一手に理由と %・持ち主は読み替え後", /欄が全部空/.test(items2[0].next) && /#992/.test(items2[0].next) && items2[0].owner === "作業員W2" && items[0].owner === "今の作業員W2");
}

console.log("■ read.topic_state は確かめが動いた番の印で測る");
{
  const row = byId("read.topic_state");
  t("fill は material_marks.topic_state_checked", row.fill.src === "meta" && (row.fill as { path: string }).path === "material_marks.topic_state_checked");
  t("分母は前の全体分析（closing_strategy）がある番", !!row.denomWhere?.test && row.denomWhere.test({ closing_strategy: "x" }) && !row.denomWhere.test({ closing_strategy: " " }) && !row.denomWhere.test({}));
  const f = metaFills([{ closing_strategy: "a", material_marks: { topic_state_checked: 1 } }, { closing_strategy: "b", material_marks: {} }, { material_marks: { topic_state_checked: 1 } }], [row]);
  t("割合は分母の番だけで割る（1/2）", f[row.id].n === 2 && f[row.id].rate === 0.5, f[row.id]);
  const src = readFileSync(join(__dirname, "../brain-core.ts"), "utf8");
  const i = src.indexOf("if (SF.topicStateOn()) {"), j = src.indexOf("materialMarks.topic_state_checked = 1;"), k = src.indexOf("const sl = SF.staleStrategyLine(marks);");
  t("brain-core: 印は確かめの塊の中・1行を作った後（1行を足したかに依らない）", i > 0 && k > i && j > k && j - k < 200, { i, j, k });
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
