// app/lib/linkage-readers.ts — 正本ごとの読み手の表（受け取る側14の読み手のコードの場所・升の印の点検・表の行）（台帳 #1695 ①・純関数・DB/LLM なし・ファイルは呼ぶ側が渡す）
// 2026-12-25 作業員W2（統括役 12/25 02:06「#1695 の受け取る側の名前（13個）… 加えて strategy」・12/25 1時の #1695 段1
//   「① 読み手の表を拡げる ② 毎晩の点検（正本×読み手ごとに、コードが読むか（印）・本番で on か（段）・測っているか（試験・影））③ 台帳の口 ④ 自己点検の試験」）。
//   ここは ① の土台: 読み手ごとに「どのファイルが読み手か・今何を受け取るか・届いたかの記録の置き場」を1か所に書き、
//   升の印（via・viaMark）が本当にコードにあるか、none の升の読み手に正本の印が出ていないか（表が古い）を同じ関数で数える（試験・scripts/linkage-readers.ts・② の毎晩の点検が使う）。
//   ② で足す物: 本番で on か（brain_switch_versions の段）・測っているか（試験の答案の印・shadow_brain_runs）・台帳の口（origin=found_gap・入れ物が無ければ「新しく作る」）
import { LINKAGE_GAP_SOURCES, SINKS, LEGACY_SINKS, SINK_JA, type Sink, type GapCell, type GapSource, type CellState } from "./linkage-gap-matrix";
import { NEW_SINKS, SOURCE_MARKS, READER_CELLS, type NewSink } from "./linkage-reader-cells";

/** reader＝材料を受け取って判断・文・やる事を作る側／measure＝測る側（試験・影の比べ） */
export type SinkKind = "reader" | "measure";
export type SinkReader = {
  kind: SinkKind;
  /** 読み手のコード（倉庫の中の道・試験が実在を確かめる） */
  files: readonly string[];
  /** 今受け取っている物（12/25 にコードを読んだ1行） */
  inputs: string;
  /** 届いたかの記録の置き場（② の毎晩の点検が数える所・無い時は「なし」＝入れ物を作るのが先） */
  arrival: string;
  /** この行より後ろの当たりは割り当て（まだつないでいない）として数える（作戦の表の「読み手とつなぎ」より後ろ） */
  plannedFrom?: string;
};
export const SINK_READERS: Readonly<Record<Sink, SinkReader>> = {
  intake: { kind: "reader", files: ["app/lib/conductor-intake.ts", "app/lib/conductor-intake-server.ts"], inputs: "統括の入口（表→背景→重点・近い番）。材料は brain-core の runConductorIntake の呼び出しで組む（こちら側・事実の帳面・地図の駅・見積・成約の1行）", arrival: "brain_decision_logs.digest.mtk（材料の印）" },
  brain: { kind: "reader", files: ["app/lib/brain-core.ts"], inputs: "判断のブレイン（材料の塊・戦略の層）", arrival: "brain_decision_logs.digest.mtk（材料の印）" },
  compose: { kind: "reader", files: ["app/lib/compose-sentence-plan.ts"], inputs: "文の設計図（1文ずつの役目・何を・どうやって）", arrival: "書き手の注記（line_watch_turns）" },
  writer: { kind: "reader", files: ["app/api/generate-reply/route.ts"], inputs: "下書き（書き手の注記・RAG）", arrival: "reply_context_snapshot" },
  aix2: { kind: "reader", files: ["app/lib/aix-second-message.ts"], inputs: "AIX の2通目の文", arrival: "aix_usage_logs" },
  final: { kind: "reader", files: ["app/lib/final-check.ts"], inputs: "最後の確かめ（決まり・事実の照らし）", arrival: "final_check" },
  combo: { kind: "reader", files: ["app/lib/chain-patterns.ts", "app/lib/chain-patterns-reply.ts"], inputs: "土台どうしの組み合わせ（連鎖の型）", arrival: "brain_decision_logs.digest.mtk（chain_insight）" },
  aix_button: { kind: "reader", files: ["app/lib/aix-commander.ts", "app/lib/aix-commander-server.ts"], inputs: "AIX の統括（ボタン×ピッカーを選ぶ）＝状況のまとめ・事実の帳面（aix_desk の分: 物件・約束・済み・内覧）・担当の札・会話だけ。入口はブレインの AIX の候補", arrival: "meta.aix_desk（aix_desk_cards）" },
  aix_picker: { kind: "reader", files: ["app/lib/picker-suggest.ts", "app/api/picker-suggest-material/route.ts", "app/lib/aix-picker-map-brain.ts"], inputs: "ピッカーのおすすめ＝確認の約束の札（check_tag）・ブレインの読み（customer_questions・turn_contract）・決定の出所・今の物件・お客様の文だけ", arrival: "aix_usage_logs.prefill.picker_suggest" },
  handoff: { kind: "reader", files: ["app/lib/staff-todo-list.ts", "app/lib/staff-todo-list-server.ts", "app/lib/aix-action-items.ts", "app/lib/estimate-handoff-server.ts"], inputs: "スタッフへの引き継ぎ・やること（やることリスト・AIX要対応・見積書の引き継ぎ）", arrival: "cron_run_logs（staff-todo-list）・aix_action_items" },
  shadow: { kind: "measure", files: ["app/lib/brain-shadow.ts", "app/lib/brain-shadow-server.ts"], inputs: "影の比べ＝DB の shadow_targets（スイッチ名）の直しを on にした判断を裏で作る。どの正本を比べるかはコードでなく表の行", arrival: "shadow_brain_runs" },
  exam: { kind: "measure", files: ["scripts/brain-exam.ts", "scripts/lib/exam-snapshot-need.ts"], inputs: "判断の試験＝台帳の写し（LEDGER_ORDER）か届いたかの印（SWITCH_TARGET_MARK）がある正本だけ数えられる", arrival: "試験の答案の material_marks" },
  second_takeuchi: { kind: "reader", files: ["app/lib/second-takeuchi-build.ts", "app/lib/second-takeuchi-records.ts", "app/lib/second-takeuchi-data-server.ts", "app/lib/second-takeuchi-import-server.ts", "scripts/lib/second-takeuchi-thoughts.ts", "scripts/lib/takeuchi-model.ts"], inputs: "第2の竹内（竹内さんの送った文・押した AIX・直した下書き・設計知見の言葉・考え・予想）", arrival: "takeuchi_records・takeuchi_predictions" },
  strategy: { kind: "reader", files: ["app/lib/strategy-table.ts"], plannedFrom: "export const STRATEGY_CHAIN", inputs: "作戦の表の葉（駅・合図・次の手・KB の決まり）。読み手とつなぎ・入れ物の振り分け・作ったまま off の割り当ては段2〜3 でつなぐ（#1681）", arrival: "なし（段2〜3 で葉 id の印 strategy_leaf）" },
};
export const sinkKindOf = (k: Sink): SinkKind => SINK_READERS[k].kind;

