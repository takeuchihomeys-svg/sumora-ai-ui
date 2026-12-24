// npx tsx scripts/lib/__tests__/takeuchi-model.test.ts
// 2026-12-24 作業員W1（#1600）: 竹内さんの考えの模型の表の自己点検（合成の値だけ）
import { AXES, PRINCIPLES, DIAG_7D583C20, parseAiVerdict, questionHitRate } from "../takeuchi-model";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };
const ID8 = /^[0-9a-f]{8}$/;

t("軸は9つ・id が重ならない", AXES.length === 9 && new Set(AXES.map((a) => a.id)).size === AXES.length);
for (const a of AXES) {
  t(`軸 ${a.id}: 例の KB id が3つ以上・8字`, a.examples.length >= 3 && a.examples.every((x) => ID8.test(x)), a.examples);
  t(`軸 ${a.id}: 値が2つ以上（1つの決まりにしない）`, a.values.length >= 2);
}
t("原則の id が重ならない・P0 の AIX が一番上", new Set(PRINCIPLES.map((p) => p.id)).size === PRINCIPLES.length && PRINCIPLES.filter((p) => p.rank === 0).map((p) => p.id).join() === "aix_people_only");
for (const p of PRINCIPLES) t(`原則 ${p.id}: 例の KB id が2つ以上・8字`, p.examples.length >= 2 && p.examples.every((x) => ID8.test(x)), p.examples);
// KB の id と問いの id を混ぜない（12/24 に問いの id 9つを例に入れていた・KB に無い）
const QIDS = new Set(DIAG_7D583C20.map((d) => d.q));
t("例（KB）に問いの id を入れない", [...AXES, ...PRINCIPLES].every((x) => x.examples.every((e) => !QIDS.has(e))), [...AXES, ...PRINCIPLES].flatMap((x) => x.examples.filter((e) => QIDS.has(e))));
t("診断の15問はどれも表の questions に載っている", DIAG_7D583C20.every((d) => [...AXES, ...PRINCIPLES].some((x) => (x.questions ?? []).includes(d.q))), DIAG_7D583C20.filter((d) => ![...AXES, ...PRINCIPLES].some((x) => (x.questions ?? []).includes(d.q))).map((d) => d.q));
// 診断 7d583c20 の15問を表が説明できるか（表の穴は0であること）
t("診断の15問", DIAG_7D583C20.length === 15);
const holes = DIAG_7D583C20.filter((d) => !(d.axis && AXES.some((a) => a.id === d.axis)) && !(d.principle && PRINCIPLES.some((p) => p.id === d.principle)));
t("15問すべてが表の軸か原則で説明できる（穴0）", holes.length === 0, holes);
t("型①（状況で分けた）は軸・型②（原則を外した）は原則で説明", DIAG_7D583C20.filter((d) => d.axis).length >= 9 && DIAG_7D583C20.filter((d) => d.principle && !d.axis).length === 6);
// 聞く前の予想の形
const v = parseAiVerdict("予想: 誘いと確認には付けず探す約束は長い通だけ｜軸: 文の役目（通の終わり方）×通の大きさ｜原則: 竹内さんの実際の送り方（e2202fca）｜自信: 中");
t("ai_verdict の決まった形を読む", !!v && v.predicted === "誘いと確認には付けず探す約束は長い通だけ" && v.confidence === "中" && /文の役目/.test(v.axis), v);
t("形の違う ai_verdict は読まない", parseAiVerdict("おすすめ①") === null && parseAiVerdict(null) === null && parseAiVerdict("予想: A｜軸: B｜自信: 高") === null);
const r = questionHitRate([
  { ai_verdict: "予想: A｜軸: x｜原則: y｜自信: 高", owner_verdict: "当たり" },
  { ai_verdict: "予想: B｜軸: x｜原則: y｜自信: 高", owner_verdict: "外れ:軸" },
  { ai_verdict: "予想: C｜軸: x｜原則: y｜自信: 低", owner_verdict: "当たり" },
  { ai_verdict: "予想: D｜軸: x｜原則: y｜自信: 中", owner_verdict: null }, // 答え待ちは数えない
  { ai_verdict: "おすすめ①", owner_verdict: "当たり" }, // 形の違う古い問いは数えない
]);
t("物差し①: 答えの付いた予想だけ数える・自信ごと", r.n === 3 && r.hit === 2 && r.byVerdict["外れ:軸"] === 1 && r.byConfidence["高"].n === 2 && r.byConfidence["高"].hit === 1 && r.byConfidence["低"].hit === 1 && r.unparsed === 1, r);
console.log(process.exitCode ? `takeuchi-model: NG（${n}本中）` : `takeuchi-model: ok（${n}本）`);
