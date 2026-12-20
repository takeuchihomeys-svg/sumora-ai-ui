// app/lib/material-used-move.ts — #747 MATERIAL_PRIORITY の物差しを作り直す（純関数・DB/LLM なし・既定の挙動は変えない＝台本だけが読む）
//
// 2026-12-21 作業員W2（統括役の頼み・分析強化の原則「測ってから構造を直す」）:
//   今の目印（material-priority.USED_MARKERS）は now_fulfillable を「AIX を押したか」で数える。12/15〜12/20 の後追いの選び 178番のうち 159番が
//   now_fulfillable だけを選んでいた＝当たりの割合（21%）は「スタッフが AIX を押した割合」で、優先した材料の効き目ではない。
//   → 目印を「優先した材料の中身が、実際の一手（スタッフが送った文・押した AIX の種類と文）で使われたか」で決める。
//     材料の中身は、その番の材料の行（あれば）か、台本が DB から決まった手順で組み直した事実（scripts/lib/material-move-facts.ts）。
//   true＝使った・false＝材料があったのに一手が使わなかった・null＝決められない（材料の中身が組めない・一手が無い）。
//   ここに無いキーは今の目印（USED_MARKERS・ブレインの一手で読む）を「旧の目印」として並べるだけ（混ぜない）。

/** 今すぐ果たせる物（situation-summary.NowFulfillable と同じ形・名前は建物名＋号室） */
export type NowFulfillableFacts = { confirmed: string[]; estimateReady: string[]; estimated: string[]; needCheck: string[]; pickupReady: boolean | null };
/** 前の約束への了承（repeat-brain-align.AckFormFacts の要る所だけ） */
export type AckFacts = { family: "探す" | "確認・連絡・見積・審査"; customer: string; topics?: readonly string[] };
/** 実際の一手（最初のこちらの通）: aix＝AIX の種類（返信は ""）・text＝送った文（AIX の文も） */
export type ActualMove = { aix: string; text: string };

const SEND_AIX = /^(?:property_send|property_recommendation)/;
const FULFIL_AIX = /^(?:property_send|property_recommendation|property_check_result|estimate_sheet)/;

/** 材料の行「- 今すぐ果たせる物（…）: 確認済み（…）: A・B／見積を作れる（…）: A／…／送れる新しい候補: あり」を読み戻す（行が無い・形が違えば null） */
export function parseNowFulfillableLine(line: string | null | undefined): NowFulfillableFacts | null {
  const s = String(line ?? "");
  const head = s.indexOf("今すぐ果たせる物");
  if (head < 0) return null;
  const j = s.indexOf("）:", head); // 見出しの「（記録から。…材料）:」の後ろ
  const body = (j >= 0 ? s.slice(j + 2) : s.slice(head)).trim();
  const out: NowFulfillableFacts = { confirmed: [], estimateReady: [], estimated: [], needCheck: [], pickupReady: null };
  const names = (v: string) => v.replace(/\s*ほか\d+件$/, "").split("・").map((x) => x.trim()).filter(Boolean);
  for (const part of body.split("／")) {
    const i = part.lastIndexOf(": ");
    if (i < 0) continue;
    const label = part.slice(0, i), val = part.slice(i + 2).trim();
    if (label.startsWith("確認済み")) out.confirmed = names(val);
    else if (label.startsWith("見積を作れる")) out.estimateReady = names(val);
    else if (label.startsWith("見積済み")) out.estimated = names(val);
    else if (label.startsWith("確認が要る")) out.needCheck = names(val);
    else if (label.startsWith("送れる新しい候補")) out.pickupReady = val.startsWith("あり") ? true : val.startsWith("なし") ? false : null;
  }
  return out;
}

