// scripts/lib/stage-coverage.ts — 部品のスイッチが段階（rollout の stageOn）で読まれているかの点検（純関数＋ファイルの読み・LLM なし・DB なし）
// 2026-11-27 作業員L（竹内さんの決め 11/27「on の部品は段階（stageOn）で読む形に移し、悪化したら自動で1段戻す」・作業員A と分けた: 拾う所と判定は L・段階の読み口は A）:
//   拾う: app/lib で env.X を "off" と比べる（既定 on）か "on" と比べる（既定 off）スイッチ。
//   段階で読んでいる＝どこかのファイルに stagedOn("X"（A の app/lib/switch-stage.ts・同期）・stageOnNow("X"・stageOn("X"（rollout.ts）の、名前を文字列で直書きした呼び出しがある。
//   名前を変数で渡す物は数えない（点検できない＝書き方の決まり）。今ある物は許しの一覧（stage-coverage-allowlist.json）で警告だけ・一覧に無い新しい物はテストで止める。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NOT_PART_SWITCH_RE } from "./switch-mark-coverage";

/** 1つのファイルの中の env で読むスイッチ（既定 on も既定 off も） */
export function envSwitchesInCode(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/(?:process\.)?env\.([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\s*(?:\?\?\s*""\s*\))?(?:\s*\.\s*trim\(\))?(?:\s*\.\s*toLowerCase\(\))?\s*[!=]==\s*"(?:on|off)"/g)) out.add(m[1]);
  return [...out].sort();
}
/** 1つのファイルの中で段階で読んでいるスイッチ（名前を文字列で直書きした呼び出しだけ） */
export function stagedSwitchesInCode(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/\b(?:stagedOn|stageOnNow|stageOn)\(\s*["'`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["'`]/g)) out.add(m[1]);
  return [...out].sort();
}
export function scanDir(dir: string): { env: string[]; staged: string[] } {
  const env = new Set<string>(), staged = new Set<string>();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      if (f === "__tests__" || f === "node_modules") continue;
      const p = join(d, f); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) { try { const c = readFileSync(p, "utf8"); for (const s of envSwitchesInCode(c)) env.add(s); for (const s of stagedSwitchesInCode(c)) staged.add(s); if (c.includes("__switchStagedOn")) for (const s of stagedOnNamesInCode(c)) staged.add(s); /* 2026-12-01 作業員L: 画面からも読む表の段階の口（globalThis.__switchStagedOn）で読む名前も段階で読む物に（A の EQUIP_SCORE_INSTALL_ONLY） */ } catch { /* 読めないファイルは飛ばす */ } }
    }
  };
  walk(dir);
  return { env: [...env].sort(), staged: [...staged].sort() };
}
/**
 * 2026-11-27 作業員L（統括役の頼み・A の段階の名簿 STAGED_SWITCHES との突き合わせ）（純関数）:
 *   名簿だけ＝STAGED_SWITCHES にあるがコードで stagedOn("X") と読んでいない（見張りが見ても効かない）
 *   名簿に無い＝コードで stagedOn("X") と読んでいるが名簿に無い（rollout-watch が見張らない）
 *   一覧に残った＝段階で読むようになったのに許しの一覧（stage-coverage-allowlist.json）に残っている（一覧から外す）
 *   名簿の突き合わせは A の stagedOn（switch-stage.ts）の呼び出しだけ（rollout.ts の stageOn／stageOnNow は別の入れ物で、名簿に入れない）
 */
