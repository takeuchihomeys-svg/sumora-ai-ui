// 2026-12-28 作業員W2（台帳 #2025 ②・統括役 12/28 16時台「② の案（digest.aat）: 作ってください」）: 判断の記録の digest に AIX の後のテンプレの名前 aat を残す1行
// 実行: npx tsx app/lib/__tests__/digest-after-aix-template.test.ts
// 見る物（構造）:
//   ① off（=off・_STAGE=off・会話の外の yuma／pct）は digest が1字も変わらない（いろいろな meta とテンプレの名前で JSON の字まで同じ）・meta も変えない（凍らせて呼ぶ）
//   ② on（既定＝env 無し・知らない値・空・=on・段 all）は aat だけが増える（他の鍵と値と並びは off と同じ）・前後の空白を落として40字まで・空／空白だけ／文字列でない物は入れない
//     2026-12-29 作業員W2（#2025 の済みの線「既定 on」・10/28 の決まり）: 既定を off → all にした（本番は表で 12/28 19時台から all）。既定の env は ① から ② に移した
//   ③ 入れ物の中（ブレインの番）: 段 yuma は YUMA の会話だけ on・表の行が off なら env の on より表（戻せる）
//   ④ 把握（grasp）と材料に入らない: 辞書で out・GRASP_FIELDS と select に無い・graspFieldsOf は aat があっても同じ・app/ で aat の字が出るのは書く所・辞書・名簿だけ
//   ⑤ 名簿に既定 all で1つ・読みは stagedOn の直書き（3つ目の引数 STAGE_ALL＝名簿と同じ既定）・書く所は1か所（辞書の走査が brainDecisionDigestExtra の範囲に aat を見る）
//   ⑥ 悪い作りの自己点検: off でも書く／40字で切らない／他の鍵を変える／空白を落とさない／既定が off のままの作りを ①② の物差しが止める
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { brainDecisionDigestExtra } from "../brain-decision-ledger";
import { STAGED_SWITCHES, runWithSwitchStage } from "../switch-stage";
import { DIGEST_WRITERS, GRASP_FIELDS, digestFieldOf, digestKeysInSource, digestWriterRegion, graspFieldsOf, graspSelectOf } from "../grasp-dictionary";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => {
  if (ok) { pass++; console.log(`ok - ${name}`); return; }
  fail++; console.log(`NG - ${name}${info === undefined ? "" : `\n   ${JSON.stringify(info).slice(0, 400)}`}`);
};
const ROOT = join(__dirname, "..", "..", "..");
const SW = "BRAIN_DIGEST_AFTER_AIX_TEMPLATE";
type Env = Record<string, string | undefined>;
type DigestFn = (meta: Record<string, unknown>, env: Env) => Record<string, unknown>;
const real: DigestFn = (m, env) => brainDecisionDigestExtra(m, env) as Record<string, unknown>;

// 番の形の違う meta（テンプレの名前は無い）。どれも本文・名前は持たない
const BASES: ReadonlyArray<Record<string, unknown>> = [
  {},
  { checkpoint_stage: "proposing", closing_strategy: "内覧の日程を決めて申込へ", pending_pickup: true, two_choice_mode: true },
  { near_opinion: "timeout", near_opinion_end: "clock", customer_stage_now: "viewing", material_missing: ["募集状況"], aix_desk: { pick: "物件確認した" } },
  { turn_contract: { situation: "内覧の後に申込を迷っている" }, deep_check: { before: 1, after: 2 }, checkpoint_stage: "viewing" },
];
const TEMPLATES: readonly string[] = ["内覧の流れのご案内", "  申込の流れ  ", "あ".repeat(55)];
// 2026-12-29 作業員W2（#2025・既定 all）: env 無し・知らない値・空は既定（all）＝on の側。止まるのは =off・_STAGE=off と、会話の外の yuma／pct（会話が無い＝入らない）
const OFF_ENVS: readonly Env[] = [{ [SW]: "off" }, { [SW]: "OFF" }, { [SW]: " off " }, { [`${SW}_STAGE`]: "off" }, { [`${SW}_STAGE`]: "yuma" }, { [`${SW}_STAGE`]: "pct:10" }];
const ON_ENVS: readonly Env[] = [{}, { [SW]: "maybe" }, { [SW]: "" }, { [SW]: "on" }, { [SW]: " ON " }, { [`${SW}_STAGE`]: "all" }];
const BAD_VALUES: readonly unknown[] = ["", "   ", "\n\t", null, undefined, 123, true, ["内覧"], { name: "内覧" }];

