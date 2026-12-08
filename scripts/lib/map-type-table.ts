// scripts/lib/map-type-table.ts — 地図の型の表（作業員L 2代目・2026-12-02・統括役の頼み・純関数・LLM なし・DB なし）
//   竹内さん 11/23「地図の型（土台→細分化→物差し→自動で弱い所→統括につなぐ）を他の分野でも当て統括を強め続ける」（KB 0f38f47f）。
//   今ある地図9つ（申込までの道・関係・道具・自動返信・AIX の連携・物件 C・頼み事 D・返信の組み立て A・時間）を1つの表に並べ、
//   どの地図も同じ5つの段を持つかを、決まった確かめ（ファイルがあるか・晩に回るか・gap-intake が読むか・本番のコードが使うか）で見る。
//   段の状態: ある＝動いている（晩に回る・gap-intake が読む・本番のコードが使う）／途中＝物はあるが回っていない・つながっていない／無い＝物が無い。
//   ここは「確かめ方」と「当てた証拠」だけ。直すのは地図の持ち主（owner）。表に書く証拠は今ある物だけ（新しく作る物は作ってから書く）。
//   輪の表（loop-table・①見つける〜⑤閉じる＝台本が回っているか）とは軸が違う: こちらは地図そのものの作りの段。分野の名前は輪の表とそろえる。
import { gapKeyOf, type Gap } from "./gap-types";

export const MAP_STEPS = ["foundation", "subdivide", "meter", "auto_weak", "conductor"] as const;
export type MapStep = (typeof MAP_STEPS)[number];
export const MAP_STEP_JA: Record<MapStep, string> = { foundation: "①土台", subdivide: "②細分化", meter: "③物差し", auto_weak: "④自動で弱い所", conductor: "⑤統括につなぐ" };
export type MapStepState = "ある" | "途中" | "無い";

/** 証拠の形（どれも今あるファイル・名前で確かめる）
 *  file: そのファイルがある（scripts/ か app/ からの道）
 *  foundation: 土台の表（FOUNDATION_N）にその id がある
 *  night: 晩の費用0の仕事に台本が入っている（無いが台本がある＝途中）
 *  metric: 書き手の台本が物差しの名前（頭）を持ち、晩に回る（台本はあるが物差しを書かない・晩に無い＝途中）
 *  gap: 台本が晩に回り、その出す json の名前を gap-intake が読む（片方だけ＝途中）
 *  wired: その名前（関数・定数）を本番のコード（app/ の試験でない別のファイル）が使う（ファイルはあるが使われない＝途中）
 *  live: wired に加えて、その材料のスイッチが本番で on（Vercel の env の控え＋段の表 rollout_overrides の実値）。配線済みでも本番で off なら途中
 *        （2026-12-09 作業員C・統括役の頼み: 時間の地図の「入居の1行は本番のブレインに入っている」が、本当は MOVE_IN_LINE が off だった＝届きを実値で数える） */
export type MapEvidence =
  | { k: "file"; path: string }
  | { k: "foundation"; id: string }
  | { k: "night"; script: string }
  | { k: "metric"; metric: string; writer: string }
  | { k: "gap"; script: string; file: string }
  | { k: "wired"; path: string; symbol: string }
  | { k: "live"; path: string; symbol: string; switch: string };
/** skip＝その地図には要らない段（統括役の決め・数えない＝穴にしない） */
export type MapRow = { domain: string; key: string; owner: string; steps: Readonly<Record<MapStep, readonly MapEvidence[]>>; skip?: readonly MapStep[]; note?: string };

