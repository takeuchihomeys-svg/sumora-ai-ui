// 2027-01-02 作業員W2（#2253 Q4・統括役の決め「off の時に印が立たない事を確かめる」・確かめられない物は今夜の形（ア）＝部品の中の口）:
//   部品の中で付ける印の自己点検。① ブレインの段（地図の根拠・見積の広げ） ② 書き手の段（noteWriterMark・writer-marks-table）
//   どれも「on の枝の中でだけ付く」＝ off では付かない事を、動かせる物は動かして、動かせない物（DB を読む・大きな関数の中）は形（on の門より後ろ）で確かめる。
//   実行: npx tsx app/lib/__tests__/switch-part-marks-q4.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { routeEvidenceMarks } from "../interest-leaf";
import { viewingUnconfirmedSignal } from "../viewing-lapsed-signal";
import { promiseEstimateCheckFirst } from "../estimate-check-first";
import { withWriterMarks, writerMarksNow } from "../writer-mark-server";
import { brainDirForWriter, BRAIN_DIR_OLD_CUT } from "../brain-dir-full";
import { buildReplyHintNote } from "../reply-hint-note";
import { pairBrainFirstApplies } from "../reply-context";
import { buildTimeWordsLedger } from "../time-words-ledger";
import { buildConductorBrief } from "../conductor-brief";
import { brainPickupTiersMaterial } from "../brain-pickup-tiers";
import { buildConditionTiers, conditionTiersLine } from "../condition-tiers";
import { withTurnAgeSize } from "../condition-tiers-server";
import { SWITCH_TARGET_MARK, ON_ONLY_MARKS, targetMarkOf, rowMarksOf, ROW_DERIVED_MARKS } from "../../../scripts/lib/exam-snapshot-need";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";
import { MARK_EXEMPT } from "../../../scripts/audit-switch-marks";
import { isExamToolExempt } from "../../../scripts/lib/on-ready";
import allow from "../../../scripts/lib/switch-mark-allowlist.json";
import allowStaged from "../../../scripts/lib/switch-mark-allowlist-staged.json";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info === undefined ? "" : JSON.stringify(info)); } };
const src = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8").replace(/\r\n/g, "\n");
/** 関数の本文（名前の行から次の export / function の行まで） */
const bodyOf = (text: string, head: string): string => { const i = text.indexOf(head); if (i < 0) return ""; const rest = text.slice(i + head.length); const j = rest.search(/\n(?:export |function |async function )/); return head + (j < 0 ? rest : rest.slice(0, j)); };
const marksIn = async (fn: () => unknown): Promise<Record<string, number>> => (await withWriterMarks(async () => { fn(); return writerMarksNow(); })) ?? {};
const notAllowed = (sw: string) => !JSON.stringify(allow).includes(`"${sw}"`) && !JSON.stringify(allowStaged).includes(`"${sw}"`);

