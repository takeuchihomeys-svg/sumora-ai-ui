// 宙に浮いたスイッチ（作ったまま off で誰の開いた行にもつながっていない）の数え（台帳 #1608 ①・2026-12-31 統括役）
import { readFileSync } from "node:fs";
import { registryOffEntries, envRecordOf, kbIdsInNote, ledgerIdsInNote, switchOrphans, switchOrphanLines, registryOffMissingLedger, REGISTRY_LEDGER_FROM, type LedgerLite } from "../switch-orphans";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`✗ ${name}`, info === undefined ? "" : JSON.stringify(info).slice(0, 400)); } };

// 実物の形（app/lib/switch-stage.ts の行・12/31）
const src = [
  `  { name: "REPLY_BREAKS_BY_LENGTH", defaultStage: { kind: "off" } }, // 2026-12-24 作業員W1（竹内さんの決め KB ad98546a・台帳 #1775）: 返信の段落の空行を通の長さで整える`,
  `  { name: "ALREADY_ON_X", defaultStage: { kind: "all" } }, // 2026-12-01 既定 on`,
  `  { name: "TABLE_ROW_X", defaultStage: { kind: "off" } }, // 2026-12-02 表で動く`,
  `  { name: "ENV_ON_X", defaultStage: { kind: "off" } }, // 2026-12-03 env で on`,
  `  { name: "ENV_STAGE_X", defaultStage: { kind: "off" } }, // 2026-12-04 env の _STAGE で pct`,
  `  { name: "NAMED_OPEN_X", defaultStage: { kind: "off" } }, // 2026-12-05 行がある`,
  `  { name: "TEXT_ONLY_X", defaultStage: { kind: "off" } }, // 2026-12-06 文の中だけ`,
  `  { name: "NOTE_ID_OPEN_X", defaultStage: { kind: "off" } }, // 2026-12-07 注記の行 #2001 が開いている`,
  `  { name: "NOTE_ID_DONE_X", defaultStage: { kind: "off" } }, // 2026-12-08 注記の行 #2002 は済み`,
  `  { name: "KB_LINK_X", defaultStage: { kind: "off" } }, // 2026-12-09 決め KB 1a2b3c4d`,
  `  { name: "DROPPED_X", defaultStage: { kind: "off" } }, // 2026-12-10 やらないと決めた`,
  `  { name: "ORPHAN_NEW_X", defaultStage: { kind: "off" } }, // 2026-12-30 どこにも無い`,
  `  { name: "ORPHAN_OLD_X", defaultStage: { kind: "off" } }, // 2026-12-11 どこにも無い（古い）`,
  `  { name: "ORPHAN_NODATE_X", defaultStage: { kind: "off" } }, // 日付の無い注記`,
  `  { name: "PREFIX_X", defaultStage: { kind: "off" } }, // 2026-12-12 長い名前の一部だけが文に出る`,
].join("\r\n");
const reg = registryOffEntries(src);
t("名簿: 既定 off の行だけ読む（all の行は外す）・\\r\\n でも読む", reg.length === 14 && !reg.some((r) => r.name === "ALREADY_ON_X"), reg.map((r) => r.name));
t("名簿: 日付は注記から", reg[0].date === "2026-12-24" && reg[0].note.includes("KB ad98546a") && reg.find((r) => r.name === "ORPHAN_NODATE_X")!.date === null);
t("名簿: 注記は NFKC（全角の括弧と＃は半角に＝＃1775 も #番号として読める）", reg[0].note.includes("(") && !reg[0].note.includes("（") && ledgerIdsInNote(registryOffEntries(`  { name: "FW_X", defaultStage: { kind: "off" } }, // 台帳＃１７７５`)[0].note).join() === "1775");
const env = envRecordOf("ENV_ON_X=on\nENV_STAGE_X_STAGE=pct:20\nORPHAN_NEW_X=off\nlowercase=on\n");
t("env の記録: NAME=value の行", env.get("ENV_ON_X") === "on" && env.get("ENV_STAGE_X_STAGE") === "pct:20" && env.get("ORPHAN_NEW_X") === "off" && !env.has("lowercase"));
t("注記の設計知見の id: 8字の16進だけ・長い16進の一部は別・小文字に", kbIdsInNote("決め KB AD98546A と 1ad98546a2 と 12345678").join() === "ad98546a,12345678", kbIdsInNote("決め KB AD98546A と 1ad98546a2 と 12345678"));
t("注記の #番号: 2〜5桁・6桁の数は外す", ledgerIdsInNote("台帳 #1775・#12・#123456・#2001").join() === "1775,12,2001", ledgerIdsInNote("台帳 #1775・#12・#123456・#2001"));

