// app/lib/__tests__/linkage-readers.test.ts — 正本ごとの読み手の表（台帳 #1695 ①・2026-12-25 作業員W2）
//   実行: npx tsx app/lib/__tests__/linkage-readers.test.ts（ファイルを読むだけ・DB/LLM なし）
//   止める物: 読み手を足したのに升が無い／升の印（via・viaMark）がコードに無い／none の升の読み手に正本の印が出た（表が古い）／今までの7つの並び（毎朝の1枚・自動の台帳）が変わった
import * as fs from "fs";
import * as path from "path";
import { LINKAGE_GAP_SOURCES, SINKS, LEGACY_SINKS, SINK_JA, rankGaps, gapTopLines, type GapSource, type Sink } from "../linkage-gap-matrix";
import { NEW_SINKS, SOURCE_MARKS, READER_CELLS, KB_RULES_SOURCE } from "../linkage-reader-cells";
import { SINK_READERS, sinkKindOf, sinkOfStrategyReader, codeLinesOf, hasMark, findMark, staleReaderCells, readerTable, sinkCounts, readerTableLines, type ReadText } from "../linkage-readers";
import { STRATEGY_CHAIN, strategyChainReaders } from "../strategy-table";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}${info ? `\n      ${info}` : ""}`); } };
const ROOT = path.resolve(__dirname, "../../..");
const readText: ReadText = (f) => { const p = path.join(ROOT, f); return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null; };

// ── 名前（統括役 12/25 02:06 の13個＋strategy） ──
t("受け取る側は14（今の7つ＋足す6つ＋strategy）・並びは今の7つが先", SINKS.length === 14 && SINKS.slice(0, 7).join(",") === "intake,brain,compose,writer,aix2,final,combo" && NEW_SINKS.join(",") === "aix_button,aix_picker,handoff,shadow,exam,second_takeuchi,strategy");
t("どの読み手にも日本語の名前と読み手の行がある", SINKS.every((k) => !!SINK_JA[k] && !!SINK_READERS[k] && SINK_READERS[k].files.length > 0 && !!SINK_READERS[k].inputs && !!SINK_READERS[k].arrival));
t("測る側は影の比べと試験だけ", SINKS.filter((k) => sinkKindOf(k) === "measure").join(",") === "shadow,exam");
{
  // 2026-12-25 統括役（合流 ece57319e の食い違い）: W1 の作戦の表のたどりに分かれ道（{ either: { reply: writer, aix: aix2 } }・#1696 の後）が入った＝
  //   1本道の前提で文字列として読むと分かれ道が null になる。W1 の strategyChainReaders で両方の腕を並べてから当てる（分かれ道の段の数も見る）
  const w1 = [...strategyChainReaders(), "conductor", "second_takeuchi"].map((n) => [n, sinkOfStrategyReader(n)] as const);
  t("作戦の表のたどりの分かれ道の腕も読み手に数える", STRATEGY_CHAIN.some((s) => typeof s !== "string") ? strategyChainReaders().length > STRATEGY_CHAIN.length : true);
  t("W1 の作戦の表の読み手の名前は全部受け取る側に当たる（仮の aix→aix_button・conductor→intake）", w1.every(([, s]) => s !== null) && sinkOfStrategyReader("aix") === "aix_button" && sinkOfStrategyReader("conductor") === "intake" && sinkOfStrategyReader("aix_button") === "aix_button" && sinkOfStrategyReader("nope") === null, JSON.stringify(w1));
}

// ── 読み手のコードの場所が実在する ──
{
  const missing = SINKS.flatMap((k) => SINK_READERS[k].files.filter((f) => readText(f) == null).map((f) => `${k}:${f}`));
  t("読み手のファイルは全部ある", missing.length === 0, missing.join(" / "));
  const viaMissing = LINKAGE_GAP_SOURCES.flatMap((s) => Object.entries(s.cells).filter(([, c]) => c?.via && !c.via.startsWith("db:") && readText(c.via) == null).map(([k, c]) => `${s.id}:${k}:${c!.via}`));
  t("升の via のファイルは全部ある", viaMissing.length === 0, viaMissing.join(" / "));
  const planned = SINKS.filter((k) => SINK_READERS[k].plannedFrom).every((k) => SINK_READERS[k].files.some((f) => (readText(f) ?? "").includes(SINK_READERS[k].plannedFrom!)));
  t("割り当ての境目の行（plannedFrom）がファイルにある", planned);
}

// ── 正本×新しい読み手の升（空けない・印と食い違わない） ──
{
  const ids = LINKAGE_GAP_SOURCES.map((s) => s.id);
  t("正本は全部 SOURCE_MARKS と READER_CELLS に行がある（足したら両方に足す）", ids.every((id) => id in SOURCE_MARKS && id in READER_CELLS), ids.filter((id) => !(id in SOURCE_MARKS) || !(id in READER_CELLS)).join(","));
  t("READER_CELLS・SOURCE_MARKS に表に無い正本が無い", Object.keys(READER_CELLS).every((id) => ids.includes(id)) && Object.keys(SOURCE_MARKS).every((id) => ids.includes(id)));
  t("READER_CELLS は新しい7つの読み手だけを書く（今までの升を上書きしない）", Object.values(READER_CELLS).every((c) => Object.keys(c).every((k) => (NEW_SINKS as readonly string[]).includes(k))));
  t("正本「設計知見の決まり」（kb_rules）が表にある", ids.includes("kb_rules") && KB_RULES_SOURCE.value === null);
  const stale = staleReaderCells(readText);
  t("升の点検: 升の欠け・印の無い on/off・表が古い none が0（コードが変わったら升を直す）", stale.length === 0, stale.slice(0, 8).map((x) => `${x.source}×${x.sink}: ${x.why}`).join("\n      "));
}

// ── 見つけた事（12/25 にコードを読んだ値・変われば表を直す） ──
{
  const cell = (id: string, k: Sink) => LINKAGE_GAP_SOURCES.find((s) => s.id === id)?.cells[k]?.state;
  t("作戦の表の葉は駅（地図）と決まり（KB）を受け取る", cell("f_station", "strategy") === "on" && cell("kb_rules", "strategy") === "on");
  t("ピッカーは確認の約束の札だけ（約束の台帳 on・ほかの正本は none）", cell("promise_ledger", "aix_picker") === "on" && LINKAGE_GAP_SOURCES.filter((s) => s.cells.aix_picker?.state === "on").length === 1);
  t("AIX のボタンの選び（AIX の統括）は事実の帳面の内覧と約束だけ・見積は none", cell("viewing_calendar", "aix_button") === "on" && cell("promise_ledger", "aix_button") === "on" && cell("estimate_tool", "aix_button") === "none");
}

// ── 今までの並び（毎朝の1枚・自動の台帳）は変えない ──
{
  const r = rankGaps();
  t("rankGaps の既定は今までの7つだけ", r.every((g) => (LEGACY_SINKS as readonly string[]).includes(g.sink)));
  t("rankGaps に14を渡すと新しい読み手の切れ目も並ぶ（#1695 ③ の口が使う）", rankGaps(LINKAGE_GAP_SOURCES, SINKS).some((g) => (NEW_SINKS as readonly string[]).includes(g.sink)));
  const legacyUnknown = LINKAGE_GAP_SOURCES.reduce((a, s) => a + LEGACY_SINKS.filter((k) => s.cells[k]?.state === "unknown").length, 0);
  t("毎朝の1枚の未確認の升は今までの7つだけで数える", gapTopLines()[0].includes(`未確認の升 ${legacyUnknown}`), gapTopLines()[0]);
}

// ── 点検の関数の自己点検（悪い入力を止める） ──
{
  t("印の端: CONDUCTOR_FOCUS は CONDUCTOR_FOCUS_GUARD に当たらない", !hasMark("CONDUCTOR_FOCUS_GUARD: \"focus_guard\"", "CONDUCTOR_FOCUS") && hasMark("if (on(\"CONDUCTOR_FOCUS\"))", "CONDUCTOR_FOCUS"));
  t("印の端: check-order は check-order-guide に当たらず ./check-order には当たる", !hasMark("import x from \"./check-order-guide\"", "check-order") && hasMark("import x from \"./check-order\"", "check-order"));
  t("印の端: 記号で終わる印（kb: [\"）は後ろを見ない", hasMark("kb: [\"a8af7479\"]", "kb: [\""));
  const cl = codeLinesOf("a(); // CHECK_ORDER_TABLE\n/* AIX_STATE_CARD\n still */ b(\"https://x\"); // y\nc(\"TURN_AIMS_AFTER\")");
  t("注釈の中の印は数えない・行の数は変えない・:// は残す", cl.length === 4 && !cl.join("\n").includes("CHECK_ORDER_TABLE") && !cl.join("\n").includes("AIX_STATE_CARD") && cl[2].includes("https://x") && cl[3].includes("TURN_AIMS_AFTER"));
  const fake: Record<string, string> = { "x/reader.ts": "import { a } from \"./promise-calendar\";\nexport const STRATEGY_CHAIN = [];\nconst z = \"APPLY_ROUTE_BACKPLAN\";", "x/via.ts": "// promise-calendar だけ注釈" };
  const rt: ReadText = (f) => fake[f] ?? null;
  const h = findMark("x/reader.ts", ["APPLY_ROUTE_BACKPLAN"], rt, "export const STRATEGY_CHAIN");
  t("割り当ての境目より後ろの当たりは planned", !!h && h.planned && h.line === 3);
  // 悪い表: 升の欠け・none なのに印・on なのに via に印が無い（正本の印は本物の promise_ledger の物を使う）
  const bad: GapSource[] = [
    { id: "promise_ledger", name: "x", owner: "x", value: null, valueBase: "", cells: { aix_button: { state: "none" }, aix_picker: { state: "on", via: "x/via.ts", viaMark: "promise-calendar" } } },
  ];
  const savedReaders = SINK_READERS.aix_button.files;
  (SINK_READERS.aix_button as { files: readonly string[] }).files = ["x/reader.ts"];
  const st = staleReaderCells(rt, bad);
  (SINK_READERS.aix_button as { files: readonly string[] }).files = savedReaders;
  t("自己点検: none なのに読み手に印＝表が古い", st.some((x) => x.sink === "aix_button" && /表が古い/.test(x.why)));
  t("自己点検: on なのに via の注釈でない行に印が無い", st.some((x) => x.sink === "aix_picker" && /注釈でない行に/.test(x.why)));
  t("自己点検: 正本×読み手の升の欠け", st.some((x) => x.sink === "handoff" && /升が無い/.test(x.why)) && st.some((x) => x.sink === "strategy" && /升が無い/.test(x.why)));
}

// ── 表の形 ──
{
  const rows = readerTable();
  const cnt = sinkCounts();
  t("表は正本ごとに14の升（升の無い所は -）", rows.length === LINKAGE_GAP_SOURCES.length && rows.every((r) => Object.keys(r.cells).length === 14));
  t("新しい7つの読み手は全部の正本に升がある（升なし 0）", NEW_SINKS.every((k) => cnt[k]["-"] === 0));
  const lines = readerTableLines();
  t("人が読む形: 見出し・正本の行・読み手ごとの数", lines[0].startsWith("正本 \\ 読み手") && lines.length === 1 + rows.length + 2 + 14);
  console.log("  （読み手ごと）" + NEW_SINKS.map((k) => `${k} ●${cnt[k].on} ◐${cnt[k].off} ○${cnt[k].none} ?${cnt[k].unknown}`).join(" / "));
}

console.log(`linkage-readers: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
