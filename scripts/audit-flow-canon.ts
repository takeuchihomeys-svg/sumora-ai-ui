// scripts/audit-flow-canon.ts — 流れの正本（連携の地図 app/lib/linkage-map.ts）の棚卸し（台帳 #2066・読むだけ・LLM 0・費用0）
//
// 2026-12-29 統括役（竹内さん 12/29 12時台「今ある部分の流れをちゃんと整備したらさらに質上がる」「一連の流れにちゃんと組み込める部分…考えて整備」・KB ced2ea36）:
//   読む物: 連携の地図の段と行（コード）・毎朝の見張り runLinkageWatch（本番のスイッチの最新1行・直近 60会話の判断の記録・RAG の件数＝軽い読み）
//           ・台帳 work_items のスイッチの行（閉じていない・id・段・持ち主・スイッチの名・試験の結果の有無だけ・頁で読む）
//           ・app/ のソース（スイッチの名前を読むファイル）
//   数え方の正本は scripts/lib/flow-canon-inventory.ts（試験 scripts/lib/__tests__/flow-canon-inventory.test.ts）。
// 実行: npx tsx --env-file=.env.local scripts/audit-flow-canon.ts [--no-watch] [--off-inv=<audit-off-switch-inventory の --json>] [--md=<出力>] [--json=<出力>]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENTRY_ORDER, entryOrderProblems, formatEntryOrderMd, LINKAGE_MAP, STAGES } from "../app/lib/linkage-map";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { DUAL_CANONS, dualCanonProblems, flowCanonInventoryOf, formatDualCanonMd, formatFlowCanonMd, type LedgerSwitchRow, type WatchLite } from "./lib/flow-canon-inventory";
import { FLOW_PLACEMENT, formatPlacementMd, placementProblems, placementTallyOf } from "./lib/flow-placement";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const NO_WATCH = process.argv.includes("--no-watch");
const ROOT = join(__dirname, "..");

function listSources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === "__tests__" || e.startsWith(".")) continue;
    const p = join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) listSources(p, out);
    else if (/\.(ts|tsx)$/.test(e)) out.push(p);
  }
  return out;
}

async function main(): Promise<void> {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  type Row = { id: number; stage: string; owner: string | null; switch_name: string | null; exam_result: string | null };
  const led = await fetchAllRowsResult<Row>((from, to) => sb.from("work_items").select("id, stage, owner, switch_name, exam_result").not("switch_name", "is", null).not("stage", "in", "(done,dropped,on)").order("id").range(from, to), { max: 20_000, label: "台帳のスイッチの行" });
  if (led.error) { console.log(`台帳を読めなかった: ${led.error.message ?? led.error}`); process.exitCode = 1; return; }
  // off の理由（not_tested・forgot 等）は棚卸しの台本の --json を読む（無ければ結果の欄で粗く）
  const reasonOf = new Map<number, string>();
  if (arg("off-inv") && existsSync(arg("off-inv"))) for (const x of JSON.parse(readFileSync(arg("off-inv"), "utf8")) as Array<{ id: number; reason: string }>) reasonOf.set(Number(x.id), String(x.reason));
  const ledger: LedgerSwitchRow[] = ((led.data ?? []) as Row[]).filter((r) => (r.switch_name ?? "").trim()).map((r) => ({ id: Number(r.id), stage: r.stage, owner: r.owner, switch_name: String(r.switch_name).trim(), hasExam: !!(r.exam_result ?? "").trim(), ...(reasonOf.size ? { reason: reasonOf.get(Number(r.id)) ?? null } : {}) }));
  // コードで読むファイル（名前を "…"・'…'・env.… の形で含むファイル・試験は除く）
  const names = [...new Set(ledger.map((r) => r.switch_name))];
  const codeFiles = new Map<string, string[]>();
  for (const f of listSources(join(ROOT, "app"))) {
    const src = readFileSync(f, "utf8");
    const rel = f.slice(ROOT.length + 1).replace(/\\/g, "/");
    for (const n of names) {
      if (src.includes(`"${n}"`) || src.includes(`'${n}'`) || src.includes(`env.${n}`)) {
        const a = codeFiles.get(n) ?? [];
        a.push(rel);
        codeFiles.set(n, a);
      }
    }
  }
  // brain-core を最後に回す（多くの名前は brain-core の名簿にもある＝読む部品のファイルを先に）
  for (const [n, fs] of codeFiles) codeFiles.set(n, [...fs.filter((x) => !x.endsWith("brain-core.ts")), ...fs.filter((x) => x.endsWith("brain-core.ts"))]);
  let watch: WatchLite[] | null = null;
  let watchNote = "";
  if (!NO_WATCH) {
    try {
      const { runLinkageWatch } = await import("../app/lib/linkage-watch-server");
      const rep = await runLinkageWatch(sb);
      watch = rep.results.map((r) => ({ id: r.id, status: r.status }));
      watchNote = `見張り: ${rep.summary}`;
    } catch (e) {
      watchNote = `見張りを回せなかった（${e instanceof Error ? e.message : String(e)}）＝状態は「測れない」`;
    }
  } else watchNote = "見張りは回していない（--no-watch）＝状態は「測れない」";
  const inv = flowCanonInventoryOf({ stages: STAGES, mapRows: LINKAGE_MAP, watch, ledger, codeFiles });
  const at = new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  // 2026-12-29 統括役（竹内さん「これちゃんとした配列にして」・804474b2）: 入口の手の配列（正本 linkage-map の ENTRY_ORDER）を棚卸しの後ろに出す・配列の点検に問題があればその前に ⚠ の1行
  const eoBad = entryOrderProblems(ENTRY_ORDER);
  // 2026-12-29 統括役（#2066「今ある部品を全部どこかの手に置き」・253a706b の新しい順）: 地図の行に載っていないスイッチを表 FLOW_PLACEMENT で手に置き、手ごとの数と置けない物を出す
  const mapSwitches = new Set<string>(LINKAGE_MAP.flatMap((r) => [...r.switches, ...r.readerSwitches]));
  const plBad = placementProblems(FLOW_PLACEMENT, { stepIds: ENTRY_ORDER.map((s) => s.id), mapSwitches });
  const placement = placementTallyOf(ledger, { table: FLOW_PLACEMENT, mapSwitches });
  const placementMd = formatPlacementMd(placement, ENTRY_ORDER.map((s) => ({ id: s.id, no: s.no, label: s.label })));
  // 2026-12-30 統括役（#2066 の【線】「正本が2つの物 0」）: 帳面 DUAL_CANONS のまだ2つの数を最後に出す（帳面の点検に問題があればその前に ⚠）
  const dcBad = dualCanonProblems(DUAL_CANONS);
  const dualOpen = DUAL_CANONS.filter((x) => x.state === "open").length;
  const md = [formatFlowCanonMd(inv, { at, watchNote }), "", ...(eoBad.length ? [`⚠ 入口の配列の点検: ${eoBad.join(" / ")}`, ""] : []), formatEntryOrderMd(), "", ...(plBad.length ? [`⚠ 置く表の点検: ${plBad.join(" / ")}`, ""] : []), placementMd,
    "", ...(dcBad.length ? [`⚠ 正本が2つの帳面の点検: ${dcBad.join(" / ")}`, ""] : []), formatDualCanonMd(DUAL_CANONS)].join("\n");
  if (arg("md")) writeFileSync(arg("md"), md);
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at, inv, placement, dualOpen, unplaced: placement.unplaced.length }, null, 1));
  console.log(md);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