const row = (id: number, stage: string, o: Partial<LedgerLite> = {}): LedgerLite => ({ id, stage, switch_name: null, kb_ids: null, text: "", ...o });
const ledger: LedgerLite[] = [
  row(1775, "todo", { text: "返信の段落の書き方の束" }),
  row(1801, "building", { switch_name: "NAMED_OPEN_X" }),
  row(1802, "todo", { text: "次の手: TEXT_ONLY_X を試験する（TEXT_ONLY_XY とは別）" }),
  row(2001, "testing"),
  row(2002, "done"),
  row(1803, "todo", { kb_ids: ["1a2b3c4d-0000-0000-0000-000000000000"] }),
  row(1804, "dropped", { switch_name: "DROPPED_X" }),
  row(1805, "done", { switch_name: "ORPHAN_OLD_X" }),
  row(1806, "done", { text: "ORPHAN_NEW_X を作った（済み）" }),
  row(1807, "todo", { text: "PREFIX_X_LONGER を見る" }),
];
const res = switchOrphans({ registryOff: reg, tableNames: new Set(["TABLE_ROW_X"]), env, ledger });
const names = res.orphans.map((o) => o.name);
t("表に行のある物は数えない", res.registryOff === 14 && res.offNoTable === 13 && !names.includes("TABLE_ROW_X"), res);
t("env の記録で on・_STAGE の pct は数えない", res.envOn === 2 && !names.includes("ENV_ON_X") && !names.includes("ENV_STAGE_X"), res);
t("開いた行の switch_name・文の名前（名前の一部は別）・注記の開いた #番号・注記の KB の id・dropped はつながっている", ["REPLY_BREAKS_BY_LENGTH", "NAMED_OPEN_X", "TEXT_ONLY_X", "NOTE_ID_OPEN_X", "KB_LINK_X", "DROPPED_X"].every((n) => !names.includes(n)) && res.connected === 6, { names, connected: res.connected });
t("宙に浮いた物: 済みの行だけ（switch_name・注記の #番号）・済みの行の文だけ・長い名前の一部だけ・どこにも無い", names.join() === "ORPHAN_NEW_X,PREFIX_X,ORPHAN_OLD_X,NOTE_ID_DONE_X,ORPHAN_NODATE_X", names);
t("済みの行の番号を持つ（食い違いを見せる）", res.orphans.find((o) => o.name === "ORPHAN_OLD_X")!.closedRows.join() === "1805" && res.orphans.find((o) => o.name === "NOTE_ID_DONE_X")!.closedRows.join() === "2002" && res.orphans.find((o) => o.name === "ORPHAN_NEW_X")!.closedRows.length === 0);
const lines = switchOrphanLines(res, 2);
t("朝の行: 数と内訳の見出し＋新しい順の先頭だけ", lines.length === 3 && /5本（名簿の既定 off 14・表に行なし 13・env で on 2・開いた行につながる 6）/.test(lines[0]) && lines[1].includes("2026-12-30 ORPHAN_NEW_X") && lines[2].includes("2026-12-12 PREFIX_X｜"), lines);
t("朝の行: 済みの行だけの物に印", switchOrphanLines(res, 5).some((l) => l.includes("ORPHAN_OLD_X（済みの行 #1805 だけ）")));
t("空の時も見出し1行", switchOrphanLines(switchOrphans({ registryOff: [], tableNames: new Set(), env: new Map(), ledger: [] })).length === 1);

