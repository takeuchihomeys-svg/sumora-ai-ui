// npx tsx app/lib/__tests__/nanisotsu-ps-cond.test.ts
// 2026-12-29 作業員W1（台帳 #2058・竹内さんの決め KB 8a0894d7・統括役の決め 12/29「作る」）: 2回目以降の PS_CONDITION_CHANGE だけ何卒を通の終わり方で決める
//   NANISOTSU_END_ROLE_PS_COND（既定 off）の構造の試験（作り物の文だけ・お客様の文は使わない）。
//   見る物: 分かれ道（全体の決め／このセルの足すだけ／今のまま）・出口は外さない・締めのあいさつ（よろしくお願い の言い方の違い全部）があれば足さない・
//   足す場所は最後の行・2回掛けても同じ・入口の注記と🔚の行がこのセルの2回目以降だけ変わる・本番の道（generate-reply）の口と印と控えの名前がそろう
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyNanisotsuByEndRole, nanisotsuByEndRole, nanisotsuEndRoleMode, nanisotsuPsCondOn, CLOSING_GREETING_RE, lastSentenceMixedPromise,
  NANISOTSU_LINE, NANISOTSU_END_ROLE_NOTE, NANISOTSU_PS_COND_CELL, NANISOTSU_PS_COND_SWITCH,
} from "../nanisotsu-end-role";
import { nanisotsuNote } from "../takeuchi-reply-form-r13";
import { buildStanceNote } from "../reply-context";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";
import { PS_COND_EXIT_NAME } from "../../../scripts/lib/nanisotsu-compare";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };
const withEnv = <T,>(env: Record<string, string>, f: () => T): T => {
  const keep: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) { keep[k] = process.env[k]; process.env[k] = env[k]; }
  try { return f(); } finally { for (const k of Object.keys(env)) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } }
};
const ON = { [NANISOTSU_PS_COND_SWITCH]: "on" };

// 作り物の文（140字以上の最後の通・姿勢で締める）
const ECHO = "エリアは梅田・中津・福島・野田・西梅田の周辺全域、家賃は管理費込みで9万円以内、間取りは1LDK以上、築年数は15年以内、駅からの徒歩は10分以内、2階以上でバストイレ別のご条件で";
const LONG_SUPPORT = `かしこまりました！！\n${ECHO}新たにピックアップしてお送りさせて頂きます😌！！\nテストさんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！`;
const SHORT_SUPPORT = "かしこまりました！！\nテストさんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！";
const CHECK_WITH_NANI = `かしこまりました！！\n管理会社に確認させて頂きます！！\n${NANISOTSU_LINE}`;
const KEEP_SHORT = "かしこまりました！！\n新着のお部屋が募集に出次第お送りさせて頂きます！！";

// ── スイッチと段の表と試験の名簿 ──────────────────────────────────────────
{
  t("スイッチ: 既定 off・=on で on", nanisotsuPsCondOn({}) === false && nanisotsuPsCondOn(ON) === true);
  t("段の表に既定 off で1つだけ載っている", STAGED_SWITCHES.filter((s) => s.name === NANISOTSU_PS_COND_SWITCH).length === 1 && STAGED_SWITCHES.some((s) => s.name === NANISOTSU_PS_COND_SWITCH && s.defaultStage.kind === "off"));
  t("試験の名簿: 印 nanisotsu_ps_cond・下書きの道・台帳 #2058", SWITCH_WRITER_MARK[NANISOTSU_PS_COND_SWITCH]?.mark === "nanisotsu_ps_cond" && SWITCH_WRITER_MARK[NANISOTSU_PS_COND_SWITCH]?.path === "draft" && SWITCH_WRITER_MARK[NANISOTSU_PS_COND_SWITCH]?.ledger === 2058);
  t("セルの名前は往復文脈のセルの id と同じ字", NANISOTSU_PS_COND_CELL === "PS_CONDITION_CHANGE");
}

