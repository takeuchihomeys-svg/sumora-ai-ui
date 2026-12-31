// scripts/check-linkage.ts — 自己改善の芯 ③「連携が弱い」の点検（読むだけ・LLM なし・費用0・作業員N・2026-11-21・台帳 #473）
//
// 竹内さん 11/21「足りていない土台を見つける・細分化が必要な物を細分化する・連携の弱い所を連携させる・統括の判断を強化する、を自己改善の仕組で特に強化すれば更に質が上がる」。
//   入力（今ある物を使い回す）:
//     連携の地図の見張り（作業員L の linkage-watch-server.runLinkageWatch）… 地図の行ごとに つながっている／切れている／親が off／空が多い／測れない
//       → 「作ったが届いていない」= 切れている・親が off・空が多い の行（物件選び↔LINE の bridge・tool_* の行＝作業員K2 の地図も同じ表にある）
//     統括→書き手（作業員L の scripts/audit-writer-linkage.ts --json）… 決めた事の欄ごとに 値のある番 → ①書き手に届いた → ②下書きに入った
//       → 「届いたが使われていない」= ①は届いたのに②に入らない割合
//   数: core:linkage = 地図のつながっている行 ÷ 測れた行（%）。欄の届き・使われも quality_daily へ（self-improve が入れる）。低い順に並べ、持ち主（地図の owner）を付ける。
// 実行: npx tsx --env-file=.env.local scripts/check-linkage.ts [--json]
import { ledgerAreaForWrite } from "../app/lib/ledger-area-dict"; // #1886 ② 分野は辞書を通す
import { createClient } from "@supabase/supabase-js";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runLinkageWatch } from "../app/lib/linkage-watch-server";
import { LINKAGE_MAP, substateNetReadLine } from "../app/lib/linkage-map";
import { loadPreDecisionSaved, preDecisionMorningPart, preDecisionSaveDir, preDecisionWeekPart, type PreSaved } from "./lib/exam-pre-decision-same";
import { runTsx, appealViaToolNow } from "./lib/self-improve-growth";
import { existsSync } from "node:fs";
import { inOriginMain } from "./check-foundation";
import { currentOwnerOf } from "./lib/live-owner";

export type LinkWeak = { kind: "not_delivered" | "delivered_unused"; id: string; label: string; rate: number | null; owner: string; why: string };

/** 地図の行の結果と書き手の欄から、弱い所を低い順に（純関数） */
export function weakLinksOf(
  rows: ReadonlyArray<{ id: string; status: string; why: string; fill: number | null }>,
  fields: ReadonlyArray<{ key: string; label?: string; val: number; writerOk: number; inDraft: number; inDraftN?: number }>,
  ownerOf: (id: string) => string,
): { score: number | null; measured: number; connected: number; weak: LinkWeak[]; noDenominator: Array<{ id: string; owner: string; why: string }>; onWait: Array<{ id: string; owner: string; why: string }>; few: Array<{ id: string; owner: string; why: string }> } {
  // 2026-11-28 作業員L（台帳 #858・統括役の決め）: 作る側のスイッチが off（parent_off）の行は届く道の切れではなく on 待ち＝「on 待ち」の欄に分け、つながり % の分母から外す
  // 2026-12-25 作業員W2（#992）: 数が少ない（few・分母が LINKAGE_MIN_DENOM 未満）行も測れた行に数えない（つながり % の分母の外・「記録に残らない」にも数えない）
  const measured = rows.filter((r) => r.status !== "unknown" && r.status !== "parent_off" && r.status !== "few");
  const few = rows.filter((r) => r.status === "few").map((r) => ({ id: r.id, owner: ownerOf(r.id), why: r.why }));
  const onWait = rows.filter((r) => r.status === "parent_off").map((r) => ({ id: r.id, owner: ownerOf(r.id), why: r.why }));
  const connected = measured.filter((r) => r.status === "connected").length;
  const weak: LinkWeak[] = [];
  for (const r of measured) if (r.status !== "connected") weak.push({ kind: "not_delivered", id: r.id, label: r.id, rate: r.fill == null ? null : Math.round(r.fill * 1000) / 10, owner: ownerOf(r.id), why: r.why });
  for (const f of fields) {
    if (!f.val) continue;
    // 2026-12-31 統括役（台帳 #907 ②・型 T5＝分母の食い違い）: 下書きに入ったかの分母は「下書きで数えた番」inDraftN（audit-writer-linkage・writer-field-metrics の欄ごとの率と同じ）。
    //   前は届いた番 writerOk で割っていた＝下書きで数えない欄（near は inDraftN 0・891a16831）が毎朝「届いたのに下書きに入らない 0%」に出ていた（12/28〜12/30 の朝の1枚に3日続けて）。
    //   inDraftN 0 の欄は使われたかを測れない＝「使われていない」に出さない（届いたかは今まで通り見る）。inDraftN の無い古い形は今まで通り writerOk で割る
    const counted = typeof f.inDraftN === "number", usedDen = counted ? (f.inDraftN as number) : f.writerOk;
    const delivered = f.writerOk / f.val, used = usedDen ? f.inDraft / usedDen : counted ? null : 0;
    if (delivered < 0.5) weak.push({ kind: "not_delivered", id: `writer.${f.key}`, label: f.label ?? f.key, rate: Math.round(delivered * 1000) / 10, owner: "作業員L", why: `書き手の注記に届いた ${f.writerOk}/${f.val}` });
    else if (used !== null && used < 0.5) weak.push({ kind: "delivered_unused", id: `writer.${f.key}`, label: f.label ?? f.key, rate: Math.round(used * 1000) / 10, owner: "作業員L", why: counted ? `届いたのに下書きに入らない（入った ${f.inDraft}/${usedDen}・下書きで数えた番）` : `届いたのに下書きに入らない（入った ${f.inDraft}/${f.writerOk}）` });
  }
  weak.sort((a, b) => (a.rate ?? -1) - (b.rate ?? -1));
  // 穴の型②「記録に残らない（分母が無い）」（統括役 11/21）: 地図の行のうち、値のある番の数（分母）が取れない行＝status unknown（記録の欄が無い・見張りにつないでいない・読めない）
  // 2026-11-29 統括役の決め（#866）: 分母を持たない道具の行（地図の fill が src none で読む側も無い＝next.measure など）は「記録に残らない」に数えない
  const toolRows = new Set(LINKAGE_MAP.filter((m) => m.fill.src === "none" && !m.readers.length).map((m) => m.id));
  const noDenominator = rows.filter((r) => r.status === "unknown" && !toolRows.has(r.id)).map((r) => ({ id: r.id, owner: ownerOf(r.id), why: r.why }));
  return { score: measured.length ? Math.round((connected / measured.length) * 1000) / 10 : null, measured: measured.length, connected, weak, noDenominator, onWait, few };
}

