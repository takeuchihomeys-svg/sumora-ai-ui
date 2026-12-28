// app/lib/second-pref-judge-scope.ts — 拡張の AIX の「候補の判断」（/api/property-brain/judge）が、第二・第三希望の行でも
//   同じお客さんの材料（会話・送った物件・選び方・利益・成約の狙い）で判断するための「どの行から引くか」（2026-12-28 統括役・SECOND_PREF_CHILD 既定 off の中）
//
// 竹内さんの問い（12/28 15時台）: 「第二希望ある場合アプリ側の顧客一覧のところに第二希望がちゃんと紐づいて
//   AIXツールしたときもそのお客さんで分析されるようになっているのか」
// 本番の読み（同日）: 子の行の会話（conversations.property_customer_id）と line_user_id は第一希望の行にだけ付く（secondary-profile.ts・customer-family.ts）。
//   判断の口は property_customer_id（子の行の id）だけで 送付・選び方・会話 を引いていた → 第二希望の行の判断では
//   ①会話が見つからない（見積の割引・利益・成約の狙い・提案の幅が空）②第一希望で学んだ選び方を使わない ③判断の中の送付済みの照合が子の分だけ。
//   （送り直しは別の点検 sent-check・customer-family.familyIdsFor が止めている＝二重送付にはならない）
// 形（理解の書面 ①）: 判断の材料を引く手の中の「id の選び方」だけを替える。条件は判断する行のまま（第二希望の条件で判断する）。
//   人に付く物（送付・選び方・会話・利益・成約の狙い）は第一希望の行＝人の行から引く。
// 前提（②）: off・子の行でない・物置の行・親が読めない時は今まで通り（自分の行だけ＝クエリの形も1字も変わらない）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { secondPrefChildOn } from "./second-pref-child";
import { PREF_CHILD_LABELS } from "./second-pref-view";

type Env = Record<string, string | undefined>;

/** 判断の材料を同じお客さんとして見る子の行の札（第二・第三希望）。物置の行は入れない（今まで通り自分だけ）。
 *  札の正本は second-pref-view の PREF_CHILD_LABELS（作業員W1 の #2024 で第三希望が入った・同じ夜の束で読む形に替えた） */
export const JUDGE_PERSON_CHILD_LABELS: ReadonlyArray<string> = PREF_CHILD_LABELS;

export type JudgeScopeRow = { id: string; parent_customer_id?: string | null; profile_label?: string | null };
/** condId＝条件を読む行（判断する行のまま）／personId＝人の行（会話・利益・成約の狙い）／sentIds＝送付済み／patternIds＝選び方の学び */
export type JudgeScope = { condId: string; personId: string; sentIds: string[]; patternIds: string[]; family: boolean };

/** 今まで通り（自分の行だけ） */
export function selfJudgeScope(customerId: string): JudgeScope {
  return { condId: customerId, personId: customerId, sentIds: [customerId], patternIds: [customerId], family: false };
}

const isPersonChild = (r: { profile_label?: string | null } | null | undefined) => !!r && JUDGE_PERSON_CHILD_LABELS.includes(String(r.profile_label ?? ""));

/**
 * 純: どの行から引くか。
 *   row＝判断する行・kids＝人の行（第一希望）にぶら下がる第二・第三希望の行（子の行なら兄弟も含む）
 *   第二・第三希望の行 → 人は第一希望の行・送付と選び方は家族の全部の行
 *   第二・第三希望の行を持つ第一希望の行 → 人は自分・送付と選び方は家族の全部の行
 *   それ以外（子の無い人・物置の行・親の無い子の札）→ 今まで通り
 */
export function judgeScopeOf(customerId: string, row: JudgeScopeRow | null | undefined, kids: ReadonlyArray<JudgeScopeRow>): JudgeScope {
  if (!customerId || !row || String(row.id) !== customerId) return selfJudgeScope(customerId);
  const parentId = row.parent_customer_id ? String(row.parent_customer_id) : null;
  if (parentId) {
    if (!isPersonChild(row) || parentId === customerId) return selfJudgeScope(customerId);
    const ids = [customerId, parentId];
    for (const k of kids) if (isPersonChild(k) && String(k.parent_customer_id ?? "") === parentId && !ids.includes(String(k.id))) ids.push(String(k.id));
    return { condId: customerId, personId: parentId, sentIds: ids, patternIds: ids, family: true };
  }
  const ids = [customerId];
  for (const k of kids) if (isPersonChild(k) && String(k.parent_customer_id ?? "") === customerId && !ids.includes(String(k.id))) ids.push(String(k.id));
  return ids.length > 1 ? { condId: customerId, personId: customerId, sentIds: ids, patternIds: ids, family: true } : selfJudgeScope(customerId);
}

/** DB を読んで決める。off は DB を読まずに今まで通り。読めない時も今まで通り（判断は止めない） */
export async function judgeScopeFor(db: SupabaseClient, customerId: string, env?: Env): Promise<JudgeScope> {
  if (!customerId) return selfJudgeScope(customerId);
  if (!secondPrefChildOn(env ?? (typeof process !== "undefined" ? process.env : {}))) return selfJudgeScope(customerId);
  try {
    const { data, error } = await db.from("property_customers").select("id, parent_customer_id, profile_label").eq("id", customerId).maybeSingle();
    if (error || !data) return selfJudgeScope(customerId);
    const row = data as JudgeScopeRow;
    const personId = row.parent_customer_id ? String(row.parent_customer_id) : customerId;
    if (row.parent_customer_id && !isPersonChild(row)) return selfJudgeScope(customerId);
    const { data: kids, error: ke } = await db.from("property_customers").select("id, parent_customer_id, profile_label")
      .eq("parent_customer_id", personId).in("profile_label", [...JUDGE_PERSON_CHILD_LABELS]).limit(5);
    if (ke) return row.parent_customer_id ? judgeScopeOf(customerId, row, []) : selfJudgeScope(customerId);
    return judgeScopeOf(customerId, row, (kids ?? []) as JudgeScopeRow[]);
  } catch {
    return selfJudgeScope(customerId);
  }
}
