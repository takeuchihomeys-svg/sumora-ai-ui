// scripts/lib/loop-table.ts — 輪の表（作業員L・2026-11-30・竹内さん 11/30「仕組化して強化できるところは仕組化する・細分化して細かく、土台も強化する仕組み」・純関数）
//   分野12 × 輪の段5（①見つける ②細分化の案 ③土台 ④統括・ブレイン・試験へのつなぎ ⑤閉じる）に、今ある台本（scripts/*.ts）を当てる。
//   段の状態: 自動＝晩の費用0の仕事か毎朝の self-improve か Vercel の cron が回している台本がある／手＝台本はあるが人が流す／無い＝台本が無い。
//   「無い」「手」の段は穴（gap-types・cause=unknown）として gap-intake に流し、A の細分化の案に回す。当て方は L の案（持ち主が直す）。
//   2026-11-30: ⑤閉じるが無かった7分野は audit-domain-close（分野の物差しが直しの on の前後で上がったか）で閉じる
import { gapKeyOf, type Gap } from "./gap-types";

export const LOOP_STAGES = ["find", "subdivide", "foundation", "link", "close"] as const;
export type LoopStage = (typeof LOOP_STAGES)[number];
export const LOOP_STAGE_JA: Record<LoopStage, string> = { find: "①見つける", subdivide: "②細分化の案", foundation: "③土台", link: "④つなぎ", close: "⑤閉じる" };
export type LoopState = "自動" | "手" | "無い";

/** 分野 → 段 → 台本（scripts/ の下の名前・.ts は付けない）。空の段＝台本が無い */
export const LOOP_TABLE: Readonly<Record<string, Readonly<Record<LoopStage, readonly string[]>>>> = {
  返信: { find: ["audit-split-reply-aix"], subdivide: ["audit-scene-branches"], foundation: ["foundation-fill"], link: ["audit-writer-linkage"], close: ["audit-domain-close"] },
  AIX: { find: ["audit-aix-miss-causes"], subdivide: ["audit-appeal-by-scene"], foundation: ["audit-aix-first-move"], link: ["audit-conductor-ownership"], close: ["audit-domain-close"] },
  ブレイン: { find: ["find-brain-gaps"], subdivide: ["audit-situation-grasp"], foundation: ["build-learned-reach"], link: ["audit-material-priority-hit"], close: ["audit-on-after"] },
  統括: { find: ["check-conductor"], subdivide: ["audit-conductor-duty"], foundation: ["audit-conductor-ownership"], link: ["audit-conductor-intake-reach"], close: ["audit-domain-close"] },
  連鎖: { find: ["audit-chain-patterns"], subdivide: ["plan-week-combo"], foundation: ["audit-customer-read-chain"], link: ["audit-linkage-gap-recount"], close: ["audit-domain-close"] },
  書き手: { find: ["audit-exam-writer-match"], subdivide: ["audit-writer-field-takeuchi"], foundation: ["audit-writer-linkage"], link: ["audit-timeline-delivery"], close: ["audit-domain-close"] },
  試験: { find: ["exam-lessons-shadow"], subdivide: ["audit-exam-focus-scenes"], foundation: ["build-exam-foundation", "build-exam-dictionary"], link: ["build-claude-split"], close: ["audit-room-rule"] },
  約束: { find: ["audit-promise-kinds"], subdivide: ["audit-promise-lifecycle"], foundation: ["audit-promise-kept"], link: ["dump-decision-odp"], close: ["list-done-at-backfill"] },
  申込までの地図: { find: ["audit-route-progress-takeuchi"], subdivide: ["nightly-scene-tree"], foundation: ["audit-route-station-daily"], link: ["audit-route-backplan-hit"], close: ["audit-route-backplan-miss"] },
  // 2026-12-01 作業員D（#878・統括役の頼み）: ②細分化の案＝駅ごとの分かれ（A の relation-subdivide）と関係の数×申込（audit-relation-weight）・④つなぎ＝関係の欄（relation-wire）の届きと効き（audit-relation-link）。どれも晩の費用0の仕事
  関係の地図: { find: ["audit-relation-meters"], subdivide: ["relation-subdivide", "audit-relation-weight"], foundation: ["audit-customer-karte"], link: ["audit-relation-link"], close: ["audit-domain-close"] },
  道具の地図: { find: ["switch-life"], subdivide: ["build-switch-links"], foundation: ["build-tool-route-map"], link: ["audit-room-rule"], close: ["audit-ledger-on-prod"] },
  // 2026-12-01 作業員D（統括役の頼み）: ④つなぎ＝作業員A の cost-link-plan（費用の見張り→届け先の確かめ・晩の費用0の仕事）
  費用: { find: ["audit-exam-cost-daily"], subdivide: ["audit-night-cost"], foundation: ["build-provider-scene-table"], link: ["cost-link-plan"], close: ["audit-domain-close"] },
};

