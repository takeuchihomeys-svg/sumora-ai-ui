// scripts/lib/night-cmd-pairs.ts — 作業員の対の試験（runner=cmd の X-off と X-on）を、前の晩の結果の読みの1つの組に束ねる純関数
//   （2026-12-31 統括役・台帳 #2059 (a)・竹内さんの決め 11/29「試験で悪化0・効きあり・最後の確かめの3つがそろえば一部から自動で on」）
//
// なぜ: 前の晩の結果の読み（scripts/audit-night-results.ts）は runner=brain-exam の組（係が main の基準と比べた組）だけを読み、
//   作業員が自分で積む対（X-off と X-on の2つの cmd の依頼）を「読まない組」にしていた。12/21〜12/30 の10日で対 18・
//   main の写し（exam-night）でスイッチの差が1つの対 9 が関所に届かず、12/25〜12/30 の毎晩の読みは「0組」＝自動の段上げが読む物が無かった。
//
// 理解の書面（決まり8・台帳 #2059 12/31 01:04 の要約）:
//   ①形＝合流（2つの依頼を1つの組に束ねる・分かれ道ではない）。前＝off の行・今＝on の行（main の基準ではない）。束ねた組は今の関所
//     （night-results の readGroup → autoOnCandidates）をそのまま通る＝自動で on の3つの条件は変えない。
//   ②前提と例外: 片方だけ／作業ツリーが違う／main の写し（読む台本の作業ツリー）でない作業ツリー＝未合流のコードの効きで本番の段を上げない／
//     試験の本（scripts/brain-exam.ts の --label= のある行）が1本ずつでない／--only が違う・無い／スイッチの差が無い／スイッチの値が off→on でない（shadow・数の値・on→off＝本番の段の on を試していない）／
//     試験の設定（EXAM_・LLM_ の env）が違う／名札のスイッチと差が違う → 読まない（訳を出す）。同じ頭のやり直し（X-offb・X-off-1227b・X-onp 等）＝合う組の中で一番新しい物。窓の外の片方は無い物（＝片方だけ）。
//     差が2つ以上は束の組として渡す（今の bundle_only で断る＝係の束の組と同じ扱い）。最後の確かめ（LLM_TEST_FINAL_CLAUDE=1）の対は Claude の側の組。
//   ③入れ物: readGroup は nowRows・baseRows・verdict・worseSure を受け取る＝off の行を baseRows に渡す。env は差のスイッチと両方で on の土台のスイッチ（＋最後の確かめの印）を渡す
//     （土台の上で試した対は本番の土台と違い得る＝係の組と同じく束の組として断る・自動で上げるのは1本だけの試し）。verdict と worseSure は係の brain-exam の組と同じ部品（exam-conductor-core の
//     comparedIds・splitWorse）と同じ文の頭（比べられない／確かな悪化 N／比べた問題が少ない／確かな悪化0）で作る＝新しい物差しを作らない。
//     表せない物: 係の組の測れる問題の傘・早めの打ち切り・確かめ直しは対に無い＝対の「確かな悪化0」は --only の全部を両方で解いた時だけ。
//   ④竹内さんの 11/29 の決めは変えない（読める組が増えるだけ）。止める: NIGHT_RESULTS_CMD_PAIRS=off（今まで通り対を読まない）。
// 試験: scripts/lib/__tests__/night-cmd-pairs.test.ts
import { comparedIds, splitWorse, type RowLite } from "./exam-conductor-core";

export const CMD_PAIRS_SWITCH = "NIGHT_RESULTS_CMD_PAIRS";
/** 既定 on（=off で今まで通り作業員の対を読まない） */
export function cmdPairsOn(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return String(env[CMD_PAIRS_SWITCH] ?? "").trim().toLowerCase() !== "off";
}

/** 係の済みの依頼（done の json）の要る所と、結果（results の json）の at */
export type CmdPairJob = {
  label: string; runner?: string; cwd?: string; cmds?: readonly string[];
  env?: Readonly<Record<string, string>>; switch?: string;
  /** 結果の at（窓の内か・新しい方を選ぶ） */
  at?: string | null;
};
export type CmdPairSide = { job: string; rowsLabel: string; at: string };
export type CmdPair = {
  base: string; cwd: string; off: CmdPairSide; on: CmdPairSide;
  /** 両方の --only（同じ・並べ直した物） */
  only: string[];
  /** 値が off→on で変わったスイッチの名（並べた物） */
  diff: string[];
  /** 両方で on の土台のスイッチ（差ではない・readGroup の on にしたスイッチには数える＝束の組になる） */
  shared: string[];
  /** readGroup に渡す env（差と土台のスイッチ＝on・最後の確かめの印だけ。EXAM_ の設定は渡さない） */
  env: Record<string, string>;
  /** readGroup に渡す switch（差が1つならその名・束は on の依頼の switch の欄が差にあればそれ・無ければ差の1つ目） */
  switch: string;
};
export type CmdPairSkip = { base: string; why: string };

