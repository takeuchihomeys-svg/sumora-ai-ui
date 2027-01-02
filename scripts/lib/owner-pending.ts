// scripts/lib/owner-pending.ts — 竹内さんの答え待ちのスイッチ（自動で on にしない名前）
//
// 2027-01-02 統括役（台帳 #2253・出口の鎖）で見つけた穴: 朝の判定は「台帳の行に問いの id が書いてある」だけで答え待ちとみていた＝竹内さんが答えた後も、その名前はずっと自動で on の対象から外れていた
//   （01/02 に本番の DB で確かめた: 問いの id のある行 3本は全部、答え済み〔12/23・12/28〕か取り下げ済み）。
// 直し: 待ちに数えるのは ①台帳の段が waiting_owner ②結んだ問いがまだ open ③問いの表で見つからない結び（安全側）だけ。答えが「いいえ」だった物は台帳の段が dropped になる（ここでは見ない）。
import { fetchAllRowsResult } from "./fetch-all-rows";
type Db = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export type PendingRow = { switch_name: string | null; stage?: string | null; owner_question_id?: unknown; owner_question_uuid?: string | null };

/** 台帳の switch_name の欄の名前（「A,B」「A・B」の形も） */
export const switchNamesOfCell = (s: string | null | undefined): string[] => String(s ?? "").split(/[,\s・＋+、/]+/).filter((x) => /^[A-Z][A-Z0-9_]{2,}$/.test(x));

/** 答え待ちの名前と訳（純関数）。statusOf＝問いの id（uuid）→ 状態 */
export function ownerPendingOf(rows: readonly PendingRow[], statusOf: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const names = switchNamesOfCell(r.switch_name); if (!names.length || r.stage === "dropped") continue;
    const st = r.owner_question_uuid ? statusOf.get(String(r.owner_question_uuid)) ?? "見つからない" : r.owner_question_id != null ? "番号だけの古い結び" : null;
    const why = r.stage === "waiting_owner" ? "台帳の段が答え待ち" : st === "open" ? "問いに答え待ち" : st === "見つからない" || st === "番号だけの古い結び" ? `問いの状態が分からない（${st}）` : null;
    if (why) for (const n of names) if (!out.has(n)) out.set(n, why);
  }
  return out;
}
/** DB から読む（読めない時は null＝呼ぶ側は自動で on を止める） */
export async function loadOwnerPending(sb: Db): Promise<Map<string, string> | null> {
  // 2027-01-02 統括役（supabase-limit-guard）: .limit(1000) は黙って切れる＝答え待ちを見落として自動で on にする形になるので頁で読む
  const { data, error } = await fetchAllRowsResult<PendingRow>((a, b) => sb.from("work_items").select("switch_name, stage, owner_question_id, owner_question_uuid").not("switch_name", "is", null).or("owner_question_id.not.is.null,owner_question_uuid.not.is.null,stage.eq.waiting_owner").order("id").range(a, b), { label: "work_items（答え待ち）" });
  if (error) return null;
  const rows = (data ?? []) as PendingRow[], ids = [...new Set(rows.map((r) => r.owner_question_uuid).filter((x): x is string => !!x))];
  const st = new Map<string, string>();
  if (ids.length) { const q = await sb.from("owner_questions").select("id, status").in("id", ids); if (q.error) return null; for (const x of (q.data ?? []) as Array<{ id: string; status: string }>) st.set(String(x.id), String(x.status)); }
  return ownerPendingOf(rows, st);
}
