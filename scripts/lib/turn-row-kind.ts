// scripts/lib/turn-row-kind.ts — 近い過去の番の表（conductor_turn_vectors）の行の番の型（actual.turn）の正本（台帳 #1963 A3・純関数・LLM 0・DB 0）
//
// 2026-12-28 作業員W2（統括役 12/28 18時台「#1963 の作りの案 ④（a）（b）（c）に OK」「本線（お客様の発言への一手）の率には混ぜず、
//   turn=followup／after_other の別の欄で並べてください。鍵が無い行の数は1字も変わらないこと（試験で止める）」）:
//   理解の書面 ① 形: 分かれ道。表の行は 本線（お客様の発言への一手＝鍵 turn が無い行）と、A3 の2つの枝（追客 followup・ほかのスタッフの後 after_other）に分かれる。
//      読む側は、本線の率・木・物差しを本線の行だけで数え、A3 の行は別の欄に並べる（本線に合流させない＝A3 の行が入っても本線の数は1字も変わらない）。
//   ② 前提: 入口は表の行の actual（JSONB・NOT NULL）の鍵 turn。鍵を書くのは A3 の作り（scripts/fill-turn-table-gaps.ts --a3）だけ。本番の作り
//      （app/lib/conductor-turn-vectors-server.ts の fillConductorTurnVectors）は鍵を書かない＝今までの行は全部本線。
//      例外: 鍵はあるが空の字・知らない字・字でない物＝unknown（本線にも A3 にも入れない・数えて出す＝静かに混ぜない）。
//   ③ 入れ物: 本番で表を引くのは match_conductor_focus の2か所（近い番の意見・重点）だけで、関数は embedding_v2 と focus が空でない行だけを返す
//      （12/28 18時台に本番の pg_proc で確かめた・match_conductor_turns は本番の呼び手 0）。A3 の行は v2 を作らない（A3_V2_FIELDS＝situation_v2 は空文字＝
//      今ある「v2 を作れない」の印・v2 の作り直しの的 v2BackfillSendIds からも外れる・focus は空・embedding_v2 は書かない）＝本番の材料は1字も変わらない。
//      ここは夜の台本（表を直に全部読む7本と A3 の作り）の分けの正本。app/ に置かない訳: 本番のコードは A3 の行を読まない・app/lib/conductor-turn-vectors.ts は
//      ブレインの道から読まれる＝変えると試験の版の鍵（examVersionKeyOf）が動く。
//   ④ 言い直し: 追客とほかの後の竹内さんの番も表に入れるが、今までの数を1字も変えないよう、読む側は鍵で分けて別の欄に並べる。

/** actual の中の鍵の名 */
export const TURN_ROW_KEY = "turn" as const;
/** 表から読む時の列（PostgREST の JSON の道・鍵が無い行は null） */
export const TURN_ROW_SELECT = "turn:actual->>turn" as const;
/** 本線だけを DB で絞る時の道（.is(TURN_ROW_JSON_PATH, null)＝鍵が無い行だけ・空の字や知らない字は落ちる＝turnRowKindOf の本線と同じ線） */
export const TURN_ROW_JSON_PATH = "actual->>turn" as const;

/** A3 の2つの枝 */
export type A3Kind = "followup" | "after_other";
export const A3_KINDS: readonly A3Kind[] = ["followup", "after_other"];
export const A3_KIND_JA: Readonly<Record<A3Kind, string>> = { followup: "追客", after_other: "ほかの後" };
/** 行の番の型（reply＝本線） */
export type TurnRowKind = "reply" | A3Kind | "unknown";

/** 読んだ値（select の turn の列）→ 番の型。null・undefined＝本線。決まった2つの字だけ A3。ほか（空の字・知らない字・字でない物）は unknown */
export function turnRowKindOf(turn: unknown): TurnRowKind {
  if (turn === null || turn === undefined) return "reply";
  if (turn === "followup" || turn === "after_other") return turn;
  return "unknown";
}
/** actual（JSONB の中身）→ 番の型（作った行・試験の行の確かめ用）。actual が物でない・鍵が無い＝本線 */
export function turnRowKindOfActual(actual: unknown): TurnRowKind {
  if (!actual || typeof actual !== "object" || Array.isArray(actual)) return "reply";
  const o = actual as Record<string, unknown>;
  return Object.prototype.hasOwnProperty.call(o, TURN_ROW_KEY) ? turnRowKindOf(o[TURN_ROW_KEY]) : "reply";
}

export type TurnRowSplit<T> = { main: T[]; followup: T[]; after_other: T[]; unknown: T[] };
/** 行を本線と A3 に分ける（並びは元のまま・元の配列は変えない） */
export function splitTurnRows<T>(rows: ReadonlyArray<T>, turnOf: (r: T) => unknown): TurnRowSplit<T> {
  const out: TurnRowSplit<T> = { main: [], followup: [], after_other: [], unknown: [] };
  for (const r of rows) {
    const k = turnRowKindOf(turnOf(r));
    (k === "reply" ? out.main : out[k]).push(r);
  }
  return out;
}

