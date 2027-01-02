// scripts/lib/switch-own-code.ts — そのスイッチの「自分のコード」が、試した版の後に変わったか（git を読むだけ・LLM 0・DB 0）
//
// 2027-01-02 統括役（台帳 #2253・出口の鎖）: 1本だけ on の組の結果を7日足し上げる時、直した後の版に前の版の悪化を引きずらない（直したのに永久に「直す」のまま、を作らない）。
//   名を読むファイルには brain-core のような大きな入れ物（何十本ものスイッチを読み、毎日変わる）が混ざる＝ファイルが変わったかだけで見ると毎日「変わった」になり、晩をまたいで足せない。
//   → 自分のファイル（ほかのスイッチをあまり読まない）はファイルごと、入れ物はその名の行が変わったかだけを見る。
import { execFileSync } from "node:child_process";
import { switchCodeFilesOf } from "./final-check-auto";

/** この数以上のスイッチを読むファイルは入れ物とみる */
export const HUB_SWITCHES = 12;
const NAME_RE = /\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/g;

/** 自分のファイルと入れ物に分ける（純関数）。known＝スイッチの名簿（段の名簿） */
export function splitOwnFiles(files: ReadonlyArray<{ path: string; text: string }>, known: ReadonlySet<string>): { own: string[]; hubs: string[] } {
  const own: string[] = [], hubs: string[] = [];
  for (const f of files) { const n = new Set((f.text.match(NAME_RE) ?? []).filter((x) => known.has(x))).size; (n >= HUB_SWITCHES ? hubs : own).push(f.path); }
  return { own, hubs };
}
/** 同じ引数の読みを1回に（何十本も続けて見る時に、大きな入れ物の中身を毎回 git から読み直さない）。作業ツリーの版が動いた後は作り直す事 */
export function gitReader(cwd: string): (args: string[]) => string {
  const memo = new Map<string, string>();
  return (a) => {
    const k = a.join("\0"), m = memo.get(k); if (m !== undefined) return m;
    const v = execFileSync("git", ["-C", cwd, ...a], { stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", timeout: 20_000, maxBuffer: 1 << 26 });
    memo.set(k, v); return v;
  };
}
export type OwnCodeChange = { changed: boolean; why: string };
/** 版 from から今（HEAD）までに変わったか。読めない時は null */
export function ownCodeChangedSince(o: { cwd: string; sw: string; from: string | null; known: ReadonlySet<string>; git?: (args: string[]) => string }): OwnCodeChange | null {
  if (!o.from || !/^[0-9a-f]{7,40}$/.test(o.from)) return null;
  const git = o.git ?? gitReader(o.cwd);
  try {
    let listed = "";
    try { listed = git(["grep", "-l", "-w", "-F", o.sw, "HEAD", "--", "app"]); } catch (e) { if ((e as { status?: number }).status === 1) return { changed: false, why: "名を読む本番のコードが無い" }; throw e; }
    const files = switchCodeFilesOf(listed.split(/\r?\n/).filter(Boolean));
    if (!files.length) return { changed: false, why: "名を読む本番のコードが無い" };
    const { own, hubs } = splitOwnFiles(files.map((path) => ({ path, text: git(["show", `HEAD:${path}`]) })), o.known);
    const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const a = own.length ? lines(git(["diff", "--name-only", o.from, "HEAD", "--", ...own])) : [];
    if (a.length) return { changed: true, why: `自分のコードが変わった（${a.slice(0, 3).join("・")}）` };
    const b = hubs.length ? lines(git(["diff", "--name-only", `-G\\b${o.sw}\\b`, o.from, "HEAD", "--", ...hubs])) : [];
    if (b.length) return { changed: true, why: `入れ物の中のその名の行が変わった（${b.slice(0, 3).join("・")}）` };
    return { changed: false, why: `変わっていない（自分 ${own.length}・入れ物 ${hubs.length}）` };
  } catch { return null; }
}