// ── 分かれ道: 全体の決め／このセルの足すだけ／今のまま ──────────────────────
{
  const later = { cell: NANISOTSU_PS_COND_CELL, isFirstContact: false };
  t("off: このセルでも今のまま", nanisotsuEndRoleMode(later, {}) === null);
  t("on: 2回目以降の PS_CONDITION_CHANGE は足すだけ", nanisotsuEndRoleMode(later, ON) === "add_only");
  t("on: 初回は今のまま（初回の入口の決めに任せる）", nanisotsuEndRoleMode({ ...later, isFirstContact: true }, ON) === null);
  t("on: 探索済みの結果報告のセル（PS_CONDITION_CHANGE_SEARCHED）は今のまま", nanisotsuEndRoleMode({ cell: "PS_CONDITION_CHANGE_SEARCHED", isFirstContact: false }, ON) === null);
  t("on: ほかの条件のセル（ANY_CONDITION_CHANGE・PD_CONDITION_CHANGE）は今のまま", nanisotsuEndRoleMode({ cell: "ANY_CONDITION_CHANGE", isFirstContact: false }, ON) === null && nanisotsuEndRoleMode({ cell: "PD_CONDITION_CHANGE", isFirstContact: false }, ON) === null);
  t("on: セルが分からない番は今のまま", nanisotsuEndRoleMode({ cell: null, isFirstContact: false }, ON) === null && nanisotsuEndRoleMode({ isFirstContact: false }, ON) === null);
  t("全体の決め（NANISOTSU_BY_END_ROLE）が on ならどのセルも全体の決め（足す・外す）", nanisotsuEndRoleMode({ cell: "ANY_QUESTION", isFirstContact: false }, { NANISOTSU_BY_END_ROLE: "on" }) === "full" && nanisotsuEndRoleMode(later, { NANISOTSU_BY_END_ROLE: "on", ...ON }) === "full");
  t("全体の決めが on でも初回は今のまま", nanisotsuEndRoleMode({ ...later, isFirstContact: true }, { NANISOTSU_BY_END_ROLE: "on" }) === null);
}