/** W1 の作戦の表の読み手の名前（STRATEGY_CHAIN・仮の名前 aix・conductor）→ 受け取る側。12/25 に W1 が aix→aix_button・conductor→intake に揃える（揃った後もそのまま通る） */
export function sinkOfStrategyReader(name: string): Sink | null {
  const n = name === "aix" ? "aix_button" : name === "conductor" ? "intake" : name;
  return (SINKS as readonly string[]).includes(n) ? (n as Sink) : null;
}

/** 注釈（// と /* の塊）を外した行（行の数は変えない＝行の番号がそのまま使える）。文字列の中の :// は注釈にしない */
export function codeLinesOf(text: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const line of text.split(/\r?\n/)) {
    let res = "", i = 0;
    while (i < line.length) {
      if (inBlock) { const e = line.indexOf("*/", i); if (e < 0) break; inBlock = false; i = e + 2; continue; }
      const b = line.indexOf("/*", i);
      let l = line.indexOf("//", i);
      while (l > 0 && line[l - 1] === ":") l = line.indexOf("//", l + 2);
      if (b >= 0 && (l < 0 || b < l)) { res += line.slice(i, b); inBlock = true; i = b + 2; continue; }
      if (l >= 0) { res += line.slice(i, l); break; }
      res += line.slice(i); break;
    }
    out.push(res);
  }
  return out;
}

const WORD = /[A-Za-z0-9_\-]/;
/** 印が行にあるか（印の端が英数字・_・- の時は、その外側が同じ種類の字なら当たりにしない＝CONDUCTOR_FOCUS は CONDUCTOR_FOCUS_GUARD に当たらない） */
export function hasMark(line: string, mark: string): boolean {
  if (!mark) return false;
  for (let k = 0; ;) {
    const x = line.indexOf(mark, k);
    if (x < 0) return false;
    const e = x + mark.length;
    const okL = !WORD.test(mark[0]) || x === 0 || !WORD.test(line[x - 1]);
    const okR = !WORD.test(mark[mark.length - 1]) || e >= line.length || !WORD.test(line[e]);
    if (okL && okR) return true;
    k = x + 1;
  }
}

export type ReadText = (file: string) => string | null;
export type MarkHit = { file: string; line: number; mark: string; planned: boolean };
/** ファイルの注釈でない行に印のどれかがあるか（plannedFrom の行より後ろは planned） */
export function findMark(file: string, marks: readonly string[], readText: ReadText, plannedFrom?: string): MarkHit | null {
  const t = readText(file);
  if (t == null) return null;
  const ls = codeLinesOf(t);
  const cut = plannedFrom ? ls.findIndex((l) => l.includes(plannedFrom)) : -1;
  for (let i = 0; i < ls.length; i++) for (const m of marks) if (hasMark(ls[i], m)) return { file, line: i + 1, mark: m, planned: cut >= 0 && i >= cut };
  return null;
}
/** 読み手のファイルに正本の印があるか（最初の1つ） */
export function readerHitOf(sourceId: string, sink: Sink, readText: ReadText): MarkHit | null {
  const marks = SOURCE_MARKS[sourceId] ?? [];
  if (!marks.length) return null;
  const r = SINK_READERS[sink];
  for (const f of r.files) { const h = findMark(f, marks, readText, r.plannedFrom); if (h) return h; }
  return null;
}