// 本物の名簿: どの行も1行の形で読める（形が変わったら数えが黙って減るのを止める）
{
  const real = readFileSync("app/lib/switch-stage.ts", "utf8");
  const nameLines = real.split(/\r?\n/).filter((l) => /^\s*\{\s*name:\s*"/.test(l));
  const formed = nameLines.filter((l) => /^\s*\{\s*name:\s*"[A-Z][A-Z0-9_]+",\s*defaultStage:\s*\{\s*kind:\s*"\w+"/.test(l));
  t("本物の名簿: name の行が全部1行の形（12/31 は 583行）", nameLines.length > 400 && formed.length === nameLines.length, { all: nameLines.length, formed: formed.length });
  const offs = registryOffEntries(real);
  t("本物の名簿: 既定 off の行が読める（12/31 は 542行）", offs.length > 400 && offs.every((o) => /^[A-Z][A-Z0-9_]+$/.test(o.name)), offs.length);
  // #1608 ② の関所: 名簿に新しく足す既定 off の行（注記の日付が REGISTRY_LEDGER_FROM 以後）は、注記に台帳の番号 #NNNN か「台帳なし（訳）」を書く
  const missing = registryOffMissingLedger(offs);
  t(`名簿の関所（#1608 ②）: ${REGISTRY_LEDGER_FROM} 以後に足した既定 off の行は注記に台帳の番号 #NNNN（行が無いと決めた物は「台帳なし（訳）」）を書く`, missing.length === 0,
    missing.map((m) => `${m.date} ${m.name}`));
  t("名簿の関所: 始まりの日より前の行は数えない（古い行に番号の無い物はある＝日付で切れている事の確かめ）", offs.some((o) => !!o.date && o.date < REGISTRY_LEDGER_FROM && ledgerIdsInNote(o.note).length === 0));
}

// #1608 ② の関所の純関数（悪い入力を止める）
{
  const mk = (lines: string[]) => registryOffEntries(lines.join("\n"));
  const reg = mk([
    `  { name: "NEW_WITH_ID_X", defaultStage: { kind: "off" } }, // 2026-12-31 作業員W2（台帳 #2061）: 番号あり`,
    `  { name: "NEW_NO_ID_X", defaultStage: { kind: "off" } }, // 2026-12-31 作業員W2（決め KB 1a2b3c4d）: 番号なし・KB の id だけ`,
    `  { name: "NEW_NO_LEDGER_OK_X", defaultStage: { kind: "off" } }, // 2026-12-31 統括役: 台帳なし（試験の口だけ・本番で読まない）`,
    `  { name: "NEW_NO_LEDGER_BARE_X", defaultStage: { kind: "off" } }, // 2026-12-31 統括役: 台帳なし`,
    `  { name: "NEW_ONE_DIGIT_X", defaultStage: { kind: "off" } }, // 2026-12-31 統括役: 手順 #1 だけ`,
    `  { name: "FROM_DAY_X", defaultStage: { kind: "off" } }, // ${REGISTRY_LEDGER_FROM} その日・番号なし`,
    `  { name: "OLD_NO_ID_X", defaultStage: { kind: "off" } }, // 2026-12-28 前の日・番号なし`,
    `  { name: "NO_DATE_X", defaultStage: { kind: "off" } }, // 日付の無い注記・番号なし`,
    `  { name: "NEW_ON_X", defaultStage: { kind: "all" } }, // 2026-12-31 既定 on は数えない`,
  ]);
  const got = registryOffMissingLedger(reg).map((e) => e.name);
  t("名簿の関所: 番号なし（KB の id だけ）・訳の無い「台帳なし」・1字の番号・始まりの日ちょうどは止める", got.join() === "NEW_NO_ID_X,NEW_NO_LEDGER_BARE_X,NEW_ONE_DIGIT_X,FROM_DAY_X", got);
  t("名簿の関所: 番号あり・「台帳なし（訳）」（全角の括弧も NFKC の後で読む）・前の日・日付なし・既定 on は通す", !got.includes("NEW_WITH_ID_X") && !got.includes("NEW_NO_LEDGER_OK_X") && !got.includes("OLD_NO_ID_X") && !got.includes("NO_DATE_X") && !got.includes("NEW_ON_X"), got);
  t("名簿の関所: 始まりの日を渡せる（後の日にすれば前の行は通る）", registryOffMissingLedger(reg, "2027-01-01").length === 0);
}

console.log(`\nswitch-orphans: ${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
