// scripts/lib/flow-canon-inventory.ts — 流れの正本（連携の地図 app/lib/linkage-map.ts）の棚卸し（純関数・LLM 0・DB 0）
//
// 2026-12-29 統括役（台帳 #2066・竹内さん 12/29 12時台「今一連の流れちゃんと整備できていないから質上がる為のボトルネックとなっている可能性がある
//   地図 ツリー 判断 ブレイン 返信 AIX AIX-META RAG 指標 どこを目指すか 等 今ある部分の流れをちゃんと整備したらさらに質上がる可能性ある」
//   「他にも一連の流れにちゃんと組み込める部分やより質上がる部分ちゃんと考えて整備してほしい」・KB ced2ea36・498e7800）:
//   流れの正本は新しく作らない（linkage-map.ts が 11/15 からある＝作ると2つになる）。ここは正本に対して数えるだけ:
//     ① 段ごとの部品の行と、毎朝の見張り（runLinkageWatch）の状態（つながっている／切れている／親が off／空が多い／少ない／測れない）
//     ② 台帳のスイッチの行（閉じていない）が正本の行に載っているか（載っていない＝流れのどこに置くか決まっていない＝組み込める物の候補）
//     ③ 載っていない物はコードで読む場所（ファイル）で束ねる（同じ型は束ねる・1本ずつ並べない）
//   読む台本は scripts/audit-flow-canon.ts。
export type MapRowLite = { id: string; stage: string; switches: readonly string[]; readerSwitches: readonly string[] };
export type WatchLite = { id: string; status: string };
/** reason＝off の理由の棚卸し（scripts/audit-off-switch-inventory.ts --json）の分け方（not_tested・forgot・material・owner_wait・shadow_stop）。無ければ hasExam で粗く決める */
export type LedgerSwitchRow = { id: number; stage: string; owner: string | null; switch_name: string; hasExam: boolean; reason?: string | null };
export type StageTally = { stage: string; label: string; rows: number; byStatus: Record<string, number> };
export type FamilyTally = { family: string; n: number; untested: number; ids: number[]; names: string[] };
export type FlowCanonInventory = {
  stages: StageTally[];
  ledger: { total: number; placed: number; unplaced: number; unplacedUntested: number; unplacedForgot: number; noCode: number; reasonSource: "off-inventory" | "exam_result" };
  placedByStage: Record<string, number>;
  unplacedFamilies: FamilyTally[];
  noCodeNames: string[];
};

/** 試験がまだ: off の理由の棚卸しがあればその not_tested（束の試験で結果の欄が埋まっても、そのスイッチを比べた問題が無い物を数える）。無ければ段と結果の欄で粗く */
export function untestedOf(r: LedgerSwitchRow): boolean {
  // undefined＝棚卸しを渡していない（粗く）・null＝棚卸しを渡したがその行が無い（試験中・on の手前等＝試験がまだに数えない）
  if (r.reason !== undefined) return r.reason === "not_tested";
  return (r.stage === "built_off" || r.stage === "todo" || r.stage === "building") && !r.hasExam;
}

/** ファイルの道から束ねる名前（app/lib/route-next-stone.ts → route・app/api/generate-reply/route.ts → api:generate-reply） */
export function familyOfFile(file: string): string {
  const f = String(file ?? "").replace(/\\/g, "/");
  const api = f.match(/app\/api\/([^/]+)/);
  if (api) return `api:${api[1]}`;
  const base = (f.split("/").pop() ?? "").replace(/\.(ts|tsx|js)$/, "");
  if (!base) return "?";
  if (base === "brain-core") return "brain-core";
  return base.split("-")[0] || base;
}

