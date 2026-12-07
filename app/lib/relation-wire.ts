// app/lib/relation-wire.ts — 関係の地図（台帳 #878）の数を統括へつなぐ配線（作業員D・2026-12-01・統括役の決め・純関数・LLM/DB なし）
//   数え方は作業員L の relation-meters.ts（1字も変えない・行の形も L の relationMeterLine をそのまま使う）。ここは「どの欄をどこへ渡すか」だけ。
//   統括役の決めたつなぎ先（scripts/relation-subdivide.ts の RELATION_LINKS と同じ）:
//     ① 約束（守った・遅れ・期日過ぎ・まだ）      → 土台 n.promise・統括 conductor.our_side（こちら側の状態の「開いている約束」の行に足す・別の欄は作らない）
//     ② 返事の速さ                                → 土台 n.trust ・統括 conductor.focus（入口の統括の材料の1行）
//     ③ 深い質問の話題＋お客様の催促               → 土台 n.trust ・統括 conductor.focus
//     ④ 打った手と効き（手の後の最初の反応）       → 土台 n.appeal・統括 conductor.focus（書き手の訴求は作業員A の受け持ち＝ここではつながない）
//   渡すのは事実だけ（何をせよとは書かない・高い低いの重みは付けない＝重みは #878 ③ で成約の記録と照らして決める）。
//   スイッチは4本とも既定 off・段階で読む（switch-stage の名簿）。申込以降の会話には使わない（呼ぶ側で外す）。
//   駅の絞り: 12/01 夜に作業員A が本番の数で「どの駅で分かれるか」を見直す。それまでは全部の番（RELATION_STATIONS が null）。
//     絞る時は RELATION_STATIONS の該当の行を駅の名前の集合に差し替えるだけ（呼ぶ側は station を渡している）。
import type { LedgerEntry } from "./action-ledger";
import { trustMeterOf, actionEffectOf, relationMeterLine, type MeterMsg, type TrustMeter } from "./relation-meters";
import { stagedOn } from "./switch-stage";

type Env = Record<string, string | undefined>;
const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});

export type RelationPart = "promise" | "reply_speed" | "deep" | "effect";
/** スイッチの名前と印（material_marks の欄） */
export const RELATION_SWITCHES: Readonly<Record<RelationPart, { name: string; mark: string }>> = {
  promise: { name: "RELATION_PROMISE_LINE", mark: "relation_promise" },
  reply_speed: { name: "RELATION_REPLY_SPEED_LINE", mark: "relation_reply_speed" },
  deep: { name: "RELATION_DEEP_LINE", mark: "relation_deep" },
  effect: { name: "RELATION_EFFECT_LINE", mark: "relation_effect" },
};
export const RELATION_PARTS: readonly RelationPart[] = ["promise", "reply_speed", "deep", "effect"];
/** 4本とも既定 off（=on で入る・段階の表でも上がる） */
export const relationOn = (p: RelationPart, env: Env = envOf()) => stagedOn(RELATION_SWITCHES[p].name, env);

/** 駅の絞り（null＝全部の番）。12/01 夜の作業員A の見直しの数を見てから差し替える（駅の名前は apply-route-map の RouteNodeId） */
export const RELATION_STATIONS: Readonly<Record<RelationPart, ReadonlySet<string> | null>> = {
  promise: null, reply_speed: null, deep: null, effect: null,
};
export function relationStationAllowed(p: RelationPart, station: string | null | undefined, table: Readonly<Record<RelationPart, ReadonlySet<string> | null>> = RELATION_STATIONS): boolean {
  const s = table[p];
  if (!s) return true;
  return !!station && s.has(station);
}

const EMPTY_TRUST: TrustMeter = { promises: { kept: 0, late: 0, overdue: 0, open: 0 }, watch: { kept: 0, open: 0 }, chases: 0, replyMedianMin: null, replyN: 0, deepTopics: [] };
const HEAD = "【関係の数（事実だけ）】";

export type RelationWire = {
  /** こちら側の状態の「開いている約束」の行の後ろに付ける括弧書き（空＝付けない） */
  promiseTally: string;
  /** 入口の統括（重点）へ渡す事実の1行（空＝渡さない） */
  focusLine: string;
  /** 材料の印（欄ごとの字数・出した欄だけ） */
  marks: Partial<Record<string, number>>;
};

/**
 * 番ごとの配線（純関数）。on は欄ごとの入り切り（スイッチ×駅の絞りの答え）。entries は行動台帳（action-ledger の entries）、msgs は今の番までの通。
 *   on が全部 false なら数えもしない（off の番は1字も変わらない）。
 */
export function relationWireOf(i: { entries: readonly LedgerEntry[]; msgs: readonly MeterMsg[]; nowMs: number; on: Readonly<Record<RelationPart, boolean>> }): RelationWire {
  const out: RelationWire = { promiseTally: "", focusLine: "", marks: {} };
  if (!RELATION_PARTS.some((p) => i.on[p])) return out;
  const t = trustMeterOf({ entries: i.entries, msgs: i.msgs, nowMs: i.nowMs });
  if (i.on.promise) {
    const l = relationMeterLine({ ...EMPTY_TRUST, promises: t.promises, watch: t.watch }, []);
    if (l) { out.promiseTally = `（これまでの約束の数: ${l.slice(HEAD.length).replace(/^約束: /, "").replace(/｜/g, "／")}）`; out.marks[RELATION_SWITCHES.promise.mark] = out.promiseTally.length; }
  }
  const part: TrustMeter = { ...EMPTY_TRUST };
  if (i.on.reply_speed) { part.replyMedianMin = t.replyMedianMin; part.replyN = t.replyN; }
  if (i.on.deep) { part.deepTopics = t.deepTopics; part.chases = t.chases; }
  const fx = i.on.effect ? actionEffectOf({ entries: i.entries, msgs: i.msgs }) : [];
  out.focusLine = relationMeterLine(part, fx);
  if (out.focusLine) {
    // 印は欄ごと（その欄の字数）。行の形は L の relationMeterLine の「｜」区切り
    for (const seg of out.focusLine.slice(HEAD.length).split("｜")) {
      const p: RelationPart | null = seg.startsWith("返事の速さ") ? "reply_speed" : seg.startsWith("聞いてきた話題") || seg.startsWith("お客様の催促") ? "deep" : seg.startsWith("手の後の反応") ? "effect" : null;
      if (p) out.marks[RELATION_SWITCHES[p].mark] = (out.marks[RELATION_SWITCHES[p].mark] ?? 0) + seg.length;
    }
  }
  return out;
}