/** 建物名の芯（空白・号室・階・記号を外す・4字以上の時だけ使う） */
export function buildingCore(name: string): string {
  return String(name ?? "").normalize("NFKC").replace(/[（(].*$/, "").trim().replace(/\s*[A-Za-z]?-?\d+(?:号室|号|階)?$/, "").replace(/\s+/g, "").replace(/[・,，、。]/g, "").slice(0, 16);
}
/** 一手の文が名前のどれかを指すか（建物名の芯の先頭4字以上で照らす） */
export function moveNamesAny(text: string, names: readonly string[]): string | null {
  const t = String(text ?? "").normalize("NFKC").replace(/\s+/g, "");
  for (const n of names) {
    const c = buildingCore(n);
    if (c.length >= 4 && t.includes(c.slice(0, Math.min(c.length, 8)))) return n;
  }
  return null;
}

export type UsedVerdict = { used: boolean | null; why: string };

/**
 * 今すぐ果たせる物を、一手が使ったか:
 *   使った＝送れる候補ありで物件の AIX／見積を作れる物があって見積書の AIX／確認済み・確認が要る物があって物件確認した の AIX／一手の文が並んだ建物を指す
 *   使わなかった＝果たせる物があったのに、一手がそのどれにも触れない（返信で先送り・別の物）
 *   決められない＝果たせる物が1つも無い（「送れる新しい候補: なし」だけ）・一手が無い
 */
export function usedNowFulfillable(n: NowFulfillableFacts | null, move: ActualMove | null): UsedVerdict {
  if (!n || !move) return { used: null, why: "材料か一手が無い" };
  const aix = move.aix.trim();
  const any = n.confirmed.length + n.estimateReady.length + n.needCheck.length > 0 || n.pickupReady === true;
  if (!any) return { used: null, why: "果たせる物が無い" };
  if (n.pickupReady === true && SEND_AIX.test(aix)) return { used: true, why: "送れる候補→物件の AIX" };
  if (n.estimateReady.length && /^estimate_sheet/.test(aix)) return { used: true, why: "見積を作れる→見積書" };
  if ((n.confirmed.length || n.needCheck.length) && /^property_check_result/.test(aix)) return { used: true, why: "確認済み・確認が要る→物件確認した" };
  const named = moveNamesAny(move.text, [...n.confirmed, ...n.estimateReady, ...n.needCheck, ...n.estimated]);
  if (named) return { used: true, why: `一手の文が並んだ物件を指す（${buildingCore(named).slice(0, 4)}…）` };
  return { used: false, why: aix ? `果たせる物と別の AIX（${aix.split("/")[0]}）` : "返信で果たせる物に触れない" };
}

/** 了承の返事の短い形（受けだけ・待ちの形の1文）: 文が3文以内で 120字以内 */
function isShortAck(text: string): boolean {
  const t = String(text ?? "").trim();
  if (!t || t.length > 120) return false;
  return t.split(/[。！!？?\n]+/).filter((x) => x.trim().length > 1).length <= 3;
}
/**
 * 前の約束への了承を、一手が使ったか（材料の行が教える形: 約束を果たす AIX か、受けだけ・待ちの形の短い返事）:
 *   使った＝探す約束→物件の AIX／確認・見積の約束→物件確認した・見積書の AIX／返信なら短い受け・待ちの形
 *   使わなかった＝長い返信で約束を言い直す・別の AIX
 *   決められない＝了承だけの番でない・一手が無い
 */
export function usedAckConfirm(f: AckFacts | null, move: ActualMove | null): UsedVerdict {
  if (!f || !move) return { used: null, why: "材料か一手が無い" };
  if (f.customer !== "了承だけ") return { used: null, why: "了承だけの番でない" };
  const aix = move.aix.trim();
  if (aix) {
    if (f.family === "探す") return SEND_AIX.test(aix) ? { used: true, why: "探す約束→物件の AIX" } : { used: false, why: `探す約束に別の AIX（${aix.split("/")[0]}）` };
    return FULFIL_AIX.test(aix) ? { used: true, why: "確認・見積の約束→果たす AIX" } : { used: false, why: `確認・見積の約束に別の AIX（${aix.split("/")[0]}）` };
  }
  return isShortAck(move.text) ? { used: true, why: "短い受け・待ちの形" } : { used: false, why: "了承に長い返信" };
}

/** 一手で決める目印があるキー（ここに無いキーは旧の目印だけ） */
export const MOVE_MARKED_KEYS = ["now_fulfillable", "ack_confirm"] as const;

export type MoveFactsForTurn = { now_fulfillable?: NowFulfillableFacts | null; ack_confirm?: AckFacts | null };
export function usedByMove(key: string, facts: MoveFactsForTurn, move: ActualMove | null): UsedVerdict {
  if (key === "now_fulfillable") return usedNowFulfillable(facts.now_fulfillable ?? null, move);
  if (key === "ack_confirm") return usedAckConfirm(facts.ack_confirm ?? null, move);
  return { used: null, why: "一手の目印が無いキー" };
}

export type MoveHitRow = { conv: string; at: string; keys: readonly string[]; facts: MoveFactsForTurn; move: ActualMove | null };
export type MoveHitSummary = {
  turns: number; hit: number; miss: number; undecided: number; rate: number | null;
  byKey: Record<string, { hit: number; of: number; undecided: number }>;
  examples: Array<{ conv: string; at: string; key: string; used: boolean | null; why: string }>;
};
/** 番の当たり＝選んだキーのどれかを一手が使った／外れ＝決められたキーが1つ以上あり全部使わなかった／決められない＝それ以外（priorityHitsOf と同じ数え方・目印だけ違う） */
export function moveHitsOf(rows: readonly MoveHitRow[]): MoveHitSummary {
  let turns = 0, hit = 0, miss = 0, undecided = 0;
  const byKey: MoveHitSummary["byKey"] = {};
  const examples: MoveHitSummary["examples"] = [];
  for (const r of rows) {
    if (!r.keys.length || !r.move) continue;
    turns++;
    let anyTrue = false, anyDecided = false;
    for (const k of r.keys) {
      const v = usedByMove(k, r.facts, r.move);
      const o = (byKey[k] ??= { hit: 0, of: 0, undecided: 0 });
      if (v.used == null) { o.undecided++; continue; }
      anyDecided = true; o.of++;
      if (v.used) { anyTrue = true; o.hit++; }
      if (examples.length < 400) examples.push({ conv: r.conv, at: r.at, key: k, used: v.used, why: v.why });
    }
    if (anyTrue) hit++; else if (anyDecided) miss++; else undecided++;
  }
  return { turns, hit, miss, undecided, rate: hit + miss ? Math.round((hit / (hit + miss)) * 1000) / 10 : null, byKey, examples };
}

/**
 * 選びが1キーに固まる理由を番ごとに分ける（純関数・digest.fc の重点・digest.mtk の材料の印・pickFirstKeys と同じ並び）:
 *   候補の並び（AIX の番の3つ＋重点の表＋駅の2つ）のうち、その番に材料の行があったキーの数。1以下なら「並びのキーの行がその番に無い」。
 *   ※ mtk は materialMarks（行の長さの印）で、materialBlocks（動かせる行）より広い（core_* 等）。並びのキーは両方に同じ名で入る
 */
export function pickNarrowCause(o: { focus: string | null; saysAix: boolean | null; marks: readonly string[]; focusKeys: Readonly<Record<string, readonly string[]>>; aixKeys: readonly string[]; stationKeys: readonly string[] }): { order: string[]; present: string[]; absent: string[] } {
  const order = [...(o.saysAix ? o.aixKeys : []), ...(o.focus ? o.focusKeys[o.focus] ?? [] : []), ...o.stationKeys];
  const uniq = order.filter((k, i) => order.indexOf(k) === i);
  const have = new Set(o.marks);
  return { order: uniq, present: uniq.filter((k) => have.has(k)), absent: uniq.filter((k) => !have.has(k)) };
}
