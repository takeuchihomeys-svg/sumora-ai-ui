// scripts/lib/turn-table-gaps.ts — 全部の記録の竹内さんの番のうち、近い過去の番の表（conductor_turn_vectors）に無い番の分け方（純関数・DB/LLM なし）
//
// 2026-12-26 作業員W2（台帳 #1764・竹内さんの決め c20fd104・統括役 15時台の OK「表に無い竹内さんの番 959 を今夜から表に入れる・今あるコードで入れられる分だけ」）:
//   竹内さん 12/26 15時台「竹内の送ったやつ今までの分全部データに入れとったらさ…ちゃんと地図とかも当てはめて作っていったらさ、大量に。そうしたら試験もめっちゃ効率良くなるし、質も高くなる」
//   12/26 16時の数（読むだけ）: 全部の記録の番 2,179・表 1,226 行（表の行は全部、送信 id の時刻で全部の記録の番にちょうど合う＝1,226/1,226）・表に無い 953
//     （表の最初 7/30 より前 426・中 527／番の形 first 699・追客 199・ほかのスタッフの後 55）。
//   表に無い訳は2つ: ①行を作る夜の cron は新しい送信 800通しか見ない（約10日分）＝表を作った 11/04 の一括の後、cron が回らなかった晩の分と 7/30 より前は作られない
//     ②今の作り（fillConductorTurnVectors）は「お客様の発言への一手」だけを番にする＝追客の番（前の通がこちら）とほかのスタッフの後の番は作らない
//   ①は今あるコードの送信 id の道（sendIds・日の窓が無い）で入れられる。②は新しい作りが要る（今夜は入れない・訳を数えて出す）
//   ここ: 表に無い番を見つける・会話の頭8字を本当の id に戻す・番ごとに「入れられる送信 id」か「入らない訳」に分ける・埋め込みの額

/** 全部の記録の番の1行（<exam-cache>/full-record/turns.jsonl の要る欄だけ・conv は頭8字） */
export type GapTurn = { conv: string; at: string; joined?: string | null; scope?: string | null; firstIsAix?: boolean | null };
/** その番の最初のこちらの送信（messages の要る欄だけ・本文は読まない） */
export type SendLite = { id: string; conversation_id: string; created_at: string; sender: string; staff_writer: string | null; staff_writer_confidence: string | null };
export type GapReason = "followup" | "after_other" | "no_conv" | "conv_ambiguous" | "no_send" | "customer_send" | "not_sure_writer" | "bad_turn";
export const GAP_REASON_JA: Record<GapReason, string> = {
  followup: "追客の番（前の通がこちら＝今の作りはお客様の発言への一手だけ・新しい作りが要る）",
  after_other: "ほかのスタッフが先に返した後の番（今の作りは番の最初の通が竹内さんの番だけ・新しい作りが要る）",
  no_conv: "会話の頭8字が会話の表に無い",
  conv_ambiguous: "会話の頭8字が2つ以上の会話に当たる（取り違えないよう入れない）",
  no_send: "番の時刻の送信が messages に無い",
  customer_send: "番の時刻の通がお客様の通（番の作りの食い違い）",
  not_sure_writer: "送信の書き手が竹内さん（sure）でない（表の決まり staff_writer=takeuchi・sure）",
  bad_turn: "番の会話か時刻が読めない",
};

/** 番の鍵（会話の頭8字｜時刻を ms で ISO に）。読めなければ null */
export function gapKey(conv: string | null | undefined, at: string | null | undefined): string | null {
  const c = String(conv ?? "").slice(0, 8);
  const ms = Date.parse(String(at ?? ""));
  if (!/^[0-9a-f]{8}$/i.test(c) || !Number.isFinite(ms)) return null;
  return `${c.toLowerCase()}|${new Date(ms).toISOString()}`;
}

/** 表に無い番（鍵の読めない番は「無い」に入れる＝訳 bad_turn で出す） */
export function missingTurnsOf<T extends GapTurn>(turns: ReadonlyArray<T>, tableKeys: ReadonlySet<string>): T[] {
  return turns.filter((t) => { const k = gapKey(t.conv, t.at); return !k || !tableKeys.has(k); });
}

