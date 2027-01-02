// scripts/lib/miss-layer-exam.ts — 試験の答案 → 外れの層の入力（台帳 #2217・純関数・DB/LLM なし・答案の文は出さない）
//
// 2027-01-01 作業員W1（統括役 01/01 の答え＝ア・app/lib/miss-layer の書面）: 本番（scripts/lib/miss-layer-prod）と同じ層・同じ印の名前で、試験の答案に残っている物だけで付ける。
//   合格の答案も同じ印を付ける（比べの側）。層ごとの材料と印:
//   外す（正解の揺れ）… 試験の材料の欠け（matGap＝凍らせた DB の写しで読めなかった鍵の数 > 0・brain-exam の keyedMissOf）exam_material_gap＝試験の形の外れ
//   判断が届かない（時間）… 試験は判断を待って解く（時間で届かない道が無い）＝見た・当たりなし
//   駅 … 問題の段（spec.station＝その番の customer-state の段）とブレインの段（trace.checkpoint_stage）を H3（phaseNet）で比べる phase_ahead／behind＝駅×使う。
//        表の行を読んだ時（夜だけ・spec.conv と spec.at で本番と同じ結び）は 駅が無い no_station・段と地図の駅が違う sg_differs＝駅×持つ も同じに見る
//   木 … 表の行と今の木を読んだ時だけ（本番と同じ treeFlagsOf・木の印は答案の material_marks）
//   部品の届き … part-reach（答案の material_marks から examTurnOf）: 印があるのに届いていない部品＝<部品>×届く
//   出口・書き手 … ブレインの素の答え（essence）は正解なのに最後の道（path）が外れ exit_rewrite＝出口×反映・道は正解なのに依頼の答え・言ってはいけない事・下書きで外れ
//        writer＝書き手×反映（scripts/lib/exam-miss-layer の writer と同じ線）
//   考え方 … part-reach の (a): 届いた部品の勧めをブレインが使わず（used false）、勧めの一手が正解の道（accept）に入る unused:<部品>＝<部品>×使う
//   自己申告（brain.material_missing）は注だけ（試験も 合格 33%・不合格 48%＝原因の印にならない）
import { conditionNetsOf } from "../../app/lib/aix-miss-layer";
import { missLayerOf, type LayerFlag, type MissLayerId, type MissLayerInput, type MissLayerMark } from "../../app/lib/miss-layer";
import { partReachOf } from "../../app/lib/part-reach";
import { sameStation } from "../../app/lib/route-record";
import { STAGE_NODES_OF } from "../../app/lib/apply-route-map";
import type { CustomerStage } from "../../app/lib/customer-state";
import { examTurnOf, type ExamRow } from "./exam-part-reach";
import { linkTableRow, mapTreeStageOf, netFlagsOf, partFlagsOf, treeFlagsOf, type ProdTableRow, type ProdTree } from "./miss-layer-prod";
import { DIRECTION_AFTER_APPLY } from "./turn-backdata";

/** 答案の1行（読む欄だけ） */
export type ExamMissRow = ExamRow & {
  error?: unknown;
  path?: { ok?: boolean | null; code?: string | null } | null;
  essence?: { ok?: boolean | null; code?: string | null } | null;
  score?: { pass?: boolean | null; path?: boolean | null } | null;
  matGap?: number | null;
  trace?: { checkpoint_stage?: unknown } | null;
};
/** 問題（spec.json の要る欄だけ） */
export type ExamSpecLite = { id: string; conv?: string | null; at?: string | null; station?: string | null; accept?: readonly string[] | null };

const s0 = (v: unknown): string => String(v ?? "").trim();

/**
 * 問題の駅（spec.station＝地図の駅の id）→ customer-state の段（H3 の段の比べに渡す）。その駅を持つ段のうち駅の数が一番少ない段（一番細かい段）。
 *   例 proposing は searching と proposing の両方にある → proposing（駅1つ）。駅を持つ段が無い駅は null（段の比べは見ていない）
 */
export function stageOfStation(node: string | null | undefined): CustomerStage | null {
  const n = s0(node);
  if (!n) return null;
  const cands = (Object.entries(STAGE_NODES_OF) as Array<[CustomerStage, readonly string[]]>).filter(([, xs]) => xs.includes(n)).sort((a, b) => a[1].length - b[1].length);
  return cands[0]?.[0] ?? null;
}

/** 勧めの一手（part-reach の rec: ""＝返信・"aix:*"＝何かの AIX・"a+b"＝AIX の鍵の頭）が正解の道に入るか（正解の道が無い問題は null） */
export function recInAccept(rec: string | null, accept: readonly string[] | null | undefined): boolean | null {
  if (rec == null) return null;
  const xs = (accept ?? []).map(s0).filter(Boolean);
  if (!xs.length) return null;
  if (rec === "") return xs.some((a) => a.startsWith("返信") || a.startsWith("2段"));
  const aix = xs.filter((a) => a.startsWith("AIX")).map((a) => a.replace(/^AIX:?/, ""));
  if (rec === "aix:*") return aix.length > 0;
  const heads = rec.split("+").filter(Boolean);
  return aix.some((k) => heads.some((h) => k.startsWith(h)));
}