/** 地図9つ（domain は輪の表の分野の名前とそろえる） */
export const MAP_TYPE_TABLE: readonly MapRow[] = [
  {
    domain: "申込までの地図", key: "route", owner: "作業員A",
    steps: {
      foundation: [{ k: "foundation", id: "route.path" }, { k: "foundation", id: "route.now" }, { k: "file", path: "scripts/lib/route-progress.ts" }],
      subdivide: [{ k: "night", script: "audit-route-station-daily" }, { k: "night", script: "nightly-scene-tree" }],
      meter: [{ k: "metric", metric: "route:station:", writer: "audit-route-station-daily" }, { k: "metric", metric: "route:backplan_hit", writer: "audit-route-backplan-hit" }],
      auto_weak: [{ k: "gap", script: "audit-route-progress-takeuchi", file: "audit-route-progress-takeuchi.json" }],
      conductor: [{ k: "wired", path: "app/lib/route-backplan.ts", symbol: "backplanOf" }],
    },
  },
  {
    domain: "関係の地図", key: "relation", owner: "作業員D",
    steps: {
      foundation: [{ k: "foundation", id: "n.trust" }, { k: "file", path: "app/lib/relation-wire.ts" }],
      subdivide: [{ k: "night", script: "relation-subdivide" }],
      meter: [{ k: "metric", metric: "relation:path_match_held", writer: "audit-relation-link" }],
      auto_weak: [{ k: "gap", script: "relation-subdivide", file: "relation-subdivide.json" }],
      conductor: [{ k: "wired", path: "app/lib/relation-wire.ts", symbol: "relationWireOf" }],
    },
  },
  {
    domain: "道具の地図", key: "tool", owner: "作業員L",
    steps: {
      foundation: [{ k: "file", path: "scripts/lib/tool-route-map.ts" }],
      subdivide: [{ k: "night", script: "build-tool-route-map" }],
      meter: [{ k: "metric", metric: "toolmap:", writer: "build-tool-route-map" }],
      auto_weak: [{ k: "gap", script: "audit-ledger-on-prod", file: "ledger-on-prod.json" }],
      conductor: [],
    },
    skip: ["conductor"], // 2026-12-02 統括役の決め: 道具の地図は作業の側の地図（スイッチの一生）＝本番の統括に渡す段は要らない
    note: "⑤統括につなぐは要らない（統括役の決め 12/02）",
  },
  {
    domain: "自動返信の地図", key: "auto-reply", owner: "作業員A",
    steps: {
      foundation: [{ k: "file", path: "app/lib/auto-reply-map.ts" }],
      subdivide: [{ k: "night", script: "audit-auto-reply-map" }],
      meter: [{ k: "metric", metric: "automap:", writer: "audit-auto-reply-map" }],
      auto_weak: [{ k: "gap", script: "audit-auto-reply-map", file: "auto-reply-map.json" }],
      conductor: [{ k: "wired", path: "app/lib/auto-reply-map.ts", symbol: "autoReplyMap" }],
    },
  },
  {
    domain: "AIXの連携の地図", key: "aix-linkage", owner: "作業員A",
    steps: {
      foundation: [{ k: "file", path: "scripts/lib/aix-linkage.ts" }],
      subdivide: [{ k: "night", script: "audit-aix-linkage" }],
      meter: [{ k: "metric", metric: "aix_linkage:", writer: "audit-aix-linkage" }],
      auto_weak: [{ k: "gap", script: "audit-aix-linkage", file: "aix-linkage.json" }],
      conductor: [], // 2026-12-02 統括役の決め: 要る（つなぎ方は作業員A が案を出す）＝今は「無い」の穴
    },
  },
  {
    domain: "物件の地図", key: "property", owner: "作業員C",
    steps: {
      foundation: [{ k: "file", path: "app/lib/property-thread.ts" }, { k: "file", path: "scripts/lib/property-map.ts" }],
      subdivide: [{ k: "night", script: "audit-property-map" }],
      meter: [{ k: "metric", metric: "property_map:", writer: "audit-property-map" }],
      auto_weak: [{ k: "gap", script: "audit-property-map", file: "property-map.json" }],
      conductor: [{ k: "wired", path: "scripts/lib/property-map.ts", symbol: "propertyMapOf" }],
    },
    note: "土台の物件ごとの記録（property-thread）は本番のブレインに入っている。地図の段（送った→反応→…）は統括に渡っていない",
  },
  {
    domain: "頼み事の地図", key: "asks", owner: "作業員D",
    steps: {
      foundation: [{ k: "foundation", id: "n.asks" }, { k: "file", path: "app/lib/unanswered-asks.ts" }],
      subdivide: [{ k: "night", script: "audit-asks-map" }],
      meter: [{ k: "metric", metric: "asks_map:", writer: "audit-asks-map" }],
      auto_weak: [{ k: "gap", script: "audit-asks-map", file: "asks-map.json" }],
      conductor: [{ k: "wired", path: "app/lib/unanswered-asks.ts", symbol: "unansweredAsks" }],
    },
  },
  {
    domain: "返信の組み立ての地図", key: "reply-assembly", owner: "作業員A",
    steps: {
      foundation: [{ k: "file", path: "app/lib/compose-blueprint.ts" }, { k: "file", path: "scripts/lib/reply-assembly-map.ts" }],
      subdivide: [{ k: "night", script: "audit-reply-assembly" }],
      meter: [{ k: "metric", metric: "reply_assembly:", writer: "audit-reply-assembly" }],
      auto_weak: [{ k: "gap", script: "audit-reply-assembly", file: "reply-assembly.json" }],
      conductor: [{ k: "wired", path: "scripts/lib/reply-assembly-map.ts", symbol: "REPLY_PARTS" }],
    },
    note: "部品の札（compose-blueprint の tagSentence）は書き手に入っている。葉（場面×部品×抜け）は統括に渡っていない",
  },
  {
    // 2026-12-02 作業員L 2代目（竹内さん 12/02 午後「ここの連携の部分かなり重要」）: 物件出しの条件の連携の地図
    domain: "条件の連携の地図", key: "condition-link", owner: "作業員L",
    steps: {
      foundation: [{ k: "file", path: "scripts/lib/condition-link-map.ts" }, { k: "file", path: "app/lib/condition-tiers.ts" }],
      subdivide: [{ k: "night", script: "audit-condition-link" }],
      meter: [{ k: "metric", metric: "condition_link:", writer: "audit-condition-link" }],
      auto_weak: [{ k: "gap", script: "audit-condition-link", file: "condition-link.json" }],
      conductor: [{ k: "wired", path: "app/lib/brain-pickup-tiers.ts", symbol: "brainPickupTiersMaterial" }],
    },
    note: "段の中身は作業員D・A・Cursor。⑤統括につなぐ＝ブレインの材料 condition_tiers（作業員A の brain-pickup-tiers）",
  },
  {
    domain: "時間の地図", key: "time", owner: "作業員L",
    steps: {
      foundation: [{ k: "foundation", id: "n.chrono" }, { k: "file", path: "app/lib/time-map.ts" }, { k: "file", path: "app/lib/move-in-line.ts" }],
      subdivide: [{ k: "night", script: "audit-time-map" }],
      meter: [{ k: "metric", metric: "time_map:", writer: "audit-time-map" }],
      auto_weak: [{ k: "gap", script: "audit-time-map", file: "time-map.json" }],
      conductor: [{ k: "live", path: "app/lib/move-in-line.ts", symbol: "moveInLine", switch: "MOVE_IN_LINE" }, { k: "live", path: "app/lib/time-map.ts", symbol: "timeMapLine", switch: "TIME_MAP_LINE" }],
    },
    note: "入居の1行（moveInLine・MOVE_IN_LINE）は brain-core に配線済みだが、本番で off（Vercel の env にも段の表にも無い・11/27 に作ってから試験が無く上げ忘れ＝2026-12-09 作業員C が確かめた）。予定表の1行（timeMapLine・TIME_MAP_LINE）はまだどこからも呼ばない（#808・記録 TIME_MAP_RECORD の後の段）",
  },
];

