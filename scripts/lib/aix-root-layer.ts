// scripts/lib/aix-root-layer.ts — AIX のボタン・ピッカーで「竹内さんが押した物 vs ブレインの予測」のずれを根本の層に分ける（純関数・DB なし・LLM なし）
//
// 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 17:50 KB 8f01c623「AIXの部分もこの考え方ちゃんとするように 昔の変なデータがのこって邪魔している可能性ある
//   AIXのボタンとピッカーについてもここの部分ちゃんと竹内推したの把握して強化されていく仕組みに 原因見つけ出して改善していく仕組みにする」・基準 KB 76c249e0
//   【決定・絶対】お手本は竹内さん本人の AIX の送信と決定・スタッフ全体ではない）。
//
// 1番＝見張り line_watch_turns の1行。合う／ずれるは見張りの採点（verdict_detail.aix_verdict）に従う（同じ物差しを2つ作らない）:
//   合う＝same・by_text（AIX の中身を手打ちで送った）・same_via_mapping ／ ずれる＝other（AIX の種類違い）・unexpected（ブレインは返信・押した）・not_pressed（ブレインは AIX・手打ち）
//   ピッカー: ボタンが合った 物件確認した の番で、ブレインの check_pattern と押した時の sub（ピッカーの値）を話題（checkPatternTopic）で比べる
// 根本の層（上から順に当てる・F の root_layer と同じ並びの名前）:
//   staff_only  スタッフだけが知る事（お礼・了承だけ→20分以上後に押した・内覧後の挨拶・見張りの staff_only_turn）＝AIX の役目どおり。一致率の分母から外す
//   material ②  材料が届いていない（ブレインがこの番を読んでいない・DB から読めなかった材料 digest.mx）
//   override ③  古い決まり・決め打ちの上書き（decision_source の勝った決まり → F の台帳 brain-override-ledger の行 id。台帳に無い決まりは brain-core:<決まり>）
//   old_data ④  昔の変なデータの残り（ブレインの予測が、その番にブレインへ渡っていた古い行と同じ向き。出所の行まで出す）
//               judge_example＝判断の手本（brain-judge-examples-data・竹内さん以外の番）／brain_aix_feedback（場面×AIX の数・全スタッフ）／
//               aix_transition_stats（直前の AIX→次の AIX の数・成約会話・全スタッフ）
//   screen ⑤   画面・ピッカーの並び（ボタンは合ったがピッカーの値が違い、ブレインのおすすめが無かった＝画面の既定の並びで選ばせた）
//   read ①     ブレインの読み違い（上のどれでもない）
// 鍵は英数字と : _ - だけ（F の root_layer と揃える）。
//
// 2026-12-30 作業員W1（台帳 #598 (1)・統括役 12/30 13時台「物差しを見張りに揃える」）: 物差しの版 v2（AIX_ROOT_DEF）。
//   v1 は見張りが「合う」「数えない」と言った2つの形を外れに数えていた（30日 11/29〜12/29・全部のスタッフ・分母 273 で 21番・③ の 76 のうち 17）:
//   ・two_stage_fulfilled（見張りの v5・竹内さん 10/07「１それで大丈夫」: AI は2段の約束の返信、スタッフは同じまとまりでその約束を果たす AIX を直接押した
//     ＝決まりどおり・aix_verdict same）13番: ブレインの答えは約束の返信なので check_pattern が無く、ピッカーを比べる相手が無いのに「ピッカー外れ」にしていた
//     → v2 はピッカーを「分からない」（null）にする（ブレインに check_pattern がある番・ピッカーのおすすめの記録がある番は今まで通り比べる）
//   ・promise_fulfilment_only（見張りの M8: スタッフは文を書かず前の約束の結果の AIX だけを送った＝お客様の番の答えではない・verdict na）8番:
//     見張りは数えないのに外れに数えていた → v2 は分母の外（out_of_scope と同じ）
//   揃えると一致は 136/273＝49.8% → 149/265＝56.2%（W1 の写しの数・晩の台本はピッカーの記録も読むので少し違う）。中身の改善ではない（物差しの直し）。
//   古い数え方 v1 は judgeAixTurn(t, ctx, "v1") で同じ番から出せる。晩の台本は AIX_ROOT_V1_KEEP_UNTIL の晩まで quality_daily の同じ名前の detail.v1 に並べる
import { aixBundle } from "../../app/lib/aix-turn-judgment";
import { checkPatternTopic } from "../../app/lib/aix-pickers";
import { ledgerOfDs, winnerSeg } from "./brain-override-ledger";

