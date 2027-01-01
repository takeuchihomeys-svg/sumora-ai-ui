// app/lib/__tests__/aix-miss-layer.test.ts — 2026-12-25 作業員W1（台帳 #1727）AIX の外れの層（原因の軸・どう外れたかの軸）の純関数
//   実行: npx tsx app/lib/__tests__/aix-miss-layer.test.ts
//   値は全部つくり物（会話・お客様の言葉は使わない）。構造（網の順・軸2つ・sub の順・地図から駅・決め打ちの表と brain-core の照らし合わせ）を見る。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  aixMissLayerOf, checkMissMark, aixStationsOf, AIX_STATIONS, aixContinuationOf, overrideFamilyOf, parseRewrite, aixKeyOf, missKindOf,
  labelFromNoise, labelFromWatch, aixKeysInSteps, STAGE_ORDER, MISS_NET_ORDER, ONE_SHOT_AIX, flipByMonth, flipLine, type AixMissInput, type AixMissMark,
  conditionNetsOf, FACT_KIND_BLOCKS,
} from "../aix-miss-layer";
import { ROUTE_NODES, MAIN_ROUTE } from "../apply-route-map";
import { STAGE_LABEL } from "../customer-state";
import { DEMOTE_ENV, subFamilyOf, type OverrideFamily } from "../override-demote";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const marks: AixMissMark[] = [];
const run = (x: AixMissInput, opt?: Parameters<typeof aixMissLayerOf>[1]) => { const m = aixMissLayerOf(x, opt); marks.push(m); return m; };
const full = { empty: [] as string[], chars: { aixHistory: 120, sentProps: 80, customerState: 60, aixCatalog: 900 }, customerStage: "viewed" };
const seenAll = { rewrite: null, label: {}, timing: {}, blocks: full, before: [], after: [], dictGaps: [] } as const;

console.log("■ 駅は地図の正本から");
const st = AIX_STATIONS;
for (const [i, id] of MAIN_ROUTE.entries()) for (const k of ROUTE_NODES[id].next.aix) t(`地図の AIX ${k} に駅がある（${id} 以前）`, (st.get(k) ?? 99) <= i);
const order = ["condition_hearing", "property_send", "property_check_result", "estimate_sheet", "viewing_invite", "meeting_place", "greeting_viewing", "application_push"];
t("駅の順: ヒアリング→ピックアップ→確認→見積→内覧日調整→待ち合わせ→挨拶→申込", order.every((k, i) => i === 0 || (st.get(order[i - 1]) ?? 99) < (st.get(k) ?? -1)));
t("物件オススメは物件確認と同じ駅", st.get("property_recommendation") === st.get("property_check_result"));
t("確認の続き＝見積・内覧日調整", JSON.stringify(aixContinuationOf("property_check_result").sort()) === JSON.stringify(["estimate_sheet", "viewing_invite"]));
t("見積の続きに待ち合わせ", aixContinuationOf("estimate_sheet").includes("meeting_place"));
t("申込へ！の続きは無い（本線の終わり）", aixContinuationOf("application_push").length === 0);
t("本線の外の AIX には駅が無い", st.get("phone_call") == null && st.get("acknowledge_check") == null);
t("1回きりの手は全部 本線の駅を持つ", [...ONE_SHOT_AIX].every((k) => st.get(k) != null));