/** 確かめに使う手元の事実（audit-map-types が作る・試験は作り物を渡す） */
export type MapEnv = {
  exists: (path: string) => boolean;
  /** scripts/<name>.ts の本文（無ければ null） */
  scriptSrc: (name: string) => string | null;
  nightScripts: ReadonlySet<string>;
  /** gap-intake が読むファイルの名前が入った本文（gap-intake.ts＋それが読む口の本文） */
  gapIntakeSrc: string;
  foundationIds: ReadonlySet<string>;
  /** その名前を本番のコード（app/ の試験でない・path 以外のファイル）が使うか */
  usedInApp: (symbol: string, exceptPath: string) => boolean;
  /** スイッチが本番で on か（true/false・読めない＝null）。無い時は live の段を「途中（読めない）」にする */
  switchOnProd?: (name: string) => boolean | null;
};
const RANK: Record<MapStepState, number> = { 無い: 0, 途中: 1, ある: 2 };
export function evidenceState(e: MapEvidence, env: MapEnv): MapStepState {
  switch (e.k) {
    case "file": return env.exists(e.path) ? "ある" : "無い";
    case "foundation": return env.foundationIds.has(e.id) ? "ある" : "無い";
    case "night": return env.scriptSrc(e.script) == null ? "無い" : env.nightScripts.has(e.script) ? "ある" : "途中";
    case "metric": { const s = env.scriptSrc(e.writer); if (s == null) return "無い"; return s.includes(e.metric) && env.nightScripts.has(e.writer) ? "ある" : "途中"; }
    case "gap": { if (env.scriptSrc(e.script) == null) return "無い"; return env.nightScripts.has(e.script) && env.gapIntakeSrc.includes(e.file) ? "ある" : "途中"; }
    case "wired": return !env.exists(e.path) ? "無い" : env.usedInApp(e.symbol, e.path) ? "ある" : "途中";
    case "live": return !env.exists(e.path) ? "無い" : env.usedInApp(e.symbol, e.path) && env.switchOnProd?.(e.switch) === true ? "ある" : "途中";
  }
}
const why = (e: MapEvidence, st: MapStepState): string => {
  if (st === "ある") return "";
  switch (e.k) {
    case "file": return `${e.path} が無い`;
    case "foundation": return `土台の表に ${e.id} が無い`;
    case "night": return st === "無い" ? `${e.script} が無い` : `${e.script} は晩に回っていない`;
    case "metric": return st === "無い" ? `${e.writer} が無い` : `${e.metric} を毎晩書く台本が無い（${e.writer}）`;
    case "gap": return st === "無い" ? `${e.script} が無い` : `${e.file} を gap-intake が晩に読まない`;
    case "wired": return st === "無い" ? `${e.path} が無い` : `${e.symbol} を本番のコードが使っていない`;
    case "live": return st === "無い" ? `${e.path} が無い` : `${e.symbol}（${e.switch}）は配線と本番の値の両方が要る（使われていないか本番で off か読めない）`;
  }
};
export type MapCell = { domain: string; key: string; owner: string; step: MapStep; state: MapStepState; why: string };
/** 地図×段の状態（段の状態＝証拠のうち一番良い物・証拠が無い段は「無い」） */
export function mapTypeCellsOf(env: MapEnv, table: readonly MapRow[] = MAP_TYPE_TABLE): MapCell[] {
  const out: MapCell[] = [];
  for (const r of table) for (const step of MAP_STEPS.filter((s) => !(r.skip ?? []).includes(s))) {
    const ev = r.steps[step] ?? [];
    const sts = ev.map((e) => ({ e, st: evidenceState(e, env) }));
    const best = sts.reduce<MapStepState>((a, x) => (RANK[x.st] > RANK[a] ? x.st : a), "無い");
    out.push({ domain: r.domain, key: r.key, owner: r.owner, step, state: best, why: best === "ある" ? "" : ev.length ? sts.filter((x) => x.st !== "ある").map((x) => why(x.e, x.st)).join("・") : "証拠が表に無い（物が無い）" });
  }
  return out;
}
export function mapTypeCountsOf(cells: readonly MapCell[]): Record<MapStepState, number> {
  const c: Record<MapStepState, number> = { ある: 0, 途中: 0, 無い: 0 };
  for (const x of cells) c[x.state]++;
  return c;
}
/** 段ごとに欠けた地図（どの段が型として弱いかを横に見る） */
export function missingByStep(cells: readonly MapCell[]): Record<MapStep, string[]> {
  const o = Object.fromEntries(MAP_STEPS.map((s) => [s, [] as string[]])) as Record<MapStep, string[]>;
  for (const x of cells) if (x.state !== "ある") o[x.step].push(`${x.domain}${x.state === "途中" ? "(途中)" : ""}`);
  return o;
}
/** 欠けた段を穴に（gap-intake へ）。統括につなぐが欠けた＝届いていない（linkage）、それ以外は数え・物の欠け（unknown） */
export function mapTypeGapsOf(cells: readonly MapCell[], day: string): Gap[] {
  return cells.filter((x) => x.state !== "ある").map((x) => {
    const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause: (x.step === "conductor" ? "linkage" : "unknown") as Gap["cause"], what: `地図の型が${x.state}: ${x.domain}${MAP_STEP_JA[x.step]}`.slice(0, 30), count: 1, convs: [], examIds: [], firstSeen: day, lastSeen: day };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function mapTypeMorningLine(cells: readonly MapCell[]): string {
  const c = mapTypeCountsOf(cells);
  const n = new Set(cells.map((x) => x.domain)).size;
  const full = [...new Set(cells.map((x) => x.domain))].filter((d) => cells.filter((x) => x.domain === d).every((x) => x.state === "ある"));
  const m = missingByStep(cells);
  const weak = MAP_STEPS.map((s) => [s, m[s].length] as const).filter(([, k]) => k).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s, k]) => `${MAP_STEP_JA[s]} ${k}`);
  return `- 地図の型（地図${n}・段${cells.length}＝要らない段を除く）: ある ${c.ある}・途中 ${c.途中}・無い ${c.無い}・5段そろった地図 ${full.length}/${n}${weak.length ? `（欠けの多い段: ${weak.join("・")}）` : ""}`;
}
/** 4つの LINE の地図（統括役の頼み 12/01: 返信の組み立て A・頼み事 D・物件 C・時間 L）＝完成度の行で地図ごとの段の数を出す */
export const LINE_MAPS = ["返信の組み立ての地図", "頼み事の地図", "物件の地図", "時間の地図"] as const;
/** 完成度の段「地図の型」（map-types.json の cells から・読めなければ値なし） */
export function mapTypeStageOf(j: { cells?: ReadonlyArray<Pick<MapCell, "domain" | "state">> } | null | undefined): { value: number | null; total: number | null; extra?: string } {
  const cells = j?.cells ?? [];
  if (!cells.length) return { value: null, total: null };
  const per = (d: string) => { const xs = cells.filter((c) => c.domain === d); return xs.length ? `${d.replace(/の地図$/, "")} ${xs.filter((c) => c.state === "ある").length}/${xs.length}` : null; };
  const line = LINE_MAPS.map(per).filter(Boolean);
  return { value: cells.filter((c) => c.state === "ある").length, total: cells.length, extra: line.length ? `（LINE の地図: ${line.join("・")}）` : undefined };
}
