// scripts/lib/switch-mark-coverage.ts — 既定 off のスイッチに「材料の印」が決まっているかの点検（純関数＋ファイルの読み・LLM なし・DB なし）
// 2026-11-27 作業員L（統括役の決め③「新しく既定 off の部品を作る時は、材料に入った番に material_marks の印を付け、SWITCH_TARGET_MARK にも足す」）:
//   app/lib の「=== "on"」で読むスイッチ（既定 off の形）を集め、印か要る材料の行（SWITCH_TARGET_MARK・SWITCH_REACH の mark／needs・SNAPSHOT_NEED）が無い物を出す。
//   今ある物は許しの一覧（switch-mark-allowlist.json）で警告だけ。一覧に無い新しいスイッチは、テスト（switch-mark-coverage.test.ts）で止める。
// 2027-01-02 作業員W2（#2253 の4歩目・統括役の決め 01/02 問1＝ア）: 段で読む既定 off（app/lib/switch-stage の STAGED_SWITCHES の defaultStage off）も点検に入れる。
//   前は env を "on" と比べる形だけを拾い、段で読むスイッチ（g("NAME", env, { kind: "off" }) の形）は点検の外だった（on-ready の「印が無い訳」で 段で読む 47／候補 88）。
//   今ある段で読む印なしは2枚目の許しの一覧（switch-mark-allowlist-staged.json・理由つき）で警告だけ。新しく足した段で読むスイッチは印か許しが無ければテストで止める。
//   形（CLAUDE.md 8 ①）: 合流（env で読む形 ∪ 段で読む既定 off → 1つの点検）。入れ物: 許しの一覧を2枚に（1枚目は 11/27 の名の並び・2枚目は名→理由）
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** 1つのファイルの中の既定 off のスイッチの名前（env.X / process.env.X を "on" と比べる形） */
export function offSwitchesInCode(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/(?:process\.)?env\.([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\s*(?:\?\?\s*""\s*\))?(?:\s*\.\s*trim\(\))?(?:\s*\.\s*toLowerCase\(\))?\s*===\s*"on"/g)) out.add(m[1]);
  return [...out].sort();
}
/**
 * 2027-01-02 作業員W1（統括役の決め #2267「読み方の正本を2つにしない」）: 既定 on の env の読み＝offSwitchesInCode の === "on" を !== "off" にした形。
 *   入れ子の ?? の形（(env.X ?? (env.NEXT_PUBLIC_X ?? "")).trim()… !== "off"）も拾う。前提の表（exam-env-check.SWITCH_PREREQ）の親が既定 on でないかの自己点検が読む
 */