/** 棚卸し（純）。codeFiles＝スイッチの名前ごとにコードで読むファイル（無い名前は空） */
export function flowCanonInventoryOf(input: {
  stages: ReadonlyArray<{ id: string; label: string }>;
  mapRows: ReadonlyArray<MapRowLite>;
  watch: ReadonlyArray<WatchLite> | null;
  ledger: ReadonlyArray<LedgerSwitchRow>;
  codeFiles: ReadonlyMap<string, readonly string[]>;
}): FlowCanonInventory {
  const st = new Map((input.watch ?? []).map((w) => [w.id, w.status] as const));
  const stages: StageTally[] = input.stages.map((s) => {
    const rows = input.mapRows.filter((r) => r.stage === s.id);
    const byStatus: Record<string, number> = {};
    for (const r of rows) {
      const k = input.watch ? st.get(r.id) ?? "unknown" : "unknown";
      byStatus[k] = (byStatus[k] ?? 0) + 1;
    }
    return { stage: s.id, label: s.label, rows: rows.length, byStatus };
  });
  // 正本の行のスイッチ（作る側も読む側の親も）→ 段
  const stageOfSwitch = new Map<string, string>();
  for (const r of input.mapRows) for (const n of [...r.switches, ...r.readerSwitches]) if (!stageOfSwitch.has(n)) stageOfSwitch.set(n, r.stage);
  const placedByStage: Record<string, number> = {};
  const fam = new Map<string, FamilyTally>();
  const noCode = new Set<string>();
  let placed = 0, unplaced = 0, unplacedUntested = 0, unplacedForgot = 0;
  for (const r of input.ledger) {
    const name = String(r.switch_name ?? "").trim();
    if (!name) continue;
    const s = stageOfSwitch.get(name);
    if (s) { placed++; placedByStage[s] = (placedByStage[s] ?? 0) + 1; continue; }
    unplaced++;
    const u = untestedOf(r);
    if (u) unplacedUntested++;
    if (r.reason === "forgot") unplacedForgot++;
    const files = input.codeFiles.get(name) ?? [];
    if (!files.length) noCode.add(name);
    const family = files.length ? familyOfFile(files[0]) : "（コードに名前が無い）";
    const t = fam.get(family) ?? { family, n: 0, untested: 0, ids: [], names: [] };
    t.n++; if (u) t.untested++;
    if (t.ids.length < 8) t.ids.push(r.id);
    if (t.names.length < 4 && !t.names.includes(name)) t.names.push(name);
    fam.set(family, t);
  }
  const unplacedFamilies = [...fam.values()].sort((a, b) => b.n - a.n || a.family.localeCompare(b.family));
  return {
    stages,
    ledger: { total: placed + unplaced, placed, unplaced, unplacedUntested, unplacedForgot, noCode: noCode.size, reasonSource: input.ledger.some((r) => r.reason !== undefined) ? "off-inventory" : "exam_result" },
    placedByStage,
    unplacedFamilies,
    noCodeNames: [...noCode].sort(),
  };
}

