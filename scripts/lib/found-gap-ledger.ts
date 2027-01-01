// scripts/lib/found-gap-ledger.ts — 点検で見つけた穴を台帳（work_items・origin=found_gap）に持ち主つきで足す（作業員N2・2026-11-21・台帳 #505）
//
// check-stale・check-linkage と同じ形（題で重ねない・段は todo・work_item_events に assign を1行）。穴の型③〜⑤の点検（check-windows・check-count-verified・check-off-path）が使う。
//   持ち主: 連携の地図の段の持ち主（owner-feedback-check の STAGE_OWNER）を先に・今動いている作業員に読み替え（作業員K → 作業員K2）・決まらない物は統括役
import { ledgerAreaForWrite } from "../../app/lib/ledger-area-dict"; // #1886 ② 分野は辞書を通す
import type { SupabaseClient } from "@supabase/supabase-js";
import { currentOwnerOf, LIVE_WORKERS } from "./live-owner";
import { findOpenDuplicate, mergeNextStep, type OpenRow } from "./ledger-dedup";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { rootKeysMerge } from "./root-keys"; // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）
export { LIVE_WORKERS };

/** 持ち主の決め（純関数）: 読み替えの表は scripts/lib/live-owner.ts の1か所（2026-11-22 統括役の頼み） */
export function liveOwnerOf(ownerOrStage: string, id?: string | null): string {
  return currentOwnerOf(ownerOrStage, id);
}

export type FoundGap = { title: string; owner: string; next: string; priority?: number; area?: string;
  /** 2026-11-23 作業員N2（KB 0f38f47f）: 統括に届いているか（地図の穴は必ず付ける・未確認／届いている／届いていない）。列が無い DB では付けずに入れる */
  reach?: "未確認" | "届いている" | "届いていない";
  /** 2026-12-07 作業員L 2代目（竹内さんの決定 12/07・統括役の決め ①）: 地図の葉の鍵＝work_items.forecast_leaf。地図の順位（rankLeaves）はこの欄で作業を葉に結ぶ（空だと行があっても「持ち主を決める」と出た） */
  leaf?: string;
  /** 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）: 根の鍵（rootKeysMerge を通す・無ければ空のまま） */
  rootKeys?: ReadonlyArray<string | null | undefined> };

export async function addFoundGaps(sb: SupabaseClient, gaps: ReadonlyArray<FoundGap>, actor: string): Promise<number[]> {
  if (!gaps.length) return [];
  // 2026-12-10 作業員F（統括役の頼み・二重の台帳の行の根本）: 題の全文で比べていたので、題の（…）の数が毎朝変わると同じ行をもう1行足していた。
  //   開いた行（origin を問わない）で題の頭（「（」の前）が同じ物があれば、足さずに next_step を更新する（scripts/lib/ledger-dedup）
  // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「見張りが読む所を先に」）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む（開いた行が 1,000 を超えると重ね防止から漏れて同じ行を足す）
  const { data: open } = await fetchAllRowsResult<OpenRow & { root_keys?: string[] | null }>((a, b) => sb.from("work_items").select("id,title,stage,switch_name,next_step,root_keys").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "found-gap open", enabled: true });
  const openRows = ((open ?? []) as Array<OpenRow & { root_keys?: string[] | null }>).slice();
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(5, 10).replace("-", "/");
  const added: number[] = [];
  for (const g of gaps) {
    const dup = findOpenDuplicate(openRows, { title: g.title });
    if (dup) {
      const merged = mergeNextStep(dup.next_step, g.next.slice(0, 400), day);
      if (merged) { const { error: ue } = await sb.from("work_items").update({ next_step: merged, updated_at: new Date().toISOString() }).eq("id", dup.id); if (!ue) dup.next_step = merged; }
      // 重ねた行にも根の鍵を足す（増える時だけ書く）
      const prevKeys = (dup as { root_keys?: string[] | null }).root_keys ?? [];
      const keys = rootKeysMerge(prevKeys, g.rootKeys ?? []);
      if (keys.length > rootKeysMerge(prevKeys).length) { const { error: ke } = await sb.from("work_items").update({ root_keys: keys } as never).eq("id", dup.id); if (!ke) (dup as { root_keys?: string[] | null }).root_keys = keys; }
      continue;
    }
    const owner = liveOwnerOf(g.owner);
    const rootKeys = rootKeysMerge([], g.rootKeys ?? []);
    const row = { title: g.title, origin: "found_gap", stage: "todo", area: ledgerAreaForWrite(g.area ?? "土台", g.title), owner, priority: g.priority ?? 20, next_step: g.next.slice(0, 400), ...(g.leaf ? { forecast_leaf: g.leaf } : {}), ...(rootKeys.length ? { root_keys: rootKeys } : {}) };
    let { data: ins, error } = await sb.from("work_items").insert(g.reach ? { ...row, conductor_reach: g.reach } : row).select("id").single();
    // conductor_reach の列がまだ無い DB（migrate-schema の前）では、欄の値を次の一手の頭に書いて入れる
    if (error && g.reach && /conductor_reach/.test(error.message)) ({ data: ins } = await sb.from("work_items").insert({ ...row, next_step: `［統括に届いているか: ${g.reach}］${g.next}`.slice(0, 400) }).select("id").single());
    if (ins) {
      const id = (ins as { id: number }).id;
      added.push(id);
      openRows.push({ id, title: g.title, stage: "todo", next_step: g.next });
      await sb.from("work_item_events").insert({ item_id: id, to_stage: "todo", actor, kind: "assign", note: `持ち主 ${owner}・#505 の子` });
    }
  }
  return added;
}
