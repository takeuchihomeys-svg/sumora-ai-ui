// scripts/kb-tree-attach.ts — 決めの木の外の P1 を P0 の親6本（A〜F）へつなぐ（埋め込みだけ・LLM なし・既定は案だけ＝書かない）
//
// 2026-12-24 作業員W1（台帳 #1636 ②・統括役の頼み 12/24 19時半）: 直近30日の P1 437本のうち P0 に着くのは14本（3%）。
//   付け方は app/lib/kb-tree-attach.ts（今の木で根の分かっている近い P1 の10本のうち8本以上が同じ根なら付ける・日付で分けた当て直しで 85% が今の木と合う）。
//   付け先は、親の無い P1 は自分・親の鎖が親6本に着かない行は鎖の一番上（重ねない）。退役の上・親6本の外の P0 の下・輪は付けない（理由を出す）。
//   票は走らせる前の木で数える（付けた行を次の行の票に入れない＝外れが連なって広がらない）。
// 実行:
//   npx tsx --env-file=.env.local scripts/kb-tree-attach.ts [--days=30] [--write] [--out=<md>] [--limit=N] [--k=10] [--min-agree=8]
//   npx tsx --env-file=.env.local scripts/kb-tree-attach.ts --set=<id8>=<A〜F>   … 要確認の行を人が決めて付ける（親がまだ無い行だけ）
//   npx tsx --env-file=.env.local scripts/kb-tree-attach.ts --p0-extra          … 親6本の外の P0（親の無い P0）を案つきで並べる（竹内さんに聞く材料・書かない）
//   読むのは木の線（4列・約4回）・P1 の題の頭（id で引く）・行ごとの近い行（RPC 1回ずつ）。秒と読みの回数を最後に出す
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { KB_TREE_ROOTS, STUCK_JA, TREE_ATTACH_K, TREE_ATTACH_MIN_AGREE, attachTargetsOf, rootIds, rootLabel, treeTop, type AttachPlan, type StuckKind } from "../app/lib/kb-tree-attach";
import { applyTreeAttach, loadTreeLinks, planTreeAttach, planTreeAttachLocal, setTreeParent } from "./lib/kb-tree-attach-server";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

