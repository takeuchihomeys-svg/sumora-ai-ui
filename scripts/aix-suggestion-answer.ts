// scripts/aix-suggestion-answer.ts — 竹内さんの「はい／いいえ」を AI 提案タブ（aix_feature_suggestions）の status に書く（作業員D・2026-12-09）
//   はい → adopted（採用。作るのは提案タブ経由の今の流れ＝打ち合わせ→実装。コードを直接は直さない・feedback_aix_improvement_flow）
//   いいえ → dismissed（dismissed_reason に理由。画面の却下と同じ欄）
//   pending の時だけ書く（条件付き）。前後を画面に出す。消さない。--dry で書かずに前後だけ。
// 使い方: npx tsx --env-file=.env.local scripts/aix-suggestion-answer.ts --id=<id8 か uuid> --yes|--no [--reason="…"] [--dry]
import { createClient } from "@supabase/supabase-js";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const yes = process.argv.includes("--yes"), no = process.argv.includes("--no"), dry = process.argv.includes("--dry");

/** 答え→書く値（純関数・試験で使う） */
export function answerUpdateOf(answer: "yes" | "no", reason: string | null | undefined, nowIso: string): Record<string, string> {
  return answer === "yes"
    ? { status: "adopted", updated_at: nowIso }
    : { status: "dismissed", dismissed_reason: (reason ?? "").trim() || "竹内さんの答え: いいえ（毎朝の報告の上位3つ）", updated_at: nowIso };
}

async function main() {
  const id = (arg("id") ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}(?:-[0-9a-f-]{27})?$/.test(id) || yes === no) { console.error("使い方: --id=<id8 か uuid> と --yes か --no のどちらか1つ"); process.exit(2); }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  // id8 は uuid の頭（uuid 列は like できないので、pending の行から頭で探す）
  const { data, error } = await sb.from("aix_feature_suggestions").select("id, status, suggested_title, dismissed_reason").eq("status", "pending").limit(2000);
  if (error) throw error;
  const hit = ((data ?? []) as Array<{ id: string; status: string; suggested_title: string | null; dismissed_reason: string | null }>).filter((r) => r.id.startsWith(id));
  if (hit.length !== 1) { console.error(hit.length ? `頭 ${id} の pending が ${hit.length}行ある（uuid で指定）` : `頭 ${id} の pending の提案が無い（答え済みか寄せた行）`); process.exit(1); }
  const row = hit[0];
  const after = answerUpdateOf(yes ? "yes" : "no", arg("reason"), new Date().toISOString());
  console.log(`「${String(row.suggested_title ?? "").slice(0, 50)}」 前 ${JSON.stringify({ status: row.status, dismissed_reason: row.dismissed_reason })} → 後 ${JSON.stringify(after)}`);
  if (dry) { console.log("（--dry: 書いていない）"); return; }
  const { data: up, error: ue } = await sb.from("aix_feature_suggestions").update(after).eq("id", row.id).eq("status", "pending").select("id");
  if (ue || (up ?? []).length !== 1) { console.error(`書けず: ${ue?.message ?? "pending でなくなっていた"}`); process.exit(1); }
  console.log(yes ? "採用にした。作るのは提案タブ経由の流れで（打ち合わせ→実装）" : "却下にした");
}
if (process.argv[1] && /aix-suggestion-answer\.ts$/.test(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
