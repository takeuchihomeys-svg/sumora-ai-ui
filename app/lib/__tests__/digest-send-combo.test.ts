// 2026-12-28 作業員W2（台帳 #2025 ③・統括役 12/28 16時台「send_combo も同じ型なら、同じ1行に入れて束ねてください（1つの鍵で済まない時は、次の手に分けてください）」）:
//   判断の記録の digest に組の表の選び cmb（meta.send_combo の短い字）を残す1行（aat と同じスイッチ BRAIN_DIGEST_AFTER_AIX_TEMPLATE・既定 all 12/29）
// 実行: npx tsx app/lib/__tests__/digest-send-combo.test.ts
// 見る物（構造）:
//   ① off（=off・_STAGE=off・会話の外の yuma／pct）は digest が1字も変わらない（本物の組の表で作った send_combo を足しても JSON の字まで同じ）・meta も変えない
//   ② on（既定＝env 無し・知らない値・空・=on・段 all）は cmb だけが増える（他の鍵と並びは off と同じ）・値は「組|型の頭|手がかりの字#行」で 24字まで・組と行と手がかりが元の send_combo と合う
//     2026-12-29 作業員W2（#2025 の済みの線「既定 on」・10/28 の決まり）: 既定を off → all にした（本番は表で 12/28 19時台から all・cmb は 17行中16行）。既定の env は ① から ② に移した
//   ③ 形の違う send_combo（文字列・配列・digest が無い・長い・大文字）は on でも cmb を作らない・行の番号の変な物は付けない
//   ④ 手がかりの字は組の表の手がかり（ComboCues の真偽の欄）を全部持ち・字が重ならない（表に手がかりを足したらここが止める）
//   ⑤ 届く: brain-core が meta.send_combo に digest・row・cues を置く形のまま（形を変えたらここが止める）
//   ⑥ 入れ物の中: 段 yuma は YUMA の会話だけ・表の行 off は env の on より表
//   ⑦ 把握と材料に入らない: 辞書で out・GRASP_FIELDS と select に無い・graspFieldsOf が同じ・app/ で cmb の字が出るのは書く所・辞書・名簿だけ
//   ⑧ 読みは直書き（aat の行と cmb の行の2か所・3つ目の引数 STAGE_ALL＝名簿と同じ既定）・書く所は1か所・辞書の走査が見る
//   ⑨ 悪い作りの自己点検: off でも書く／24字で切らない／他の鍵を変える／偽の手がかりも字にする／既定が off のままの作りを物差しが止める
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { brainDecisionDigestExtra, sendComboDigestWordOf, SEND_COMBO_CUE_LETTERS } from "../brain-decision-ledger";
import { comboCuesFromMeta, sendComboRecord, SEND_COMBO_ROWS } from "../send-combo-table";
import { runWithSwitchStage } from "../switch-stage";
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