console.log("■ H5 の sub（repeat → skip → behind → early）");
const base: AixMissInput = { kind: "not_pressed", brainAix: "estimate_sheet", ...seenAll };
let m = run({ ...base, before: [{ act: "aix:estimate_sheet", h: 50 }] });
t("repeat: 前14日に同じ1回きりの AIX", m.cause === "H5" && m.directionSub === "repeat" && m.direction === "same_dest");
t("repeat: aixHistory の塊があれば seen（見えていたのに繰り返した）", m.repeatSeen === "seen");
m = run({ ...base, before: [{ act: "aix:estimate_sheet", h: 50 }], blocks: { ...full, chars: { ...full.chars, aixHistory: 0 }, empty: ["aixHistory"] } });
t("repeat で aixHistory が空 → 原因は H2（どう外れたかは repeat のまま）", m.cause === "H2" && m.causeSub === "aix_history_cut" && m.directionSub === "repeat" && m.repeatSeen === "empty");
m = run({ ...base, before: [{ act: "aix:estimate_sheet", h: 50 }], blocks: null });
t("repeat で塊の記録が無い → repeatSeen は unseen・H2 は見ていない", m.directionSub === "repeat" && m.repeatSeen === "unseen" && m.unseen.includes("H2"));
m = run({ ...base, brainAix: "property_send", before: [{ act: "aix:property_send", h: 20 }], after: [] });
t("何度も押す物（物件の送り）は repeat にしない", m.directionSub !== "repeat");
m = run({ ...base, before: [{ act: "aix:estimate_sheet", h: 400 }] });
t("14日より前は repeat にしない", m.directionSub !== "repeat");
m = run({ ...base, kind: "other", staffAix: ["property_check_result"], after: [{ act: "aix:estimate_sheet", h: 30 }] });
t("skip: 実際に先に押した物件確認が見積より前の駅（例: 見積書の前に物件確認した）", m.cause === "H5" && m.directionSub === "skip" && m.stationGap === -1 && m.destSeen === true);
m = run({ ...base, kind: "other", staffAix: ["property_check_result"], after: [{ act: "turn:customer", h: 5 }, { act: "reply:answer", h: 6 }] });
t("skip の形で行き先が72時間に出ず、会話は続いた → H4 skip_back（前の駅へ戻った）", m.cause === "H4" && m.direction === "other_dest" && m.directionSub === "skip_back" && m.stationGap === -1 && m.destSeen === false);
m = run({ ...base, kind: "other", staffAix: ["property_check_result"], after: [] });
t("skip の形で、その間に会話が静か（後の手が何も無い）→ 分からない skip_quiet", m.direction === "unknown" && m.directionSub === "skip_quiet" && m.unseen.includes("H5") && m.unseen.includes("H4"));
m = run({ ...base, kind: "other", staffAix: ["property_check_result"], after: null });
t("skip の形で後を見ていない → 分からない no_after", m.direction === "unknown" && m.directionSub === "no_after");
m = run({ ...base, kind: "other", staffAix: ["property_check_result"], after: [{ act: "aix:estimate_sheet", h: 80 }, { act: "turn:customer", h: 90 }] });
t("72時間の外の行き先・会話は数えない（窓の中は何も無い）→ skip_quiet", m.directionSub === "skip_quiet");
m = run({ ...base, brainAix: "viewing_invite", after: [{ act: "reply:answer", h: 2 }, { act: "aix:property_check_result", h: 10 }] });
t("押さずに文の番: 後で先に押した AIX が前の駅で、行き先が出ない → skip_back", m.directionSub === "skip_back" && m.stationGap === -2 && m.cause === "H4");
m = run({ ...base, brainAix: "viewing_invite", after: [{ act: "reply:answer", h: 2 }, { act: "aix:property_check_result", h: 10 }, { act: "aix:meeting_place", h: 40 }] });
t("押さずに文の番: 前の駅の後に行き先の続き（待ち合わせ）が出た → H5 skip", m.directionSub === "skip" && m.cause === "H5" && m.destSeen === true);
m = run({ ...base, kind: "other", brainAix: "property_check_result", staffAix: ["estimate_sheet"] });
t("behind: 実際の AIX がブレインの続きの駅（ブレインが遅い）", m.directionSub === "behind" && m.stationGap === 1);
m = run({ ...base, brainAix: "viewing_invite", after: [{ act: "aix:meeting_place", h: 20 }] });
t("early: 続き（待ち合わせ）が72時間以内に押された", m.directionSub === "early" && m.direction === "same_dest");
m = run({ ...base, after: [{ act: "aix:estimate_sheet", h: 70 }] });
t("early: ブレインの AIX そのものが後で押された", m.directionSub === "early");
m = run({ ...base, before: [{ act: "aix:estimate_sheet", h: 50 }], kind: "other", staffAix: ["property_check_result"] });
t("順: repeat は skip より先", m.directionSub === "repeat");
m = run({ ...base, kind: "other", brainAix: "property_check_result", staffAix: ["estimate_sheet"], after: [{ act: "aix:property_check_result", h: 5 }] });
t("順: behind は early より先", m.directionSub === "behind");

console.log("■ 行き先までの時間（destH）と実際の最初の AIX（firstAix）");
m = run({ ...base, after: [{ act: "reply:answer", h: 1 }, { act: "aix:property_check_result", h: 3 }, { act: "aix:estimate_sheet", h: 26 }] });
t("skip: firstAix は後で最初に押された AIX・destH は行き先が出るまで", m.directionSub === "skip" && m.firstAix === "property_check_result" && m.destH === 26);
m = run({ ...base, after: [{ act: "reply:answer", h: 1 }, { act: "aix:estimate_sheet", h: 5 }, { act: "aix:viewing_invite", h: 9 }] });
t("early: destH は最初の行き先（見積）の時間・firstAix は見積", m.directionSub === "early" && m.destH === 5 && m.firstAix === "estimate_sheet");
m = run({ ...base, kind: "other", brainAix: "property_check_result", staffAix: ["estimate_sheet"], after: [{ act: "aix:estimate_sheet", h: 4 }] });
t("behind: その番に押した＝destH 0", m.directionSub === "behind" && m.destH === 0 && m.firstAix === "estimate_sheet");
m = run({ ...base, after: [{ act: "reply:answer", h: 1 }] });
t("quiet: 行き先が出ない＝destH null・firstAix null", m.directionSub === "quiet" && m.destH === null && m.firstAix === null);
m = run({ ...base, after: null });
t("後を見ていない＝destH null", m.destH === null);
m = run({ ...seenAll, kind: "unexpected", brainAix: null, staffAix: ["estimate_sheet"], brainNext: [] });
t("返信の番で計画が無い: firstAix はその番に押した AIX（何を押したかを数える）", m.directionSub === "no_brain_aix" && m.firstAix === "estimate_sheet" && m.destH === null);
m = run({ ...seenAll, kind: "unexpected", brainAix: null, staffAix: ["property_check_result"], brainNext: ["estimate_sheet"], after: [{ act: "aix:estimate_sheet", h: 7 }] });
t("返信の番: 計画の AIX が後に出た＝destH はその時間", m.directionSub === "skip" && m.destH === 7 && m.firstAix === "property_check_result");

