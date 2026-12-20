// scripts/itandi-data-inventory.ts — ITANDI の束に既にあるデータを数えて見る（読むだけ・2026-11-27）
//
// 竹内さん「いまも itandi のデータもともとあるのちゃんと活用する」。
//   この script は、ITANDI の最新の束（scope=itandi の1行・GET のみ）の中身を「数」と「欄名の種類」で並べる。
//   名前（今の客）は出さない。欄名・場面名・段の名前だけ。
//   リアプロの束（scope=realpro / all）とは混ぜない（別の行を読むだけ・ITANDI の行だけを数える）。
//
// 実行: npx tsx --env-file=.env.local scripts/itandi-data-inventory.ts

export {}; // モジュール化（他の script の main と名前が衝突しない）
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function main() {
  if (!URL_ || !KEY) { console.error("環境変数が足りません"); process.exit(1); }
  const r = await fetch(`${URL_}/rest/v1/human_learn_profile?select=id,scope,created_at,bundle&scope=eq.itandi&order=created_at.desc&limit=1`, { headers: H, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`読めません (${r.status})`);
  const [row] = (await r.json()) as Array<{ id: number; created_at: string; bundle: Record<string, unknown> }>;
  if (!row) { console.log("itandi の行が無い"); return; }
  const b = row.bundle as Record<string, any>;
  console.log(`■ itandi の最新の束: 行 ${row.id} ${row.created_at}`);
  console.log(`  束のキー: ${Object.keys(b).join(", ")}`);
  const arrLen = (v: unknown) => (Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : 0);
  // ITANDI の points は欄の名前をキーにしたオブジェクト（{ 欄名: {n,...} }）。point_fields は無い
  console.log(`  points（欄ごと）: ${arrLen(b.points)} 欄`);
  console.log(`  opens 件数: ${arrLen(b.opens)} ／ scene_flows: ${arrLen(b.scene_flows)} ／ shot_ops: ${arrLen(b.shot_ops)}`);
  const pb = b.playbook as Record<string, any> | undefined;
  if (pb) {
    console.log(`  保存済みの手順書: build_v=${pb.build_v ?? "?"} rules_v=${pb.rules_v ?? "?"} 場面=${arrLen(pb.scenes)} 押す位置=${arrLen(pb.positions)} 開く=${arrLen(pb.opens)} 一連の流れ=${arrLen(pb.flow_series)}`);
  } else console.log("  保存済みの手順書: なし");
  const ptsRaw = (b.points ?? {}) as Record<string, { n?: number }>;
  const pf = Object.entries(ptsRaw).sort((x, y) => (y[1]?.n ?? 0) - (x[1]?.n ?? 0));
  console.log(`  押す位置（欄の名前・票）: ${pf.slice(0, 40).map(([k, v]) => `${k}=${v?.n ?? 0}`).join(" ／ ")}`);
  const sf = Array.isArray(b.scene_flows) ? b.scene_flows : [];
  console.log(`  場面の流れ（欄の並び・回数）: ${sf.slice(0, 20).map((s: any) => `${s?.scene ?? s?.label ?? "?"}:${s?.runs ?? s?.n ?? "?"}`).join(" ／ ")}`);
}

main().catch((e) => { console.error("失敗:", e instanceof Error ? e.message : String(e)); process.exit(1); });