(async () => {
  console.log("① ブレインの段: 地図の根拠から取る印（APPLY_INTENT_CHECK_FIRST・VIEWING_LAPSED_FROM_HISTORY）");
  {
    const m: Record<string, number> = {}; routeEvidenceMarks(["駅:提案中", "申込の前の確かめ:空き+入居時期"], m, {});
    t("「申込の前の確かめ:」の根拠 → apply_check_first", m.apply_check_first === 1 && !("lapsed_from_history" in m), m);
    const m2: Record<string, number> = {}; routeEvidenceMarks(["内覧の記録で実施を確かめた:history_done"], m2, {});
    t("「内覧の記録で実施を確かめた:」の根拠 → lapsed_from_history", m2.lapsed_from_history === 1 && !("apply_check_first" in m2), m2);
    const m3: Record<string, number> = {}; routeEvidenceMarks(["駅:提案中", "内覧後・実施の記録なし"], m3, {});
    t("根拠が無い番は印なし", !("apply_check_first" in m3) && !("lapsed_from_history" in m3), m3);
    const past = "2020-01-01";
    const off = viewingUnconfirmedSignal({ stage: "viewed", stageDetail: "実施は未確認", rows: [{ scheduled_date: past, status: "done" }] as never, nowMs: Date.now() }, false);
    t("VIEWING_LAPSED_FROM_HISTORY off: 値の変わりの印は付かない＝根拠も付かない", Object.keys(off.marks).length === 0 && off.why === "off", off);
    const map = src("app/lib/apply-route-map.ts");
    const wac = bodyOf(map, "export function withApplyCheckFirst(");
    t("APPLY_INTENT_CHECK_FIRST: off の門が根拠より前（off はそのまま返す）", wac.indexOf("if (!applyCheckFirstOn(env)) return loc;") >= 0 && wac.indexOf("if (!applyCheckFirstOn(env)) return loc;") < wac.indexOf("申込の前の確かめ:"));
    t("VIEWING_LAPSED_FROM_HISTORY: 根拠は値が変わった番だけ（vu.marks.lapsed_from_history）", /const locV = vu\.marks\.lapsed_from_history \? \{[^\n]*内覧の記録で実施を確かめた:/.test(map));
    for (const [sw, mk] of [["APPLY_INTENT_CHECK_FIRST", "apply_check_first"], ["VIEWING_LAPSED_FROM_HISTORY", "lapsed_from_history"]] as const) {
      t(`${sw}: SWITCH_TARGET_MARK＝${mk}・on だけの印の一覧・許しから外した`, SWITCH_TARGET_MARK[sw] === mk && ON_ONLY_MARKS.has(mk) && notAllowed(sw));
    }
  }

  console.log("② ブレインの段: 見積の約束の広げた形（ESTIMATE_CHECK_FIRST_WIDE・brain-core の markSink）");
  {
    const EST: { action: string; kind: string } = { action: "estimate_sheet", kind: "estimate" };
    // 作った会話（実物の文ではない）: 確認＋見積の約束の後に、こちらが別の約束（ピックアップしてお送り）を書いた
    const M = [
      { sender: "customer", text: "こちらの6件も気になっています" },
      { sender: "staff", text: "お送り頂いた6件それぞれの募集状況を確認し、最大限割引した初期費用の御見積書をお部屋ごとに作成してお送りさせて頂きます😊！！" },
      { sender: "customer", text: "できれば早めに入居したいです" },
      { sender: "staff", text: "入居までの期間が短いお部屋を優先してピックアップし、お送りいたします😌！！" },
      { sender: "customer", text: "ありがとうございます" },
    ];
    const ON = { ESTIMATE_CHECK_FIRST: "on", ESTIMATE_CHECK_FIRST_WIDE: "on" };
    const mOn: Record<string, number> = {};
    const rOn = promiseEstimateCheckFirst(EST, M, null, ON, mOn);
    t("on: 広げた形で物件確認した・印1", rOn.action === "property_check_result" && mOn.estimate_check_first_wide === 1, { rOn, mOn });
    const mOff: Record<string, number> = {};
    const rOff = promiseEstimateCheckFirst(EST, M, null, { ESTIMATE_CHECK_FIRST: "on" }, mOff);
    t("広げ off: 今まで通り見積書・印なし", rOff === EST && !("estimate_check_first_wide" in mOff), { rOff, mOff });
    const mNarrow: Record<string, number> = {};
    promiseEstimateCheckFirst(EST, [M[0], M[2], M[3], M[4]], null, ON, mNarrow);
    t("確認＋見積の約束が無い番は on でも印なし", !("estimate_check_first_wide" in mNarrow), mNarrow);
    t("印の口を渡さなくても答えは同じ（既定 null）", JSON.stringify(promiseEstimateCheckFirst(EST, M, null, ON)) === JSON.stringify(rOn));
    const bc = src("app/lib/brain-core.ts");
    t("配線: brain-core が markSink を5つ目に渡す", bc.includes("}), messagesOldestFirst, conversationId, undefined, markSink);"));
    t("SWITCH_TARGET_MARK・一覧・許し", SWITCH_TARGET_MARK.ESTIMATE_CHECK_FIRST_WIDE === "estimate_check_first_wide" && ON_ONLY_MARKS.has("estimate_check_first_wide") && notAllowed("ESTIMATE_CHECK_FIRST_WIDE"));
  }

  console.log("③ 書き手の段: 動かして確かめる（off では付かない・on の枝で付く）");
  {
    const long = "あ".repeat(BRAIN_DIR_OLD_CUT + 40) + "。内覧のご案内をする。";
    t("BRAIN_DIR_FULL off: 印なし", !("brain_dir_full" in await marksIn(() => brainDirForWriter(long, false))));
    t("BRAIN_DIR_FULL on・短い方向: 印なし（off と同じ文）", !("brain_dir_full" in await marksIn(() => brainDirForWriter("短い方向。", true))));
    t("BRAIN_DIR_FULL on・長い方向: 印1", (await marksIn(() => brainDirForWriter(long, true))).brain_dir_full === 1);
    t("REPLY_HINT_RESPECT_SAID off: 印なし", !("reply_hint_respect_said" in await marksIn(() => buildReplyHintNote("ピックアップしてお送りする", { respectSaid: false }))));
    t("REPLY_HINT_RESPECT_SAID on: 印1", (await marksIn(() => buildReplyHintNote("ピックアップしてお送りする", { respectSaid: true }))).reply_hint_respect_said === 1);
    t("REPLY_HINT_RESPECT_SAID on でもテンプレの番は印なし（欄を作らない）", !("reply_hint_respect_said" in await marksIn(() => buildReplyHintNote("x", { respectSaid: true, templateNote: "t" }))));
    t("PAIR_BRAIN_FIRST off: 印なし", !("pair_brain_first" in await marksIn(() => pairBrainFirstApplies("CR_ANY", {}))));
    t("PAIR_BRAIN_FIRST on・型のセル: 印1", (await marksIn(() => pairBrainFirstApplies("CR_ANY", { PAIR_BRAIN_FIRST: "on" }))).pair_brain_first === 1);
    t("PAIR_BRAIN_FIRST on・型でないセル: 印なし", !("pair_brain_first" in await marksIn(() => pairBrainFirstApplies("NOT_A_CELL", { PAIR_BRAIN_FIRST: "on" }))));
    const now = Date.now();
    const msgs = [{ sender: "customer", text: "来月に引っ越しを考えています", createdAt: new Date(now - 3 * 86_400_000).toISOString() }, { sender: "staff", text: "承知致しました", createdAt: new Date(now - 2 * 86_400_000).toISOString() }];
    const prev = process.env.PROMPT_TIME_WORDS_LEDGER;
    delete process.env.PROMPT_TIME_WORDS_LEDGER;
    const offTw = await marksIn(() => buildTimeWordsLedger(msgs as never, now));
    process.env.PROMPT_TIME_WORDS_LEDGER = "on";
    let txt = ""; const onTw = await marksIn(() => { txt = buildTimeWordsLedger(msgs as never, now); });
    if (prev === undefined) delete process.env.PROMPT_TIME_WORDS_LEDGER; else process.env.PROMPT_TIME_WORDS_LEDGER = prev;
    t("PROMPT_TIME_WORDS_LEDGER off: 印なし", !("time_words_ledger" in offTw), offTw);
    t("PROMPT_TIME_WORDS_LEDGER on: 行があれば行の数の印", !!txt && (onTw.time_words_ledger ?? 0) >= 1, { onTw, has: !!txt });
  }

  console.log("④ 書き手の段: 形で確かめる（DB を読む・大きな関数の中＝印は on の門より後ろ）");
  {
    const shape: Array<{ sw: string; file: string; head: string; gate: string }> = [
      { sw: "REPLY_CONDITION_TIERS", file: "app/lib/reply-condition-tiers.ts", head: "export async function replyConditionTiersNote(", gate: "if (!replyConditionTiersOn(env)) return \"\";" },
      { sw: "SITUATION_WRITER_TIMELINE_PROMISES", file: "app/lib/situation-now.ts", head: "export function situationWriterNote(", gate: "if (situationWriterTimelinePromisesOn(env)) {" },
      { sw: "H4_CELL_STRIP", file: "app/lib/h4-cell-strip.ts", head: "export function h4CellStrip(", gate: "if (!h4CellStripOn(i.env)" },
      { sw: "COMPOSE_PHRASE_CATALOG", file: "app/lib/compose-phrase-catalog.ts", head: "export function phraseCatalogNote(", gate: "if (!composePhraseCatalogOn(env)) return \"\";" },
      { sw: "COMPOSE_PLAN_ROWS_V2", file: "app/lib/compose-plan-rows-v2.ts", head: "export function planRowsV2Note(", gate: "if (!composePlanRowsV2On(env) || !rows.length) return \"\";" },
      { sw: "CONDITION_SHAPE_KEEP_FIRST_ONLY", file: "app/api/generate-reply/route.ts", head: "function conditionKeepShapeLine(", gate: "const firstOnly = stagedOnGlobal(\"CONDITION_SHAPE_KEEP_FIRST_ONLY\"" },
    ];
    for (const x of shape) {
      const mk = SWITCH_WRITER_MARK[x.sw]?.mark ?? "";
      const b = bodyOf(src(x.file), x.head);
      const gi = b.indexOf(x.gate), mi = b.indexOf(`noteWriterMark("${mk}"`);
      t(`${x.sw}: 印 ${mk} は on の門より後ろ（${x.file.split("/").pop()}）`, !!mk && gi >= 0 && mi > gi, { gi, mi });
    }
    const cks = bodyOf(src("app/api/generate-reply/route.ts"), "function conditionKeepShapeLine(");
    t("CONDITION_SHAPE_KEEP_FIRST_ONLY: 印は firstOnly かつ2回目以降だけ", cks.includes(`if (firstOnly && !isFirstEverReply) noteWriterMark("condition_shape_first_only");`));
    const pt = src("app/lib/property-thread.ts");
    t("PROPERTY_REF_ANCHOR_HINT: 比べの元（anchorRef）は on の時だけ作られる", /stagedOnGlobal\("PROPERTY_REF_ANCHOR_HINT"\)[^\n]*isAnchorRefSearchTurn/.test(pt) && /\n\s+anchorRef = resolveTurnReferent\(/.test(pt));
    t("PROPERTY_REF_ANCHOR_HINT: 印は比べの元の1行を書いた時だけ", bodyOf(pt, "function anchorRefNoteMarked(").includes(`if (t) noteWriterMark("property_ref_anchor_hint");`) && pt.includes(": s.anchorRef ? anchorRefNoteMarked(s.anchorRef, s.turnReferentText ?? \"\") : \"\";"));
    t("PROMPT_TIME_WORDS_LEDGER: 印は on の読みの中（呼ぶ側の門に頼らない）", bodyOf(src("app/lib/time-words-ledger.ts"), "export function buildTimeWordsLedger(").includes(`if (timeWordsLedgerOn()) noteWriterMark("time_words_ledger", rows.length);`));
  }

  console.log("⑤ 表（書き手の段の印は writer-marks-table・朝の読みも書き手の印を読む）");
  {
    const W: Record<string, string> = { PROMPT_TIME_WORDS_LEDGER: "time_words_ledger", PROPERTY_REF_ANCHOR_HINT: "property_ref_anchor_hint", REPLY_CONDITION_TIERS: "reply_condition_tiers", SITUATION_WRITER_TIMELINE_PROMISES: "situation_writer_timeline_promises", H4_CELL_STRIP: "h4_cell_strip", BRAIN_DIR_FULL: "brain_dir_full", REPLY_HINT_RESPECT_SAID: "reply_hint_respect_said", CONDITION_SHAPE_KEEP_FIRST_ONLY: "condition_shape_first_only", PAIR_BRAIN_FIRST: "pair_brain_first", COMPOSE_PHRASE_CATALOG: "compose_phrase_catalog", COMPOSE_PLAN_ROWS_V2: "compose_plan_rows_v2" };
    for (const [sw, mk] of Object.entries(W)) t(`${sw}: 書き手の表 ${mk}（draft）・目当ての印・許しから外した`, SWITCH_WRITER_MARK[sw]?.mark === mk && SWITCH_WRITER_MARK[sw]?.path === "draft" && targetMarkOf(sw) === mk && !SWITCH_TARGET_MARK[sw] && notAllowed(sw));
    const an = src("scripts/audit-night-results.ts");
    t("朝の読みの答案の印は rowMarksOf（ブレイン＋下書き＋書き手）", an.includes("marks: rowMarksOf(x)"));
    t("組の目当ての印は targetMarkOf（書き手の表も）", src("scripts/lib/night-results.ts").includes("const marksOf = (sw: string): string[] => [targetMarkOf(sw), ...(MARK_ALIAS[sw] ?? [])]"));
  }

  console.log("⑥ 答案から取る印（BRIEF_FILL_FROM_TYPE・#465: 統括の指示書の要点・中期を型の表で埋めた番）");
  {
    const withBrief = <T>(v: string | undefined, fn: () => T): T => { const old = process.env.BRIEF_FILL_FROM_TYPE; if (v === undefined) delete process.env.BRIEF_FILL_FROM_TYPE; else process.env.BRIEF_FILL_FROM_TYPE = v; try { return fn(); } finally { if (old === undefined) delete process.env.BRIEF_FILL_FROM_TYPE; else process.env.BRIEF_FILL_FROM_TYPE = old; } };
    // 作った形（conductor-brief-fill.test と同じ・会話の文は無い）
    const mAck = { check_order_type: "T5_ack_hypothesis", check_order: { cues: ["ackOnly"], type: "T5_ack_hypothesis", cands: [], scene: "ack" } };
    const mViewing = { check_order: { why: null, cues: ["pendingPromise", "topic:viewing"], type: null, cands: [], scene: "viewing" }, check_order_scene: "viewing" };
    const mk = (b: unknown) => rowMarksOf({ brain: { conductor_brief: b } as never }) ?? {};
    for (const [name, m] of [["型がある番", mAck], ["型が空の内覧の番", mViewing]] as const) {
      t(`off: ${name}は印なし`, !("brief_fill_from_type" in mk(withBrief(undefined, () => buildConductorBrief(m)))));
      t(`shadow: ${name}は印なし`, !("brief_fill_from_type" in mk(withBrief("shadow", () => buildConductorBrief(m)))));
      t(`on: ${name}は印1`, mk(withBrief("on", () => buildConductorBrief(m))).brief_fill_from_type === 1);
    }
    const onJ = withBrief("on", () => buildConductorBrief({ ...mAck, judge_basis: { purpose: "answer", key_point: "元の要点" }, turn_aims_after: { midAim: "元の中期" } }));
    t("on でも要点・中期を上書きしない番（判断の根拠あり）は印なし", !("brief_fill_from_type" in mk(onJ)));
    t("指示書の無い答案・ブレインの無い答案は印なし", !("brief_fill_from_type" in (rowMarksOf({ brain: {} }) ?? {})) && rowMarksOf({}) === null);
    t("他の印と合わさる", JSON.stringify(rowMarksOf({ brain: { material_marks: { a: 1 }, conductor_brief: { aim: { midFrom: "type_table" } } } as never })) === JSON.stringify({ a: 1, brief_fill_from_type: 1 }));
    const cb = src("app/lib/conductor-brief.ts");
    const gate = cb.indexOf("if (briefFillFromTypeOn() && t) {"), end = gate >= 0 ? cb.indexOf("\n  }\n", gate) : -1;
    const at = [...cb.matchAll(/(?:keyPointFrom|midFrom) = "type_table"/g)].map((x) => x.index ?? -1);
    t("conductor-brief: 要点・中期に type_table を書くのは on の門の中だけ", gate >= 0 && at.length === 2 && at.every((i) => i > gate && i < end), { gate, end, at });
    t("表・一覧・許し", SWITCH_TARGET_MARK.BRIEF_FILL_FROM_TYPE === "brief_fill_from_type" && ON_ONLY_MARKS.has("brief_fill_from_type") && typeof ROW_DERIVED_MARKS.brief_fill_from_type === "function" && notAllowed("BRIEF_FILL_FROM_TYPE"));
  }

  console.log("⑦ 条件の段にフォームの後の築年数・広さを添える（CONDITION_TIERS_TURN_AGE_SIZE・#1202・brain-pickup-tiers の印）");
  {
    const base = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000 } });
    const run = async (env: Record<string, string>, texts: string[]) => {
      const m: Record<string, number> = {};
      const tiers = withTurnAgeSize(base, texts, env);
      await brainPickupTiersMaterial({} as never, "cust", { floor_plan: "x" }, m, "c", { load: async () => tiers, lineOf: conditionTiersLine });
      return m;
    };
    // 作った発言（実物の文ではない）
    const said = ["築5年以内でお願いします"];
    const off = await run({}, said), sh = await run({ CONDITION_TIERS_TURN_AGE_SIZE: "shadow" }, said), on = await run({ CONDITION_TIERS_TURN_AGE_SIZE: "on" }, said), onNone = await run({ CONDITION_TIERS_TURN_AGE_SIZE: "on" }, ["よろしくお願いします"]);
    t("off・shadow: 字数の印（condition_tiers）は立つが、添えた印は立たない", off.condition_tiers > 0 && !("tiers_turn_age_size" in off) && !("tiers_turn_age_size" in sh), { off, sh });
    t("on＋築年数の発言: 添えた印1", on.tiers_turn_age_size === 1, on);
    t("on でも添える発言が無い番は印なし", !("tiers_turn_age_size" in onNone), onNone);
    const srv = src("app/lib/condition-tiers-server.ts");
    t("turn_line を書くのは on の門の後ろの withTurnAgeSize だけ", (srv.match(/turn_line:/g) ?? []).length === 1 && bodyOf(srv, "export function withTurnAgeSize(").indexOf("tiersTurnAgeSizeOn(env)") >= 0);
    t("表・一覧・許しと印の点検の外から外した", SWITCH_TARGET_MARK.CONDITION_TIERS_TURN_AGE_SIZE === "tiers_turn_age_size" && ON_ONLY_MARKS.has("tiers_turn_age_size") && !("CONDITION_TIERS_TURN_AGE_SIZE" in MARK_EXEMPT) && notAllowed("CONDITION_TIERS_TURN_AGE_SIZE"));
  }

  console.log("⑧ 試験の道具として外す（SCREENING_STATIC_TEXTS_EXTRA・#1104・統括役の決め 01/02）");
  {
    const why = MARK_EXEMPT.SCREENING_STATIC_TEXTS_EXTRA ?? "";
    t("印の点検の外（試験の道具だけ）・on の関所は候補の外（exam_tool）・許しから外した", why.startsWith("試験の道具だけ") && isExamToolExempt(why) && notAllowed("SCREENING_STATIC_TEXTS_EXTRA"), why);
    t("本番で上げる時は別に決める事を訳に書いた", why.includes("本番で上げる時"));
  }

  console.log("⑨ 試験の道で分けられない物は許しに残し訳を1行（VIEWING_CONFIRMED_ONLY・#589・統括役の決め イ）");
  {
    const st = (allowStaged as unknown as { switches: Record<string, string> }).switches;
    t("段で読む許しに訳つき（is_hot・customer-hub・影の比べで見えない）・11/27 の一覧からは外した", /is_hot.*customer-hub.*shadow_brain_runs/.test(st.VIEWING_CONFIRMED_ONLY ?? "") && !JSON.stringify(allow).includes("\"VIEWING_CONFIRMED_ONLY\""), st.VIEWING_CONFIRMED_ONLY);
  }

  console.log(`\nswitch-part-marks-q4: ok ${pass} / ng ${fail}`);
  if (fail) process.exit(1);
})();