const isSwitchKey = (k: string) => /^[A-Z][A-Z0-9_]+$/.test(k) && !/^EXAM_|^LLM_/.test(k);
const isControlKey = (k: string) => /^(EXAM_|LLM_)/.test(k);
const EXAM_SCRIPT_RE = /(?:^|[\s"'])(?:\.\/)?scripts[\\/]brain-exam\.ts(?=[\s"']|$)/;
const unquote = (s: string) => s.replace(/^["']|["']$/g, "");
/** --name=値（引用符を外す）。無ければ null */
export function cmdArgOf(cmd: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)--${name}=("[^"]*"|'[^']*'|\\S+)`).exec(cmd);
  return m ? unquote(m[1]) : null;
}
/** 試験を回す行（scripts/brain-exam.ts で --label= のある行・--report= だけの集計は数えない） */
export function examRunsOf(cmds: readonly string[] | undefined): string[] {
  return (cmds ?? []).map(String).filter((c) => EXAM_SCRIPT_RE.test(c) && cmdArgOf(c, "label") != null);
}
const onlyOf = (cmd: string): string[] => [...new Set((cmdArgOf(cmd, "only") ?? "").split(",").map((x) => x.trim()).filter(Boolean))].sort();
const normPath = (p: string) => p.replace(/[\\/]+/g, "/").replace(/\/+$/, "").toLowerCase();
const valOf = (env: Readonly<Record<string, string>>, k: string) => { const v = String(env[k] ?? "").trim().toLowerCase(); return v === "" ? "off" : v; };

/** 名札から対の頭と側（純）。形: X-off／X-on・X-off-1227／X-on-1227（日付の尾）・やり直しの印（X-offb-1227・X-off-1227b・X-on2）は同じ頭の同じ側（新しい方を使う）。
 *  2026-12-31 の試運転（7日）: 尾の付く形（n1933・nmk1890r・vo2008・spcn 等）が約11組あり、X-off／X-on だけの読みでは拾えなかった。それ以外の名札は null（対にしない） */
export function pairKeyOf(label: string): { key: string; side: "off" | "on" } | null {
  const m = /^(.+?)-(off|on)([a-z0-9]?)(?:-(\d{3,8})[a-z]?)?$/.exec(String(label ?? ""));
  if (!m) return null;
  return { key: m[4] ? `${m[1]}-${m[4]}` : m[1], side: m[2] as "off" | "on" };
}

/** 作業員の対を束ねる（純）。root＝読む台本の作業ツリー（main の写し）・sinceMs＝窓の始め（結果の at がこれより前の依頼は無い物） */
export function cmdPairsOf(jobs: readonly CmdPairJob[], o: { root: string; sinceMs: number }): { pairs: CmdPair[]; skipped: CmdPairSkip[] } {
  const by = new Map<string, { off: CmdPairJob[]; on: CmdPairJob[] }>();
  for (const j of jobs) {
    if (j.runner !== "cmd") continue;
    const k = pairKeyOf(j.label);
    if (!k) continue;
    const at = Date.parse(String(j.at ?? ""));
    if (!(at >= o.sinceMs)) continue;
    const g = by.get(k.key) ?? { off: [], on: [] };
    g[k.side].push(j);
    by.set(k.key, g);
  }
  const pairs: CmdPair[] = [], skipped: CmdPairSkip[] = [];
  const newestFirst = (xs: CmdPairJob[]) => [...xs].sort((a, b) => Date.parse(String(b.at)) - Date.parse(String(a.at)));
  /** off と on の1組を確かめる（読める＝CmdPair・読めない＝訳） */
  const tryPair = (base: string, off: CmdPairJob, on: CmdPairJob): CmdPair | string => {
    if (!off.cwd || !on.cwd || normPath(off.cwd) !== normPath(on.cwd)) return "作業ツリーが違う";
    if (normPath(on.cwd) !== normPath(o.root)) return "main の写しでない作業ツリー＝未合流のコードの効きで本番の段を上げない";
    const ro = examRunsOf(off.cmds), rn = examRunsOf(on.cmds);
    if (ro.length !== 1 || rn.length !== 1) return `試験の本が1本ずつでない（off ${ro.length}・on ${rn.length}）`;
    const qo = onlyOf(ro[0]), qn = onlyOf(rn[0]);
    if (!qn.length || qo.join(",") !== qn.join(",")) return qn.length ? "--only が違う" : "--only が無い";
    const eo: Readonly<Record<string, string>> = off.env ?? {}, en: Readonly<Record<string, string>> = on.env ?? {};
    const keys = [...new Set([...Object.keys(eo), ...Object.keys(en)])].sort();
    const ctl = keys.filter((k) => isControlKey(k) && String(eo[k] ?? "") !== String(en[k] ?? ""));
    if (ctl.length) return `試験の設定が違う（${ctl.join(",")}）`;
    const diff = keys.filter((k) => isSwitchKey(k) && valOf(eo, k) !== valOf(en, k));
    if (!diff.length) return "スイッチの差が無い";
    // 段上げの対＝差のスイッチが全部 off（無い名）→ on。shadow や数の値・on→off の対は、本番の段の on を試していない
    const notUp = diff.filter((k) => valOf(eo, k) !== "off" || valOf(en, k) !== "on");
    if (notUp.length) return `スイッチの値が off→on でない（${notUp.map((k) => `${k}: ${valOf(eo, k)}→${valOf(en, k)}`).join("・")}）＝段上げの対でない`;
    if (on.switch && !diff.includes(on.switch)) return `名札のスイッチ（${on.switch}）が差（${diff.join(",")}）に無い`;
    const sw = on.switch && diff.includes(on.switch) ? on.switch : diff[0];
    // 両方で on の土台のスイッチは差に入れない（試しているのは差だけ）が、readGroup の on にしたスイッチには数える＝
    //   「土台の上で効いた」組は本番の土台と違い得る → 係の組と同じく束の組（bundle_only）として断る（自動で上げるのは1本だけの試しの時だけ）
    const shared = keys.filter((k) => isSwitchKey(k) && !diff.includes(k) && valOf(en, k) === "on");
    const env: Record<string, string> = Object.fromEntries([...diff, ...shared].map((k) => [k, "on"]));
    if (String(en.LLM_TEST_FINAL_CLAUDE ?? "") === "1") env.LLM_TEST_FINAL_CLAUDE = "1";
    return {
      base, cwd: on.cwd, only: qn, diff, shared, env, switch: sw,
      off: { job: off.label, rowsLabel: cmdArgOf(ro[0], "label")!, at: String(off.at) },
      on: { job: on.label, rowsLabel: cmdArgOf(rn[0], "label")!, at: String(on.at) },
    };
  };
  for (const [base, g] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
    if (!g.off.length || !g.on.length) { skipped.push({ base, why: `片方だけ（off ${g.off.length}・on ${g.on.length}）` }); continue; }
    // 同じ頭のやり直し（X-offb・X-off-1227b・X-onp 等）: 新しい on から順に、合う off（新しい方から）と組む＝合う組の中で一番新しい物。
    //   どれも合わなければ、一番新しい off と on の訳を出す（12/31 の試運転: epf1227-oa は新しい offb の --only が違い、古い off とは合っていた）
    let got: CmdPair | null = null, firstWhy: string | null = null;
    for (const on of newestFirst(g.on)) { for (const off of newestFirst(g.off)) { const r = tryPair(base, off, on); if (typeof r === "string") { firstWhy ??= r; continue; } got = r; break; } if (got) break; }
    if (got) pairs.push(got); else skipped.push({ base, why: firstWhy ?? "読めない" });
  }
  return { pairs, skipped };
}

/** 対の判定の文と確かな悪化（純）。係の brain-exam の組と同じ部品・同じ文の頭（kindOfVerdict がそのまま読む）。ids＝対の --only */
export function pairVerdictOf(ids: readonly string[], cur: readonly RowLite[], base: readonly RowLite[], flaky: ReadonlySet<string>): { verdict: string; worseSure: string[] } {
  const want = new Set(ids);
  const c = cur.filter((r) => want.has(r.id)), b = base.filter((r) => want.has(r.id));
  const cmp = comparedIds(c, b);
  if (!cmp.length) return { verdict: `比べられない（対の両方で解いた 0/${ids.length}問・既定 on の判断に使わない）`, worseSure: [] };
  const sw = splitWorse(c, b, flaky);
  if (sw.sure.length) return { verdict: `確かな悪化 ${sw.sure.length}（対 off→on・${sw.sure.map((x) => `${x.id} ${x.why}`).join("／")}）`, worseSure: sw.sure.map((x) => x.id) };
  const note = [
    sw.flake.length ? `揺れの範囲の差 ${sw.flake.length}（${sw.flake.map((x) => x.id).join(",")}）` : "",
    sw.material.length ? `材料の差 ${sw.material.length}（${sw.material.map((x) => x.id).join(",")}・悪化と言わない）` : "",
  ].filter(Boolean).join("・");
  if (cmp.length < ids.length) return { verdict: `比べた問題が少ない（対の両方で解いた ${cmp.length}/${ids.length}問・悪化0とは言わない・既定 on の判断に使わない${note ? `・${note}` : ""}）`, worseSure: [] };
  return { verdict: `確かな悪化0（対 off→on・比べた ${cmp.length}/${ids.length}問${note ? `・${note}` : ""}）`, worseSure: [] };
}

/** 読まない対の訳の数（見張りの1行・auto_stage_refusals の detail.cmdPairs） */
export function cmdPairSkipCounts(skipped: readonly CmdPairSkip[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of skipped) { const k = s.why.replace(/（.*$/, ""); out[k] = (out[k] ?? 0) + 1; }
  return out;
}