/** off の物差し: どの meta・どのテンプレでも、after_aix_template があっても無くても digest の JSON が1字も同じ */
const offSame = (fn: DigestFn, env: Env): boolean => BASES.every((b) => {
  const want = JSON.stringify(fn(b, env));
  return TEMPLATES.every((tp) => JSON.stringify(fn({ ...b, after_aix_template: tp }, env)) === want);
});
/** on の物差し: aat だけが増え、値は前後の空白を落として40字まで・他の鍵と並びは off と同じ */
const onRight = (fn: DigestFn, env: Env): boolean => BASES.every((b) => TEMPLATES.every((tp) => {
  const on = fn({ ...b, after_aix_template: tp }, env);
  const { aat, ...rest } = on;
  return aat === tp.trim().slice(0, 40) && Array.from(String(aat)).length <= 40 && JSON.stringify(rest) === JSON.stringify(fn(b, env));
}));
/** 入れない値の物差し: 空・空白だけ・文字列でない物は on でも aat を作らない */
const noBad = (fn: DigestFn, env: Env): boolean => BAD_VALUES.every((v) => !("aat" in fn({ checkpoint_stage: "proposing", after_aix_template: v }, env)));

// ── ① off ──
for (const env of OFF_ENVS) t(`off: ${JSON.stringify(env)} は digest が1字も変わらない`, offSame(real, env));
{
  const deepFreeze = <T>(o: T): T => { if (o && typeof o === "object") { for (const v of Object.values(o as object)) deepFreeze(v); Object.freeze(o); } return o; };
  const metas = BASES.map((b) => deepFreeze({ ...structuredClone(b), after_aix_template: "内覧の流れのご案内" }));
  const before = metas.map((m) => JSON.stringify(m));
  let threw = false;
  try { for (const env of [...OFF_ENVS, ...ON_ENVS]) for (const m of metas) real(m, env); } catch { threw = true; }
  t("meta を変えない（凍らせた meta で off も on も呼べる・JSON も同じ）", !threw && metas.every((m, i) => JSON.stringify(m) === before[i]));
}

// ── ② on ──
for (const env of ON_ENVS) t(`on: ${JSON.stringify(env)} は aat だけが増える（40字まで・空白を落とす・他は off と同じ）`, onRight(real, env));
for (const env of ON_ENVS) t(`on: ${JSON.stringify(env)} でも空・空白だけ・文字列でない物は入れない`, noBad(real, env));
{
  const d = real({ checkpoint_stage: "proposing", after_aix_template: "あ".repeat(55) }, { [SW]: "on" });
  t("on: 55字の名前は40字で切る", d.aat === "あ".repeat(40), d);
}

// ── ③ 入れ物の中（ブレインの番は ALS の中で読む） ──
{
  const OTHER = "00000000-0000-4000-8000-000000002025";
  const ctx = (conversationId: string, stage: string) => ({ conversationId, overrides: [{ switch_name: SW, stage }], loadedAt: Date.now(), fellBack: false });
  const inCtx = (c: ReturnType<typeof ctx>, env: Env) => runWithSwitchStage(c, () => real({ checkpoint_stage: "proposing", after_aix_template: "内覧の流れのご案内" }, env));
  t("段 yuma: YUMA の会話だけ on・他の会話は off", inCtx(ctx(YUMA_CONVERSATION_ID, "yuma"), {}).aat === "内覧の流れのご案内" && !("aat" in inCtx(ctx(OTHER, "yuma"), {})));
  t("段 all: どの会話も on", inCtx(ctx(OTHER, "all"), {}).aat === "内覧の流れのご案内");
  t("表の行が off なら env の on より表（夜の見張りが戻せる）", !("aat" in inCtx(ctx(YUMA_CONVERSATION_ID, "off"), { [SW]: "on" })));
}