console.log("■ H4 と分からない");
m = run({ ...base, kind: "other", staffAix: ["phone_call"], after: [{ act: "aix:phone_call", h: 3 }] });
t("H4 elsewhere: 本線の外の別の AIX へ行き、行き先も続きも出ない", m.cause === "H4" && m.directionSub === "elsewhere" && m.direction === "other_dest");
m = run({ ...base, after: [{ act: "reply:answer", h: 1 }, { act: "reply:wait", h: 30 }] });
t("H4 quiet: 72時間 AIX が出てこない（文だけ）", m.cause === "H4" && m.directionSub === "quiet");
m = run({ ...base, after: [{ act: "aix:estimate_sheet", h: 80 }] });
t("72時間の外は数えない", m.directionSub === "quiet");
m = run({ ...base, after: [{ act: "aix:estimate_sheet", h: 0 }], before: [{ act: "aix:estimate_sheet", h: 0 }] });
t("その番の手（h=0）は前にも後にも入れない（その番の分は staffAix）", m.directionSub === "quiet" && m.destH === null);
m = run({ ...base, after: null });
t("後を見ていない → 分からない（unseen に H5・H4）", m.direction === "unknown" && m.directionSub === "no_after" && m.unseen.includes("H5") && m.unseen.includes("H4") && m.cause === "unknown");
m = run({ ...base, brainAix: "meeting_place", after: [{ act: "aix:application_push", h: 40 }] });
t("待ち合わせの続きに申込へ！（駅 +2）", m.directionSub === "early");

console.log("■ 返信の番（unexpected）");
const ux: AixMissInput = { kind: "unexpected", brainAix: null, ...seenAll };
m = run({ ...ux, staffAix: ["property_check_result"], brainNext: ["property_check_result"] });
t("計画の AIX をスタッフがすぐ押した → behind（その番＝destH 0）", m.directionSub === "behind" && m.direction === "same_dest" && m.destH === 0 && m.firstAix === "property_check_result");
m = run({ ...ux, staffAix: ["property_check_result"], rewrite: "property_check_result→返信@rule:two_stage_promise(brought_both)" });
t("上書きで返信にされた LLM の AIX を押した → 原因 H6・行き先は合う", m.cause === "H6" && m.causeSub === "rule:two_stage_promise(brought_both)" && m.directionSub === "behind");
m = run({ ...ux, staffAix: ["property_check_result"] });
t("計画の AIX が無い → 分からない（no_brain_aix）", m.direction === "unknown" && m.directionSub === "no_brain_aix");
m = run({ ...ux, staffAix: ["property_check_result"], brainNext: ["estimate_sheet"], after: [{ act: "aix:estimate_sheet", h: 12 }] });
t("計画の AIX が後に来て、先の AIX が前の駅 → skip", m.directionSub === "skip" && m.stationGap === -1);
m = run({ ...ux, staffAix: ["phone_call"], brainNext: ["estimate_sheet"], after: [] });
t("計画の AIX が出ない → H4 elsewhere", m.cause === "H4" && m.directionSub === "elsewhere");
m = run({ ...ux, staffAix: ["estimate_sheet"], brainNext: ["property_check_result"], after: [{ act: "aix:property_check_result", h: 5 }] });
t("計画の AIX が後に来ても、先の AIX が前の駅でない（先の駅）→ order_other（skip にしない）", m.directionSub === "order_other" && m.stationGap === 1);
m = run({ ...ux, staffAix: ["phone_call"], brainNext: ["estimate_sheet"], after: [{ act: "aix:estimate_sheet", h: 5 }] });
t("先の AIX が本線の外（駅の差が無い）→ order_other", m.directionSub === "order_other" && m.stationGap === null);

