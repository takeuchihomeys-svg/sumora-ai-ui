// scripts/lib/__tests__/viewing-arrange-stage.test.ts — 内覧調整の駅を内覧の流れの段で分けて数える（台帳 #1730 B・2026-12-25 作業員W1）の試験（合成の番だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/viewing-arrange-stage.test.ts（リポジトリの根から）
// 見る物: 段の分け（誘う前／誘った・日はまだ／日が決まった／駅の先）・案の腕の候補・一律の済んだら外す・候補と実際の手の当て方（返信は候補が空の時だけ）・
//   その番の最初の AIX の読み・直る／壊すの数え方（壊す＝ブレインが合っていた番だけ）・本番の段の名簿と地図の候補が変わったら止まる・夜の台本の形
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageGroupOf, armCandidatesOf, doneDropCandidatesOf, candidatesHit, firstStaffActOf, tallyArrange, topActs, STAGE_GROUPS, REPLY_ACT, type ArrangeRow } from "../viewing-arrange-stage";
import { aixKeyOf } from "../../../app/lib/aix-miss-layer";
import { ROUTE_NODES } from "../../../app/lib/apply-route-map";
import type { ViewingFlowStage } from "../../../app/lib/viewing-flow";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, info?: unknown) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}${info === undefined ? "" : ` ${JSON.stringify(info).slice(0, 300)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const VI = "viewing_invite", MP = "meeting_place";
const UNION = [VI, MP];

// ── 段の分け
t("段の分け: none・wished＝誘う前／proposing＝誘った・日はまだ／date_agreed＝日が決まった／confirmed・done＝駅の先",
  stageGroupOf("none") === "誘う前" && stageGroupOf("wished") === "誘う前" && stageGroupOf("proposing") === "誘った・日はまだ" && stageGroupOf("date_agreed") === "日が決まった" && stageGroupOf("confirmed") === "駅の先" && stageGroupOf("done") === "駅の先");
{
  const u = /export type ViewingFlowStage =([^;]*);/.exec(src("app/lib/viewing-flow.ts"));
  const stages = u ? [...u[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]) : [];
  t("本番の段の名簿（viewing-flow の ViewingFlowStage）は今の6つ・全部が4つの組のどれかに入る（段が増えたら組を決め直す）",
    stages.join(",") === "none,wished,proposing,date_agreed,confirmed,done" && stages.every((s) => (STAGE_GROUPS as readonly string[]).includes(stageGroupOf(s as ViewingFlowStage))), stages);
}

// ── 案の腕の候補
t("腕: 誘う前は内覧日調整", armCandidatesOf("none", null).join() === VI && armCandidatesOf("wished", null).join() === VI);
t("腕: 誘った・日はまだ は、段の次が内覧日調整の時だけ内覧日調整（ほかは返信＝空）", armCandidatesOf("proposing", VI).join() === VI && armCandidatesOf("proposing", null).length === 0);
t("腕: 日が決まった は待ち合わせ（今回の返事が無くても）", armCandidatesOf("date_agreed", null).join() === MP && armCandidatesOf("date_agreed", MP).join() === MP);
t("腕: 駅の先は候補なし", armCandidatesOf("confirmed", null).length === 0 && armCandidatesOf("done", MP).length === 0);

// ── 一律の済んだら外す
t("済んだら外す: 前に内覧日調整を送っていたら和から内覧日調整を外す", doneDropCandidatesOf(true, UNION).join() === MP);
t("済んだら外す: 送っていなければ和のまま（写しを返す）", (() => { const r = doneDropCandidatesOf(false, UNION); return r.join() === UNION.join() && r !== UNION; })());

// ── 候補と実際の手
t("候補の当て方: AIX は候補にあれば合う", candidatesHit([VI], `aix:${VI}`) && !candidatesHit([MP], `aix:${VI}`));
t("候補の当て方: 返信は候補が空の時だけ合う", candidatesHit([], REPLY_ACT) && !candidatesHit([VI], REPLY_ACT));
t("候補の当て方: 候補が空なら AIX は合わない", !candidatesHit([], `aix:${VI}`));

// ── その番の最初の AIX
t("最初の AIX: at の順で一番早い物", firstStaffActOf([{ at: "2026-12-20T05:00:00Z", aix_type: MP }, { at: "2026-12-20T04:00:00Z", aix_type: VI }], null, aixKeyOf) === `aix:${VI}`);
t("最初の AIX: at が無ければ verdict_detail の並びの先頭（aix: の頭は外す）", firstStaffActOf([], [`aix:${MP}`, VI], aixKeyOf) === `aix:${MP}`);
t("最初の AIX: at の無い staff_aix だけでも拾う", firstStaffActOf([{ aix_type: VI }], null, aixKeyOf) === `aix:${VI}`);
t("最初の AIX: 何も押していなければ返信", firstStaffActOf(null, [], aixKeyOf) === REPLY_ACT && firstStaffActOf([{ at: "x", aix_type: "" }], null, aixKeyOf) === REPLY_ACT);
t("最初の AIX: 返信の印（reply:）は AIX に数えない", firstStaffActOf([], ["reply:invite_viewing"], aixKeyOf) === REPLY_ACT);

// ── 直る・壊す（合成の5番）
const row = (stage: ViewingFlowStage, currentReply: string | null, vfNext: "viewing_invite" | "meeting_place" | null, brain: string, actual: string, invitedBefore: boolean, writer = "竹内さん", currentWish = false): ArrangeRow =>
  ({ stage, currentReply, currentWish, vfNext, brain, actual, invitedBefore, writer });
const rows: ArrangeRow[] = [
  row("proposing", "none", null, `aix:${VI}`, REPLY_ACT, true),          // 1 別の質問の番にもう1回誘った（外れ）→ 段の次・腕は返信で直る
  row("proposing", "day_only", VI, `aix:${VI}`, `aix:${VI}`, true),      // 2 日だけ返った番のもう1回の誘い（竹内さんの正しい手）→ 一律に外すと壊す
  row("date_agreed", "date_time", MP, `aix:${VI}`, `aix:${MP}`, true),   // 3 日が決まったのに誘った（外れ）→ 3つとも直る
  row("wished", null, VI, `aix:${VI}`, `aix:${VI}`, false, "従業員", true), // 4 誘う前の誘い（当たり）
  row("date_agreed", "none", null, `aix:${MP}`, `aix:${MP}`, true),      // 5 日が決まった後の待ち合わせ（当たり）→ 段の次（null）は壊す・腕は壊さない
];
{
  const g = tallyArrange(rows, UNION, (r) => stageGroupOf(r.stage));
  const p = g.get("誘った・日はまだ")!, d = g.get("日が決まった")!, w = g.get("誘う前")!;
  t("誘った・日はまだ: 2番・ブレイン 1・段の次 2（直る 1）・腕 2（直る 1）・済んだら外す 0（壊す 1）・和に有る 1",
    p.n === 2 && p.brainHit === 1 && p.vfHit === 2 && p.vfFix === 1 && p.vfBreak === 0 && p.armHit === 2 && p.armFix === 1 && p.dropHit === 0 && p.dropFix === 0 && p.dropBreak === 1 && p.unionHas === 1, p);
  t("日が決まった: 段の次 1（直る 1・壊す 1）・腕 2（直る 1・壊す 0）・済んだら外す 2（直る 1）",
    d.n === 2 && d.vfHit === 1 && d.vfFix === 1 && d.vfBreak === 1 && d.armHit === 2 && d.armFix === 1 && d.armBreak === 0 && d.dropHit === 2 && d.dropFix === 1 && d.dropBreak === 0, d);
  t("誘う前: 当たりの番は直るも壊すも0", w.n === 1 && w.brainHit === 1 && w.vfFix + w.vfBreak + w.armFix + w.armBreak + w.dropFix + w.dropBreak === 0, w);
  t("実際の手・ブレインの手の数を鍵ごとに持つ", p.actual[REPLY_ACT] === 1 && p.actual[`aix:${VI}`] === 1 && p.brain[`aix:${VI}`] === 2, p);
  t("自己点検: 壊すはブレインが合っていた番だけ（外れの番で候補が外れても壊すに数えない）",
    [...tallyArrange([row("proposing", "none", null, `aix:${MP}`, `aix:${VI}`, true)], UNION, () => "x").values()].every((x) => x.vfBreak === 0 && x.armBreak === 0 && x.dropBreak === 0 && x.vfFix === 0));
  t("自己点検: 直るは候補がブレインの外れの手を持たない時だけ（和のまま＝両方持つなら直らない）",
    [...tallyArrange([row("wished", null, VI, `aix:${MP}`, `aix:${VI}`, false)], UNION, () => "x").values()].every((x) => x.dropHit === 1 && x.dropFix === 0 && x.armFix === 1));
}
t("多い順の上位: aix: を外し・数の多い順・同数は名の順", topActs({ [REPLY_ACT]: 3, [`aix:${MP}`]: 3, [`aix:${VI}`]: 5 }) === `${VI} 5・${MP} 3・${REPLY_ACT} 3`, topActs({ [REPLY_ACT]: 3, [`aix:${MP}`]: 3, [`aix:${VI}`]: 5 })); // 入れた順（返信が先）と名の順が違う形で同数の並びを見る

// ── 地図の今の候補（案の腕は内覧日調整と待ち合わせの2つを前提にする）
t("地図の viewing_arrange の候補は内覧日調整と待ち合わせの2つ（変わったら案の腕を見直す）", ROUTE_NODES.viewing_arrange.next.aix.length === 2 && ROUTE_NODES.viewing_arrange.next.aix.includes(VI) && ROUTE_NODES.viewing_arrange.next.aix.includes(MP), ROUTE_NODES.viewing_arrange.next.aix);

// ── 夜の台本の形
{
  const s = src("scripts/audit-viewing-arrange-stage.ts");
  t("台本: 行動台帳を番の時刻で作り直し、内覧の流れと段の次の AIX を本番の関数から使う", ["loadCustomerStateInput", "buildActionLedger", "viewingFlowNextAix", "ROUTE_NODES.viewing_arrange.next.aix", "tallyArrange", "firstStaffActOf", "now: cut"].every((k) => s.includes(k)));
  t("台本: 駅は判断の digest.ar（viewing_arrange|）で選ぶ", s.includes('.like("digest->>ar", "viewing_arrange|%")'));
  t("台本: 昼（JST 8〜22時）は読まない・--force-day で外す", /h >= 8 && h < 22/.test(s) && s.includes("--force-day"));
  t("台本: YUMA（竹内さんの試しの会話）は数えない（判断と番の両方から外す）", (s.match(/conversation_id !== YUMA_CONV/g) ?? []).length >= 2);
  const logs = s.split(/\r?\n/).filter((l) => /console\.(log|error)\(/.test(l));
  const BAD = /\.text\b|\.label\b|\.slots\b|\.requested\b|\.askedDay\b|property_name|focusName/;
  t("台本: 出す行に本文・日付の文・物件名を入れない（段と返事の形の名だけ）", logs.length > 5 && logs.every((l) => !BAD.test(l)), logs.filter((l) => BAD.test(l)).map((l) => l.trim().slice(0, 80)));
  t("台本: DB に書かない（insert・upsert・update・delete が無い）", !/\.(insert|upsert|update|delete)\(/.test(s));
  // 竹内さんの全部の記録の組（--full-record）の配線
  t("台本（全部の記録）: --full-record で W2 の表の駅 viewing_arrange・分かれ道なし・範囲の中の番だけを選ぶ", s.includes('arg("full-record")') && s.includes('t.station === "viewing_arrange" && !t.branch && t.scope === "in"'));
  t("台本（全部の記録）: 会話は頭8字から1つに決まる物だけ（conv-prefix）・YUMA の頭は外す", s.includes('from "./lib/conv-prefix"') && s.includes("convIdsByPrefix(sb, at.map((t) => t.conv))") && s.includes("at.filter((t) => pr.ids.has(t.conv))") && s.includes("t.conv !== YUMA_CONV.slice(0, 8)"));
  t("台本（全部の記録）: 竹内さんの最初の通の5秒前で切る・ブレインの手は無い（直る・壊すの列を出さない）", s.includes("Date.parse(t.at) - 5_000") && s.includes("brain: NO_BRAIN") && s.includes("report(recs, unreadable, !FULL_DIR,") && /:\s*withBrain\s*\?\s*`/.test(s));
  t("台本（全部の記録）: 照合の印に W2 の表の agree を持ち、印ごとの和に有るを出す", /aixVerdict: `agree:\$\{t\.agree \?\? "-"\}`/.test(s) && s.includes("tallyArrange(recs, UNION, (r) => r.aixVerdict)"));
}

console.log(`viewing-arrange-stage: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