// ── ④ 把握と材料に入らない ──
{
  const f = digestFieldOf("aat");
  t("辞書: aat は out・名前 after_aix_template・コードだけ（seen 0・since コード）・理由がある", !!f && f.grasp === "out" && f.name === "after_aix_template" && f.seen === 0 && f.since === "コード" && !!f.why, f);
  t("把握に入らない: GRASP_FIELDS に無い・select でも取らない", !GRASP_FIELDS.some((x) => x.key === "aat") && !graspSelectOf().split(", ").some((s) => s.endsWith(":digest->aat")));
  const d = real({ ...BASES[1], after_aix_template: "内覧の流れのご案内" }, { [SW]: "on" });
  const { aat, ...rest } = d;
  t("把握: graspFieldsOf は aat があっても無くても同じ", aat !== undefined && JSON.stringify(graspFieldsOf(d)) === JSON.stringify(graspFieldsOf(rest)), { d });
  const filesOf = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    if (n === "node_modules" || n === "__tests__" || n.startsWith(".")) return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesOf(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
  const seen = filesOf(join(ROOT, "app")).filter((p) => /\baat\b/.test(readFileSync(p, "utf8"))).map((p) => p.slice(ROOT.length + 1).replace(/\\/g, "/")).sort();
  t("材料に入らない: app/ で aat の字が出るのは書く所・辞書・名簿の3つだけ（読む所を足す時はここに足す・材料に入れる時は辞書の grasp と版を見直す）",
    JSON.stringify(seen) === JSON.stringify(["app/lib/brain-decision-ledger.ts", "app/lib/grasp-dictionary.ts", "app/lib/switch-stage.ts"]), seen);
}

// ── ⑤ 名簿・読み・書く所 ──
{
  const src = readFileSync(join(ROOT, "app", "lib", "brain-decision-ledger.ts"), "utf8");
  const count = (re: RegExp) => (src.match(re) ?? []).length;
  // 2026-12-28 作業員W2（#2025 ③）: 組の表の選び cmb も同じスイッチに束ねた＝直書きは aat の行と cmb の行の2か所（cmb の側は digest-send-combo.test が見る）
  // 2026-12-29 作業員W2（#2025・既定 all）: 読む側の既定は3つ目の引数 STAGE_ALL（名簿の既定と同じ値）。引数の無い読み（既定 off）が残っていたら止める
  const swLines = src.split(/\r?\n/).filter((l) => l.includes(`stagedOn("BRAIN_DIGEST_AFTER_AIX_TEMPLATE", env, STAGE_ALL)`));
  t("読みは stagedOn の直書き（stage-coverage が数える形・既定 STAGE_ALL）・aat の行に1か所", count(/stagedOn\("BRAIN_DIGEST_AFTER_AIX_TEMPLATE", env, STAGE_ALL\)/g) === 2 && swLines.filter((l) => l.includes(".aat = ")).length === 1, swLines.length);
  t("既定の無い読み（名簿と違う既定 off）が残っていない", count(/stagedOn\("BRAIN_DIGEST_AFTER_AIX_TEMPLATE", env\)/g) === 0 && count(/stagedOn\("BRAIN_DIGEST_AFTER_AIX_TEMPLATE"/g) === 2);
  t("書く所は1か所", count(/\(out as Record<string, unknown>\)\.aat = /g) === 1);
  const w = DIGEST_WRITERS.find((x) => x.anchor === "export function brainDecisionDigestExtra(");
  const region = w ? digestWriterRegion(src, w) : null;
  t("辞書の走査が brainDecisionDigestExtra の範囲に aat を見る", !!region && digestKeysInSource(region).includes("aat"));
  const rows = STAGED_SWITCHES.filter((s) => s.name === SW);
  t("名簿に既定 all で1つ（読み込み時の定数ではない＝表の段が効く・読む側の STAGE_ALL と同じ）", rows.length === 1 && rows[0].defaultStage.kind === "all" && !rows[0].loadTimeOnly, rows);
}

// ── ⑥ 悪い作りの自己点検（物差しが止めるか） ──
{
  const ON: Env = { [SW]: "on" };
  const writesWhenOff: DigestFn = (m, env) => { const d = real(m, env); if (typeof m.after_aix_template === "string" && m.after_aix_template.trim()) d.aat = m.after_aix_template.trim().slice(0, 40); return d; };
  const noCut: DigestFn = (m, env) => { const d = real(m, env); if ("aat" in d) d.aat = String(m.after_aix_template).trim(); return d; };
  const dropsOther: DigestFn = (m, env) => { const d = real(m, env); if ("aat" in d) delete d.cp; return d; };
  const noTrim: DigestFn = (m, env) => { const d = real(m, env); if (typeof m.after_aix_template === "string" && env[SW] === "on") d.aat = m.after_aix_template.slice(0, 40); return d; };
  t("自己点検: off でも書く作りは off の物差しが止める", !offSame(writesWhenOff, { [SW]: "off" }));
  // 2026-12-29 作業員W2（#2025・既定 all）: 既定が off のままの読み（env 無し・知らない値で書かない）は on の物差しが止める
  const oldDefaultOff: DigestFn = (m, env) => real(m, String(env[SW] ?? "").trim().toLowerCase() === "on" || env[`${SW}_STAGE`] !== undefined ? env : { ...env, [SW]: "off" });
  t("自己点検: 既定が off のままの作りは on の物差しが止める（env 無し・知らない値・空）", [{}, { [SW]: "maybe" }, { [SW]: "" }].every((e) => !onRight(oldDefaultOff, e)) && onRight(oldDefaultOff, ON));
  t("自己点検: 40字で切らない作りは on の物差しが止める", !onRight(noCut, ON));
  t("自己点検: 他の鍵を変える作りは on の物差しが止める", !onRight(dropsOther, ON));
  t("自己点検: 空白を落とさない作りは on と入れない値の物差しが止める", !onRight(noTrim, ON) && !noBad(noTrim, ON));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