export type Writer = "takeuchi" | "employee" | "unknown";
export type AixLayer = "staff_only" | "material" | "override" | "old_data" | "screen" | "read";
export const AIX_LAYERS: readonly AixLayer[] = ["read", "material", "override", "old_data", "screen", "staff_only"];
/** 物差しの版（2026-12-30 #598 (1)）。v2＝見張りの「合う」（two_stage_fulfilled）・「数えない」（promise_fulfilment_only）に揃えた */
export type AixRootDef = "v1" | "v2";
export const AIX_ROOT_DEF: AixRootDef = "v2";
/** 古い数え方 v1 を quality_daily の detail.v1 に並べて書く最後の晩（晩の鍵 YYYY-MM-DD・統括役「少なくとも7日は隣に」→ 12/30 の晩から14晩） */
export const AIX_ROOT_V1_KEEP_UNTIL = "2027-01-13";

/** その番にブレインへ渡っていた判断の手本（pickJudgeExamples の当て直し） */
export type PickedExample = { conv: string; at: string; writer: string; actual: string };
export type FeedbackRow = { key: string; scene: string | null; action: string | null; n: number | null; pressed: number | null; matched: number | null };

export type AixTurn = {
  id: number; conv: string; at: string; writer: Writer;
  /** 見張りの採点 */ av: string | null; reason: string | null;
  /** 押した AIX（生の鍵）・ピッカーの値（staff_aix.sub）。押していない＝null */ staffRaw: string | null; staffSub: string | null;
  /** ブレインの予測（reply_mode が aix の時だけ action）・check_pattern */ brainRaw: string | null; brainCp: string | null;
  /** ブレインがこの番を読んだか（読んだ発言の時刻が番の最後の発言以降） */ read: boolean;
  ds: string | null; mx: string[];
  /** お礼・了承だけで、押したのが20分以上後 */ ackLate: boolean;
  /** 番の前に送った最後の AIX（生の鍵） */ prevAix: string | null;
  /** 場面の証拠の場面（S1_vacancy 等） */ scene: string | null;
  picked: PickedExample[];
  /** 送った時のピッカーのおすすめと実際（aix_usage_logs.prefill.picker_suggest・F の PICKER_SUGGEST_LOG・12/10 15:10 から all）。あれば hit を優先 */
  pickerLog?: Array<{ picker: string; key: string | null; chosen: string | null; hit: boolean | null }>;
};
export type OldCtx = { feedback: ReadonlyArray<FeedbackRow>; transTop: ReadonlyMap<string, { to: string; count: number; total: number }> };
export type AixVerdict = { inScope: boolean; match: boolean | null; pickerMatch: boolean | null; layer: AixLayer | null; key: string | null; old: string[] };