export type ExamBuildOpts = { table?: ReadonlyMap<string, readonly ProdTableRow[]> | null; tree?: ProdTree | null };
/** 1行の入力（純関数）。合否の無い行・誤りの行は null（数えない） */
export function examMissLayerInputOf(r: ExamMissRow, spec: ExamSpecLite | null, o: ExamBuildOpts = {}): MissLayerInput | null {
  const pass = r.score?.pass;
  if (r.error || !r.brain || (pass !== true && pass !== false)) return null;
  const flags: LayerFlag[] = [], seen: MissLayerId[] = ["no_decision"], notes: string[] = [];
  if (Number(r.matGap ?? 0) > 0) flags.push({ layer: "set_aside", sub: "exam_material_gap", part: "試験", stage: null });
  // 駅（段の比べ・表の行は夜だけ）
  const cs = s0(spec?.station) || null;
  const bp = s0(r.trace?.checkpoint_stage) || null;
  const nets = conditionNetsOf({ customerStage: stageOfStation(cs), brainPhase: bp, before: null, blocks: null, timing: {} });
  flags.push(...netFlagsOf(nets.hits.filter((h) => h.layer === "H3")).flags);
  if (!nets.unseen.includes("H3")) seen.push("station");
  const row = o.table && spec?.conv && spec.at ? linkTableRow({ conversation_id: spec.conv, customer_turn_at: spec.at }, o.table) : null;
  const mtk = r.brain.material_marks && typeof r.brain.material_marks === "object" ? Object.keys(r.brain.material_marks as Record<string, unknown>) : [];
  if (!o.table) notes.push("table_not_read");
  else if (!row) notes.push("table_unlinked");
  else if (row.direction === DIRECTION_AFTER_APPLY) { seen.push("station"); notes.push("after_apply"); }
  else {
    seen.push("station");
    if (!row.station) flags.push({ layer: "station", sub: "no_station", part: "駅", stage: "has" });
    else {
      if (cs && sameStation(row.station, cs) === false) flags.push({ layer: "station", sub: "sg_differs", part: "駅", stage: "has" });
      // 2027-01-02 #2289: その番の木の1行の段（答案の flow_marks.mtt か木の印・off の脚は注 tree_switch_off だけ＝型にしない）
      const fm = r.brain.flow_marks && typeof r.brain.flow_marks === "object" ? (r.brain.flow_marks as Record<string, unknown>) : null;
      if (o.tree) { const tf = treeFlagsOf(row, o.tree, mtk, mapTreeStageOf(mtk, fm?.mtt)); flags.push(...tf.flags); notes.push(...tf.notes); if (tf.seen) seen.push("tree"); }
      else notes.push("tree_not_read");
    }
  }
  // 部品の届き・考え方（part-reach）
  if (mtk.length || r.brain.material_marks) seen.push("parts");
  flags.push(...partFlagsOf(partReachOf(examTurnOf(r)), (rec) => recInAccept(rec, spec?.accept)));
  // 出口・書き手
  const pathOk = r.path?.ok === true || r.score?.path === true;
  if (r.path || r.essence) seen.push("exit_writer");
  if (r.essence?.ok === true && r.path?.ok === false) flags.push({ layer: "exit_writer", sub: "exit_rewrite", part: "出口", stage: "reflected" });
  else if (pathOk && pass === false) flags.push({ layer: "exit_writer", sub: "writer", part: "書き手", stage: "reflected" });
  const mm = r.brain.material_missing;
  if (Array.isArray(mm) && mm.some((x) => s0(x))) notes.push("self_report_mm");
  return { ok: pass === true, flags, seen: [...new Set(seen)], notes: [...new Set(notes)] };
}

export function examMissLayerOf(r: ExamMissRow, spec: ExamSpecLite | null, o: ExamBuildOpts = {}): MissLayerMark | null {
  const x = examMissLayerInputOf(r, spec, o);
  return x ? missLayerOf(x) : null;
}

/**
 * 読む答案のファイル（純関数）: 本物の外れの表の main の組（rt-main-MMDD-<部分>.jsonl・今の main のブレイン）の一番新しい晩（night を名指しすればその晩）。
 *   無ければ days 日の内の全部の答案（scripts/audit-exam-miss-layer と同じ）。on の組・スイッチの対は混ぜない（今の本番のブレインの外れを数える）
 */
export type ExamResultFile = { name: string; mtimeMs: number };
export function examMissFilesOf(files: readonly ExamResultFile[], o: { night?: string | null; days?: number; nowMs: number }): { night: string | null; names: string[] } {
  const re = /^rt-main-(\d{4}[a-z]?)-([a-z])\.jsonl$/;
  const by = new Map<string, { names: string[]; t: number }>();
  for (const f of files) {
    const m = f.name.match(re);
    if (!m) continue;
    const g = by.get(m[1]) ?? { names: [], t: 0 };
    g.names.push(f.name); g.t = Math.max(g.t, f.mtimeMs);
    by.set(m[1], g);
  }
  const pick = o.night ? (by.has(o.night) ? [o.night, by.get(o.night)!] as const : null) : [...by.entries()].sort((a, b) => b[1].t - a[1].t)[0] ?? null;
  if (pick) return { night: pick[0], names: [...pick[1].names].sort() };
  if (o.night) return { night: o.night, names: [] };
  const since = o.nowMs - (o.days ?? 3) * 86_400_000;
  return { night: null, names: files.filter((f) => f.name.endsWith(".jsonl") && f.mtimeMs >= since).map((f) => f.name).sort() };
}