/** brain-core と同じ作り方の send_combo（組の表は既定 shadow＝記録だけ） */
const comboOf = (meta: Record<string, unknown>): Record<string, unknown> | null => {
  const cues = comboCuesFromMeta(meta, {});
  const rec = sendComboRecord(meta, cues, {});
  return rec ? { combo: rec.pick.combo, order: rec.pick.order, gap: rec.pick.gap, row: rec.pick.row, digest: rec.digest, cues } : null;
};
// 道の違う番（AIX・2段・返信）。どれも本文・名前は持たない
const SCENES: ReadonlyArray<Record<string, unknown>> = [
  { reply_mode: "aix", action: "condition_hearing", check_order_type: "T11_first_contact_hearing" },
  { reply_mode: "aix", action: "property_check_result", check_order_type: "T10_result_ready", now_vs_later: { ready_now: ["空き"] } },
  { reply_mode: "aix", action: "property_send" },
  { reply_mode: "aix", action: "estimate_sheet", action_ledger: { facts: { pickupPromisedUnfulfilled: true, confirmationPromisedUnfulfilled: true } } },
  { reply_mode: "aix", action: "viewing_schedule" },
  { two_stage: "property_check" },
  { turn_contract: { asks: [{ kind: "question" }, { kind: "question" }] } },
  {},
];
const COMBOS = SCENES.map(comboOf);
t("組の表: どの番にも記録が作られる（既定 shadow）", COMBOS.every((c) => !!c), COMBOS);
const BASES: ReadonlyArray<Record<string, unknown>> = [
  {},
  { checkpoint_stage: "proposing", closing_strategy: "内覧の日程を決めて申込へ", pending_pickup: true, two_choice_mode: true },
  { near_opinion: "timeout", near_opinion_end: "clock", customer_stage_now: "viewing", material_missing: ["募集状況"], aix_desk: { pick: "物件確認した" } },
];
// 2026-12-29 作業員W2（#2025・既定 all）: env 無し・知らない値・空は既定（all）＝on の側。止まるのは =off・_STAGE=off と、会話の外の yuma／pct
const OFF_ENVS: readonly Env[] = [{ [SW]: "off" }, { [SW]: "OFF" }, { [SW]: " off " }, { [`${SW}_STAGE`]: "off" }, { [`${SW}_STAGE`]: "yuma" }, { [`${SW}_STAGE`]: "pct:10" }];
const ON_ENVS: readonly Env[] = [{}, { [SW]: "maybe" }, { [SW]: "" }, { [SW]: "on" }, { [SW]: " ON " }, { [`${SW}_STAGE`]: "all" }];
const WORD_RE = /^([a-z0-9]{1,3})\|([A-Za-z0-9*-]{1,8})\|([a-z]+|-)(?:#(\d{1,2}))?$/;
const SHORT_OF: Record<string, string> = { reply_only: "r", reply_reply: "rr", reply_then_aix_quick: "rq", promise_then_aix_later: "p2", aix_then_reply: "ar", aix_then_aix: "aa", aix_only: "a" };

/** off の物差し: どの meta・どの send_combo でも digest の JSON が1字も同じ */
const offSame = (fn: DigestFn, env: Env): boolean => BASES.every((b) => {
  const want = JSON.stringify(fn(b, env));
  return COMBOS.every((c) => JSON.stringify(fn({ ...b, send_combo: c }, env)) === want);
});
/** 字の物差し: 組の短い字・行・手がかり（true の物だけ・表の順）が元の send_combo と合い、24字まで */
const wordRight = (w: unknown, c: Record<string, unknown> | null): boolean => {
  if (!c || typeof w !== "string" || Array.from(w).length > 24) return false;
  const m = WORD_RE.exec(w);
  if (!m) return false;
  const cues = (c.cues ?? {}) as Record<string, unknown>;
  const letters = SEND_COMBO_CUE_LETTERS.filter(([k]) => cues[k] === true).map(([, x]) => x).join("") || "-";
  return m[1] === SHORT_OF[String(c.combo)] && `${m[1]}|${m[2]}` === c.digest && m[3] === letters && Number(m[4]) === c.row;
};
/** on の物差し: cmb だけが増え、他の鍵と並びは off と同じ */
const onRight = (fn: DigestFn, env: Env): boolean => BASES.every((b) => COMBOS.every((c) => {
  const on = fn({ ...b, send_combo: c }, env);
  const { cmb, ...rest } = on;
  return wordRight(cmb, c) && JSON.stringify(rest) === JSON.stringify(fn(b, env));
}));

// ── ① off ──
for (const env of OFF_ENVS) t(`off: ${JSON.stringify(env)} は digest が1字も変わらない`, offSame(real, env));
{
  const deepFreeze = <T>(o: T): T => { if (o && typeof o === "object") { for (const v of Object.values(o as object)) deepFreeze(v); Object.freeze(o); } return o; };
  const metas = BASES.map((b, i) => deepFreeze({ ...structuredClone(b), send_combo: structuredClone(COMBOS[i]) }));
  const before = metas.map((m) => JSON.stringify(m));
  let threw = false;
  try { for (const env of [...OFF_ENVS, ...ON_ENVS]) for (const m of metas) real(m, env); } catch { threw = true; }
  t("meta を変えない（凍らせた meta で off も on も呼べる・JSON も同じ）", !threw && metas.every((m, i) => JSON.stringify(m) === before[i]));
}

// ── ② on ──
for (const env of ON_ENVS) t(`on: ${JSON.stringify(env)} は cmb だけが増える（組|型の頭|手がかりの字#行・24字まで・他は off と同じ）`, onRight(real, env));
{
  const d = real({ checkpoint_stage: "proposing", send_combo: COMBOS[0] }, { [SW]: "on" });
  t("on: 初回の条件ヒアリングは rq|T11|fh#0（返信→AIX・型 T11・初回と条件ヒアリング・表の1行目）", d.cmb === "rq|T11|fh#0", d);
  const words = COMBOS.map((c) => sendComboDigestWordOf(c));
  t("組の字: 返信→AIX・AIX→返信・AIX→AIX か AIX だけ・約束→後で AIX・返信2通・返信1通が出る（道ごとに違う組）",
    ["rq", "ar", "p2", "rr", "r"].every((k) => words.some((w) => String(w).startsWith(`${k}|`))) && words.some((w) => /^(aa|a)\|/.test(String(w))), words);
  t("字はどれも表の行の番号を持つ（0〜表の行の数）", words.every((w) => { const m = WORD_RE.exec(String(w)); return !!m && Number(m[4]) >= 0 && Number(m[4]) < SEND_COMBO_ROWS.length; }), words);
}

// ── ③ 形の違う send_combo ──
{
  const BAD: readonly unknown[] = [null, undefined, "", "rq|T11", 123, true, ["rq|T11"], {}, { digest: "" }, { digest: "   " }, { digest: "rq" }, { digest: "RQ|T11" },
    { digest: "rq|T11|x" }, { digest: "rqq1|T11" }, { digest: "rq|T11_first_contact_hearing" }, { digest: "rq|内覧" }, { digest: 5 }];
  const ON: Env = { [SW]: "on" };
  t("形の違う send_combo は on でも cmb を作らない（17の形）", BAD.every((v) => sendComboDigestWordOf(v) === null && !("cmb" in real({ checkpoint_stage: "proposing", send_combo: v }, ON))), BAD.map((v) => sendComboDigestWordOf(v)));
  t("行の番号が変な物（負・小数・100以上・字）は付けない", ([-1, 1.5, 100, "3", null] as unknown[]).every((row) => sendComboDigestWordOf({ digest: "rq|T11", row }) === "rq|T11|-"));
  t("手がかりが物でない・偽の物は -", sendComboDigestWordOf({ digest: "ar|T10", cues: "r", row: 2 }) === "ar|T10|-#2" && sendComboDigestWordOf({ digest: "ar|T10", cues: { resultReady: "true", badNews: 1 }, row: 2 }) === "ar|T10|-#2");
  const all = Object.fromEntries(SEND_COMBO_CUE_LETTERS.map(([k]) => [k, true]));
  const w = sendComboDigestWordOf({ digest: "rqq|T12a-xyz", cues: all, row: 99 });
  t("一番長い形でも24字まで", typeof w === "string" && Array.from(w).length <= 24, w);
}

// ── ④ 手がかりの字（組の表の手がかりを全部持つ） ──
{
  const src = readFileSync(join(ROOT, "app", "lib", "send-combo-table.ts"), "utf8");
  const block = /export type ComboCues = \{([\s\S]*?)\n\};/.exec(src)?.[1] ?? "";
  const boolKeys = [...block.matchAll(/^\s*([A-Za-z]+)\?: boolean;/gm)].map((m) => m[1]);
  const keys = SEND_COMBO_CUE_LETTERS.map(([k]) => k), letters = SEND_COMBO_CUE_LETTERS.map(([, c]) => c);
  t("手がかりの字: ComboCues の真偽の欄を全部持つ（足したらここが止める）", boolKeys.length >= 8 && boolKeys.every((k) => keys.includes(k)) && keys.every((k) => boolKeys.includes(k)), { boolKeys, keys });
  t("手がかりの字: 1字ずつ・重ならない・小文字", letters.every((c) => /^[a-z]$/.test(c)) && new Set(letters).size === letters.length);
  const produced = new Set(SCENES.flatMap((m) => Object.entries(comboCuesFromMeta(m, { COMBO_BAD_NEWS_CUE: "on" })).filter(([, v]) => typeof v === "boolean").map(([k]) => k)));
  t("手がかりの字: comboCuesFromMeta が作る真偽の欄は全部字がある", [...produced].every((k) => keys.includes(k)), [...produced]);
}

// ── ⑤ 届く: brain-core が置く形 ──
{
  const core = readFileSync(join(ROOT, "app", "lib", "brain-core.ts"), "utf8");
  const line = core.split(/\r?\n/).find((l) => l.includes("mm.send_combo = {")) ?? "";
  t("brain-core: meta.send_combo に digest・row・cues を置く形のまま（形を変えたら cmb の字の作りも直す）", /row: rec\.pick\.row/.test(line) && /digest: rec\.digest/.test(line) && /\bcues\b/.test(line), line.slice(0, 200));
}

// ── ⑥ 入れ物の中 ──
{
  const OTHER = "00000000-0000-4000-8000-000000002025";
  const ctx = (conversationId: string, stage: string) => ({ conversationId, overrides: [{ switch_name: SW, stage }], loadedAt: Date.now(), fellBack: false });
  const inCtx = (c: ReturnType<typeof ctx>, env: Env) => runWithSwitchStage(c, () => real({ checkpoint_stage: "proposing", send_combo: COMBOS[0] }, env));
  t("段 yuma: YUMA の会話だけ on・他の会話は off", inCtx(ctx(YUMA_CONVERSATION_ID, "yuma"), {}).cmb === "rq|T11|fh#0" && !("cmb" in inCtx(ctx(OTHER, "yuma"), {})));
  t("段 all: どの会話も on", inCtx(ctx(OTHER, "all"), {}).cmb === "rq|T11|fh#0");
  t("表の行が off なら env の on より表（夜の見張りが戻せる）", !("cmb" in inCtx(ctx(YUMA_CONVERSATION_ID, "off"), { [SW]: "on" })));
}

// ── ⑦ 把握と材料に入らない ──
{
  const f = digestFieldOf("cmb");
  t("辞書: cmb は out・名前 send_combo・コードだけ（seen 0・since コード）・理由がある", !!f && f.grasp === "out" && f.name === "send_combo" && f.seen === 0 && f.since === "コード" && !!f.why, f);
  t("把握に入らない: GRASP_FIELDS に無い・select でも取らない", !GRASP_FIELDS.some((x) => x.key === "cmb") && !graspSelectOf().split(", ").some((s) => s.endsWith(":digest->cmb")));
  const d = real({ ...BASES[1], send_combo: COMBOS[1] }, { [SW]: "on" });
  const { cmb, ...rest } = d;
  t("把握: graspFieldsOf は cmb があっても無くても同じ", cmb !== undefined && JSON.stringify(graspFieldsOf(d)) === JSON.stringify(graspFieldsOf(rest)), { d });
  const filesOf = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    if (n === "node_modules" || n === "__tests__" || n.startsWith(".")) return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesOf(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
  const seen = filesOf(join(ROOT, "app")).filter((p) => /\bcmb\b/.test(readFileSync(p, "utf8"))).map((p) => p.slice(ROOT.length + 1).replace(/\\/g, "/")).sort();
  t("材料に入らない: app/ で cmb の字が出るのは書く所・辞書・名簿の3つだけ（読む所を足す時はここに足す・材料に入れる時は辞書の grasp と版を見直す）",
    JSON.stringify(seen) === JSON.stringify(["app/lib/brain-decision-ledger.ts", "app/lib/grasp-dictionary.ts", "app/lib/switch-stage.ts"]), seen);
}

// ── ⑧ 読み・書く所 ──
{
  const src = readFileSync(join(ROOT, "app", "lib", "brain-decision-ledger.ts"), "utf8");
  const lines = src.split(/\r?\n/);
  const writer = lines.filter((l) => /\(out as Record<string, unknown>\)\.cmb = /.test(l));
  t("書く所は1か所で、同じ行でスイッチを直書きで読む（aat と同じ名前・既定 STAGE_ALL）", writer.length === 1 && writer[0].includes(`stagedOn("${SW}", env, STAGE_ALL)`), writer);
  t("スイッチの直書きは aat の行と cmb の行の2か所だけ（どちらも既定 STAGE_ALL・既定の無い読みは無い）", lines.filter((l) => l.includes(`stagedOn("${SW}", env, STAGE_ALL)`)).length === 2 && lines.filter((l) => l.includes(`stagedOn("${SW}"`)).length === 2);
  const w = DIGEST_WRITERS.find((x) => x.anchor === "export function brainDecisionDigestExtra(");
  const region = w ? digestWriterRegion(src, w) : null;
  t("辞書の走査が brainDecisionDigestExtra の範囲に cmb を見る", !!region && digestKeysInSource(region).includes("cmb"));
}

// ── ⑨ 悪い作りの自己点検 ──
{
  const ON: Env = { [SW]: "on" };
  const writesWhenOff: DigestFn = (m, env) => { const d = real(m, env); const x = sendComboDigestWordOf(m.send_combo); if (x) d.cmb = x; return d; };
  const noCap: DigestFn = (m, env) => { const d = real(m, env); if ("cmb" in d) d.cmb = `${String(d.cmb)}|${"x".repeat(30)}`; return d; };
  const dropsOther: DigestFn = (m, env) => { const d = real(m, env); if ("cmb" in d) delete d.cp; return d; };
  const falseCues: DigestFn = (m, env) => {
    const d = real(m, env);
    const c = m.send_combo as Record<string, unknown> | null;
    if ("cmb" in d && c) d.cmb = `${String(c.digest)}|${SEND_COMBO_CUE_LETTERS.filter(([k]) => k in ((c.cues ?? {}) as object)).map(([, x]) => x).join("") || "-"}#${String(c.row)}`;
    return d;
  };
  t("自己点検: off でも書く作りは off の物差しが止める", !offSame(writesWhenOff, { [SW]: "off" }));
  // 2026-12-29 作業員W2（#2025・既定 all）: 既定が off のままの読み（env 無し・知らない値で書かない）は on の物差しが止める
  const oldDefaultOff: DigestFn = (m, env) => real(m, String(env[SW] ?? "").trim().toLowerCase() === "on" || env[`${SW}_STAGE`] !== undefined ? env : { ...env, [SW]: "off" });
  t("自己点検: 既定が off のままの作りは on の物差しが止める（env 無し・知らない値・空）", [{}, { [SW]: "maybe" }, { [SW]: "" }].every((e) => !onRight(oldDefaultOff, e)) && onRight(oldDefaultOff, ON));
  t("自己点検: 24字で切らない作りは on の物差しが止める", !onRight(noCap, ON));
  t("自己点検: 他の鍵を変える作りは on の物差しが止める", !onRight(dropsOther, ON));
  t("自己点検: 偽の手がかりも字にする作りは on の物差しが止める", !onRight(falseCues, ON));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