/** 読んだ行から鍵 turn の欄を外した写し（本線の行を今までの数えに渡す時＝入力の形を今と1字も同じにする・select の turn は鍵が無い行でも null で付く） */
export function withoutTurn<T extends { turn?: unknown }>(r: T): Omit<T, "turn"> {
  const { turn: _turn, ...rest } = r;
  void _turn;
  return rest;
}

export type A3Counts = { followup: number; after_other: number; unknown: number };
export function a3CountsOf(s: Pick<TurnRowSplit<unknown>, "followup" | "after_other" | "unknown">): A3Counts {
  return { followup: s.followup.length, after_other: s.after_other.length, unknown: s.unknown.length };
}
export const a3TotalOf = (c: A3Counts): number => c.followup + c.after_other + c.unknown;
/** 出力の行の後ろに付ける字（A3 の行が無ければ空＝今までの出力と1字も同じ） */
export function a3NoteOf(c: A3Counts): string {
  if (!a3TotalOf(c)) return "";
  return `・A3 の行（#1963・本線の数に入れない）: ${A3_KIND_JA.followup} ${c.followup}・${A3_KIND_JA.after_other} ${c.after_other}${c.unknown ? `・読めない ${c.unknown}` : ""}`;
}

/** 名簿（AIX の鍵ごと）の A3 の欄（#1963・統括役 18時台「追客で押した AIX: 名簿には数えます…本線（お客様の発言への一手）の率には混ぜず、
 *  turn=followup／after_other の別の欄で並べてください。これは統括役の決めです」・d76e886d・7ea3753e・c932b191）。
 *  byKey＝鍵ごとの [追客, ほかの後]（多い順・同じ数は鍵の順・max まで）・keys＝鍵の種類・noKey＝鍵の無い番・
 *  onlyA3＝本線で竹内さんが1回も押していない（mainKeys に無い）のに A3 で押した鍵（本線の「竹内さん 0」の赤は変えない＝見るための並び）。
 *  unknown の行（鍵 turn が読めない）は数だけで鍵には入れない */
export type A3KeyCounts = A3Counts & { keys: number; noKey: number; byKey: Record<string, [number, number]>; onlyA3: string[] };
export function a3KeyCountsOf<T>(
  s: Pick<TurnRowSplit<T>, "followup" | "after_other" | "unknown">, keyOf: (r: T) => string | null | undefined, mainKeys: ReadonlySet<string>, max = 50,
): A3KeyCounts {
  const by = new Map<string, [number, number]>();
  let noKey = 0;
  const add = (xs: ReadonlyArray<T>, i: 0 | 1) => {
    for (const r of xs) {
      const raw = keyOf(r);
      const k = typeof raw === "string" ? raw.trim() : "";
      if (!k) { noKey++; continue; }
      const c: [number, number] = by.get(k) ?? [0, 0];
      c[i]++;
      by.set(k, c);
    }
  };
  add(s.followup, 0);
  add(s.after_other, 1);
  const sorted = [...by.entries()].sort((a, b) => b[1][0] + b[1][1] - (a[1][0] + a[1][1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return {
    ...a3CountsOf(s), keys: by.size, noKey,
    byKey: Object.fromEntries(sorted.slice(0, max)),
    onlyA3: sorted.map(([k]) => k).filter((k) => !mainKeys.has(k)).sort().slice(0, max),
  };
}

/** A3 の行の actual（鍵 turn を足した写し・元は変えない） */
export function a3ActualOf<T extends object>(actual: T, kind: A3Kind): T & { turn: A3Kind } {
  return { ...actual, [TURN_ROW_KEY]: kind } as T & { turn: A3Kind };
}
/** A3 の行の v2 の欄（embedding_v2 は書かない＝NULL のまま） */
export const A3_V2_FIELDS = { situation_v2: "", focus: null } as const;
/** 作った A3 の行が守りの形か（鍵・v2 の欄・書き手・source_key）。守りの内なら null・外なら理由 */
export function a3RowGuardOf(row: Record<string, unknown>): string | null {
  const k = turnRowKindOfActual(row.actual);
  if (k !== "followup" && k !== "after_other") return "actual.turn が followup／after_other でない";
  if (row.situation_v2 !== A3_V2_FIELDS.situation_v2) return "situation_v2 が空文字でない（v2 の作り直しの的に入る）";
  if (row.focus !== null && row.focus !== undefined) return "focus が空でない（本番の引き match_conductor_focus に入る）";
  if (Object.prototype.hasOwnProperty.call(row, "embedding_v2") && row.embedding_v2 !== null && row.embedding_v2 !== undefined) return "embedding_v2 を書いている（本番の引きに入る）";
  if (row.writer !== "takeuchi") return "書き手が takeuchi でない（#2002 従業員の番を入れない）";
  if (typeof row.source_key !== "string" || !/^msg:[0-9a-f-]{36}$/i.test(row.source_key)) return "source_key が msg:<送信の id> でない";
  if (typeof row.embedding === "undefined" || row.embedding === null) return "embedding（v1・NOT NULL）が無い";
  return null;
}