/**
 * 2026-12-25 作業員W2（台帳 #992 ④・統括役の決め 12/25）: 地図の「届いていない」行（切れている・空が多い＝weakLinksOf の not_delivered・地図の行だけ）を台帳の行に。
 *   今までは self-improve の芯の行と直す一覧（coreFix）に出るだけで台帳に入らず、check-linkage --write も「記録に残らない」だけを足していた＝届いていない行に持ち主の行が無かった。
 *   1つの題に1行: 開いている行の題にその id があれば、その題をそのまま使う（addFoundGaps が題で重ね、次の一手を足す）＝#992「連携: 届いていない3つ（read.topic_state・…）」に重ねる。
 *   書き手の欄（writer.*）・物件オススメ→売上サポ（appeal.via_tool）は地図の行でないので入れない（芯の行には今まで通り出る）
 */
export function linkWeakLedgerItems(
  weak: ReadonlyArray<LinkWeak>, openTitles: ReadonlyArray<string>, ownerOf: (owner: string, id: string) => string,
  mapIds: ReadonlySet<string> = new Set(LINKAGE_MAP.map((r) => r.id)),
): Array<{ title: string; owner: string; next: string; area: string }> {
  const out: Array<{ title: string; owner: string; next: string; area: string }> = [];
  for (const w of weak) {
    if (w.kind !== "not_delivered" || !mapIds.has(w.id)) continue;
    const title = openTitles.find((t) => t.includes(w.id)) ?? `連携の地図: 届いていない ${w.id}`;
    if (out.some((x) => x.title === title)) continue;
    out.push({ title, owner: ownerOf(w.owner, w.id), next: `check-linkage（芯③）: ${w.why.slice(0, 140)}（${w.rate ?? "—"}%）→ 作る側から読む側への届きを本番の記録で確かめて直す（#992）`, area: ledgerAreaForWrite("土台", title) ?? "" });
  }
  return out;
}

