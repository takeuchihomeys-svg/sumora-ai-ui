// scripts/lib/conv-prefix.ts — W2 の全部の記録（exam-cache/full-record）の会話の頭8字から conversations の id を引く（読むだけ・1つに決まらない頭は返さない）
//
// 2026-12-25 作業員W1（台帳 #1729 A・#1730 B）: 全部の記録の写しは会話を頭8字でしか持たない（本文・名前を写しに残さないため）。
//   夜の読み（scripts/audit-estimate-check-branch.ts・scripts/audit-viewing-arrange-stage.ts）が customer-state を作り直す時に、頭8字→会話の id を1か所で引く。
//   頭の形は16進とハイフンの8字だけ（写しの値を or の条件にそのまま入れるので、ほかの字は弾く）。同じ頭の会話が2つ以上なら ambiguous（数えない）
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";

export const CONV_PREFIX_RE = /^[0-9a-f-]{8}$/;

export async function convIdsByPrefix(sb: SupabaseClient, prefixes: readonly string[], chunk = 20): Promise<{ ids: Map<string, string>; ambiguous: string[]; missing: string[]; rejected: string[]; error: string | null }> {
  const all = [...new Set(prefixes)];
  const uniq = all.filter((p) => CONV_PREFIX_RE.test(p));
  const rejected = all.filter((p) => !CONV_PREFIX_RE.test(p));
  const found = new Map<string, string[]>();
  for (let i = 0; i < uniq.length; i += chunk) {
    const part = uniq.slice(i, i + chunk);
    const { data, error } = await fetchAllRowsResult<{ id: string }>((from, to) => sb.from("conversations").select("id").or(part.map((p) => `id.like.${p}*`).join(",")).order("id").range(from, to), { max: 2_000, label: "conversations（頭8字から）" });
    if (error || !data) return { ids: new Map(), ambiguous: [], missing: [], rejected, error: error?.message ?? "読めない" };
    for (const r of data) { const k = String(r.id).slice(0, 8); const a = found.get(k) ?? []; if (!a.includes(r.id)) a.push(r.id); found.set(k, a); } // 同じ行が2度来ても（頁の読み直し）1つと数える
  }
  const ids = new Map<string, string>();
  const ambiguous: string[] = [], missing: string[] = [];
  for (const p of uniq) { const a = found.get(p) ?? []; if (a.length === 1) ids.set(p, a[0]); else if (a.length > 1) ambiguous.push(p); else missing.push(p); }
  return { ids, ambiguous, missing, rejected, error: null };
}