console.log("■ H6 決め打ちの上書き");
m = run({ ...base, brainAix: "viewing_invite", rewrite: "返信→viewing_invite@signal:viewing_flow_date_wish", after: [{ act: "aix:viewing_invite", h: 30 }] });
t("押さずに文: LLM は返信・決まりが AIX に → H6（どう外れたかも付く）", m.cause === "H6" && m.causeSub === "signal:viewing_flow_date_wish" && m.directionSub === "early");
t("H6 の家族と戻すスイッチ", overrideFamilyOf(m.causeSub)?.family === "signal_date_wish_s3" && overrideFamilyOf(m.causeSub)?.env === "BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3");
m = run({ ...base, brainAix: "viewing_invite", rewrite: "property_check_result→viewing_invite@signal:viewing_flow_date_wish" });
t("LLM も AIX（実際と違う）→ H6 にしない・名前は残す", !m.hits.some((h) => h.layer === "H6") && m.overrideRule === "signal:viewing_flow_date_wish");
m = run({ ...base, kind: "other", brainAix: "viewing_invite", staffAix: ["meeting_place"], rewrite: "meeting_place→viewing_invite@signal:viewing_flow_meeting_too_early" });
t("別の AIX: LLM の AIX を押した → H6", m.cause === "H6" && overrideFamilyOf(m.causeSub)?.family === "signal_decided");
t("rewrite が undefined → H6 は見ていない／null → 見た・当たりなし", run({ ...base, rewrite: undefined }).unseen.includes("H6") && !run({ ...base, rewrite: null }).unseen.includes("H6"));
m = run({ ...base, brainAix: "viewing_invite", staffHandAix: "property_check_result", rewrite: "返信→viewing_invite@signal:viewing_flow_date_wish" });
t("押さずに文: LLM は返信でも、スタッフが文で別の AIX をした → H6 にしない（LLM の返信と合っていない）", !m.hits.some((h) => h.layer === "H6") && m.overrideRule === "signal:viewing_flow_date_wish");