export function stagedOnNamesInCode(code: string): string[] {
  // 2026-12-06 作業員L 2代目（束・D の staged-global）: stagedOnGlobal("X", env)（画面からも読まれる部品の段階の口）も段階で読む物に数える
  // 2026-12-11 作業員D: 画面の会話つきの口 clientStagedOnFor("X", 会話 id)（client-stages.ts・表の yuma が画面で効く）も段階で読む物に数える
  const out = new Set([...code.matchAll(/\b(?:stagedOn(?:Global)?|clientStagedOnFor)\(\s*["'`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["'`]/g)].map((m) => m[1]));
  // 2026-11-30 作業員L（merge-1130・L と A の合わせ）: 画面からも読まれる表は switch-stage を読まず、サーバーで置かれる globalThis.__switchStagedOn で段階を読む
  //   （company-facts・reply-context・action-ledger・promise-reminders 等）。その形の名前（name = "X"／staged: "X"／xxxStaged("X")）も段階で読む物として数える
  if (code.includes("__switchStagedOn") && !code.includes("export const STAGED_SWITCHES")) {
    for (const m of code.matchAll(/(?:\bname\s*=\s*|\bstaged\s*:\s*|\b\w*Staged\(\s*|\bg\(\s*)["'`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["'`]/g)) out.add(m[1]);
  }
  // 2026-12-01 作業員L（固め・D の relation-wire）: stagedOn(表[x].name) の形＝名前の表を通して段階で読むファイルは、表の name: "X"（stagedOn(表 の印）も段階で読む物に数える
  if (/\bstagedOn\(\s*[A-Za-z_][\w.]*\[/.test(code) && !code.includes("export const STAGED_SWITCHES")) {
    for (const m of code.matchAll(/\bname\s*:\s*["'`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["'`]/g)) out.add(m[1]);
  }
  // 2026-12-23 統括役（main で赤のままだった点検の直し）: 名前を同じファイルの定数に置いて読む形
  //   （const X_SWITCH = "NAME"; stagedOnGlobal(X_SWITCH, env)・W1 の AIX_PICKER_MOVE_1219）も段階で読む物に数える。
  //   引数の変数（stagedOn(name, env) の name）は定数が無いので数えない
  for (const m of code.matchAll(/\b(?:stagedOn(?:Global)?|clientStagedOnFor)\(\s*([A-Za-z_]\w*)\s*[,)]/g)) {
    const c = code.match(new RegExp(`\\bconst\\s+${m[1]}\\s*(?::\\s*[\\w.]+\\s*)?=\\s*["'\`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["'\`]`));
    if (c) out.add(c[1]);
  }
  return [...out].sort();
}
export function scanStagedOnNames(dir: string): string[] {
  const out = new Set<string>();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      if (f === "__tests__" || f === "node_modules") continue;
      const p = join(d, f); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) { try { for (const s of stagedOnNamesInCode(readFileSync(p, "utf8"))) out.add(s); } catch { /* 読めない物は飛ばす */ } }
    }
  };
  walk(dir);
  return [...out].sort();
}
export function stagedNameCheck(listed: readonly string[], stagedInCode: ReadonlySet<string>, allow: ReadonlySet<string>): { listedOnly: string[]; unlisted: string[]; staleAllow: string[] } {
  const L = new Set(listed);
  return {
    listedOnly: [...L].filter((n) => !stagedInCode.has(n)).sort(),
    unlisted: [...stagedInCode].filter((n) => !L.has(n)).sort(),
    staleAllow: [...allow].filter((n) => stagedInCode.has(n)).sort(),
  };
}
/** 段階で読んでいるか（純関数）: 段階の読みがある・許しの一覧にある（警告）・新しい（止める） */
export function stageCoverage(envSwitches: readonly string[], staged: ReadonlySet<string>, allow: ReadonlySet<string>): { staged: string[]; allowed: string[]; fresh: string[] } {
  const s: string[] = [], a: string[] = [], f: string[] = [];
  for (const x of envSwitches) { if (NOT_PART_SWITCH_RE.test(x)) continue; (staged.has(x) ? s : allow.has(x) ? a : f).push(x); }
  return { staged: s, allowed: a, fresh: f };
}

// ── 段の表にあるのに env だけで読む（静かな網・2026-12-11 作業員D・統括役の頼み）
//   12/11 朝: 台帳 on・本番 off の30行を照らすと、段の表（rollout_overrides）は 12/09 から all なのにコードが env の =on だけで読んでいて
//   本番で効いていない物が6本あった（#115・#118・#207・#442・#665・#812）。表に段を書いても届かない＝根本①「決めたのに届いていない」の同じ根。
//   表にある名前のうち、コードが env だけで読む物（段階の読みが1つも無い）と、stageOn に空の表 [] を渡す物（表を読まない）を数えて朝の1枚に出す。
//   読むのはコード（app/lib・app/api）と表の名前・段だけ（DB の重い読みなし・LLM なし）。
/** 1つのファイルの中で env から読むスイッチの名前（形を問わない: env.X・env["X"]） */
export function envReadNamesInCode(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/\benv\.([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b|\benv\[\s*["'`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["'`]\s*\]/g)) out.add(m[1] ?? m[2]);
  return [...out].sort();
}
/** stageOn("X", 会話, env, []) の形＝表を渡していない（表の段が届かない・自動返信の関所 AUTO_GATE_* の形） */
export function emptyTableStageOnNames(code: string): string[] {
  return [...new Set([...code.matchAll(/\bstageOn\(\s*["'`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["'`][^()]*?,\s*\[\s*\]\s*\)/g)].map((m) => m[1]))].sort();
}
export type StageReach = { envRead: Set<string>; stagedRead: Set<string>; emptyTable: Set<string> };
/** 1つのファイルの本文から段の届き方を足す（純関数・scanStageReach と試験が使う） */
export function addStageReach(r: StageReach, code: string): StageReach {
  for (const s of envReadNamesInCode(code)) r.envRead.add(s);
  for (const s of stagedSwitchesInCode(code)) r.stagedRead.add(s);
  for (const s of stagedOnNamesInCode(code)) r.stagedRead.add(s);
  for (const s of emptyTableStageOnNames(code)) r.emptyTable.add(s);
  return r;
}
export function scanStageReach(dirs: readonly string[]): StageReach {
  const r: StageReach = { envRead: new Set(), stagedRead: new Set(), emptyTable: new Set() };
  const walk = (d: string) => {
    let names: string[] = []; try { names = readdirSync(d); } catch { return; }
    for (const f of names) {
      if (f === "__tests__" || f === "node_modules") continue;
      const p = join(d, f); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) { try { addStageReach(r, readFileSync(p, "utf8")); } catch { /* 読めない物は飛ばす */ } }
    }
  };
  for (const d of dirs) walk(d);
  return r;
}
/** 表で段が読まれる名前か（段階の読みがあり、空の表で読む形ではない）。switch-life が表の段を重ねてよい名前 */
export function tableReaches(name: string, reach: StageReach): boolean {
  return reach.stagedRead.has(name) && !reach.emptyTable.has(name);
}
export type OverrideEnvOnly = { name: string; stage: string; how: "env_only" | "empty_table" };
/** 段の表にあるのに表が届かない名前（純関数）。コードに出ない名前（消した部品）は数えない */
export function overrideEnvOnly(table: ReadonlyArray<{ switch_name: string; stage: string }>, reach: StageReach): OverrideEnvOnly[] {
  const out: OverrideEnvOnly[] = [];
  for (const t of table) {
    const n = t.switch_name;
    if (reach.emptyTable.has(n)) out.push({ name: n, stage: String(t.stage), how: "empty_table" });
    else if (reach.envRead.has(n) && !reach.stagedRead.has(n)) out.push({ name: n, stage: String(t.stage), how: "env_only" });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
/** 朝の1枚の行（表で off の物は効かなくても害が無いので、on 側の段＝all・pct・yuma を先に数える） */
export function overrideEnvOnlyLines(rows: readonly OverrideEnvOnly[], top = 10): string[] {
  const live = rows.filter((r) => !/^off$/i.test(r.stage));
  return [
    `### 芯: 段の表にあるのに env だけで読む（表が届かない ${live.length}・表で off ${rows.length - live.length}）`,
    ...live.slice(0, top).map((r) => `- ${r.name}=${r.stage}｜${r.how === "empty_table" ? "stageOn に空の表 [] を渡している" : "env の値だけで読む（stagedOn／stagedOnGlobal が無い）"}→ 段階で読む口に直す`),
  ];
}