/** 表の最初と最後の番から見た位置 */
export function gapPositionOf(at: string, first: string | null, last: string | null): "前" | "中" | "後" | "表なし" {
  const t = Date.parse(at), f = first ? Date.parse(first) : NaN, l = last ? Date.parse(last) : NaN;
  if (!Number.isFinite(f) || !Number.isFinite(l)) return "表なし";
  return t < f ? "前" : t > l ? "後" : "中";
}

/** 会話の頭8字 → 本当の id（2つ以上の会話に当たる頭は null＝取り違えない） */
export function convIndexOf(ids: ReadonlyArray<string>): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const id of ids) {
    const h = String(id ?? "").slice(0, 8).toLowerCase();
    if (!/^[0-9a-f]{8}$/.test(h)) continue;
    if (!out.has(h)) out.set(h, id);
    else if (out.get(h) !== id) out.set(h, null);
  }
  return out;
}

export type GapPlan = { insert: Array<{ turn: GapTurn; sendId: string }>; skip: Array<{ turn: GapTurn; reason: GapReason }> };
/**
 * 表に無い番ごとに、今の作りで入れられる送信 id か、入らない訳に分ける。
 *   sendsByKey＝番の鍵（gapKey）→ その時刻のこちらの送信。番の形（joined）が first でない番は今の作りで作れないので先に外す（送信を読まない）
 */
export function gapPlanOf(missing: ReadonlyArray<GapTurn>, conv8ToFull: ReadonlyMap<string, string | null>, sendsByKey: ReadonlyMap<string, SendLite>): GapPlan {
  const plan: GapPlan = { insert: [], skip: [] };
  const seen = new Set<string>();
  for (const t of missing) {
    const k = gapKey(t.conv, t.at);
    if (!k) { plan.skip.push({ turn: t, reason: "bad_turn" }); continue; }
    if (t.joined === "followup") { plan.skip.push({ turn: t, reason: "followup" }); continue; }
    if (t.joined === "after_other") { plan.skip.push({ turn: t, reason: "after_other" }); continue; }
    const c8 = k.slice(0, 8);
    if (!conv8ToFull.has(c8)) { plan.skip.push({ turn: t, reason: "no_conv" }); continue; }
    if (conv8ToFull.get(c8) == null) { plan.skip.push({ turn: t, reason: "conv_ambiguous" }); continue; }
    const s = sendsByKey.get(k);
    if (!s) { plan.skip.push({ turn: t, reason: "no_send" }); continue; }
    if (s.sender === "customer") { plan.skip.push({ turn: t, reason: "customer_send" }); continue; }
    if (s.staff_writer !== "takeuchi" || s.staff_writer_confidence !== "sure") { plan.skip.push({ turn: t, reason: "not_sure_writer" }); continue; }
    if (seen.has(s.id)) continue; // 同じ送信を2回入れない
    seen.add(s.id);
    plan.insert.push({ turn: t, sendId: s.id });
  }
  return plan;
}

/** 番の形が first で、送信を読む要る番（会話の id ごとに時刻の並び）。読む量を絞る（追客・ほかのスタッフの後は読まない） */
export function sendLookupsOf(missing: ReadonlyArray<GapTurn>, conv8ToFull: ReadonlyMap<string, string | null>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of missing) {
    if (t.joined === "followup" || t.joined === "after_other") continue;
    const k = gapKey(t.conv, t.at);
    if (!k) continue;
    const full = conv8ToFull.get(k.slice(0, 8));
    if (!full) continue;
    const l = out.get(full) ?? [];
    l.push(k.slice(9));
    out.set(full, l);
  }
  for (const l of out.values()) l.sort();
  return out;
}

/** 数える（訳ごと・位置ごと） */
export function tallyOf<T>(xs: ReadonlyArray<T>, key: (x: T) => string): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const x of xs) { const k = key(x); m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/** 埋め込みの額（text-embedding-3-small $0.02／100万トークン・app/lib/llm-price.ts と同じ値） */
export const EMBED_USD_PER_M = 0.02;
export const embedUsdOf = (tokens: number): number => (Number.isFinite(tokens) && tokens > 0 ? Math.round(tokens * EMBED_USD_PER_M) / 1e6 : 0);
