// scripts/next-work.ts — 手が空いた時の次の仕事（戻り先 → 作り中 → 柱の並びの一番上の todo）を持ち主ごとに出す（読むだけ・LLM 0・小さい読み3回）
//
// 2026-12-29 統括役（台帳 #2063・竹内さん 12/29 12時台「ちゃんと別の仕事やっていても完了したら優先して仕事していたことに戻れるように仕組と土台ちゃん整えるようにする」・KB 303df21a）:
//   作業員も統括役も、手が空いたら自分で選ばずにこの1行の1番から取る。割り込みで別の仕事に移る時は、移った先の行に return_to=<元の行> を付ける。
//   判定の正本は scripts/lib/next-work.ts（流れの点検の行 return_to_returned と同じ）。
// 実行: npx tsx --env-file=.env.local scripts/next-work.ts --owner=作業員W1   （--all で今いる持ち主ぜんぶ）
import { createClient } from "@supabase/supabase-js";
import { returnsOf, nextWorkOf, isPillarHead, type ReturnRow, type TodoRef, type WorkRef, type PillarRef } from "./lib/next-work";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { landedAtByTarget } from "./lib/next-work-read";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const ALL = process.argv.includes("--all");
const OWNERS = ALL ? ["統括役", "作業員W1", "作業員W2"] : [arg("owner")].filter(Boolean);

async function main(): Promise<void> {
  if (!OWNERS.length) { console.log("使い方: --owner=<持ち主>（例 作業員W1）か --all"); process.exitCode = 2; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  type Row = { id: number; stage: string; owner: string | null; title: string | null; return_to: number | null; progress_at: string | null; updated_at: string | null; parent_id: number | null; pillar_order: number | null; exam_labels: string[] | null };
  const cols = "id, stage, owner, title, return_to, progress_at, updated_at, parent_id, pillar_order, exam_labels";
  const ref = (r: Row): WorkRef => ({ id: Number(r.id), stage: r.stage, owner: r.owner, title: r.title ?? "", progressAt: r.progress_at ?? r.updated_at });
  const [withReturn, open] = await Promise.all([
    sb.from("work_items").select(cols).not("return_to", "is", null).limit(500),
    fetchAllRowsResult<Row>((from, to) => sb.from("work_items").select(cols).in("owner", OWNERS).in("stage", ["todo", "building"]).order("id").range(from, to), { max: 20_000, label: "next-work の todo と作り中" }),
  ]);
  if (withReturn.error || open.error) { console.log(`読めなかった: ${withReturn.error?.message ?? open.error?.message}`); process.exitCode = 1; return; }
  const rs = (withReturn.data ?? []) as Row[], os = (open.data ?? []) as Row[];
  const needIds = [...new Set([...rs.map((r) => Number(r.return_to)), ...os.map((r) => r.parent_id).filter((x): x is number => x != null)])];
  // 戻り先と柱の頭だけ（数十〜百行・500 で足りなければ増えた分は柱の並びと戻り先の判定から外れる＝下の行で知らせる）
  const more = needIds.length ? await sb.from("work_items").select(cols).in("id", needIds.slice(0, 500)).limit(500) : { data: [] as Row[], error: null };
  if (needIds.length > 500) console.log(`⚠ 戻り先と柱の頭が ${needIds.length}（500 だけ読んだ）`);
  if (more.error) { console.log(`読めなかった: ${more.error.message}`); process.exitCode = 1; return; }
  const byId = new Map(((more.data ?? []) as Row[]).map((r) => [Number(r.id), r] as const));
  // 戻り先が testing で試験の印が全部結果を持ったら、割り込みの途中でも「戻る」に出す（読めない時は今まで通りの「待ち」）
  const targets = [...new Set(rs.map((r) => Number(r.return_to)))].map((id) => byId.get(id)).filter((r): r is Row => !!r);
  const landed = await landedAtByTarget(sb, targets.map((r) => ({ id: Number(r.id), stage: r.stage, exam_labels: r.exam_labels }))).catch(() => null);
  if (!landed) console.log("⚠ 戻り先の試験の結果（exam_runs）を読めなかった＝結果が来た戻り先は「待ち」のまま出る");
  const returns = returnsOf(rs.map((r): ReturnRow => {
    const t = byId.get(Number(r.return_to));
    return { ...ref(r), returnTo: Number(r.return_to), to: t ? { ...ref(t), labelsLandedAt: landed?.get(Number(t.id)) ?? null } : null };
  }), Date.now());
  // 柱の並びは柱の頭（【絶対・柱N】）の直下の行だけ（子の子は親の仕事の中の手＝次の仕事に数えない）
  const pillars: PillarRef[] = [...new Set(os.map((r) => r.parent_id).filter((x): x is number => x != null))].filter((id) => isPillarHead(byId.get(id)?.title)).map((id) => ({ id, title: byId.get(id)?.title ?? "", order: byId.get(id)?.pillar_order ?? null }));
  const todos: TodoRef[] = os.filter((r) => r.stage === "todo").map((r) => ({ ...ref(r), parentId: r.parent_id, order: r.pillar_order }));
  // 柱の頭の行（【絶対・柱N】・段は building のまま）は作り中に数えない
  const building = os.filter((r) => r.stage === "building" && !isPillarHead(r.title)).map(ref);
  for (const owner of OWNERS) {
    const r = nextWorkOf(owner, { returns, building, todos, pillars });
    console.log(`${owner}: ${r.line}`);
    for (const b of r.back) console.log(`  └ ${b.why}`);
  }
  const waiting = returns.filter((v) => v.state === "waiting" && OWNERS.includes(v.owner ?? ""));
  for (const w of waiting) console.log(`  （待ち）${w.owner}: ${w.why}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