async function titlesOf(ids: ReadonlyArray<string>): Promise<{ map: Map<string, { title: string; created_at: string }>; reads: number }> {
  const map = new Map<string, { title: string; created_at: string }>();
  let reads = 0;
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await sb.from("system_design_thinking").select("id, title, created_at").in("id", ids.slice(i, i + 150));
    reads++;
    if (error) throw new Error(`題: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; title: string; created_at: string }>) map.set(r.id, { title: r.title, created_at: r.created_at });
  }
  return { map, reads };
}

async function main() {
  const t0 = Date.now();
  const roots = rootIds();
  const set = arg("set");
  const { byId, reads: linkReads } = await loadTreeLinks(sb);
  if (set) {
    const [id8, key] = set.split("=");
    const root = KB_TREE_ROOTS.find((r) => r.key === (key ?? "").trim().toUpperCase());
    if (!id8 || !/^[0-9a-f-]{8,36}$/i.test(id8) || !root) throw new Error("使い方: --set=<id8>=<A〜F>");
    const hit = [...byId.values()].filter((r) => r.id.startsWith(id8.toLowerCase()));
    if (hit.length !== 1) throw new Error(hit.length ? `id が ${hit.length} 件に当たる（もっと長く）` : "id が無い");
    if (hit[0].parent) { console.log(`もう親がある（${hit[0].parent.slice(0, 8)}）＝付けない`); return; }
    if (hit[0].priority === 0) throw new Error("P0 の親は竹内さんが決める（ここでは付けない）");
    const ok = await setTreeParent(sb, hit[0].id, root.id, "kb-tree-attach:人が決めた");
    console.log(ok ? `付けた: ${hit[0].id.slice(0, 8)} → ${rootLabel(root.id)}` : "付けなかった（親が先に付いた）");
    return;
  }
  let reads = linkReads;
  const k = Number(arg("k", String(TREE_ATTACH_K))), minAgree = Number(arg("min-agree", String(TREE_ATTACH_MIN_AGREE)));

  if (flag("p0-extra")) {
    const extra = [...byId.values()].filter((r) => r.priority === 0 && r.is_current !== false && !r.parent && !roots.has(r.id)).map((r) => r.id);
    const { plans, reads: nr, errors } = await planTreeAttach(sb, extra, byId, { k, minAgree });
    const { map, reads: tr } = await titlesOf(extra);
    reads += nr + tr;
    console.log(`# 親6本の外の P0（親の無い P0）${extra.length}本・案（書かない・P0 は竹内さんが決める）`);
    for (const p of [...plans].sort((a, b) => b.agree - a.agree)) console.log(`- ${p.id.slice(0, 8)}（${map.get(p.id)?.created_at.slice(0, 10) ?? "?"}）${(map.get(p.id)?.title ?? "").slice(0, 60)}｜案 ${rootLabel(p.root)}・${p.why}`);
    for (const e of errors) console.log(`- 読めない ${e}`);
    console.log(`秒 ${((Date.now() - t0) / 1000).toFixed(1)}・読み ${reads}回`);
    return;
  }

  const days = Number(arg("days", "30"));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const recent: string[] = [];
  for (let f = 0; f < 20_000; f += 1000) {
    const { data, error } = await sb.from("system_design_thinking").select("id").eq("is_current", true).eq("priority", 1).gte("created_at", sinceIso).order("created_at").range(f, f + 999);
    reads++;
    if (error) throw new Error(`直近の P1: ${error.message}`);
    recent.push(...((data ?? []) as Array<{ id: string }>).map((r) => r.id));
    if (!data || data.length < 1000) break;
  }
  const reachBefore = recent.filter((id) => treeTop(id, byId, roots).root).length;
  const { targets, via, stuck } = attachTargetsOf(recent, byId, roots);
  const limit = Number(arg("limit", "0"));
  const run = limit > 0 ? targets.slice(0, limit) : targets;
  // 既定は手元で数える（票を入れられる P1 と付け先の埋め込みを1回ずつ読む）。--rpc は入れる時と同じ口（行ごとに RPC・取る数を段で広げる）
  const errors: string[] = [];
  let poolN = 0;
  let plans: AttachPlan[];
  if (flag("rpc")) { const r = await planTreeAttach(sb, run, byId, { k, minAgree }); plans = r.plans; reads += r.reads; errors.push(...r.errors); }
  else { const r = await planTreeAttachLocal(sb, run, byId, { k, minAgree }); plans = r.plans; reads += r.reads; poolN = r.pool; }
  const by = (s: AttachPlan["state"]) => plans.filter((p) => p.state === s);
  const countRoots = (ps: AttachPlan[]) => KB_TREE_ROOTS.map((r) => `${r.key} ${ps.filter((p) => p.root === r.id).length}`).join("・");
  const recentSet = new Set(recent);
  const gained = (ps: AttachPlan[]) => ps.reduce((s, p) => s + (recentSet.has(p.id) ? 1 : 0) + (via.get(p.id) ?? []).filter((x) => recentSet.has(x)).length, 0);
  const stuckBy = (Object.keys(STUCK_JA) as StuckKind[]).map((kd) => [kd, stuck.filter((s) => s.kind === kd).length] as const).filter(([, n]) => n > 0);
  const attach = by("attach"), review = by("review"), thin = by("thin");
  console.log(`# 決めの木の付け（直近${days}日の P1 ${recent.length}本・${flag("write") ? "書く" : "案だけ＝書かない（--write で付ける）"}）`);
  console.log(`- 今 P0 の親6本に着く: ${reachBefore}本（${recent.length ? Math.round((1000 * reachBefore) / recent.length) / 10 : 0}%）`);
  console.log(`- 付け先: ${targets.length}（親の無い P1 は自分・鎖の上の P1/P2 は1つにまとめる）${limit > 0 ? `・今回は ${run.length} だけ` : ""}｜付けられない ${stuck.length}（${stuckBy.map(([kd, n]) => `${STUCK_JA[kd]} ${n}`).join("・") || "—"}）`);
  console.log(`- 付ける（近い P1 ${k}本のうち ${minAgree}本以上が同じ根）: ${attach.length}（${countRoots(attach)}）→ 直近${days}日で着く行が ${reachBefore} → ${reachBefore + gained(attach)}`);
  console.log(`- 要確認（票が割れた）: ${review.length}（案 ${countRoots(review)}）｜6〜7本 ${review.filter((p) => p.agree >= 6).length}・4〜5本 ${review.filter((p) => p.agree >= 4 && p.agree < 6).length}・3本以下 ${review.filter((p) => p.agree < 4).length}`);
  if (poolN) console.log(`- 票を入れられる P1（今の木で根の分かっている P1）: ${poolN}`);
  console.log(`- 近い P1 が足りない（thin）: ${thin.length}${errors.length ? `｜読めない ${errors.length}（${errors.slice(0, 3).join(" ／ ")}）` : ""}`);
  if (flag("write")) {
    const a = await applyTreeAttach(sb, attach, "kb-tree-attach");
    console.log(`- 付けた: ${a.attached.length}・付けなかった（親が先に付いた）${a.skipped.length}・失敗 ${a.errors.length}${a.errors.length ? `（${a.errors.slice(0, 3).join(" ／ ")}）` : ""}・書き ${a.writes}回`);
  }
  const out = arg("out");
  if (out) {
    const { map, reads: tr } = await titlesOf([...review, ...thin, ...attach].map((p) => p.id));
    reads += tr;
    const row = (p: AttachPlan) => `| ${p.id.slice(0, 8)} | ${map.get(p.id)?.created_at.slice(0, 10) ?? "?"} | ${(map.get(p.id)?.title ?? "").replace(/\|/g, "／").slice(0, 70)} | ${rootLabel(p.root)} | ${p.agree}/${p.used} | ${(via.get(p.id) ?? []).length} |`;
    const head = "| id | 作った日 | 題（頭） | 案の根 | 票 | 下の行 |\n|---|---|---|---|---|---|";
    writeFileSync(out, [
      `# 決めの木の付けの案（${new Date().toISOString().slice(0, 10)}・直近${days}日・${flag("write") ? "付けた" : "書いていない"}）`, "",
      `付けるのは近い P1 ${k}本のうち ${minAgree}本以上が同じ根の時だけ。要確認は人が決めて \`npx tsx --env-file=.env.local scripts/kb-tree-attach.ts --set=<id8>=<A〜F>\` で付ける。`, "",
      `## 要確認（${review.length}・票の多い順）`, "", head, ...[...review].sort((a, b) => b.agree - a.agree || String(a.root).localeCompare(String(b.root))).map(row), "",
      `## 近い P1 が足りない（${thin.length}）`, "", head, ...thin.map(row), "",
      `## 付ける（${attach.length}）`, "", head, ...attach.map(row), "",
      `## 付けられない（${stuck.length}）`, "", ...stuck.map((s) => `- ${s.id.slice(0, 8)}: ${s.why}`), "",
    ].join("\n"), "utf8");
    console.log(`- 書き出し: ${out}`);
  }
  console.log(`秒 ${((Date.now() - t0) / 1000).toFixed(1)}・読み ${reads}回`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