export type StaleCell = { source: string; sink: NewSink; why: string };
/**
 * 新しい7つの読み手の升の点検（試験と scripts/linkage-readers.ts が同じ関数を使う）:
 *   ① 正本×新しい読み手に升が無い（表に正本か読み手を足したのに点検の升が無い）
 *   ② on/off の升の via のファイル（db: は外す）に viaMark が注釈でない行として無い
 *   ③ none の升なのに読み手のファイルに正本の印がある（表が古い）
 *   ④ 印の無い正本の升が unknown でない／印のある正本の升が unknown（印があるのに数えていない）
 */
export function staleReaderCells(readText: ReadText, srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES): StaleCell[] {
  const out: StaleCell[] = [];
  for (const s of srcs) {
    const marks = SOURCE_MARKS[s.id];
    for (const sink of NEW_SINKS) {
      const c = s.cells[sink];
      if (!c) { out.push({ source: s.id, sink, why: "升が無い（正本×読み手を足したら升も足す）" }); continue; }
      if (!marks) { out.push({ source: s.id, sink, why: "正本の印の名前の行が無い（SOURCE_MARKS に足す・無ければ [] で unknown）" }); continue; }
      if (!marks.length) { if (c.state !== "unknown") out.push({ source: s.id, sink, why: `印の名前が無いのに ${c.state}` }); continue; }
      if (c.state === "unknown") { out.push({ source: s.id, sink, why: "印の名前があるのに unknown（読み手のファイルを数えて on/off/none にする）" }); continue; }
      if (c.state === "on" || c.state === "off") {
        if (!c.via) { out.push({ source: s.id, sink, why: `${c.state} なのに via（読むコードの場所）が無い` }); continue; }
        if (c.via.startsWith("db:")) continue; // DB の表の行（shadow_targets）は ② の毎晩の点検で読み直す
        if (!c.viaMark) { out.push({ source: s.id, sink, why: `${c.state} なのに viaMark（当たった印）が無い` }); continue; }
        const h = findMark(c.via, [c.viaMark], readText);
        if (!h) out.push({ source: s.id, sink, why: `via ${c.via} の注釈でない行に ${c.viaMark} が無い（コードが変わった＝升を直す）` });
        continue;
      }
      const h = readerHitOf(s.id, sink, readText); // none
      if (h) out.push({ source: s.id, sink, why: `none なのに ${h.file}:${h.line} に印 ${h.mark}${h.planned ? "（割り当て）" : ""}＝表が古い（on/off に直し via を書く）` });
    }
  }
  return out;
}

export type ReaderRow = { id: string; name: string; owner: string; cells: Record<Sink, CellState | "-"> };
/** 正本ごとの読み手の表（14の読み手・升の無い所は -） */
export function readerTable(srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES): ReaderRow[] {
  return srcs.map((s) => ({ id: s.id, name: s.name, owner: s.owner, cells: Object.fromEntries(SINKS.map((k) => [k, (s.cells[k] as GapCell | undefined)?.state ?? "-"])) as Record<Sink, CellState | "-"> }));
}
export type SinkCount = Record<CellState | "-", number>;
/** 読み手ごとの升の数（on・off・none・unknown・升なし） */
export function sinkCounts(srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES): Record<Sink, SinkCount> {
  const out = Object.fromEntries(SINKS.map((k) => [k, { on: 0, off: 0, none: 0, unknown: 0, "-": 0 }])) as Record<Sink, SinkCount>;
  for (const r of readerTable(srcs)) for (const k of SINKS) out[k][r.cells[k]]++;
  return out;
}
const MARK_OF: Record<CellState | "-", string> = { on: "●", off: "◐", none: "○", unknown: "?", "-": "·" };
/** 人が読む形（1正本1行・●on ◐off ○none ?unknown ·升なし） */
export function readerTableLines(srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES): string[] {
  const head = `正本 \\ 読み手: ${SINKS.map((k, i) => `${i + 1}=${k}`).join(" ")}`;
  const cnt = sinkCounts(srcs);
  const rows = readerTable(srcs).map((r) => `${SINKS.map((k) => MARK_OF[r.cells[k]]).join("")}  ${r.id}（${r.name.slice(0, 28)}）`);
  const sum = SINKS.map((k) => `${k} ${SINK_JA[k]}: ●${cnt[k].on} ◐${cnt[k].off} ○${cnt[k].none} ?${cnt[k].unknown}${cnt[k]["-"] ? ` ·${cnt[k]["-"]}` : ""}`);
  return [head, ...rows, "", "読み手ごと（●on ◐off ○none ?unknown ·升なし）:", ...sum];
}
/** 新しい読み手の数（今までの7つは owners の手書きの升のまま） */
export const READER_SINK_SPLIT = { legacy: LEGACY_SINKS.length, added: NEW_SINKS.length, total: SINKS.length } as const;
/** READER_CELLS に書いた正本の id（表の正本と食い違えば試験が止める） */
export const readerCellIds = (): string[] => Object.keys(READER_CELLS);