export async function checkLinkage() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const rep = await runLinkageWatch(sb);
  let fields: Array<{ key: string; label?: string; val: number; writerOk: number; inDraft: number; inDraftN?: number }> = [];
  const out = join(tmpdir(), `writer-linkage-cl-${process.pid}.json`);
  try { runTsx(["scripts/audit-writer-linkage.ts", "--hours=24", "--max=60", `--json=${out}`], 180_000); fields = (JSON.parse(readFileSync(out, "utf8")).fields ?? []); } catch { /* 読めなければ地図だけ */ } finally { try { rmSync(out); } catch { /* 無し */ } }
  const owners = new Map(LINKAGE_MAP.map((r) => [r.id, r.owner ?? "-"]));
  // 2026-11-29 作業員L（朝の1枚 11/27 の 重点の下の種類 focus_sub 0/3）: 作っていない欄（配線が無い・スイッチ off＝self-improve-growth の notBuiltField・毎朝の1枚が「数えない」と書く欄）を
  //   「届いていない」に数えていた＝数え方の穴。その欄は on 待ちに回す（地図の行の parent_off と同じ扱い）
  const { notBuiltField } = await import("./lib/self-improve-growth");
  const nb = fields.filter((f) => notBuiltField(f as never));
  const r = weakLinksOf(rep.results, fields.filter((f) => !notBuiltField(f as never)), (id) => owners.get(id) ?? "-");
  for (const f of nb) r.onWait.push({ id: `writer.${f.key}`, owner: "作業員L", why: "書き手への配線が無い・スイッチ off（作っていない欄）" });
  // 物件オススメ → 売上サポ（AIX ツール）の連携（作業員K2 の発見・台帳 #479・竹内さん 11/21）: 通っていない物件は AIX がその物件を理解できない。7日で 90% に届かなければ弱い所
  const av = appealViaToolNow(7, (x) => existsSync(x) || inOriginMain(x));
  if (av && av.rate != null && av.rate < 90) {
    r.weak.push({ kind: "not_delivered", id: "appeal.via_tool", label: "物件オススメ→売上サポ（AIX ツール）", rate: av.rate, owner: "作業員K2", why: `オススメの物件のうち売上サポに同じ建物の行がある ${av.matched}/${av.n}（7日）・台帳 #479` });
    r.weak.sort((a, b) => (a.rate ?? -1) - (b.rate ?? -1));
  }
  // 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台）: 判断の前に網を読む道の数と網の種類の混ざり（毎朝の1行・self-improve が出す）
  // 2026-12-30 作業員W2（#2108・統括役の決め 12/30 10時台）: 網の道の1行の隣に、段を上げる前の probe の off/on の判断の前の材料の数
  //   （scripts/exam-pre-decision-same.ts --save が残した組・直近24時間・無い日は 未（組なし）＝0 と書かない・同じ と 時刻の数だけ違う は足さない）
  // 2026-12-30 作業員W2（#2117）: その後ろに7日の probe の組の訳の数（比べられた・版が違う・回の設定が違う・env の名前が違う・試すスイッチが同じ・読めない・多い3つまで・比べられた 0 で2組以上は ⚠）
  let preDecision: PreSaved[] | null = null;
  try { const { examCacheRoot } = await import("./lib/llm-cassette"); preDecision = loadPreDecisionSaved(preDecisionSaveDir(examCacheRoot())); } catch { preDecision = null; }
  const preNow = Date.now();
  return { ...r, netLine: `${substateNetReadLine(rep.results)}｜${preDecisionMorningPart(preDecision, preNow)}${preDecisionWeekPart(preDecision, preNow)}` };
}

if (process.argv[1]?.endsWith("check-linkage.ts")) checkLinkage().then((r) => {
  if (process.argv.includes("--json")) { console.log(JSON.stringify(r)); return; }
  console.log(`連携が弱い（地図のつながり ${r.score ?? "—"}%＝${r.connected}/${r.measured}・弱い所 ${r.weak.length}・低い順）`);
  console.log(`分母が無い（穴の型②・地図の行 ${r.noDenominator.length}）: ${r.noDenominator.map((x) => `${x.id}（${x.owner}）`).join("・") || "なし"}`);
  console.log(`on 待ち（作る側のスイッチが off・つながり % の分母の外・#858）${r.onWait.length}: ${r.onWait.map((x) => `${x.id}（${x.owner}）`).join("・") || "なし"}`);
  console.log(r.netLine);
  console.log(`数が少ない（分母が少なく切れと言えない・つながり % の分母の外・#992）${r.few.length}: ${r.few.map((x) => `${x.id}（${x.owner}）`).join("・") || "なし"}`);
  if (process.argv.includes("--write")) void (async () => {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
    const { data: open } = await sb.from("work_items").select("title").eq("origin", "found_gap").not("stage", "in", "(done,dropped)").limit(3000);
    const have = new Set(((open ?? []) as Array<{ title: string }>).map((x) => x.title));
    let added = 0;
    for (const x of r.noDenominator) {
      const title = `記録に残らない（分母が無い）: 連携の地図 ${x.id}`;
      if (have.has(title)) continue;
      // 今動いている作業員（K2・N・M・G・L・H）を先に・作業員K は K2 に（統括役 11/21）・もういない作業員だけなら統括役が配り直す
      // 読み替えは scripts/lib/live-owner.ts の1か所（作業員K→K2・作業員1／4／7／25→L・ほかは段の持ち主か統括役・統括役 11/22）
      const owner = currentOwnerOf(x.owner, x.id);
      const { data: ins } = await sb.from("work_items").insert({ title, origin: "found_gap", stage: "todo", area: ledgerAreaForWrite("土台", title), owner, priority: 20, next_step: `check-linkage（穴の型②）: ${x.why.slice(0, 160)}・値のある番の数を数えられるように記録の欄か見張りをつなぐ（台帳 #505）` }).select("id").single();
      if (ins) { added++; await sb.from("work_item_events").insert({ item_id: (ins as { id: number }).id, to_stage: "todo", actor: "check-linkage", kind: "assign", note: `持ち主 ${owner}・#505 の子` }); }
    }
    console.log(`台帳に足した ${added}行`);
  })();
  for (const w of r.weak.slice(0, 25)) console.log(`- ${w.kind === "not_delivered" ? "届いていない" : "使われていない"}｜${w.label}｜${w.rate ?? "—"}%｜${w.owner}｜${w.why.slice(0, 90)}`);
}).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
