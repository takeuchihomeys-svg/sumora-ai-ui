// scripts/lib/exit-plan.ts — 出口の計画: 作ったまま off の1本ごとに「次の手」を1つ決め、今夜1本だけ on で試す物を外れに効く順に選ぶ（純関数・LLM 0・DB 0）
//
// 2027-01-02 統括役（台帳 #2253・KB 180ef0ef・竹内さん 01/02「見つかったんやったら全部反映するまでせえへんとあかへん」「できる限り自動で自立して」）。
//   見つけた穴: 試験→自動で on の道はあるのに、作った物をその道に載せるのが人の手だけだった（14日で自動で on は1本・作ったまま off は 175本・どれが何で止まっているかの一覧も無い）。
// 理解の書面（CLAUDE.md 8）
//   ① 形: 1本ごとは分かれ道（下の EXIT_CODES のどれか1つ）。どの道も「次の手」（試す・最後の確かめ・直す・やめる・問題を作る・コードの既定で on）に合流する＝行き先の無い物は作らない。
//   ② 前提: 入口＝今夜の候補の名簿（realmiss-candidates）＋台帳の off の行＋段の表、晩ごとの効きの控え（switch-effect）、1本だけの組の控え（one-only）。出口＝exam-conductor --add（1本ずつ）→ 朝の判定。
//        例外＝今夜の main の組が無い晩（積まない・訳を残す）・晩の上限（--add が断る＝次の回か次の晩）・親が off の子（親が先）・同じ印の仲間（1晩に1本）。
//   ③ 入れ物: 係の計画の口（順の一列）は分かれ道を表せない → 1本ごとの行（code・why・next）を控えに残し、積む物だけを係に渡す。
//   ④ 言い直し:「作った物を全部、次に何をするか決まった形で持ち、試せる物は効く見込みの大きい順に毎晩自動で試す。試せない物は、試せる形にする仕事として残す」。
import type { GuardKind } from "./exam-guard-kinds";
import { codeDefaultOnable, type NightGroup } from "./night-results";
import { ONE_MIN_REACHED, oneTallyOf, type OneProblem, type OneResult } from "./one-only";
import { MAT_MISS_WHY } from "./realmiss-compare";

export const EXIT_PLAN_DIR = "exit-plan";
/** 係の列の優先（小さいほど先・既定と同じ 5）。作業員の組は積んだ順で先に並ぶ。夜の基準（8・9）より先＝後ろに回すと朝までに流れない（12/26〜12/31 は毎晩の2組が終わるのが 1〜5時） */
export const EXIT_PRIORITY = 5;
export type ExitCode = "stack" | "stacked" | "live" | "wait_final" | "fix_worse" | "quit" | "reach_fix" | "gate" | "not_cand" | "parent_first" | "family" | "no_problem";
export const EXIT_CODES: readonly ExitCode[] = ["stack", "stacked", "live", "wait_final", "fix_worse", "quit", "reach_fix", "gate", "not_cand", "parent_first", "family", "no_problem"];
export const EXIT_JA: Record<ExitCode, string> = {
  stack: "今夜試す", stacked: "今夜もう積んだ", live: "もう本番の段にある", wait_final: "最後の確かめ待ち", fix_worse: "悪くなった＝直す", quit: "効きなし＝やめる候補", reach_fix: "届かない＝問題か印を直す",
  gate: "試験に通っても上げられない", not_cand: "今夜の候補に無い", parent_first: "親が先", family: "同じ印の仲間が先", no_problem: "試す問題が無い",
};
export const EXIT_NEXT: Record<ExitCode, string> = {
  stack: "1本だけ on の組を流す", stacked: "朝の判定を待つ", live: "本番の見張り（rollout-watch）と自動の段上げ", wait_final: "最後の確かめ（OpenAI）を1本積む→そろえば自動で on", fix_worse: "悪くなった問題で原因を見て直し、版が変わったらもう一度試す",
  quit: "やめる（コードを外す）か、別の形で作り直すかを決める", reach_fix: "目当ての問題（印の立つ番）を足すか、印の作りを直す", gate: "止まる訳の方を先に直す", not_cand: "候補に入らない訳の方を先に進める",
  parent_first: "親のスイッチを先に試す", family: "仲間の結果が出たら次の晩に試す", no_problem: "その場面の問題を作る",
};
/** 1晩に自動で積む上限・1回の呼び出しで積む上限・1本の上限の額・fewNights＝届いた問題が足りないまま何晩で「届かない」とみるか */
export const EXIT_LIMITS = { perNight: 10, perCall: 4, minUsd: 0.4, maxUsd: 0.9, ids: 18, moved: 6, touched: 12, guardPerKind: 2, noHistIds: 20, mainFail: 10, mainFired: 14, quitNights: 2, fewNights: 3, neverNights: 2, famTouched: 5 } as const;

