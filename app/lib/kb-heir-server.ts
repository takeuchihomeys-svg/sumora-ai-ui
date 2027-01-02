// app/lib/kb-heir-server.ts — 決めの id の系譜（id・is_current・superseded_by）を読み、考えの kb_ids を読む時に今の後継ぎへも読み替える（読むだけ・書かない・LLM なし）
//
// 2027-01-02 作業員W1（台帳 #2235・統括役の頼み 3）。純関数と理解の書面は app/lib/kb-heir.ts。
//   読む物: system_design_thinking の id・is_current・superseded_by だけ（考えの根拠の決め 150本ほど＋後継ぎ・100本ずつ・全行は読まない）。
//   読めない時は元の kb_ids のまま返す（結ぶのは今まで通り・数は出せない＝error に訳）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { inheritThoughtKbIds, isKbUuid, kbLineMapOf, kbLineNext, KB_HEIR_MAX_HOPS, type KbLineRow, type ThoughtKbHeirStat } from "./kb-heir";

/** 1回に .in で読む id の数 */
export const KB_LINE_CHUNK = 100;

/** 決めの id（uuid の形の物だけ）と、その後継ぎ（superseded_by）を段ごとに読む（上限 KB_HEIR_MAX_HOPS 段） */
export async function loadKbLines(sb: SupabaseClient, ids: ReadonlyArray<string>): Promise<Map<string, KbLineRow>> {
  const read = async (want: readonly string[]): Promise<KbLineRow[]> => {
    const out: KbLineRow[] = [];
    for (let i = 0; i < want.length; i += KB_LINE_CHUNK) {
      const { data, error } = await sb.from("system_design_thinking").select("id, is_current, superseded_by").in("id", want.slice(i, i + KB_LINE_CHUNK));
      if (error) throw new Error(`system_design_thinking（決めの系譜）: ${error.message}`);
      out.push(...((data ?? []) as KbLineRow[]));
    }
    return out;
  };
  const first = [...new Set(ids.filter(isKbUuid).map((x) => x.trim().toLowerCase()))];
  const by = kbLineMapOf(first.length ? await read(first) : []);
  for (let hop = 0; hop < KB_HEIR_MAX_HOPS; hop++) {
    const next = kbLineNext(by);
    if (!next.length) break;
    const got = await read(next);
    if (!got.length) break; // 後継ぎの行が表に無い（切れた）＝これ以上たどらない
    for (const [k, v] of kbLineMapOf(got)) by.set(k, v);
  }
  return by;
}

/** 考えの列を読む時に kb_ids を今の後継ぎへも読み替える（元の行は変えない）。読めなかった時は元のまま・stat は null・error に訳 */
export async function thoughtsWithKbHeir<T extends { id: string; kb_ids?: ReadonlyArray<string> | null }>(sb: SupabaseClient, rows: ReadonlyArray<T>): Promise<{ rows: T[]; stat: ThoughtKbHeirStat | null; error: string | null }> {
  try {
    const by = await loadKbLines(sb, rows.flatMap((t) => [...(t.kb_ids ?? [])]));
    const r = inheritThoughtKbIds(rows, by);
    return { rows: r.rows, stat: r.stat, error: null };
  } catch (e) {
    return { rows: [...rows], stat: null, error: e instanceof Error ? e.message : String(e) };
  }
}