console.log("■ 決め打ちの名前 → 家族（brain-core の applyOverride の字の組と照らす）");
const core = src("brain-core.ts");
const pairs = [...core.matchAll(/applyOverride\(demotedOverrides, "([a-z_]+)", "([^"]+)"/g)].map((x) => ({ fam: x[1] as OverrideFamily, src: x[2] }));
t(`brain-core の字の組が読める（${pairs.length}組）`, pairs.length >= 15);
for (const p of pairs) {
  const got = overrideFamilyOf(p.src)?.family ?? null;
  t(`${p.src} → ${p.fam}`, got === p.fam || (got != null && subFamilyOf(p.fam, p.src) === got));
}
const seen: Array<[string, OverrideFamily | null]> = [
  ["rule:answerable_direct(check)", "answerable_direct"], ["llm+estimate_to_reply", "turn_route_guards"], ["llm+viewing_to_reply", "turn_route_guards"],
  ["promise:estimate", "staff_promise"], ["rule:two_stage_promise(pickup_unless_ack", "two_stage_promise"], ["rule:two_stage_promise(brought_estimate)", "brought_estimate"],
  ["signal:scene_S3_guarantor", "signal_guarantor"], ["signal:scene_S3", "signal_date_wish_s3"], ["signal:focused_estimate_request", "signal"],
  ["guard:first_contact+keep_hearing", null], ["rule:further_discount_daihyo", null], ["llm+ack_to_check", null], ["rule:conditions_incomplete_hearing(area)", null],
];
for (const [s, f] of seen) t(`本番に出た名前 ${s} → ${f ?? "無い"}`, (overrideFamilyOf(s)?.family ?? null) === f);
t("表の家族は全部 戻すスイッチを持つ", ["signal", "staff_promise", "answerable_direct", "two_stage_promise", "turn_route_guards", "search_exhausted"].every((f) => !!DEMOTE_ENV[f as OverrideFamily]));

console.log("■ H2・H1・H3・H8・H7");
m = run({ ...base, brainAix: "property_check_result", before: [{ act: "aix:property_send", h: 30 }], blocks: { ...full, empty: ["sentProps"], chars: { ...full.chars, sentProps: 0 } } });
t("H2 sent_props_cut: 物件を送ったのに送った物件の塊が空", m.hits.some((h) => h.layer === "H2" && h.sub === "sent_props_cut"));
m = run({ ...base, before: [{ act: "aix:meeting_place", h: 30 }], blocks: { ...full, empty: ["viewings"], customerStage: "viewing_scheduled" } });
t("H2: customerState があれば内覧の塊が空でも切れと言わない", !m.hits.some((h) => h.layer === "H2"));
m = run({ ...base, before: [{ act: "aix:meeting_place", h: 30 }], blocks: { empty: ["viewings", "customerState"], chars: { aixHistory: 10 }, customerStage: "viewing_scheduled" } });
t("H2 viewing_cut: customerState も無い時だけ", m.hits.some((h) => h.sub === "viewing_cut"));
m = run({ ...base, blocks: { ...full, empty: ["aixCatalog"], chars: { ...full.chars, aixCatalog: 0 } } });
t("H1 catalog_cut", m.hits.some((h) => h.layer === "H1" && h.sub === "catalog_cut"));
m = run({ ...base, blocks: { empty: [], chars: { aixHistory: 5 }, customerStage: "interested" }, dictGaps: null });
t("H1: カタログの塊の記録が無く辞書のずれも渡されない → 見ていない", m.unseen.includes("H1"));
m = run({ ...base, dictGaps: ["picker:other_room_check"] });
t("H1 dict: 呼ぶ側の辞書のずれ", m.hits.some((h) => h.sub === "dict:picker:other_room_check"));
m = run({ ...base, brainPhase: "viewing", customerStage: "searching" });
t("H3 phase_ahead: ブレインの段が決定論の段より2つ先", m.hits.some((h) => h.layer === "H3" && h.sub === "phase_ahead"));
m = run({ ...base, brainPhase: "viewing", customerStage: "interested" });
t("H3: 1つ違いは当てない（内覧へ上げるだけの補正の幅）", !m.hits.some((h) => h.layer === "H3"));
m = run({ ...base, customerStage: "interested", before: [{ act: "aix:meeting_place", h: 10 }] });
t("H3 stage_behind: 72時間前に待ち合わせを押したのに段が手前", m.hits.some((h) => h.sub === "stage_behind"));
m = run({ ...base, brainAix: "viewing_invite", customerStage: "interested", before: [{ act: "aix:meeting_place", h: 100 }] });
t("H3 stage_behind は72時間より前の節目では当てない（段は戻ることがある）", !m.hits.some((h) => h.sub === "stage_behind"));
t("H8: 判断が無い・古い・スタッフの後", run({ ...base, timing: { noBrain: true } }).cause === "H8" && run({ ...base, timing: { stale: true } }).causeSub === "stale" && run({ ...base, timing: { afterStaff: true } }).causeSub === "after_staff");
t("H8: stale が null（発言の時刻が無い）は当てない", !run({ ...base, timing: { stale: null } }).hits.some((h) => h.layer === "H8"));
m = run({ ...base, label: { byText: true }, after: [] });
t("H7 by_text: 中身が同じ → 行き先が合う（label_same・H5 は付けない）", m.cause === "H7" && m.direction === "same_dest" && m.directionSub === "label_same" && !m.hits.some((h) => h.layer === "H5"));
m = run({ ...base, kind: "other", brainAix: "property_send", staffAix: ["property_recommendation"] });
t("H7 property_bundle: ピックアップした↔オススメ", m.cause === "H7" && m.causeSub === "property_bundle");
m = run({ ...base, brainAix: "property_send", staffHandAix: "property_recommendation" });
t("H7 property_bundle: 押さずに文でオススメ（手書き）も同じ束", m.cause === "H7" && m.causeSub === "property_bundle" && m.directionSub === "label_same");
m = run({ ...ux, staffAix: ["property_recommendation"], brainNext: ["property_send"] });
t("返信の番は物件の束にしない（ブレインの AIX が無い）", !m.hits.some((h) => h.sub === "property_bundle"));
m = run({ ...base, brainAix: "viewing_invite", staffReplyType: "reply:invite_viewing" });
t("H7 by_text_intent: 文で内覧に誘った＝内覧日調整と同じ一手", m.cause === "H7" && m.causeSub === "by_text_intent");
m = run({ ...base, label: { noPress: true }, after: [{ act: "aix:estimate_sheet", h: 5 }] });
t("H7 no_press は中身が同じと言えない → どう外れたかは計算する", m.cause === "H7" && m.directionSub === "early");
m = run({ ...base, label: { draftSame: true }, after: [{ act: "aix:estimate_sheet", h: 5 }] });
t("draft_same（下書きの文どおり・AIX は押していない）は層にせず注記・原因は残りの網", m.cause === "H5" && m.directionSub === "early" && m.notes.includes("draft_same") && !m.hits.some((h) => h.layer === "H7"));
m = run({ ...ux, label: { pair: true }, staffAix: ["property_check_result"], brainNext: ["property_check_result"] });
t("H7 pair（返信＋AIX の組）はどう外れたかを計算する（label_same にしない）", m.cause === "H7" && m.causeSub === "pair" && m.directionSub === "behind" && m.hits.some((h) => h.layer === "H5"));

console.log("■ 網の順（1つずつ外すと次の層が主になる）");
const sink: AixMissInput = {
  kind: "not_pressed", brainAix: "estimate_sheet", label: { byText: true }, timing: { noBrain: true }, rewrite: "返信→estimate_sheet@promise:estimate",
  before: [{ act: "aix:property_send", h: 30 }], blocks: { empty: ["aixHistory", "aixCatalog"], chars: { customerState: 10 }, customerStage: "first" },
  brainPhase: "viewing", after: [{ act: "aix:estimate_sheet", h: 5 }], dictGaps: [],
};
const steps: Array<[string, Partial<AixMissInput>]> = [
  ["H7", {}], ["H8", { label: {} }], ["H6", { timing: {} }], ["H2", { rewrite: null }],
  ["H1", { blocks: { empty: ["aixCatalog"], chars: { customerState: 10, aixHistory: 9 }, customerStage: "first" } }],
  ["H3", { blocks: { empty: [], chars: { customerState: 10, aixHistory: 9, aixCatalog: 9 }, customerStage: "first" } }],
  ["H5", { brainPhase: "hearing" }], ["H4", { after: [{ act: "reply:answer", h: 5 }] }],
];
let cur: AixMissInput = sink;
for (const [want, patch] of steps) { cur = { ...cur, ...patch }; const r = run(cur); t(`網の順: ${want} が主（${r.why}）`, r.cause === want); }
const allHits = run(sink).hits.map((h) => h.layer);
t("当たった層を網の順に全部残す", JSON.stringify(allHits) === JSON.stringify(["H7", "H8", "H6", "H2", "H1", "H3"]) && MISS_NET_ORDER[0] === "H7");

console.log("■ 地図を変えると読みが変わる（自己点検・手で書いた表でない）");
const rev = aixStationsOf(ROUTE_NODES, [...MAIN_ROUTE].reverse());
const fwd = run({ ...base, kind: "other", staffAix: ["property_check_result"], after: [{ act: "aix:estimate_sheet", h: 30 }] });
const bwd = run({ ...base, kind: "other", staffAix: ["property_check_result"], after: [{ act: "aix:estimate_sheet", h: 30 }] }, { stations: rev });
t("本線を逆にすると skip が skip でなくなる", fwd.directionSub === "skip" && !bwd.directionSub.startsWith("skip"));

console.log("■ 呼ぶ側の口");
t("aixKeyOf: ピッカー・aix: を外す／返信・unknown は null", aixKeyOf("aix:property_check_result/mgmt_move_in") === "property_check_result" && aixKeyOf("reply:promise") === null && aixKeyOf("aix:unknown") === null && aixKeyOf("返信") === null);
const pr = parseRewrite("返信→viewing_invite@signal:x_y");
t("parseRewrite: 返信は null・決まりの名前", pr?.llm === null && pr?.fin === "viewing_invite" && pr?.by === "signal:x_y" && parseRewrite(null) === null && parseRewrite("abc") === null);
t("missKindOf: 4つの組", missKindOf("aix:estimate_sheet", "aix:property_check_result") === "other" && missKindOf("aix:property_send", "aix:property_recommendation") === null
  && missKindOf("aix:estimate_sheet", "reply:answer") === "not_pressed" && missKindOf("reply:promise", "aix:estimate_sheet") === "unexpected" && missKindOf("reply:promise", "reply:answer") === null);
const ln = labelFromNoise(["pair", "style_writer", "aix_no_press"]);
t("labelFromNoise: 書き手の推定は層にしない", ln.pair === true && ln.noPress === true && ln.unknownAix === false && !("styleWriter" in ln));
const dx = labelFromWatch("not_pressed", "same", { reason: "exact" }).label;
t("labelFromWatch: 下書きの文がそのまま（same exact）→ draftSame（AIX の印の揺れにしない）", dx.draftSame === true && dx.byText === false);
t("labelFromWatch: 確認の宣言・見積の宣言を文で → byText", labelFromWatch("not_pressed", "same_meaning", { reason: "aix_ack_by_text" }).label.byText === true && labelFromWatch("not_pressed", "same_meaning", { reason: "aix_estimate_by_text_v2" }).label.byText === true);
const vh = labelFromWatch("not_pressed", "same", { reason: "same_via_mapping", should_be: { key: "estimate_sheet", via: "hand", match: "true" } }).label;
t("labelFromWatch: 手書きが同じ意味 → viaHand（byText にしない）", vh.viaHand === true && vh.byText === false);
t("labelFromWatch: 押し間違いで同じ → misPress", labelFromWatch("other", "same", { reason: "same_via_mapping", should_be: { key: "x", via: "mis_press", match: true } }).label.misPress === true);
t("labelFromWatch: 別のボタン＋下書きの文 → draftSame", labelFromWatch("other", "same", { reason: "exact" }).label.draftSame === true);
t("labelFromWatch: 窓の中・同じ系統・押し間違いは draftSame にしない", [labelFromWatch("other", "same_meaning", { reason: "aix_in_window" }), labelFromWatch("other", "same_meaning", { reason: "aix_same_family_v2" }), labelFromWatch("other", "same", { reason: "same_via_mapping", should_be: { key: "x", via: "mis_press", match: true } })].every((v) => !v.label.draftSame));
t("labelFromWatch: 返信＋AIX の組 → pair", labelFromWatch("unexpected", "same_meaning", { reason: "text_same_plus_aix" }).label.pair === true && labelFromWatch("unexpected", "partial", { reason: "text_plus_aix" }).label.pair === true);
const hd = labelFromWatch("not_pressed", "different", { reason: "aix_but_text", should_be: { key: "estimate_sheet/x", via: "hand", match: "false" } });
t("labelFromWatch: 手書きがブレインと違う AIX → staffHandAix・印の揺れにしない", hd.staffHandAix === "estimate_sheet" && Object.values(hd.label).every((v) => !v));
t("labelFromWatch: 判定 different の素の外れは印なし", Object.values(labelFromWatch("other", "different", { reason: "aix_other" }).label).every((v) => !v));
t("labelFromWatch: 手書きがブレインと一致（match）の時は staffHandAix を渡さない（viaHand の印だけ）", labelFromWatch("not_pressed", "same", { reason: "same_via_mapping", should_be: { key: "estimate_sheet", via: "hand", match: true } }).staffHandAix === null);
t("aixKeysInSteps: ボタン名から鍵（「（」の前でも）", JSON.stringify(aixKeysInSteps(["Step1（今すぐ）: 確認の約束を返す", "Step2: AIX【物件確認した】で結果を送る", "Step3: AIX【見積書送る】へ・AIX【物件確認した（募集状況）】"])) === JSON.stringify(["property_check_result", "estimate_sheet"]));
t("aixKeysInSteps: 知らない名前・形でない物は空", aixKeysInSteps(["AIX【知らないボタン】"]).length === 0 && aixKeysInSteps(null).length === 0 && aixKeysInSteps({}).length === 0);
t("段の順は customer-state の段（見送りを除く）と同じ", JSON.stringify(STAGE_ORDER) === JSON.stringify(Object.keys(STAGE_LABEL).filter((s) => s !== "dropped")));

console.log("■ 行き過ぎの見張り（月ごとの 先へ出すぎ／遅れ）");
const fr = (at: string, brain: string, firstAix: string | null, directionSub: string) => ({ at, brain, firstAix, directionSub });
const flips = flipByMonth([
  fr("2026-09-10T03:00:00Z", "property_check_result", "estimate_sheet", "behind"),
  fr("2026-09-20T03:00:00Z", "property_check_result", "estimate_sheet", "behind"),
  fr("2026-11-05T03:00:00Z", "estimate_sheet", "property_check_result", "skip"),
  fr("2026-11-06T03:00:00Z", "estimate_sheet", "property_check_result", "skip_back"),
  fr("2026-11-07T03:00:00Z", "estimate_sheet", "property_check_result", "skip_quiet"),
  fr("2026-11-08T03:00:00Z", "estimate_sheet", "property_check_result", "early"),
  fr("2026-11-09T03:00:00Z", "estimate_sheet", "viewing_invite", "skip"),
  fr("2026-09-30T16:00:00Z", "property_check_result", "estimate_sheet", "behind"),
], "estimate_sheet", "property_check_result");
t("月ごと: 9月は遅れ 2・JST で10月に入る番は10月・11月は skip の形 3（early と別の組は数えない）", JSON.stringify(flips) === JSON.stringify([{ month: "2026-09", ahead: 0, lag: 2 }, { month: "2026-10", ahead: 0, lag: 1 }, { month: "2026-11", ahead: 3, lag: 0 }]));
t("見張りの1行はボタン名と月ごとの数", flipLine([fr("2026-11-05T03:00:00Z", "estimate_sheet", "property_check_result", "skip")], "estimate_sheet", "property_check_result").includes("2026-11 先へ 1・遅れ 0"));
t("見張りの1行: 該当なし", flipLine([], "estimate_sheet", "property_check_result").endsWith("該当なし"));

console.log("■ 自己点検（全部の印・壊れた印）");
const bad = marks.flatMap((x, i) => checkMissMark(x).map((p) => `#${i} ${p}`));
t(`この試験で作った印 ${marks.length} 個は全部点検を通る${bad.length ? `（${bad.slice(0, 3).join(" / ")}）` : ""}`, bad.length === 0);
const broken: AixMissMark = { ...marks[0], cause: "H4", direction: "same_dest", hits: [{ layer: "H4", sub: "quiet" }, { layer: "H7", sub: "by_text" }] };
const probs = checkMissMark(broken);
t("壊れた印（順が逆・原因と軸の食い違い）を止める", probs.includes("当たった層が網の順でない") && probs.includes("原因 H4 なのに行き先が違うでない"));
// 点検の1行ずつに、それだけが壊れた印を当てる（点検の行を消すと、ここで止まる）
const brk = (o: Partial<AixMissMark>): string[] => checkMissMark({ ...marks[0], cause: "H5", causeSub: "early", direction: "same_dest", directionSub: "early", hits: [{ layer: "H5", sub: "early" }], unseen: [], repeatSeen: null, ...o });
t("壊れていない形の印は点検を通る（下の壊し方の土台）", brk({}).length === 0);
t("壊れた印: 原因が最初に当たった層でない", brk({ hits: [{ layer: "H6", sub: "x" }, { layer: "H5", sub: "early" }] }).includes("原因が最初に当たった層でない"));
t("壊れた印: 当たりが無いのに原因がある", brk({ hits: [] }).includes("原因が最初に当たった層でない"));
t("壊れた印: 原因 H5 なのに行き先が違う", brk({ direction: "other_dest", directionSub: "elsewhere", hits: [{ layer: "H5", sub: "early" }, { layer: "H4", sub: "elsewhere" }] }).includes("原因 H5 なのに行き先が合うでない"));
t("壊れた印: 行き先が合うのに H5 が無い", brk({ cause: "H6", causeSub: "x", hits: [{ layer: "H6", sub: "x" }] }).includes("行き先が合うのに H5 の当たりが無い"));
t("壊れた印: 行き先が違うのに H4 が無い", brk({ cause: "unknown", causeSub: "", direction: "other_dest", directionSub: "quiet", hits: [] }).includes("行き先が違うのに H4 の当たりが無い"));
t("壊れた印: 当たった層が見ていない層にもある", brk({ unseen: ["H5"] }).includes("当たった層が見ていない層にもある"));
t("壊れた印: repeat でない番に aixHistory の印", brk({ repeatSeen: "seen" }).includes("repeat の番だけに aixHistory の印を付ける"));
t("壊れた印: repeat の番に aixHistory の印が無い", brk({ causeSub: "repeat", directionSub: "repeat", hits: [{ layer: "H5", sub: "repeat" }] }).includes("repeat の番だけに aixHistory の印を付ける"));
t("壊れた印: 網に無い原因・3つに無い行き先", (() => { const p = brk({ cause: "H9" as unknown as AixMissMark["cause"], direction: "sideways" as unknown as AixMissMark["direction"], hits: [] }); return p.includes("原因の層が網に無い: H9") && p.includes("どう外れたかの値が3つに無い: sideways"); })());
t("どう外れたかは全部の印に3つのどれか", marks.every((x) => x.direction === "same_dest" || x.direction === "other_dest" || x.direction === "unknown"));

// 2027-01-01 作業員W1（#2217）: AIX の種類によらない網を外れの層（app/lib/miss-layer）と一致の番の比べに渡す口。aixMissLayerOf と同じ関数で同じ順
console.log("■ 種類によらない網（conditionNetsOf・#2217）");
{
  const NETS = new Set(["H8", "H2", "H1", "H3"]);
  const xs: AixMissInput[] = [
    { kind: "other", brainAix: "estimate_sheet", staffAix: ["viewing_invite"], timing: { noBrain: false, stale: true, afterStaff: true }, blocks: { empty: ["aixHistory", "sentProps", "aixCatalog"], chars: {}, customerStage: "viewed" }, before: [{ act: "aix:property_send", h: 30 }], brainPhase: "proposal", dictGaps: ["picker:x"] },
    { kind: "not_pressed", brainAix: "property_check_result", timing: null, blocks: null, before: null },
    { kind: "unexpected", brainAix: null, staffAix: ["estimate_sheet"], ...seenAll, timing: { noBrain: true } },
  ];
  t("aixMissLayerOf の網（H8・H2・H1・H3）の当たりと同じ物が同じ順で出る（動きは前と同じ）", xs.every((x) => JSON.stringify(aixMissLayerOf(x).hits.filter((h) => NETS.has(h.layer))) === JSON.stringify(conditionNetsOf(x).hits)));
  t("見ていない層も網の分は同じ", xs.every((x) => JSON.stringify(aixMissLayerOf(x).unseen.filter((u) => NETS.has(u))) === JSON.stringify(conditionNetsOf(x).unseen)));
  const bl = { empty: ["sentProps", "companyFacts", "propertySearch"], chars: { customerState: 10 } as Readonly<Record<string, number>>, customerStage: "hearing" };
  const cut = (factKinds: string[] | null | undefined, b = bl) => conditionNetsOf({ timing: {}, blocks: b, before: [], factKinds }).hits.filter((h) => h.sub.startsWith("fact_cut:")).map((h) => h.sub);
  t("事実の種類の塊が全部空 → fact_cut:<種類>", JSON.stringify(cut(["money", "property"])) === JSON.stringify(["fact_cut:money", "fact_cut:property"]));
  t("塊の1つに中身があれば切れていない", cut(["money"], { ...bl, empty: ["sentProps"], chars: { companyFacts: 40 } }).length === 0);
  t("記録に無い塊（absent）は空と読まない", cut(["money"], { empty: [], chars: {}, customerStage: "hearing" }).length === 0);
  t("名前と日時は塊に結ばない（推測で結ばない）", cut(["name", "datetime"]).length === 0 && FACT_KIND_BLOCKS.name == null && FACT_KIND_BLOCKS.datetime == null);
  t("factKinds を渡さない AIX の道には fact_cut が出ない", cut(undefined).length === 0 && !marks.some((m) => m.hits.some((h) => h.sub.startsWith("fact_cut:"))));
  t("前の手を見ていなくても事実で当たった番は H2 を見ていないにしない", (() => { const r = conditionNetsOf({ timing: {}, blocks: bl, before: null, factKinds: ["money"] }); return r.hits.some((h) => h.sub === "fact_cut:money") && !r.unseen.includes("H2"); })());
  t("前の手も事実も無い番は H2 を見ていない", conditionNetsOf({ timing: {}, blocks: bl, before: null }).unseen.includes("H2"));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