export type ExitProblem = { id: string; scene: string; part: "miss" | "added" | "guard"; /** 今夜の main の合否（答えが無い＝null） */ mainPass: boolean | null; flaky: boolean; ref: boolean; netStop: boolean; draft: boolean; kinds: readonly GuardKind[] };
/** 晩ごとの全部 on の組から寄せた効き（揺れ・参考を除く・問題は晩をまたいで重ねない） */
export type ExitHist = { better: readonly string[]; worse: readonly string[]; touched: readonly string[]; /** 触れた問題×晩 */ touchedN: number; betterN: number; worseN: number; nights: number };
/** 1本だけの組の控えを足し上げた物（one-only.oneGroupsOf） */
export type ExitOne = { kind: "悪化0" | "悪化" | "少ない" | "届かず" | "基準なし" | "その他"; effect: readonly string[]; worse: readonly string[]; compared: readonly string[]; unsure: readonly string[]; reached: number; nights: number; matMiss: number; /** 前と今で比べられた守りの種類（欄が無い＝見ない） */ guardSeen?: readonly GuardKind[] };
export type ExitGate = { code: "aix_text" | "owner_wait" | "not_staged" | "no_duty" | "table_off" | "shadow_lost" | "stage_hold" | "code_default"; why: string };
export type ExitSwitch = {
  sw: string; ledgerId: number | null; /** 段の表の今の段（行が無ければ null） */ tableStage: string | null; /** 今夜の候補（全部 on の名簿）に入っているか・入らない訳 */ inCand: boolean; candWhy: string | null;
  gates: readonly ExitGate[]; /** 本番で on でない親 */ offParents: readonly string[]; /** 目当ての印（仲間の見分け・無ければ空） */ mark: string | null; /** 仲間の親か（ほかのスイッチの前提） */ isParent: boolean;
  hist: ExitHist | null; one: ExitOne | null; stackedTonight: boolean;
  /** 段の表に行が無くても、もう本番で on の訳（本番の組・コードの既定・名簿の既定） */ prodOn?: string | null;
  /** 印があるのに、候補だった晩に1問も立たなかった訳（2晩以上）＝同じ問題で1本だけ流しても届かない */ neverFired?: string | null;
  /** 2027-01-02 統括役（#2307）: スイッチが off でも目当ての印が立つ物の、今夜の main で印が立った問題（＝その直しが狙う型の番そのもの）。昼に作った直しが、その晩に狙いの問題で試される */
  mainFired?: readonly string[] | null;
  /** 毎晩の全部 on の組だけで効きあり（悪化0・2晩以上＝朝の判定がもう最後の確かめへ回す） */ effectOk?: string | null;
};
export type ExitRow = { sw: string; ledgerId: number | null; code: ExitCode; why: string; next: string; score: number | null; ids: string[]; capUsd: number; nearPrep: boolean; /** 通ったら段の表でなくコードの既定で on にする物 */ exit: "table" | "code_default" };
export type ExitPlan = { rows: ExitRow[]; counts: Record<ExitCode, number>; baseRate: number; stack: ExitRow[] };

const uniq = (xs: readonly string[]) => [...new Set(xs)];
const hash = (s: string) => { let h = 0x811c9dc5; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h; };

/** 効く見込み（純関数）: （良−悪）から、触れた問題×全体の動き（全部 on の（良−悪）/比べた数）を引いた値＝「全部 on の中にいただけ」の分を除く。歴史が無い物は 0 */
export function exitScoreOf(h: ExitHist | null, baseRate: number): number {
  if (!h || !h.touchedN) return 0;
  return Math.round((h.betterN - h.worseN - h.touchedN * baseRate) * 100) / 100;
}

