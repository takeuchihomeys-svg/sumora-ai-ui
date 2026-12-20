// scripts/lib/gap-types.ts — 穴の形（型）を1つにそろえる（作業員L・2026-11-30・竹内さん 11/30「ここの部分徹底的に強化する」・統括役の最優先）
//   「穴を見つける → 土台を作る・細分化する → 渡す → 直ったかを確かめる」を1本の仕組みにする時の、全部の見つけ口に共通の形。
//   見つけ口は今ある物を読むだけ（新しく作らない）: self-improve の found_gap・試験の外れの台帳・土台×場面の表・受け持ち表の抜け（dutyCoverageGaps）・
//   約束の一生（promise_life）・返信の外れの3つの元（line_watch の外れ）・地図の読み違い（route の misread）。
//   集める（gap-intake）・重ねない（台帳・設計知見・作業員の枝と照らす）・閉じる（on にした直しの後に数が減ったか・7日）は L。細分化の案と統括・ブレインの側は A。
//   ⚠ 型は A と合わせてから使う（変える時は両方の試験を通す）。純関数・LLM なし・DB なし。

/** P0（絶対的な考え方）の外れの3つの元 ＋ 分からない（捨てずに分析する） */
//   counting＝数え方の誤り（統括の判断の外れ checkConductor の CAUSE と同じ言葉）
// 2026-12-01 作業員L（試験の外れの層・scripts/lib/exam-miss-layer.ts）: linkage・conductor・brain・writer を足した
export type GapCause = "material" | "misread" | "aix_turn_as_reply" | "counting" | "unknown" | "linkage" | "conductor" | "brain" | "writer";
export const GAP_CAUSE_JA: Record<GapCause, string> = { material: "材料が届いていない", misread: "場面や決まりの読み違い", aix_turn_as_reply: "AIX の番を返信にした", counting: "数え方の誤り", unknown: "まだ分からない", linkage: "試験の外れ・材料が届いていない（連携）", conductor: "試験の外れ・統括の重点の外れ", brain: "試験の外れ・ブレインの判断", writer: "試験の外れ・書き手の文" };

/** どこで見つけたか（今ある見つけ口） */
//   2026-11-30 統括役の足し: conductor_miss＝統括の判断の外れ（scripts/check-conductor.ts の missOf・CAUSE）／chain_gap＝連鎖の穴（scripts/audit-chain-patterns.ts の型の候補）
//   2026-12-01 作業員C（統括役の頼み）: property_map＝物件の地図（scripts/audit-property-map.ts の出し直し・見送りの出し直し・取り違え）
//   2026-12-07 作業員L 2代目（竹内さん 12/06「細かくしていく仕組化」）: line_watch_miss＝本番の外れを葉ごと（scripts/lib/subdivide-leaves.ts）／shadow_farther＝影の比べで遠のいた直し
export type GapSource = "found_gap" | "exam_miss" | "scene_grid" | "duty_coverage" | "promise_life" | "reply_miss" | "route_misread" | "conductor_miss" | "chain_gap" | "property_map" | "line_watch_miss" | "shadow_farther";
/** 閉じ方: 数が減ったか（既定）／率が上がったか（統括の穴＝統括の判断が竹内さんの一手と合った率・場面ごと） */
export type GapCloseBy = "count_down" | "rate_up";
export const closeByOfSource = (s: GapSource): GapCloseBy => (s === "conductor_miss" ? "rate_up" : "count_down");