/** 人が読む形（日本語・段の順・数だけ・名前は束の例だけ） */
export function formatFlowCanonMd(inv: FlowCanonInventory, o: { at: string; watchNote?: string }): string {
  const L: string[] = [];
  L.push(`# 流れの正本（連携の地図）の棚卸し ${o.at}`);
  L.push("");
  L.push("## ① 段ごとの部品の行と見張りの状態");
  if (o.watchNote) L.push(o.watchNote);
  L.push("| 段 | 行 | つながっている | 切れている | 親が off | 空が多い | 少ない | 測れない | 台帳のスイッチ |");
  L.push("|---|---|---|---|---|---|---|---|---|");
  for (const s of inv.stages) {
    const b = s.byStatus;
    L.push(`| ${s.label} | ${s.rows} | ${b.connected ?? 0} | ${b.broken ?? 0} | ${b.parent_off ?? 0} | ${b.sparse ?? 0} | ${b.few ?? 0} | ${b.unknown ?? 0} | ${inv.placedByStage[s.stage] ?? 0} |`);
  }
  L.push("");
  L.push(`## ② 台帳のスイッチの行（閉じていない）${inv.ledger.total}: 正本に載っている ${inv.ledger.placed}・載っていない ${inv.ledger.unplaced}（うち試験がまだ ${inv.ledger.unplacedUntested}・悪化0 なのに off ${inv.ledger.unplacedForgot}・コードに名前が無い ${inv.ledger.noCode}・試験がまだの数え: ${inv.ledger.reasonSource === "off-inventory" ? "off の理由の棚卸し" : "結果の欄が空（粗い）"}）`);
  L.push("");
  L.push("## ③ 載っていない物をコードで読む場所で束ねる（多い順）");
  L.push("| 束（ファイル） | 行 | 試験がまだ | 例（台帳 #） | 例（スイッチ） |");
  L.push("|---|---|---|---|---|");
  for (const f of inv.unplacedFamilies) L.push(`| ${f.family} | ${f.n} | ${f.untested} | ${f.ids.map((i) => `#${i}`).join(" ")} | ${f.names.join("・")} |`);
  return L.join("\n");
}

/** 正本が2つの物の帳面（台帳 #2066 の【線】「正本が2つの物 0」の数の元・純・LLM 0・DB 0）。
 *  2026-12-30 統括役: 同じ物（状態の読み・名簿・置き場の決まり）を2か所で決めていると、片方だけ直してずれる
 *    （12/30 の関所の名簿 GATE_TESTS と gate-tests.yml・細かい状態の網 v1 と v2）。
 *  機械では見つけ切れない＝見つけた人が、直す台帳の行と一緒にここへ1行足す。
 *  open＝まだ2つ（直す台帳の行がある）／one＝1つにした（残した正本と、写しのずれを止める試験を how に書く）。
 *  棚卸し（scripts/audit-flow-canon.ts）が open の数を出す＝#2066 の線はこの数が 0 */
export type DualCanon = { id: string; what: string; a: string; b: string; ledger: number; state: "open" | "one"; how?: string };
export const DUAL_CANONS: readonly DualCanon[] = [
  { id: "substate_net", what: "細かい状態の網（番ごとの状態の読み）", a: "網 v1（本番のブレインと朝の数え）", b: "LLM＋網 v2（裏の表 conductor_turn_vectors・12/27 から）", ledger: 2108, state: "open" },
  { id: "gate_tests", what: "関所の試験の名簿", a: "scripts/lib/changed-tests.ts の GATE_TESTS", b: ".github/workflows/gate-tests.yml の for", ledger: 2113, state: "one", how: "正本は GATE_TESTS・yml は写し（changed-tests.test が突き合わせてずれたら止める）" },
  { id: "switch_place", what: "スイッチを流れのどの手に置くか", a: "連携の地図の行（app/lib/linkage-map.ts）", b: "置く表（scripts/lib/flow-placement.ts）", ledger: 2066, state: "one", how: "地図の行に載っている名前は表に書かない（flow-placement.test の placementProblems が二重を止める）" },
];
/** 帳面の点検（名前の形・重なり・空・2つの場所が同じ・台帳の行・1つにした時の書き方）。純関数 */
export function dualCanonProblems(list: ReadonlyArray<DualCanon>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of list) {
    if (!/^[a-z][a-z0-9_]*$/.test(x.id)) out.push(`${x.id}: 名前の形でない（英小文字と _）`);
    if (seen.has(x.id)) out.push(`${x.id}: 重なり`);
    seen.add(x.id);
    if (!x.what.trim() || !x.a.trim() || !x.b.trim()) out.push(`${x.id}: 何か・2つの場所が空`);
    if (x.a.trim() === x.b.trim()) out.push(`${x.id}: 2つの場所が同じ`);
    if (!(Number.isInteger(x.ledger) && x.ledger > 0)) out.push(`${x.id}: 台帳の行が無い`);
    if (x.state === "one" && !(x.how ?? "").trim()) out.push(`${x.id}: 1つにしたのに、残した正本と止める試験が書いていない`);
  }
  return out;
}
/** 人が読む形（まだ2つの物が先） */
export function formatDualCanonMd(list: ReadonlyArray<DualCanon>): string {
  const open = list.filter((x) => x.state === "open");
  const one = list.filter((x) => x.state === "one");
  const L = [`## ⑤ 正本が2つの物（帳面 DUAL_CANONS・#2066 の線）: まだ2つ ${open.length}・1つにした ${one.length}`];
  if (!list.length) L.push("（帳面が空）");
  for (const x of [...open, ...one]) L.push(`- ${x.state === "open" ? "🔴 まだ2つ" : "✅ 1つにした"} ${x.what}（#${x.ledger}）: ${x.a} ／ ${x.b}${x.how ? `｜${x.how}` : ""}`);
  return L.join("\n");
}