/** 試す問題を選ぶ（純関数）: 前に動いた問題 → 触れた問題 → 守りの種類ごと → 足りなければ場面をばらして。揺れる・参考・網で止まる問題は選ばない（守りの種類の付いた物は参考だけ除く） */
export function exitProblemsOf(s: Pick<ExitSwitch, "sw" | "hist" | "one" | "mainFired">, probs: readonly ExitProblem[], requiredKinds: readonly GuardKind[], guardsOnly = false): string[] {
  const by = new Map(probs.map((p) => [p.id, p]));
  const ok = (id: string) => { const p = by.get(id); return !!p && p.mainPass !== null && !p.flaky && !p.ref && !p.netStop; };
  const done = new Set((s.one?.compared ?? []).filter((id) => !(s.one?.unsure ?? []).includes(id)));
  const out: string[] = [];
  const add = (xs: readonly string[], max: number) => { for (const id of xs) { if (out.length >= max) break; if (!out.includes(id) && ok(id) && !done.has(id)) out.push(id); } };
  add(s.one?.unsure ?? [], 99);
  if (!guardsOnly && s.hist && s.hist.touched.length) {
    add(uniq([...s.hist.worse, ...s.hist.better]), EXIT_LIMITS.moved + (s.one?.unsure.length ?? 0));
    add([...s.hist.touched].sort((a, b) => hash(s.sw + a) - hash(s.sw + b)), EXIT_LIMITS.touched);
  }
  // その型の番（off でも印が立つ）: 今の main で外れの問題から（直りが見える）・当たりの問題も少し（悪くなるのが見える）
  if (!guardsOnly && s.mainFired?.length) {
    const xs = [...s.mainFired].sort((a, b) => hash(s.sw + a) - hash(s.sw + b));
    add(xs.filter((id) => by.get(id)?.mainPass === false), Math.max(out.length, EXIT_LIMITS.mainFail));
    add(xs, Math.max(out.length, EXIT_LIMITS.mainFired));
  }
  // 守りの種類: 今夜の main が合格の問題（不合格だと悪くなった事が見えない）。種類を2つ持つ問題から
  for (const k of requiredKinds) {
    const have = () => [...out, ...done].filter((id) => by.get(id)?.kinds.includes(k) && by.get(id)?.mainPass === true).length;
    const xs = probs.filter((p) => p.kinds.includes(k) && p.mainPass === true && !p.ref && !p.netStop).sort((a, b) => b.kinds.length - a.kinds.length || Number(a.flaky) - Number(b.flaky) || hash(s.sw + a.id) - hash(s.sw + b.id));
    for (const p of xs) { if (have() >= EXIT_LIMITS.guardPerKind) break; if (!out.includes(p.id) && !done.has(p.id)) out.push(p.id); }
  }
  if (guardsOnly) return out;
  // 歴史が無い（か少ない）物: 場面をばらして足す（外れの問題から＝直りが見える）
  const want = s.hist && s.hist.touched.length ? EXIT_LIMITS.ids - 4 : EXIT_LIMITS.noHistIds;
  if (out.length < want) {
    const sc = new Map<string, ExitProblem[]>();
    for (const p of [...probs].filter((p) => ok(p.id) && !done.has(p.id) && !out.includes(p.id)).sort((a, b) => Number(a.mainPass) - Number(b.mainPass) || hash(s.sw + a.id) - hash(s.sw + b.id))) sc.set(p.scene, [...(sc.get(p.scene) ?? []), p]);
    for (let i = 0; out.length < want; i++) { const row = [...sc.values()].map((xs) => xs[i]).filter((x): x is ExitProblem => !!x); if (!row.length) break; for (const p of row) { if (out.length >= want) break; out.push(p.id); } }
  }
  return out;
}