// ── 出口（足すだけ） ──────────────────────────────────────────────────────
{
  const v = nanisotsuByEndRole(LONG_SUPPORT);
  t("作り物の前提: 姿勢で締める140字以上の通・何卒なし", v.role === "support" && v.chars >= 140 && v.want === true && !v.hasAny, v);
  const r = applyNanisotsuByEndRole(LONG_SUPPORT, { isFirstContact: false, addOnly: true });
  t("付けるの通で締めのあいさつが無ければ最後の行に足す", r.text === `${LONG_SUPPORT}\n${NANISOTSU_LINE}` && !!r.change && /このセルは足すだけ/.test(r.change ?? ""), r);
  t("足した何卒は最後の行（竹内さんの形）", r.text.split("\n").pop() === NANISOTSU_LINE);
  t("2回掛けても同じ（冪等）", applyNanisotsuByEndRole(r.text, { isFirstContact: false, addOnly: true }).change === null);
  t("末尾の空白・空行は詰めてから足す（空行を挟まない）", applyNanisotsuByEndRole(`${LONG_SUPPORT}\n\n  `, { isFirstContact: false, addOnly: true }).text === `${LONG_SUPPORT}\n${NANISOTSU_LINE}`);

  // 外さない（全体の決めは外す＝ここが違う）
  const kept = applyNanisotsuByEndRole(CHECK_WITH_NANI, { isFirstContact: false, addOnly: true });
  t("確認の約束で終える通の何卒の行は外さない（足すだけ）", kept.change === null && kept.text === CHECK_WITH_NANI, kept);
  t("（比べ）全体の決めは同じ通の何卒の行を外す", applyNanisotsuByEndRole(CHECK_WITH_NANI, { isFirstContact: false }).text === "かしこまりました！！\n管理会社に確認させて頂きます！！");
  const shortWithNani = `${SHORT_SUPPORT}\n${NANISOTSU_LINE}`;
  t("短い姿勢の通の何卒の行も外さない", applyNanisotsuByEndRole(shortWithNani, { isFirstContact: false, addOnly: true }).change === null);

  // 締めのあいさつ（よろしくお願い の言い方の違い全部）があれば足さない
  const greets = [
    "引き続きよろしくお願い致します！！", "引き続き宜しくお願いします！！", "今後ともよろしくお願いいたします😊！！", "どうぞよろしくお願い申し上げます！！",
    "何卒宜しくお願い致します！！", "よろしく お願いします！！", "ご検討の程お願い申し上げます！！",
  ];
  for (const g of greets) {
    t(`締めのあいさつがあれば足さない（${g}）`, CLOSING_GREETING_RE.test(g) && applyNanisotsuByEndRole(`${LONG_SUPPORT.replace("かしこまりました！！\n", `かしこまりました！！\n${g}\n`)}`, { isFirstContact: false, addOnly: true }).change === null);
  }
  t("最後の行に「お願い」がある通には足さない（全体の決めは足す＝ここが違う）", (() => {
    const src = `かしこまりました！！\n${ECHO}新たにピックアップしてお送りさせて頂きます😌！！\nお願いされたご条件でご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！`;
    return nanisotsuByEndRole(src).want === true && applyNanisotsuByEndRole(src, { isFirstContact: false, addOnly: true }).change === null && applyNanisotsuByEndRole(src, { isFirstContact: false }).change !== null;
  })());
  t("締めのあいさつの見張りは「お願い」だけの依頼の文を止めない（よろしく が無い）", !CLOSING_GREETING_RE.test("ご確認お願い致します！！") && !CLOSING_GREETING_RE.test("全力でサポートさせて頂きます！！"));

  // 最後の文に姿勢の語と確認の約束・内覧・申込の語の両方がある通には足さない（12/29 全件監査の 60a626f6 の型・作り文）
  {
    const mixedCheck = `かしこまりました！！\n${ECHO}新たにピックアップしてお送りさせて頂きます😊！！\nお送り頂きましたお部屋の募集状況を確認させて頂きます！！確認出来次第、最大限割引させて頂いた初期費用の御見積書をお送りさせて頂きます😌！！`;
    const vm = nanisotsuByEndRole(mixedCheck);
    t("作り物の前提: 最後の文は姿勢と読む（最大限割引）・140字以上・決めは付ける", vm.role === "support" && vm.chars >= 140 && vm.want === true, vm);
    t("最後の文に確認の約束の語もある通には足さない（足すだけの口）", lastSentenceMixedPromise(mixedCheck) && applyNanisotsuByEndRole(mixedCheck, { isFirstContact: false, addOnly: true }).change === null);
    t("（比べ）全体の決めの答えは変えない（足す）", applyNanisotsuByEndRole(mixedCheck, { isFirstContact: false }).change !== null);
    const mixedViewing = `かしこまりました！！\n${ECHO}新たにピックアップしてお送りさせて頂きます😊！！\nご内覧のご案内も含めてご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！`;
    t("最後の文に内覧の語もある通には足さない", nanisotsuByEndRole(mixedViewing).want === true && lastSentenceMixedPromise(mixedViewing) && applyNanisotsuByEndRole(mixedViewing, { isFirstContact: false, addOnly: true }).change === null);
    const mixedApply = `かしこまりました！！\n${ECHO}新たにピックアップしてお送りさせて頂きます😊！！\nお申込みまでご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！`;
    t("最後の文に申込の語もある通には足さない", nanisotsuByEndRole(mixedApply).want === true && lastSentenceMixedPromise(mixedApply) && applyNanisotsuByEndRole(mixedApply, { isFirstContact: false, addOnly: true }).change === null);
    t("前の文の確認の約束は見ない（最後の文が姿勢だけなら足す）", (() => {
      const src = `かしこまりました！！\n${ECHO}募集状況を確認させて頂きます！！確認出来次第ご連絡させて頂きます！！\nテストさんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！`;
      return !lastSentenceMixedPromise(src) && applyNanisotsuByEndRole(src, { isFirstContact: false, addOnly: true }).text === `${src}\n${NANISOTSU_LINE}`;
    })());
    t("姿勢だけの最後の文・新着だけの最後の文は迷わない", !lastSentenceMixedPromise(LONG_SUPPORT) && !lastSentenceMixedPromise(KEEP_SHORT) && !lastSentenceMixedPromise("") && !lastSentenceMixedPromise(`${LONG_SUPPORT}\n${NANISOTSU_LINE}`));
  }

  // 長さと終わり方は全体の決めと同じ
  t("短い姿勢の通（140字未満）には足さない", applyNanisotsuByEndRole(SHORT_SUPPORT, { isFirstContact: false, addOnly: true }).change === null);
  t("新着で続ける通には短くても足す（決めの「付ける」）", applyNanisotsuByEndRole(KEEP_SHORT, { isFirstContact: false, addOnly: true }).text === `${KEEP_SHORT}\n${NANISOTSU_LINE}`);
  t("確認の約束で終える通（何卒なし）には足さない", applyNanisotsuByEndRole("かしこまりました！！\n管理会社に確認させて頂きます！！", { isFirstContact: false, addOnly: true }).change === null);
  t("問いかけで終える通（決めに無い）は触らない", applyNanisotsuByEndRole(`${LONG_SUPPORT}\nご入居は何月頃をお考えでしょうか？`, { isFirstContact: false, addOnly: true }).change === null);
  t("お手数の何卒・依頼で終える通は触らない", applyNanisotsuByEndRole(`${LONG_SUPPORT}\nお手数ですがご記入の程お願い致します！！`, { isFirstContact: false, addOnly: true }).change === null);
  t("初回は触らない", applyNanisotsuByEndRole(LONG_SUPPORT, { isFirstContact: true, addOnly: true }).change === null);
  t("空の下書きは触らない", applyNanisotsuByEndRole("  \n", { isFirstContact: false, addOnly: true }).change === null);
}

