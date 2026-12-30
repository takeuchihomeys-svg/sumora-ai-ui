/**
 * 宙に浮いたスイッチ（作ったまま off で、誰の開いた行にもつながっていないスイッチ）を数える純関数。
 *
 * 2026-12-31 統括役（台帳 #1608 ①・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」・KB 5b0ed51c）:
 *   12/31 夜の読むだけの数え: 段の名簿の既定 off 542・段の表に行なし 266・本番の env の記録で on 0 → 台帳に名前を持つ行が無い 79（全部 12月作・コードで読まれている）。
 *   今までの棚卸し（audit-off-switch-inventory）は台帳の名前の行から始まるので、行の無いスイッチは見えなかった。ここは名簿の側から数える。
 *
 * 入口（どれも読むだけ）:
 *   - 段の名簿 app/lib/switch-stage.ts の STAGED_SWITCHES の行（既定 off の物・注記の文）
 *   - 段の表 rollout_overrides の名前（行がある物は表の段で動く＝ここでは数えない）
 *   - 本番の env の記録 brain_switch_versions の最新の1行（"NAME=value" の行。on・all・pct の物は数えない）
 *   - 台帳 work_items（id・段・switch_name・kb_ids・文）
 * 「つながっている」＝ done でない行（dropped は「やらない」と決めた行として含む）のどれかが:
 *   ① switch_name がその名 ② 文（題・次の手・試験の結果・止まり・済みの形）に名前が出る
 *   ③ 名簿の注記の「#番号」の行 ④ 注記が引く設計知見の id（頭8字）を kb_ids に持つ
 * done だけの行は「つながっていない」に数える（済んだのに本番で off＝食い違いを見せる）。
 */

export type RegistryOff = { name: string; date: string | null; note: string };
export type LedgerLite = { id: number; stage: string; switch_name: string | null; kb_ids: string[] | null; text: string };
export type SwitchOrphan = RegistryOff & { closedRows: number[] };
export type SwitchOrphanResult = {
  /** 名簿の既定 off の数 */
  registryOff: number;
  /** そのうち段の表に行が無い数 */
  offNoTable: number;
  /** 表に行が無く、本番の env の記録で on・all・pct の数（数えない） */
  envOn: number;
  /** 表に行が無く env でも on でない物のうち、開いた行につながっている数 */
  connected: number;
  /** 宙に浮いたスイッチ（新しい順） */
  orphans: SwitchOrphan[];
};