/** 1組の上限の額（純関数）: 触れた問題は 1・印の立たない問題は答えが同じで済む事が多いので 0.6 で見積もる。試験のブレインが問題を入れ替えた後も同じ数え方で出し直す（exit-plan.ts） */
export function exitCapUsdOf(ids: readonly string[], touched: ReadonlySet<string>, draftOf: (id: string) => boolean): number {
  const est = ids.reduce((a, id) => a + (draftOf(id) ? 0.045 : 0.03) * (touched.has(id) ? 1 : 0.6), 0) + 0.24;
  return Math.min(EXIT_LIMITS.maxUsd, Math.max(EXIT_LIMITS.minUsd, Math.ceil(est * 1.15 * 20) / 20));
}

/** 1本の次の手（純関数）。仲間の見分けと順番は planExit が後から */
export function exitRowOf(s: ExitSwitch, probs: readonly ExitProblem[], o: { baseRate: number; requiredKinds: readonly GuardKind[]; mainReady: boolean }): ExitRow {
  const score = exitScoreOf(s.hist, o.baseRate);
  const exit: ExitRow["exit"] = s.gates.some((g) => g.code === "code_default") ? "code_default" : "table";
  const mk = (code: ExitCode, why: string, p: Partial<ExitRow> = {}): ExitRow => ({ sw: s.sw, ledgerId: s.ledgerId, code, why, next: EXIT_NEXT[code], score, ids: [], capUsd: 0, nearPrep: false, exit, ...p });
  if (s.tableStage && s.tableStage !== "off") return mk("live", `段の表 ${s.tableStage}`);
  if (!s.tableStage && s.prodOn) return mk("live", s.prodOn);
  const hard = s.gates.filter((g) => g.code !== "code_default");
  if (hard.length) return mk("gate", hard.map((g) => g.why).join("・"));
  const one = s.one;
  if (one?.kind === "悪化") return mk("fix_worse", `1本だけの組で悪くなった ${one.worse.slice(0, 5).join(",")}（${one.nights}晩）`);
  // 悪化0で効いた: 段上げが求める守りの種類が前と今で全部比べられていれば最後の確かめへ・足りなければ守りの問題だけもう1本（そのまま待つと guard_unseen で止まり続ける）
  const unseen = one?.kind === "悪化0" && one.effect.length && one.guardSeen ? o.requiredKinds.filter((k) => !one.guardSeen!.includes(k)) : [];
  if (one?.kind === "悪化0" && one.effect.length && !unseen.length) return mk("wait_final", `1本だけの組で悪化0・良くなった ${one.effect.slice(0, 5).join(",")}（届いた ${one.reached}）`);
  if (!one && s.effectOk) return mk("wait_final", `毎晩の全部 on の組で効きあり（${s.effectOk}）`);
  if (one && one.nights >= EXIT_LIMITS.quitNights && !unseen.length) {
    if (one.kind === "悪化0") return mk("quit", `${one.nights}晩・届いた ${one.reached}問で良0・悪0`);
    if (one.kind === "届かず") return mk("reach_fix", `${one.nights}晩・1問も届かない（比べた ${one.compared.length}問）`);
    if (one.nights >= EXIT_LIMITS.fewNights) return mk("reach_fix", `${one.nights}晩たっても届いて比べられた問題が足りない（届いた ${one.reached}・線 ${ONE_MIN_REACHED}・確かめ直せていない ${one.unsure.length}）`);
  }
  if (!s.inCand) return mk("not_cand", s.candWhy ?? "候補の名簿に無い");
  if (!one && s.neverFired && !s.offParents.length) return mk("reach_fix", s.neverFired);
  if (s.offParents.length) return mk("parent_first", `親 ${s.offParents.join(",")} が本番で on でない＝1本だけ on にしても効かない`);
  if (s.stackedTonight) return mk("stacked", "今夜の列か結果にある");
  if (!o.mainReady) return mk("no_problem", "今夜の main の組の答えがまだ無い（組が終わってから選ぶ）");
  const ids = exitProblemsOf(s, probs, unseen.length ? unseen : o.requiredKinds, unseen.length > 0);
  if (unseen.length ? !ids.length : ids.length < ONE_MIN_REACHED) return mk("no_problem", `選べる問題が ${ids.length}問（線 ${ONE_MIN_REACHED}）`);
  const by = new Map(probs.map((p) => [p.id, p])), touched = new Set([...(s.hist?.touched ?? []), ...(s.mainFired ?? [])]);
  const capUsd = exitCapUsdOf(ids, touched, (id) => !!by.get(id)?.draft);
  const nearPrep = !!one && one.matMiss >= 3; // 前の晩に材料の欠けで比べられない問題が多かった＝下ごしらえから流す
  if (unseen.length) return mk("stack", `悪化0・効きあり。守りの種類 ${unseen.join(",")} だけ前と今でまだ比べていない＝守りの問題だけ流す`, { ids, capUsd, nearPrep });
  return mk("stack", s.hist?.touchedN ? `全部 on の晩で 良${s.hist.betterN}・悪${s.hist.worseN}・触れた ${s.hist.touchedN}（効く見込み ${score}）` : s.mainFired?.length ? `今夜の main でこの型の番 ${s.mainFired.length}問（印は off でも立つ）＝狙いの問題で見る` : "全部 on の晩に印が立っていない＝入力が変わるかから見る", { ids, capUsd, nearPrep });
}

