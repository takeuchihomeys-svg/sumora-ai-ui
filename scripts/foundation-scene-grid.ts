// scripts/foundation-scene-grid.ts — 土台8つ × 返信の場面ごとに「決まりがあるか」「物差しがあるか」の表（読むだけ・LLM なし・費用0・作業員N・2026-11-21・台帳 #464）
//
// 竹内さん「土台の部分もちゃんと具体的にするように細かく・徹底的に」（台帳 #464）。統括役の頼み: 8つの土台ごとに、場面ごとの決まりの有無と物差しの有無を表にし、無い所を持ち主つきで台帳へ。
//   決まり: 設計知見の現行の P0〜P2 で、場面の札（場面:〇〇・design-knowledge-rag の KB_SCENES）か題の場面の語が当たり、かつ土台の語が題・本文の頭に当たる行の数（0＝無い）
//   物差し: 土台の表（scripts/lib/foundation-table.ts）の台本のうち、場面で分けて数える物（SCENE_SPLIT）があれば「場面ごと」、台本はあるが場面で分けない物は「全体だけ」、無ければ「無い」
//   --write の時だけ、無い所を台帳に足す（origin=found_gap・持ち主は土台の表の持ち主・題で重ねない）
// 実行: npx tsx --env-file=.env.local scripts/foundation-scene-grid.ts [--write] [--json]
import { ledgerAreaForWrite } from "../app/lib/ledger-area-dict"; // #1886 ② 分野は辞書を通す
import { createClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";
import { KB_SCENES } from "../app/lib/design-knowledge-rag";
import { FOUNDATION_N } from "./lib/foundation-table";
import { inOriginMain } from "./check-foundation";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

const SCENES = (Object.keys(KB_SCENES) as Array<keyof typeof KB_SCENES>).filter((k) => k !== "other");
/** 土台の語（題・本文の頭に当たれば、その土台の決まりと数える） */
export const FOUNDATION_TERMS: Record<string, RegExp> = {
  "n.flex": /臨機応変|型外|いつもと違う|決まりに当てない|聞き返/,
  "n.trust": /信頼|正直|伏せ|一つ一つに答え|言い切/,
  "n.feeling": /気持ち|潜在|不安|気がかり|迷い/,
  "n.appeal": /訴求|推す点|刺さ|オススメポイント|一押し/,
  "n.chrono": /時系列|いつ言った|日付|日をまたい|先ほど|鮮度/,
  "n.promise": /約束|期限|出来次第|果たし/,
  // 2026-11-21 作業員M: 要件は「確認事項・依頼ごと・約束が複数・要件ごと・turn_contract・asks」の語でも書かれている（網が狭かった）
  "n.asks": /要件|依頼ごと|一つ一つ|答え漏れ|複数の依頼|確認事項|約束が複数|要件ごと|turn_contract|asks/,
  "n.link": /つなぎ|誘導|次への|締め|誘い/,
  // 2026-11-29 作業員L（場面の決まりの空き 83/135・#498）: 後から足した土台に語が無く、場面の決まりが何行あっても0と数えていた（— の行）
  "route.path": /申込までの地図|本線|分かれ道|道筋/,
  "route.now": /今どこ|現状把握|現状の把握|今の駅|どの段階/,
  "n.closing": /決めに行く|背中を押|クロージング|決め手|申込へ(?:の)?(?:誘|進|押)/,
};
/** 2026-11-29 作業員L: 場面で分けない土台（連携の部品・届き方と記録の土台＝返信の場面ごとの決まりを持たない）。場面の決まりの空きの欄に数えない */
/** 名前 → 語（記号を外して文字どおり当てる） */
export const termOfName = (name: string): RegExp | null => { const n = name.replace(/[（(].*$/, "").trim(); return n ? new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : null; };
export const SCENE_NOT_APPLICABLE = new Set(["l.dealflow", "l.intake_reach", "l.writer_reach", "n.lessons"]);
/** 2026-11-29 竹内さん「全部推奨で」（確認の一覧【11】〜【14】）: 場面の札は後から付けず、表の側で場面の決まりに結ぶ行（KB の id の頭8字）。"*" は全部の場面。
 *   e0e83baa・adc4d260 はその場面の決まり（竹内さんの確認済み・ac10c447）／他は「場面ごとに分けず全場面の決まりで回す」の決定そのもの */
export const SCENE_RULE_EXTRA: Record<string, Record<string, string[]>> = {
  "n.flex": { ack: ["e0e83baa", "ac10c447"], cost: ["adc4d260", "ac10c447"], property_send: ["adc4d260", "ac10c447"], "*": ["ac10c447"] },
  "route.path": { "*": ["4cb8b2de"] }, "route.now": { "*": ["4cb8b2de"] }, "n.closing": { "*": ["4cb8b2de"] },
  "n.chrono": { considering: ["7cb78727"] }, "n.asks": { considering: ["7cb78727"] },
  "n.appeal": { conditions: ["291314a1"] },
};
export function sceneRuleExtraN(fid: string, scene: string): number { const e = SCENE_RULE_EXTRA[fid]; return e ? new Set([...(e[scene] ?? []), ...(e["*"] ?? [])]).size : 0; }
/** 場面で分けて数える物差しの台本（それ以外は全体だけ） */
// 2026-11-30 作業員L（#505）: audit-closing-takeuchi も場面ごとに数える（決めに行くの土台の物差しが「全体だけ」だった）
export const SCENE_SPLIT = new Set(["scripts/audit-closing-takeuchi.ts", "scripts/audit-writer-linkage.ts", "scripts/audit-closing-by-scene.ts", "scripts/audit-feeling-by-scene.ts", "scripts/audit-off-pattern.ts", "scripts/tsunagi-census.ts", "scripts/audit-guide.ts", "scripts/audit-ask-route-takeuchi.ts", "scripts/audit-promise-kept.ts", "scripts/audit-time-reply-scene.ts", "scripts/audit-appeal-by-scene.ts" /* 2026-11-28 作業員A #755 訴求を駅で分けて数える */, "scripts/audit-route-station-daily.ts" /* 2026-11-28 #758・#761 道筋・今どこを駅ごとに毎晩（route:station:*） */]); // 2026-11-22 作業員L（#501・#502）: 約束の期限内（#495 から場面ごと）・時の言葉への返し方（場面ごと） // audit-ask-route-takeuchi は 11/18 から場面ごと（作業員M）

/** 1つの土台×場面の決まりの数（純関数） */
/** 2026-11-23 作業員N（穴の型④ 数え方の誤りで低く見える）: 場面の札の表記ゆれ（KB の現行に 場面:物件オススメ 9・場面:検討 3 ほか）を正しい札に読み替える（純関数） */
export const SCENE_TAG_ALIAS: Record<string, string> = {
  "場面:物件オススメ": "場面:物件を送る", "場面:物件": "場面:物件を送る", "場面:検討": "場面:検討中", "場面:条件変更": "場面:条件",
  "場面:見積": "場面:初期費用", "場面:費用": "場面:初期費用", "場面:お礼": "場面:短いお礼", "場面:審査": "場面:申込", "場面:手続き": "場面:申込", "場面:持ち込み": "場面:物件を送ってきた",
};
export const normTags = (tags: string[] | null | undefined): string[] => (tags ?? []).map((t) => SCENE_TAG_ALIAS[t] ?? t);
export function rulesFor(rows: ReadonlyArray<{ title: string; insight: string | null; tags: string[] | null }>, term: RegExp, scene: { tag: string; titleRe: RegExp | null }): number {
  return rows.filter((r) => (normTags(r.tags).includes(scene.tag) || (scene.titleRe ? scene.titleRe.test(r.title) : false)) && term.test(`${r.title} ${(r.insight ?? "").slice(0, 200)}`)).length;
}

export type SceneGridRow = { id: string; name: string; owner: string; measure: "場面ごと" | "全体だけ" | "無い"; cells: Record<string, number>; all: number };
/** 土台×場面の表を作る（設計知見の現行 P0〜P2 を1回読む・LLM なし）。foundation-fill（土台の埋まり）と self-improve からも呼ぶ */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function sceneGrid(sb: any): Promise<{ scenes: string[]; grid: SceneGridRow[] }> {
  // 2026-11-29 作業員L: 現行の P0〜P2 は 2,574行（11/29）＝.limit(5000) は 1,000行で静かに切れ、残りの決まりを数えていなかった（場面の決まりの空き 83/135 の一部は数え方の穴）。全部を頁で読む
  const { data, error } = await fetchAllRowsResult<{ id: string; title: string; insight: string | null; tags: string[] | null; priority: number | null }>((f, t) => sb.from("system_design_thinking").select("id,title,insight,tags,priority").eq("is_current", true).lte("priority", 2).order("id").range(f, t), { label: "foundation-scene-grid の設計知見" });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Array<{ id: string; title: string; insight: string | null; tags: string[] | null; priority: number | null }>;
  // 2026-11-21 統括役の決め: 場面の札が無い P0/P1 の決まり（全部の場面に効く）は別の列「全場面」に数える（場面の札を後から付けると KB の札が増えて崩れるため）
  const sceneMatch = (r: { title: string; tags: string[] | null }) => SCENES.some((sk) => normTags(r.tags).includes(KB_SCENES[sk].tag) || ((KB_SCENES[sk] as { titleRe: RegExp | null }).titleRe?.test(r.title) ?? false));
  const allSceneRows = rows.filter((r) => (r.priority ?? 9) <= 1 && !sceneMatch(r));
  const grid: SceneGridRow[] = [];
  for (const f of FOUNDATION_N) {
    if (SCENE_NOT_APPLICABLE.has(f.id)) continue;
    // 2026-11-30 作業員L（統括役の決め・表の自動の行）: 語の表に無い新しい土台は名前を語にする（行は FOUNDATION_N から自動・語は上書き分だけ手で書く）
    const term = FOUNDATION_TERMS[f.id] ?? termOfName(f.name);
    const ms = f.measures.filter((m) => existsSync(m) || inOriginMain(m));
    const measure = ms.some((m) => SCENE_SPLIT.has(m)) ? "場面ごと" : ms.length ? "全体だけ" : "無い";
    const cells: Record<string, number> = {};
    for (const s of SCENES) cells[s] = (term ? rulesFor(rows, term, KB_SCENES[s] as { tag: string; titleRe: RegExp | null }) : 0) + sceneRuleExtraN(f.id, s);
    const all = term ? allSceneRows.filter((r) => term.test(`${r.title} ${(r.insight ?? "").slice(0, 200)}`)).length : 0;
    grid.push({ id: f.id, name: f.name, owner: f.owner, measure, cells, all });
  }
  return { scenes: SCENES, grid };
}

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { grid } = await sceneGrid(sb);
  if (process.argv.includes("--json")) { console.log(JSON.stringify({ scenes: SCENES, grid })); return; }
  console.log(`| 土台 | 物差し | 全場面（P0/P1） | ${SCENES.map((s) => KB_SCENES[s].tag.replace("場面:", "")).join(" | ")} | 決まりの無い場面 |`);
  console.log(`|---|---|---|${SCENES.map(() => "---").join("|")}|---|`);
  for (const g of grid) {
    const none = SCENES.filter((s) => !g.cells[s]);
    console.log(`| ${g.name}（${g.owner}） | ${g.measure} | ${g.all || "—"} | ${SCENES.map((s) => String(g.cells[s] || (g.all ? "全" : "—"))).join(" | ")} | ${none.length}${none.length && g.all ? "（全場面の決まりあり）" : ""} |`);
  }
  if (process.argv.includes("--write")) {
    const { data: open } = await sb.from("work_items").select("title").eq("origin", "found_gap").not("stage", "in", "(done,dropped)").limit(3000);
    const have = new Set(((open ?? []) as Array<{ title: string }>).map((r) => r.title));
    let added = 0;
    for (const g of grid) {
      const none = SCENES.filter((s) => !g.cells[s]).map((s) => KB_SCENES[s].tag.replace("場面:", ""));
      const items: string[] = [];
      if (none.length) items.push(`土台「${g.name}」の場面ごとの決まりが無い（${none.join("・")}）${g.all ? "・全場面の決まりはある" : ""}`);
      if (g.measure !== "場面ごと") items.push(`土台「${g.name}」の物差しが${g.measure === "無い" ? "無い" : "場面で分かれていない（全体だけ）"}`);
      for (const title of items) {
        if (have.has(title)) continue;
        const owner = g.owner.split("・")[0] || "統括役";
        const { data: ins } = await sb.from("work_items").insert({ title, origin: "found_gap", stage: "todo", area: ledgerAreaForWrite("土台", title), owner, priority: 10, next_step: "台帳 #464（土台を場面ごとの決まり＋物差しまで細分化）の子・foundation-scene-grid で見つけた。決まりが無い場面は竹内さんの実送信で過半数の形を数えてから KB へ（割れたら推奨つきで竹内さんに）" }).select("id").single();
        if (ins) { added++; await sb.from("work_item_events").insert({ item_id: (ins as { id: number }).id, to_stage: "todo", actor: "foundation-scene-grid", kind: "assign", note: `持ち主 ${owner}・#464 の子` }); }
      }
    }
    console.log(`台帳に足した ${added}行`);
  }
}

if (process.argv[1]?.endsWith("foundation-scene-grid.ts")) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