// ── 入口の注記と姿勢の🔚の行 ──────────────────────────────────────────────
{
  const base = { scene: null, isFirstContact: false, ackOnly: false } as const;
  const offNote = nanisotsuNote({ ...base, cell: NANISOTSU_PS_COND_CELL }, {});
  t("注記: off は今まで通り（古い線のまま・通の終わり方の注記は出さない）", offNote !== NANISOTSU_END_ROLE_NOTE && offNote === nanisotsuNote(base, {}));
  t("注記: on・2回目以降の PS_CONDITION_CHANGE は通の終わり方の注記", nanisotsuNote({ ...base, cell: NANISOTSU_PS_COND_CELL }, ON) === NANISOTSU_END_ROLE_NOTE);
  t("注記: on でもほかのセル・セル無し・初回は今まで通り", nanisotsuNote({ ...base, cell: "ANY_QUESTION" }, ON) === offNote && nanisotsuNote(base, ON) === offNote
    && nanisotsuNote({ ...base, isFirstContact: true, cell: NANISOTSU_PS_COND_CELL }, ON) === nanisotsuNote({ ...base, isFirstContact: true }, {}));

  const pairOf = (ruleId: string | null) => ({ staff: { kind: "property_send" }, customer: { kind: "condition_change", secondary: [] }, ledger: { facts: {} }, lastStaffText: "", ruleId, rule: null }) as unknown as Parameters<typeof buildStanceNote>[0];
  const hedge = { allowance: "forbid_preemptive", summary: "テスト", customerSelfHedge: { yes: false, evidence: "" } } as unknown as Parameters<typeof buildStanceNote>[1];
  const closer = { closer: "commit_until_found", nanisotsu: false, text: "テストさんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！", reason: "具体宣言を伴う節目→見つかるまで伴走宣言" } as Parameters<typeof buildStanceNote>[2];
  const opts = { customerName: "テスト", customerText: "家賃9万までで探してほしいです", isFirstContact: false };
  const off = withEnv({}, () => buildStanceNote(pairOf(NANISOTSU_PS_COND_CELL), hedge, closer, opts));
  const on = withEnv(ON, () => buildStanceNote(pairOf(NANISOTSU_PS_COND_CELL), hedge, closer, opts));
  t("🔚: off は今まで通り（何卒の決めの一言なし）", !/何卒は🙏の決め/.test(off));
  t("🔚: on・2回目以降の PS_CONDITION_CHANGE は締めの行のまま何卒を🙏の決めに任せる", /何卒は🙏の決め/.test(on) && on.includes(`「${closer.text}」`), on);
  t("🔚: on でもほかのセルは今まで通り", withEnv(ON, () => buildStanceNote(pairOf("ANY_CONDITION_CHANGE"), hedge, closer, opts)) === withEnv({}, () => buildStanceNote(pairOf("ANY_CONDITION_CHANGE"), hedge, closer, opts)));
  t("🔚: on でも初回は今まで通り", withEnv(ON, () => buildStanceNote(pairOf(NANISOTSU_PS_COND_CELL), hedge, closer, { ...opts, isFirstContact: true })) === withEnv({}, () => buildStanceNote(pairOf(NANISOTSU_PS_COND_CELL), hedge, closer, { ...opts, isFirstContact: true })));
}

// ── 本番の道（generate-reply）の口・印・出口の控えの名前がそろう（字で確かめる） ──────────
{
  const route = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  const exits = route.match(/nanisotsuEndRoleMode\(\{ cell: pairContext\.ruleId, isFirstContact: isFirstEverReplyFromMsgs === true \}\)/g) ?? [];
  t("出口の2か所とも同じ口（セルの id と初回）で決める", exits.length === 2, exits.length);
  t("出口は足すだけの時に addOnly を渡す（2か所）", (route.match(/addOnly: nrMode2? === "add_only"/g) ?? []).length === 2);
  t("印は試験の名簿と同じ字のまま（2か所・字で探す名簿の試験 writer-mark が拾える形）", (route.match(/if \(nrMode2? === "add_only"\) noteWriterMark\("nanisotsu_ps_cond"\); else noteWriterMark\("nanisotsu_end_role"\);/g) ?? []).length === 2);
  t("出口の控えの名前は毎晩の数えと同じ字（2か所）", (route.match(new RegExp(`"add_only" \\? "${PS_COND_EXIT_NAME}" : "nanisotsuByEndRole"`, "g")) ?? []).length === 2);
  t("入口の注記にセルの id を渡す", /nanisotsuNote\(\{ scene: .*, ackOnly, cell: pairContext\.ruleId \}\)/.test(route));
  t("古い口（nanisotsuEndRoleOn() だけで決める所）が残っていない", !/nanisotsuEndRoleOn\(\)/.test(route));
  const rc = readFileSync(join(__dirname, "..", "reply-context.ts"), "utf8");
  t("姿勢の🔚もセルの id で決める", /nanisotsuEndRoleMode\(\{ cell: pair\.ruleId, isFirstContact: opts\.isFirstContact === true \}\) !== null/.test(rc) && !/nanisotsuEndRoleOn\(\)/.test(rc));
}

assert.ok(n > 0);
console.log(process.exitCode ? `NG あり（${n}件中）` : `ok ${n}`);