/** 全部の行と、今夜積む順（純関数）。同じ印の仲間は1晩に1本（親→短い名）・効く見込みの順・4本に1本は歴史の無い物・見込みがマイナスの物は最後 */
export function planExit(sws: readonly ExitSwitch[], probs: readonly ExitProblem[], o: { baseRate: number; requiredKinds: readonly GuardKind[]; mainReady: boolean; slots: number }): ExitPlan {
  const rows = sws.map((s) => exitRowOf(s, probs, o));
  const info = new Map(sws.map((s) => [s.sw, s]));
  // 仲間: 同じ印か、晩の効きで触れた問題・動いた問題がそっくり同じ物（別の名の印でも同じ所で一緒に立つ＝1本ずつ流しても答えが重なる）
  const fam = new Map<string, ExitRow[]>();
  for (const r of rows) {
    if (r.code !== "stack" && r.code !== "stacked") continue;
    const s = info.get(r.sw)!, keys = [...(s.mark ? [`同じ印 ${s.mark}`] : []), ...(s.hist && s.hist.touchedN >= EXIT_LIMITS.famTouched ? [`同じ問題で一緒に立つ（${[...s.hist.touched].sort().join(",")}｜${s.hist.betterN}・${s.hist.worseN}・${s.hist.touchedN}）`] : [])];
    for (const k of keys) fam.set(k, [...(fam.get(k) ?? []), r]);
  }
  for (const [m, all] of fam) {
    const xs = all.filter((r) => r.code === "stack" || r.code === "stacked");
    if (xs.length < 2) continue;
    const rank = (r: ExitRow) => [r.code === "stacked" ? 0 : 1, info.get(r.sw)!.isParent ? 0 : 1, info.get(r.sw)!.one ? 1 : 0, r.sw.length];
    const lead = [...xs].sort((a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return a.sw.localeCompare(b.sw); })[0];
    for (const r of xs) if (r !== lead && r.code === "stack") { r.code = "family"; r.why = `${lead.sw} を先に（${m.length > 60 ? `${m.slice(0, 60)}…` : m}・1晩に1本）`; r.next = EXIT_NEXT.family; r.ids = []; r.capUsd = 0; }
  }
  const st = rows.filter((r) => r.code === "stack");
  const known = st.filter((r) => info.get(r.sw)!.hist?.touchedN).sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.sw.localeCompare(b.sw));
  const aimed = (sw: string): boolean => (info.get(sw)!.mainFired?.length ?? 0) >= ONE_MIN_REACHED;
  const plus = known.filter((r) => (r.score ?? 0) >= 0), minus = known.filter((r) => (r.score ?? 0) < 0);
  const fresh = st.filter((r) => !info.get(r.sw)!.hist?.touchedN).sort((a, b) => Number(!!info.get(a.sw)!.one) - Number(!!info.get(b.sw)!.one) || Number(aimed(b.sw)) - Number(aimed(a.sw)) || (b.ledgerId ?? 0) - (a.ledgerId ?? 0) || a.sw.localeCompare(b.sw)); // 狙いの問題が分かっている物から
  const order: ExitRow[] = [];
  for (let i = 0; plus.length || fresh.length; i++) { const pick = i % 4 === 3 ? fresh.shift() ?? plus.shift() : plus.shift() ?? fresh.shift(); if (pick) order.push(pick); }
  order.push(...minus);
  const counts = Object.fromEntries(EXIT_CODES.map((c) => [c, 0])) as Record<ExitCode, number>;
  for (const r of rows) counts[r.code]++;
  return { rows, counts, baseRate: o.baseRate, stack: order.slice(0, Math.max(0, o.slots)) };
}