const SAFE = (s: string) => s.replace(/[^A-Za-z0-9:_-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 80) || "x";
export const btn = (raw: string | null | undefined): string | null => aixBundle(raw);
const MATCH_AV = new Set(["same", "by_text"]);
const MISS_AV = new Set(["other", "unexpected", "not_pressed"]);

/** 手本の一手（"AIX【estimate_sheet】" 等）→ ボタン。AIX でなければ null */
export function actualBtn(actual: string): string | null {
  const m = /AIX【([a-z_]+)/.exec(actual);
  return m ? btn(m[1]) : null;
}

/** その番でブレインの予測と同じ向きの古い行（出所の行の印）。ブレインが返信なら返信の向きは見ない（行は AIX を勧める物だけ） */
export function oldRefsOf(t: AixTurn, ctx: OldCtx): string[] {
  const b = btn(t.brainRaw);
  if (!b) return [];
  const out: string[] = [];
  for (const e of t.picked) if (e.writer !== "takeuchi" && actualBtn(e.actual) === b) out.push(`judge_example:${e.conv.slice(0, 8)}-${e.at.slice(0, 10)}`);
  for (const f of ctx.feedback) if (t.scene && f.scene === t.scene && btn(f.action) === b) out.push(`brain_aix_feedback:${SAFE(f.key)}`);
  const tr = t.prevAix ? ctx.transTop.get(t.prevAix) : undefined;
  if (tr && btn(tr.to) === b && tr.count >= 2) out.push(`aix_transition_stats:${SAFE(String(t.prevAix))}-${SAFE(tr.to)}`);
  return out;
}

/** 1番の採点と根本の層（純関数）。def＝物差しの版（既定 v2・v1 は 12/30 より前の数え方） */
export function judgeAixTurn(t: AixTurn, ctx: OldCtx, def: AixRootDef = AIX_ROOT_DEF): AixVerdict {
  const none: AixVerdict = { inScope: false, match: null, pickerMatch: null, layer: null, key: null, old: [] };
  if (t.reason === "out_of_scope" || t.reason === "duplicate_turn" || (def === "v2" && t.reason === "promise_fulfilment_only")) return none;
  if (t.reason === "staff_only_turn" || t.reason === "after_viewing_greeting" || t.staffRaw === "greeting_viewing" || (t.av === "unexpected" && t.ackLate)) {
    return { ...none, layer: "staff_only", key: `staff_only:${SAFE(t.staffRaw ?? "reply")}` };
  }
  const via = t.reason === "same_via_mapping";
  if (!via && !MATCH_AV.has(String(t.av)) && !MISS_AV.has(String(t.av))) return none;
  const match = via || MATCH_AV.has(String(t.av));
  // ピッカー（物件確認した だけ・押した時の値とブレインの check_pattern を話題で比べる）
  //   v2（12/30）: 2段の約束を同じまとまりで果たした押し（two_stage_fulfilled）でブレインに check_pattern が無い番は、比べる相手が無い＝分からない（null）。
  //   おすすめの記録（logged）がある番・ブレインに check_pattern がある番・ほかの理由の番は v1 と同じ
  const logged = (t.pickerLog ?? []).filter((x) => x.hit != null);
  const pickerMatch = !match ? null : logged.length ? logged.every((x) => x.hit === true)
    : t.staffRaw === "property_check_result" && t.staffSub ? (t.brainCp ? checkPatternTopic(t.brainCp) === checkPatternTopic(t.staffSub) : def === "v2" && t.reason === "two_stage_fulfilled" ? null : false) : null;
  const old = oldRefsOf(t, ctx);
  if (match && pickerMatch !== false) return { inScope: true, match: true, pickerMatch, layer: null, key: null, old };
  const r = (layer: AixLayer, key: string): AixVerdict => ({ inScope: true, match, pickerMatch, layer, key, old });
  if (!t.read) return r("material", "material:no_read");
  if (t.mx.length) return r("material", `material:${SAFE(t.mx[0])}`);
  const seg = winnerSeg(t.ds);
  if (seg !== "llm") { const L = ledgerOfDs(t.ds); return r("override", L ? L.id : `brain-core:${SAFE(seg)}`); }
  if (old.length) return r("old_data", `old:${old[0]}`);
  if (match) { // ボタンは合った・ピッカーだけ違う
    if (logged.length) { const x = logged.find((y) => y.hit === false)!; return r("read", `read:picker:${SAFE(x.picker)}`); } // 値は日本語もある＝鍵はピッカーの名前まで（値は --list で見る）
    if (!t.brainCp) return r("screen", `screen:${SAFE(String(t.staffRaw))}:${SAFE(String(t.staffSub))}`);
    return r("read", `read:picker:${SAFE(checkPatternTopic(t.brainCp))}-to-${SAFE(checkPatternTopic(t.staffSub))}`);
  }
  return r("read", `read:${SAFE(t.brainRaw ?? "reply")}-to-${SAFE(t.staffRaw ?? "reply")}`);
}

/** 退役の案（消さない・竹内さんの判断の後）: 竹内さんの番で、その行と同じ向きのブレインの予測が外れた数と合った数。外れ2件以上・外れの割合 0.7 以上 */
export type RetireCand = { ref: string; miss: number; agree: number; examples: string[] };
export function retireCandidates(rows: ReadonlyArray<{ t: AixTurn; v: AixVerdict }>, minMiss = 2, minRate = 0.7): RetireCand[] {
  const m = new Map<string, RetireCand>();
  for (const { t, v } of rows) {
    if (t.writer !== "takeuchi" || !v.inScope) continue;
    for (const ref of v.old) {
      const c = m.get(ref) ?? { ref, miss: 0, agree: 0, examples: [] };
      if (v.match) c.agree++; else { c.miss++; if (c.examples.length < 3) c.examples.push(`${t.conv.slice(0, 8)}/${t.at.slice(5, 16)}`); }
      m.set(ref, c);
    }
  }
  return [...m.values()].filter((c) => c.miss >= minMiss && c.miss / (c.miss + c.agree) >= minRate).sort((a, b) => b.miss - a.miss);
}

/** 一致率（%・小数1桁）。分母0は null */
export function matchRate(rows: ReadonlyArray<{ t: AixTurn; v: AixVerdict }>, writer: Writer | "all"): { rate: number | null; n: number; hit: number; pickerRate: number | null; pickerN: number } {
  const xs = rows.filter((x) => x.v.inScope && (writer === "all" || x.t.writer === writer));
  const hit = xs.filter((x) => x.v.match && x.v.pickerMatch !== false).length;
  const pk = xs.filter((x) => x.v.pickerMatch != null);
  const pr = (a: number, n: number) => (n ? Math.round((a / n) * 1000) / 10 : null);
  return { rate: pr(hit, xs.length), n: xs.length, hit, pickerRate: pr(pk.filter((x) => x.v.pickerMatch).length, pk.length), pickerN: pk.length };
}

/** 2026-12-25 作業員W1（#1719・切れ目の物差し）: 分母の番のうち、ボタンが違う番と、ボタンは合ったがピッカーが違う番（matchRate の hit の外の内訳・足すと n − hit） */
export function matchMisses(rows: ReadonlyArray<{ t: AixTurn; v: AixVerdict }>, writer: Writer | "all"): { buttonMiss: number; pickerMiss: number } {
  const xs = rows.filter((x) => x.v.inScope && (writer === "all" || x.t.writer === writer));
  return { buttonMiss: xs.filter((x) => !x.v.match).length, pickerMiss: xs.filter((x) => x.v.match && x.v.pickerMatch === false).length };
}

/** 層・鍵ごとの数（ずれた番だけ・staff_only は別） */
export function groupsOf(rows: ReadonlyArray<{ t: AixTurn; v: AixVerdict }>, writer: Writer | "all"): Array<{ layer: AixLayer; key: string; n: number; examples: string }> {
  const m = new Map<string, { layer: AixLayer; key: string; xs: AixTurn[] }>();
  for (const { t, v } of rows) {
    if (!v.layer || !v.key || (writer !== "all" && t.writer !== writer)) continue;
    const k = `${v.layer}|${v.key}`;
    const g = m.get(k) ?? { layer: v.layer, key: v.key, xs: [] };
    g.xs.push(t); m.set(k, g);
  }
  return [...m.values()].map((g) => ({ layer: g.layer, key: g.key, n: g.xs.length, examples: g.xs.slice(0, 3).map((t) => `${t.conv.slice(0, 8)}/${t.at.slice(5, 16)}`).join("・") }))
    .sort((a, b) => b.n - a.n);
}

/** ① 読み違いの番から、竹内さんの押し方をブレインの手本へつなぎ戻す候補（JudgeExample に近い形・お客様の文は入れない＝夜の build で伏せて足す） */
export function reconnectCandidates(rows: ReadonlyArray<{ t: AixTurn; v: AixVerdict }>): Array<{ key: string; conv: string; at: string; scene: string | null; brain: string; actual: string; part: "button" | "picker"; sub: string | null; layer: "read" }> {
  return rows.filter(({ t, v }) => t.writer === "takeuchi" && v.layer === "read").map(({ t, v }) => ({
    key: String(v.key), conv: t.conv.slice(0, 8), at: t.at, scene: t.scene, brain: t.brainRaw ? `AIX【${t.brainRaw}】${t.brainCp ? `/${t.brainCp}` : ""}` : "返信", actual: t.staffRaw ? `AIX【${t.staffRaw}】` : "返信",
    part: v.match ? "picker" as const : "button" as const, sub: t.staffSub, layer: "read" as const,
  }));
}