/** 名簿の行の形（1行に name・defaultStage・注記）。12/31 の名簿 583行は全部この形 */
const REGISTRY_LINE_RE = /^\s*\{\s*name:\s*"([A-Z][A-Z0-9_]+)",\s*defaultStage:\s*\{\s*kind:\s*"(\w+)"/;
/** 本番の env の記録で「入っている」と読む値 */
export const ENV_ON_VALUE_RE = /^(?:on|all|pct)/i;
/** 「済み」として、つながりに数えない段 */
export const LEDGER_CLOSED_STAGES: ReadonlySet<string> = new Set(["done"]);

/** 名簿の源（switch-stage.ts の文字）から、既定 off の行だけを読む（読み込まない＝switch-stage の副作用を起こさない） */
export function registryOffEntries(src: string): RegistryOff[] {
  const out: RegistryOff[] = [];
  for (const line of String(src ?? "").replace(/\r\n/g, "\n").split("\n")) {
    const m = line.match(REGISTRY_LINE_RE);
    if (!m || m[2] !== "off") continue;
    const ci = line.indexOf("//");
    const note = ci >= 0 ? line.slice(ci + 2).trim().normalize("NFKC") : "";
    const d = note.match(/(20\d\d-\d\d-\d\d)/);
    out.push({ name: m[1], date: d ? d[1] : null, note });
  }
  return out;
}

/** 本番の env の記録（brain_switch_versions.switches の "NAME=value" の行）を名前→値に */
export function envRecordOf(switchesText: string | null | undefined): Map<string, string> {
  const env = new Map<string, string>();
  for (const l of String(switchesText ?? "").split(/\r?\n/)) {
    const m = l.match(/^([A-Z][A-Z0-9_]+)=(.*)$/);
    if (m) env.set(m[1], m[2].trim());
  }
  return env;
}

/** 注記が引く設計知見の id（頭8字・長い16進の一部は除く） */
export function kbIdsInNote(note: string): string[] {
  const out: string[] = [];
  for (const m of String(note ?? "").toLowerCase().matchAll(/(?<![0-9a-f])[0-9a-f]{8}(?![0-9a-f])/g)) if (!out.includes(m[0])) out.push(m[0]);
  return out;
}

/** 注記の「#番号」（台帳の行の id） */
export function ledgerIdsInNote(note: string): number[] {
  return [...new Set([...String(note ?? "").matchAll(/#(\d{2,5})(?!\d)/g)].map((m) => Number(m[1])))];
}

/**
 * 2026-12-31 統括役（#1608 ②）: 名簿に既定 off の行を足す時の関所の始まりの日。注記の日付がこの日以後の行に台帳の番号を求める
 *   （12/29・12/30 に足した既定 off の行は全部番号を持っていた＝今の決まりのまま止められる日）
 */
export const REGISTRY_LEDGER_FROM = "2026-12-29";
/** 台帳の行を持たないと決めた印（注記に「台帳なし（訳）」・訳の無い「台帳なし」は印にしない）。注記は NFKC で読む＝全角の括弧も半角になる */
export const NO_LEDGER_RE = /台帳なし[（(][^）)]+[）)]/;
/**
 * 2026-12-31 統括役（#1608 ②）: 名簿に新しく足した既定 off の行（注記の日付が from 以後）で、注記に台帳の番号（#NNNN）も
 *   「台帳なし（訳）」も無い物。作ったまま off は誰かの開いた行で段上げまで見られる＝作った時に行の番号を書く（宙に浮いたスイッチを入口で止める）。
 *   日付の無い注記は数えない（古い形の行・① の朝の数え core:switch_off_orphan が見る）＝新しい行は注記に日付と番号を書く
 */
export function registryOffMissingLedger(entries: ReadonlyArray<RegistryOff>, from: string = REGISTRY_LEDGER_FROM): RegistryOff[] {
  return entries.filter((e) => !!e.date && e.date >= from && ledgerIdsInNote(e.note).length === 0 && !NO_LEDGER_RE.test(e.note));
}

export function switchOrphans(input: { registryOff: RegistryOff[]; tableNames: ReadonlySet<string>; env: ReadonlyMap<string, string>; ledger: LedgerLite[] }): SwitchOrphanResult {
  const cand = input.registryOff.filter((s) => !input.tableNames.has(s.name));
  const envVal = (n: string) => input.env.get(n) ?? input.env.get(`${n}_STAGE`) ?? "";
  const envOn = cand.filter((s) => ENV_ON_VALUE_RE.test(envVal(s.name)));
  const rest = cand.filter((s) => !ENV_ON_VALUE_RE.test(envVal(s.name)));
  const open = input.ledger.filter((r) => !LEDGER_CLOSED_STAGES.has(r.stage));
  const openIds = new Set(open.map((r) => r.id));
  const openSwitch = new Set(open.map((r) => r.switch_name).filter((x): x is string => !!x));
  const openTokens = new Set<string>();
  for (const r of open) for (const t of String(r.text ?? "").match(/[A-Z][A-Z0-9_]{2,}/g) ?? []) openTokens.add(t);
  const openKb = open.flatMap((r) => (r.kb_ids ?? []).map((k) => String(k).toLowerCase()));
  const closed = input.ledger.filter((r) => LEDGER_CLOSED_STAGES.has(r.stage));
  const isConnected = (s: RegistryOff) =>
    openSwitch.has(s.name) ||
    openTokens.has(s.name) ||
    ledgerIdsInNote(s.note).some((id) => openIds.has(id)) ||
    kbIdsInNote(s.note).some((k) => openKb.some((x) => x.startsWith(k)));
  const orphans = rest.filter((s) => !isConnected(s)).map((s) => ({ ...s, closedRows: closed.filter((r) => r.switch_name === s.name || ledgerIdsInNote(s.note).includes(r.id)).map((r) => r.id) }));
  orphans.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")) || a.name.localeCompare(b.name));
  return { registryOff: input.registryOff.length, offNoTable: cand.length, envOn: envOn.length, connected: rest.length - orphans.length, orphans };
}

/** 朝の1枚の行（数と新しい順の先頭） */
export function switchOrphanLines(r: SwitchOrphanResult, top = 10): string[] {
  const head = `### 宙に浮いたスイッチ（作ったまま off・誰の開いた行にもつながっていない・台帳 #1608）: ${r.orphans.length}本（名簿の既定 off ${r.registryOff}・表に行なし ${r.offNoTable}・env で on ${r.envOn}・開いた行につながる ${r.connected}）`;
  return [head, ...r.orphans.slice(0, top).map((o) => `- ${o.date ?? "日付なし"} ${o.name}${o.closedRows.length ? `（済みの行 #${o.closedRows.slice(0, 3).join("・#")} だけ）` : ""}｜${o.note.slice(0, 70)}`)];
}