/** 係に渡す引数（人が積む時と同じ口・--force なし） */
export function exitAddArgv(r: Pick<ExitRow, "sw" | "ids" | "capUsd" | "nearPrep">, o: { cwd: string; label: string; mainLabel: string }): string[] {
  const cap = r.capUsd.toFixed(2);
  return ["scripts/exam-conductor.ts", "--add", "--runner=cmd", `--cwd=${o.cwd}`, `--label=${o.label}`, "--owner=統括役", `--switch=${r.sw}`, `--env=LLM_TEST_MODE=deepseek-all,${r.sw}=on`, "--night", `--priority=${EXIT_PRIORITY}`, `--cap-usd=${cap}`, "--notify=main",
    `--cmd=scripts/realmiss-table-run.ts --group=on --just=${r.sw} --label=${o.label} --main=${o.mainLabel} --only=${r.ids.join(",")} --recheck=2 --cap-usd=${cap}${r.nearPrep ? " --near-prep" : ""}`];
}

// ─── 事実（控え・名簿・表）から ExitSwitch の部品へ（純関数・読むのは scripts/exit-plan.ts） ───
/** 晩ごとの効きの行（switch-effect.aggregateSwitchEffect の rows・揺れと参考は除いた後）→ 歴史 */
export function exitHistOf(r: { touched: number; better: readonly string[]; worse: readonly string[]; ids: readonly string[]; touchedNights: readonly string[] } | null | undefined): ExitHist | null {
  if (!r || !r.touched) return null;
  const id = (x: string) => x.replace(/@.*$/, "");
  return { better: uniq(r.better.map(id)), worse: uniq(r.worse.map(id)), touched: [...r.ids], touchedN: r.touched, betterN: r.better.length, worseN: r.worse.length, nights: r.touchedNights.length };
}
/** 印があるのに候補だった晩（neverNights 以上）に on の側で1問も立たなかった訳（晩の効きの判定「届いていない」の時だけ・印なし／測れない／main でも立つ物は別） */
export function exitNeverFiredOf(r: { verdict: string; nights: readonly string[]; seen: readonly string[] } | null | undefined): string | null {
  return r && r.verdict === "届いていない" && r.nights.length >= EXIT_LIMITS.neverNights ? `全部 on の ${r.nights.length}晩・${r.seen.length}問で印が一度も立たない＝同じ問題では働かない` : null;
}
/** 全体の動き: 使った晩（on の label）の、揺れと参考を除いた比べた問題の（良−悪）/数。比べた数が無ければ 0 */
export function exitBaseRateOf(nights: ReadonlyArray<{ on: string; problems: ReadonlyArray<{ id: string; move: string }> }>, used: ReadonlySet<string>, skip: (id: string) => boolean): number {
  let k = 0, d = 0;
  for (const x of nights) { if (!used.has(x.on)) continue; for (const p of x.problems) { if (p.move === "比べられない" || skip(p.id)) continue; k++; d += p.move === "良くなった" ? 1 : p.move === "悪くなった" ? -1 : 0; } }
  return k ? Math.round((d / k) * 1000) / 1000 : 0;
}
/** 1本だけの組の控えの足し上げ（朝の判定に入る組と同じ物）→ ExitOne */
export function exitOneOf(g: Pick<NightGroup, "kind" | "effect" | "worse" | "reached" | "guardKindsSeen">, e: { results: readonly OneResult[]; problems: readonly OneProblem[] }): ExitOne {
  const t = oneTallyOf(e.problems), last = e.results[e.results.length - 1];
  return {
    kind: g.kind, effect: g.effect, worse: g.worse, compared: e.problems.filter((p) => p.move !== "比べられない").map((p) => p.id), unsure: t.unsure, reached: g.reached.length, nights: new Set(e.results.map((r) => r.night)).size,
    matMiss: (last?.problems ?? []).filter((p) => p.move === "比べられない" && String(p.why ?? "").startsWith(MAT_MISS_WHY)).length, ...(g.guardKindsSeen ? { guardSeen: g.guardKindsSeen } : {}),
  };
}
/** 段上げの後の関所（朝の判定 autoOnCandidates と、書く所の関所と同じ物を先に見る）。code_default だけは試してよい（通ったらコードの既定で on） */
export function exitGatesOf(sw: string, f: {
  staged: ReadonlySet<string>; pending: ReadonlyMap<string, string>; tableStage: string | null; hold: string | null; shadow: string | null; duty: { ok: boolean; why: string } | null;
}): ExitGate[] {
  const out: ExitGate[] = [];
  if (/^AIX_/.test(sw)) out.push({ code: "aix_text", why: "AIX の文・ボタン＝竹内さんの確認の後だけ" });
  const p = f.pending.get(sw); if (p) out.push({ code: "owner_wait", why: `竹内さん待ち（${p}）` });
  if (!f.staged.has(sw)) out.push({ code: "not_staged", why: "段の名簿 STAGED_SWITCHES に無い＝表で上げられない" });
  if (f.duty && !f.duty.ok) out.push({ code: "no_duty", why: `受け持ち表に行が無い（${f.duty.why.slice(0, 60)}）` });
  if (f.tableStage === "off") out.push({ code: "table_off", why: "段の表に off の行がある（見張りが戻したか人の決め）" });
  if (f.shadow) out.push({ code: "shadow_lost", why: `本番の影の比べで負け（${f.shadow.slice(0, 60)}）` });
  if (f.hold && codeDefaultOnable(f.hold)) out.push({ code: "code_default", why: `段が効かない（${f.hold.slice(0, 60)}）＝通ったらコードの既定で on` });
  else if (f.hold) out.push({ code: "stage_hold", why: `段を上げられない（${f.hold.slice(0, 60)}）＝呼ぶ所を直してから` });
  return out;
}
/** 本番で on でない親（純関数）。mainOff＝今夜の main の組で =off に落とした名（候補＋外した名）・prodOn＝本番で on と分かる名 */
export function exitOffParents(sw: string, prereq: Readonly<Record<string, { needs: Readonly<Record<string, unknown>> }>>, f: { mainOff: ReadonlySet<string>; prodOn: (name: string) => boolean }): string[] {
  return Object.keys(prereq[sw]?.needs ?? {}).filter((p) => f.mainOff.has(p) || !f.prodOn(p));
}
/** 今夜の列・済みの依頼のうち、そのスイッチを on にして試す物があるか（全部 on の組・束の組〔on が4本以上〕は数えない） */
export function exitStackedOf(jobs: ReadonlyArray<{ label: string; env?: Record<string, string> | null }>, names: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const j of jobs) {
    if (/^rt-(?:main|on)-/.test(j.label)) continue;
    const on = Object.entries(j.env ?? {}).filter(([k, v]) => names.has(k) && String(v).trim().toLowerCase() === "on").map(([k]) => k);
    if (on.length && on.length <= 3) for (const k of on) out.add(k);
  }
  return out;
}

/** 今夜の main の組の名（純関数）: 積み直した名（c・b・r）が先・終わった控えのある物。どれも終わっていなければ null（計画の台本と係の手配が同じ物を見る） */
export function exitMainLabelOf(mmdd: string, ended: (label: string) => boolean): string | null {
  return ["c", "b", "r", ""].map((s) => `rt-main-${mmdd}${s}`).find(ended) ?? null;
}

/** 一覧の1行（数）と、どの道にも次の手があるかの自己点検 */
export function exitPlanLine(p: ExitPlan): string {
  const c = EXIT_CODES.filter((k) => p.counts[k]).map((k) => `${EXIT_JA[k]} ${p.counts[k]}`).join("・");
  return `出口の計画: ${p.rows.length}本 ＝ ${c}`;
}