export type Gap = {
  /** 重ねない鍵（gapKeyOf）。同じ鍵の穴は1つにまとめ、数を足す */
  key: string;
  source: GapSource;
  /** 土台の id（scripts/lib/foundation-table・n.promise 等）。分からなければ null */
  foundation: string | null;
  /** 返信の場面（resolveReplyScene の言葉 ack・question 等・L の軸）。無ければ null */
  scene: string | null;
  /** 申込までの地図の駅（A の軸）。無ければ null */
  station?: string | null;
  cause: GapCause;
  /** 何が欠けているか（短い名前・30字まで）。同じ物は同じ言葉で（鍵に入る） */
  what: string;
  /** その晩の数（番・行・問題の数） */
  count: number;
  /** 実物の会話の頭8字（最大5・本文は持たない） */
  convs: string[];
  /** その穴が出た試験の問題（無ければ空＝brain-exam-add の候補を作る対象） */
  examIds: string[];
  firstSeen: string;
  lastSeen: string;
  /** 重ねた先の台帳の行（work_items.id）。まだ無ければ null */
  ledgerId?: number | null;
  /** 直しのスイッチ（閉じる時に、on にした後の数を見る） */
  fixSwitch?: string | null;
  /** 閉じ方（無ければ closeByOfSource(source)） */
  closeBy?: GapCloseBy;
  /** 2026-11-30: 実物の番（会話の頭8字・お客様の番の時刻）＝試験の問題が無い穴の brain-exam-add の候補（最大5） */
  samples?: Array<{ conv: string; at: string }>;
};

const norm = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase().slice(0, 30);
/** 重ねない鍵（純関数）: 土台・場面・元・何が欠けているか。見つけ口（source）は鍵に入れない＝別の見つけ口で同じ穴が出たら1つに */
export function gapKeyOf(g: Pick<Gap, "foundation" | "scene" | "cause" | "what">): string {
  return [g.foundation ?? "-", g.scene ?? "-", g.cause, norm(g.what)].join("|");
}

/** 同じ鍵の穴をまとめる（純関数）: 数は足す・会話と問題は重ねずに足す（会話は5まで）・見た日は広げる・台帳の行は先に付いた方 */
export function mergeGaps(gs: ReadonlyArray<Omit<Gap, "key"> & { key?: string }>): Gap[] {
  const by = new Map<string, Gap>();
  for (const g0 of gs) {
    const key = g0.key ?? gapKeyOf(g0);
    const cur = by.get(key);
    if (!cur) { by.set(key, { ...g0, key, convs: [...new Set(g0.convs.map((c) => c.slice(0, 8)))].slice(0, 5), examIds: [...new Set(g0.examIds)] }); continue; }
    cur.count += g0.count;
    cur.convs = [...new Set([...cur.convs, ...g0.convs.map((c) => c.slice(0, 8))])].slice(0, 5);
    cur.examIds = [...new Set([...cur.examIds, ...g0.examIds])];
    if (g0.firstSeen < cur.firstSeen) cur.firstSeen = g0.firstSeen;
    if (g0.lastSeen > cur.lastSeen) cur.lastSeen = g0.lastSeen;
    cur.ledgerId = cur.ledgerId ?? g0.ledgerId ?? null;
    cur.fixSwitch = cur.fixSwitch ?? g0.fixSwitch ?? null;
    if (g0.samples?.length) cur.samples = [...(cur.samples ?? []), ...g0.samples].filter((x, i, xs) => xs.findIndex((y) => y.conv === x.conv && y.at === x.at) === i).slice(0, 5);
    if (cur.cause === "unknown" && g0.cause !== "unknown") cur.cause = g0.cause;
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** 閉じる時の判定（純関数）: on にした日より後の晩ごとの数が、on の前の晩の平均より減ったか。7日の晩がそろってから決める */
export type GapCloseVerdict = "closed" | "not_fixed" | "wait";
export function gapCloseVerdictOf(before: readonly number[], after: readonly number[], o: { minAfterNights?: number; dropRate?: number; closeBy?: GapCloseBy; risePoints?: number } = {}): GapCloseVerdict {
  const minN = o.minAfterNights ?? 7, drop = o.dropRate ?? 0.5;
  if (after.length < minN || !before.length) return "wait";
  const avg = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  // 率（0〜100）が risePoints 点以上上がったら閉じる（統括の穴）
  if (o.closeBy === "rate_up") return avg(after) >= avg(before) + (o.risePoints ?? 5) ? "closed" : "not_fixed";
  return avg(after) <= avg(before) * (1 - drop) ? "closed" : "not_fixed";
}