export function onSwitchesInCode(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/(?:process\.)?env\.([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\s*(?:\?\?\s*(?:""|\(\s*(?:process\.)?env\.[A-Z][A-Z0-9_]*\s*\?\?\s*""\s*\))\s*\))?(?:\s*\.\s*trim\(\))?(?:\s*\.\s*toLowerCase\(\))?\s*!==\s*"off"/g)) out.add(m[1]);
  return [...out].sort();
}
function switchesInDir(dir: string, pick: (code: string) => string[]): string[] {
  const out = new Set<string>();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (f === "__tests__" || f === "node_modules") continue;
      let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) { try { for (const s of pick(readFileSync(p, "utf8"))) out.add(s); } catch { /* 読めないファイルは飛ばす */ } }
    }
  };
  walk(dir);
  return [...out].sort();
}
/** 既定 on の env の読み（onSwitchesInCode）をディレクトリごと */
export function onSwitchesInDir(dir: string): string[] { return switchesInDir(dir, onSwitchesInCode); }
export function offSwitchesInDir(dir: string): string[] {
  return switchesInDir(dir, offSwitchesInCode);
}
/** 段で読む既定 off の名（STAGED_SWITCHES のうち defaultStage が off の物・重ねない・並べる） */
export function stagedOffNames(list: ReadonlyArray<{ name: string; defaultStage: { kind: string } }>): string[] {
  return [...new Set(list.filter((s) => s.defaultStage.kind === "off").map((s) => s.name))].sort();
}
/** 段で読む既定 on の名（STAGED_SWITCHES のうち defaultStage が all の物・stagedOffNames の裏） */
export function stagedAllNames(list: ReadonlyArray<{ name: string; defaultStage: { kind: string } }>): string[] {
  return [...new Set(list.filter((s) => s.defaultStage.kind === "all").map((s) => s.name))].sort();
}
/** 印の点検に入れる既定 off の全部（env で読む形 ∪ 段で読む既定 off） */
export function markCheckSwitches(envOff: readonly string[], stagedOff: readonly string[]): string[] {
  return [...new Set([...envOff, ...stagedOff])].sort();
}
/** 2枚目の許しの一覧の理由（純関数・今ある段で読む印なしを書く時だけ使う） */
export function stagedAllowReason(o: { loadTimeOnly?: boolean; inAppOutsideStage: boolean }): string {
  const head = "段で読む既定 off・印なし（11/27 の印の点検は env で読む形だけ＝点検の外だった・01/02 の棚卸しで警告だけ）";
  if (!o.inAppOutsideStage) return `${head}・app の段の名簿の外に読む所が無い`;
  return o.loadTimeOnly ? `${head}・読み込み時の定数（loadTimeOnly）` : head;
}
/** 部品でない切り替え（試験の道具・確かめの回の印）は数えない */
// 2026-12-03 作業員L 2代目（merge-1203c）: API_SWITCH_STAGE_ENTRY（D）は段階の入れ物に入るかを決める切り替え＝入れ物の外で読むので段階では読めない（env だけ）。部品ではないので数えない。ROLLOUT_STALE_OK（D・12/03 merge-1203g）も段の表そのものの読み方の切り替え＝同じ
// 2026-12-24 作業員W2（#1631）: ROLLOUT_READ_ONE も段の表の読み方そのもの（読み直しを1本にまとめる）＝表では段を決められない（env だけ）。部品ではないので数えない
export const NOT_PART_SWITCH_RE = /^(?:EXAM_|LLM_TEST_|API_SWITCH_STAGE_ENTRY$|ROLLOUT_STALE_OK$|ROLLOUT_READ_ONE$)/;
/** 印の決まっていないスイッチ（純関数）: covered に無い物を、許しの一覧にある物（警告）と新しい物（止める）に分ける */
export function markCoverage(offSwitches: readonly string[], covered: ReadonlySet<string>, allow: ReadonlySet<string>): { covered: string[]; allowed: string[]; fresh: string[] } {
  const c: string[] = [], a: string[] = [], f: string[] = [];
  for (const s of offSwitches) { if (NOT_PART_SWITCH_RE.test(s)) continue; (covered.has(s) ? c : allow.has(s) ? a : f).push(s); }
  return { covered: c, allowed: a, fresh: f };
}

/**
 * 2027-01-02 作業員W2（#2253 の5歩目）: 部品のファイルが印を書いている（markSink.X = ／ marks.X = ／ marks: { X: ）のに、そのファイルで読むスイッチが
 *   許しの一覧（印なし）に入ったままの所。4歩目の棚卸しで 9本をこの形のまま「印なし」にしていた（on-ready ①「印が無く off/on の比べで効きを分けられない」）。
 *   見つけたら SWITCH_TARGET_MARK（scripts/lib/exam-snapshot-need.ts）に足して許しから外す。印がそのスイッチの当たった番の印でない物は NOT_FIRING_MARKS に訳つきで
 */
export const MARK_WRITE_RE = /markSink(?:\?)?\.(\w+)\s*=|\bmarks(?:\?)?\.(\w+)\s*=|\bmarks\s*:\s*\{\s*(\w+)\s*:/g;
export const SWITCH_READ_RE = /stagedOn(?:Global)?\(\s*"([A-Z0-9_]+)"|env(?:\?)?\.([A-Z][A-Z0-9_]{3,})\b/g;
/** 印だが、そのファイルのスイッチが当たった番の印ではない物（印 → 訳） */
export const NOT_FIRING_MARKS: Readonly<Record<string, string>> = {
  overdue_timeout: "約束の期限の読みが時間切れになった番（OVERDUE_NOW_CLOCK が当たった番ではない）",
};
export function unregisteredMarksOf(files: ReadonlyArray<{ name: string; text: string }>, allow: ReadonlySet<string>, registered: ReadonlySet<string>, hasMark: (sw: string) => boolean): Array<{ file: string; marks: string[]; switches: string[] }> {
  const out: Array<{ file: string; marks: string[]; switches: string[] }> = [];
  for (const f of files) {
    const marks = [...new Set([...f.text.matchAll(MARK_WRITE_RE)].map((m) => m[1] ?? m[2] ?? m[3]))].filter((k) => !registered.has(k) && !NOT_FIRING_MARKS[k]);
    if (!marks.length) continue;
    const switches = [...new Set([...f.text.matchAll(SWITCH_READ_RE)].map((m) => m[1] ?? m[2]))].filter((sw) => allow.has(sw) && !hasMark(sw));
    if (switches.length) out.push({ file: f.name, marks, switches });
  }
  return out;
}