/** 2026-11-30 作業員L（統括役の決め・表の自動の行）: 土台の表（FOUNDATION_N の domain）にあって輪の表に無い分野を、5段とも空の行で足す（手の行はそのまま・上書き分だけ手で書く） */
/** 2026-12-01 作業員L（竹内さん「このように強化できる仕組み他にあればつけて強化していく・細分化して徹底的に」・統括役の頼み）: 7分野を広げる（今ある台本を当てた・無い段は [] ＝穴）。
 *  持ち主: 見積・内覧・物件出し＝作業員A／学び・本番の健康・設計知見＝作業員L／竹内さんへの質問＝作業員D（handoff-drafts の DOMAIN_OWNER_PROVISIONAL と同じ） */
export const LOOP_TABLE_EXTRA: Readonly<Record<string, Readonly<Record<LoopStage, readonly string[]>>>> = {
  見積: { find: ["audit-estimate-unsent-cause"], subdivide: ["audit-estimate-reactions"], foundation: ["audit-estimate-body"], link: ["audit-estimate-handoff"], close: [] },
  内覧: { find: ["audit-viewing-flow"], subdivide: ["audit-viewing-stage"], foundation: ["audit-viewing-sync"], link: ["audit-viewing-detail-promise"], close: [] },
  物件出し: { find: ["audit-pickup-understanding"], subdivide: ["audit-pickup-condition"], foundation: ["audit-pickup-scores"], link: ["audit-pickup-select-link"], close: [] },
  学び: { find: ["audit-learn-garbage"], subdivide: ["audit-learn-material"], foundation: ["build-learned-reach"], link: ["learn-from-latest-run"], close: ["audit-on-after"] },
  本番の健康: { find: ["linkage-watch"], subdivide: ["hazard-audit"], foundation: ["audit-night-cost"], link: [], close: [] },
  設計知見: { find: ["kb-eval"], subdivide: ["kb-curate"], foundation: ["kb-eval-set"], link: ["kb-digest"], close: [] },
  竹内さんへの質問: { find: ["owner-question-intake"], subdivide: ["owner-feedback-check"], foundation: ["owner-questions"], link: [], close: [] },
  // 2026-12-01 作業員L（竹内さん「地図の部分ちゃんと強化していくように徹底する」・統括役の頼み）: 地図を全部、輪の表の分野に（申込までの地図・関係の地図・道具の地図は上の表）
  自動返信の地図: { find: ["audit-auto-send-readiness"], subdivide: ["audit-auto-reply-map"], foundation: [], link: ["auto-send-line"], close: [] },
  AIXの連携の地図: { find: [], subdivide: [], foundation: [], link: [], close: [] }, // 作業員A が今作っている aix-linkage（台本が入ったらここに書く）
  // 2026-12-02 作業員L 2代目（統括役の頼み・4つの LINE の地図を輪の表に）: 今ある台本だけを当てた（無い段は [] ＝穴・まだ main に無い台本は「無い」に数える）。
  //   ⑤閉じる＝audit-domain-close（物差しは domain-close の DOMAIN_CLOSE_METRICS_NEW に案を足した・quality_daily に入るまでは「物差しが無い」の穴）
  返信の組み立ての地図: { find: ["audit-reply-assembly"], subdivide: [], foundation: [], link: ["audit-writer-linkage"], close: ["audit-domain-close"] }, // 作業員A
  頼み事の地図: { find: ["audit-asks-map"], subdivide: ["audit-asks-gap-subdivide"], foundation: ["audit-unanswered-asks"], link: ["audit-ask-route-takeuchi"], close: ["audit-domain-close"] }, // 作業員D（細分化は D の枝 6721857ff）
  物件の地図: { find: ["audit-property-map"], subdivide: [], foundation: ["audit-property-thread"], link: ["audit-brain-property-link"], close: ["audit-domain-close"] }, // 作業員C
  // 2026-12-02 作業員L 2代目（竹内さん 12/02 午後「ここの連携の部分かなり重要」）: 物件出しの条件の連携の地図（段1〜12・各段の中身は D・A・Cursor・見張りは L2）
  条件の連携の地図: { find: ["audit-condition-link"], subdivide: ["audit-condition-read"], foundation: [], link: ["audit-condition-link"], close: ["audit-domain-close"] },
  時間の地図: { find: ["audit-time-map"], subdivide: ["audit-timeline-by-scene", "audit-time-reply-scene"], foundation: ["audit-timeline-coverage"], link: ["audit-route-backplan-hit"], close: ["audit-domain-close"] }, // 作業員L
  // 2026-12-02 作業員D（竹内さん「物件出しの条件の読み取りを最優先で細かく把握」・統括役の頼み⑤）: 条件の読み取りの地図（項目×強さ×段・condition-tiers）。
  //   ①見つける＝C の束に当てた読み違い（audit-condition-read・晩の仕事）／③土台＝同じ台本（束と項目ごとの正解が土台）。④つなぎはブレインの1行（A が明日）が入ってから
  条件の読み取りの地図: { find: ["audit-condition-read"], subdivide: [], foundation: ["audit-condition-read"], link: [], close: [] },
};
export function loopTableWithFoundations(foundations: ReadonlyArray<{ domain?: string }>, table = { ...LOOP_TABLE, ...LOOP_TABLE_EXTRA }): Readonly<Record<string, Readonly<Record<LoopStage, readonly string[]>>>> {
  const out: Record<string, Readonly<Record<LoopStage, readonly string[]>>> = { ...table };
  for (const f of foundations) if (f.domain && !out[f.domain]) out[f.domain] = { find: [], subdivide: [], foundation: [], link: [], close: [] };
  return out;
}
export type LoopCell = { domain: string; stage: LoopStage; state: LoopState; scripts: string[]; auto: string[] };
/** 段の状態（純関数）: auto＝自動で回っている台本の名前の集まり・exists＝台本があるか */
export function loopCellsOf(auto: ReadonlySet<string>, exists: (name: string) => boolean, table = LOOP_TABLE): LoopCell[] {
  const out: LoopCell[] = [];
  for (const [domain, row] of Object.entries(table)) for (const stage of LOOP_STAGES) {
    const scripts = [...(row[stage] ?? [])].filter(exists);
    const a = scripts.filter((s) => auto.has(s));
    out.push({ domain, stage, state: a.length ? "自動" : scripts.length ? "手" : "無い", scripts, auto: a });
  }
  return out;
}
export function loopCountsOf(cells: readonly LoopCell[]): Record<LoopState, number> {
  const c: Record<LoopState, number> = { 自動: 0, 手: 0, 無い: 0 };
  for (const x of cells) c[x.state]++;
  return c;
}
/** 「無い」「手」の段を穴の形に（gap-intake へ） */
export function loopGapsOf(cells: readonly LoopCell[], day: string): Gap[] {
  return cells.filter((x) => x.state !== "自動").map((x) => {
    const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause: "unknown" as const, what: `輪の段が${x.state === "無い" ? "無い" : "手"}: ${x.domain}${LOOP_STAGE_JA[x.stage]}`, count: 1, convs: [], examIds: [], firstSeen: day, lastSeen: day };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function loopMorningLine(cells: readonly LoopCell[]): string {
  const c = loopCountsOf(cells);
  const none = cells.filter((x) => x.state === "無い").map((x) => `${x.domain}${LOOP_STAGE_JA[x.stage].slice(0, 1)}`);
  return `- 輪の表（分野${new Set(cells.map((x) => x.domain)).size}×段5）: 自動 ${c.自動}・手 ${c.手}・無い ${c.無い}${none.length ? `（無い: ${none.slice(0, 8).join("・")}${none.length > 8 ? " ほか" : ""}）` : ""}`;
}
/** self-improve の本文から、それが回している台本の名前（scripts/x.ts と import("./x")） */
/** 2026-12-02 作業員D（統括役の決め・未定41の1位）: Vercel の cron が回している台本も「自動」に数える（頭書きの決まりどおり）。
 *  vercel.json の crons にある道の route.ts が scripts/<名>.ts の名を持つ物＋同じ関数を route が呼ぶ手元の台本（CRON_EQUIV）。純関数 */
export const CRON_EQUIV: Readonly<Record<string, string>> = { "kb-curate": "/api/cron/design-knowledge" }; // 毎週の整理（design-knowledge-curation）を route が呼ぶ・手元の台本 kb-curate と同じ
export function cronScriptsOf(cronPaths: readonly string[], routeSrc: (path: string) => string, equiv: Readonly<Record<string, string>> = CRON_EQUIV): string[] {
  const paths = new Set(cronPaths.map((p) => p.split("?")[0]));
  const out = new Set<string>();
  for (const p of paths) for (const n of scriptsReferencedIn(routeSrc(p))) out.add(n);
  for (const [n, p] of Object.entries(equiv)) if (paths.has(p)) out.add(n);
  return [...out];
}
export function scriptsReferencedIn(src: string): string[] {
  return [...new Set([...src.matchAll(/scripts\/([a-z0-9-]+)\.ts/g), ...src.matchAll(/import\("\.\/([a-z0-9-]+)"\)/g)].map((m) => m[1]))];
}
