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
import { ONE_MIN_REACHED } from "./one-only";

export const EXIT_PLAN_DIR = "exit-plan";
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
/** 1晩に自動で積む上限・1回の呼び出しで積む上限・1本の上限の額 */
export const EXIT_LIMITS = { perNight: 10, perCall: 4, minUsd: 0.4, maxUsd: 0.9, ids: 18, moved: 6, touched: 12, guardPerKind: 2, noHistIds: 20, quitNights: 2 } as const;

export type ExitProblem = { id: string; scene: string; part: "miss" | "added" | "guard"; /** 今夜の main の合否（答えが無い＝null） */ mainPass: boolean | null; flaky: boolean; ref: boolean; netStop: boolean; draft: boolean; kinds: readonly GuardKind[] };
/** 晩ごとの全部 on の組から寄せた効き（揺れ・参考を除く・問題は晩をまたいで重ねない） */
export type ExitHist = { better: readonly string[]; worse: readonly string[]; touched: readonly string[]; /** 触れた問題×晩 */ touchedN: number; betterN: number; worseN: number; nights: number };
/** 1本だけの組の控えを足し上げた物（one-only.oneGroupsOf） */
export type ExitOne = { kind: "悪化0" | "悪化" | "少ない" | "届かず" | "基準なし" | "その他"; effect: readonly string[]; worse: readonly string[]; compared: readonly string[]; unsure: readonly string[]; reached: number; nights: number; matMiss: number };
export type ExitGate = { code: "aix_text" | "owner_wait" | "not_staged" | "no_duty" | "table_off" | "shadow_lost" | "code_default"; why: string };
export type ExitSwitch = {
  sw: string; ledgerId: number | null; /** 段の表の今の段（行が無ければ null） */ tableStage: string | null; /** 今夜の候補（全部 on の名簿）に入っているか・入らない訳 */ inCand: boolean; candWhy: string | null;
  gates: readonly ExitGate[]; /** 本番で on でない親 */ offParents: readonly string[]; /** 目当ての印（仲間の見分け・無ければ空） */ mark: string | null; /** 仲間の親か（ほかのスイッチの前提） */ isParent: boolean;
  hist: ExitHist | null; one: ExitOne | null; stackedTonight: boolean;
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
export function exitProblemsOf(s: Pick<ExitSwitch, "sw" | "hist" | "one">, probs: readonly ExitProblem[], requiredKinds: readonly GuardKind[]): string[] {
  const by = new Map(probs.map((p) => [p.id, p]));
  const ok = (id: string) => { const p = by.get(id); return !!p && p.mainPass !== null && !p.flaky && !p.ref && !p.netStop; };
  const done = new Set((s.one?.compared ?? []).filter((id) => !(s.one?.unsure ?? []).includes(id)));
  const out: string[] = [];
  const add = (xs: readonly string[], max: number) => { for (const id of xs) { if (out.length >= max) break; if (!out.includes(id) && ok(id) && !done.has(id)) out.push(id); } };
  add(s.one?.unsure ?? [], 99);
  if (s.hist && s.hist.touched.length) {
    add(uniq([...s.hist.worse, ...s.hist.better]), EXIT_LIMITS.moved + (s.one?.unsure.length ?? 0));
    add([...s.hist.touched].sort((a, b) => hash(s.sw + a) - hash(s.sw + b)), EXIT_LIMITS.touched);
  }
  // 守りの種類: 今夜の main が合格の問題（不合格だと悪くなった事が見えない）。種類を2つ持つ問題から
  for (const k of requiredKinds) {
    const have = () => [...out, ...done].filter((id) => by.get(id)?.kinds.includes(k) && by.get(id)?.mainPass === true).length;
    const xs = probs.filter((p) => p.kinds.includes(k) && p.mainPass === true && !p.ref && !p.netStop).sort((a, b) => b.kinds.length - a.kinds.length || Number(a.flaky) - Number(b.flaky) || hash(s.sw + a.id) - hash(s.sw + b.id));
    for (const p of xs) { if (have() >= EXIT_LIMITS.guardPerKind) break; if (!out.includes(p.id) && !done.has(p.id)) out.push(p.id); }
  }
  // 歴史が無い（か少ない）物: 場面をばらして足す（外れの問題から＝直りが見える）
  const want = s.hist && s.hist.touched.length ? EXIT_LIMITS.ids - 4 : EXIT_LIMITS.noHistIds;
  if (out.length < want) {
    const sc = new Map<string, ExitProblem[]>();
    for (const p of [...probs].filter((p) => ok(p.id) && !done.has(p.id) && !out.includes(p.id)).sort((a, b) => Number(a.mainPass) - Number(b.mainPass) || hash(s.sw + a.id) - hash(s.sw + b.id))) sc.set(p.scene, [...(sc.get(p.scene) ?? []), p]);
    for (let i = 0; out.length < want; i++) { const row = [...sc.values()].map((xs) => xs[i]).filter((x): x is ExitProblem => !!x); if (!row.length) break; for (const p of row) { if (out.length >= want) break; out.push(p.id); } }
  }
  return out;
}

/** 1本の次の手（純関数）。仲間の見分けと順番は planExit が後から */
export function exitRowOf(s: ExitSwitch, probs: readonly ExitProblem[], o: { baseRate: number; requiredKinds: readonly GuardKind[]; mainReady: boolean }): ExitRow {
  const score = exitScoreOf(s.hist, o.baseRate);
  const exit: ExitRow["exit"] = s.gates.some((g) => g.code === "code_default") ? "code_default" : "table";
  const mk = (code: ExitCode, why: string, p: Partial<ExitRow> = {}): ExitRow => ({ sw: s.sw, ledgerId: s.ledgerId, code, why, next: EXIT_NEXT[code], score, ids: [], capUsd: 0, nearPrep: false, exit, ...p });
  if (s.tableStage && s.tableStage !== "off") return mk("live", `段の表 ${s.tableStage}`);
  const hard = s.gates.filter((g) => g.code !== "code_default");
  if (hard.length) return mk("gate", hard.map((g) => g.why).join("・"));
  const one = s.one;
  if (one?.kind === "悪化") return mk("fix_worse", `1本だけの組で悪くなった ${one.worse.slice(0, 5).join(",")}（${one.nights}晩）`);
  if (one?.kind === "悪化0" && one.effect.length) return mk("wait_final", `1本だけの組で悪化0・良くなった ${one.effect.slice(0, 5).join(",")}（届いた ${one.reached}）`);
  if (one && one.nights >= EXIT_LIMITS.quitNights) {
    if (one.kind === "悪化0") return mk("quit", `${one.nights}晩・届いた ${one.reached}問で良0・悪0`);
    if (one.kind === "届かず") return mk("reach_fix", `${one.nights}晩・1問も届かない（比べた ${one.compared.length}問）`);
  }
  if (!s.inCand) return mk("not_cand", s.candWhy ?? "候補の名簿に無い");
  if (s.offParents.length) return mk("parent_first", `親 ${s.offParents.join(",")} が本番で on でない＝1本だけ on にしても効かない`);
  if (s.stackedTonight) return mk("stacked", "今夜の列か結果にある");
  if (!o.mainReady) return mk("no_problem", "今夜の main の組の答えがまだ無い（組が終わってから選ぶ）");
  const ids = exitProblemsOf(s, probs, o.requiredKinds);
  if (ids.length < ONE_MIN_REACHED) return mk("no_problem", `選べる問題が ${ids.length}問（線 ${ONE_MIN_REACHED}）`);
  const by = new Map(probs.map((p) => [p.id, p])), touched = new Set(s.hist?.touched ?? []);
  const est = ids.reduce((a, id) => a + (by.get(id)?.draft ? 0.045 : 0.03) * (touched.has(id) ? 1 : 0.6), 0) + 0.24;
  const capUsd = Math.min(EXIT_LIMITS.maxUsd, Math.max(EXIT_LIMITS.minUsd, Math.ceil(est * 1.15 * 20) / 20));
  const nearPrep = !!one && one.matMiss >= 3; // 前の晩に材料の欠けで比べられない問題が多かった＝下ごしらえから流す
  return mk("stack", s.hist?.touchedN ? `全部 on の晩で 良${s.hist.betterN}・悪${s.hist.worseN}・触れた ${s.hist.touchedN}（効く見込み ${score}）` : "全部 on の晩に印が立っていない＝入力が変わるかから見る", { ids, capUsd, nearPrep });
}

/** 全部の行と、今夜積む順（純関数）。同じ印の仲間は1晩に1本（親→短い名）・効く見込みの順・4本に1本は歴史の無い物・見込みがマイナスの物は最後 */
export function planExit(sws: readonly ExitSwitch[], probs: readonly ExitProblem[], o: { baseRate: number; requiredKinds: readonly GuardKind[]; mainReady: boolean; slots: number }): ExitPlan {
  const rows = sws.map((s) => exitRowOf(s, probs, o));
  const info = new Map(sws.map((s) => [s.sw, s]));
  // 同じ印の仲間
  const fam = new Map<string, ExitRow[]>();
  for (const r of rows) { const m = info.get(r.sw)?.mark; if (m && (r.code === "stack" || r.code === "stacked")) fam.set(m, [...(fam.get(m) ?? []), r]); }
  for (const [m, xs] of fam) {
    if (xs.length < 2) continue;
    const rank = (r: ExitRow) => [r.code === "stacked" ? 0 : 1, info.get(r.sw)!.isParent ? 0 : 1, info.get(r.sw)!.one ? 1 : 0, r.sw.length];
    const lead = [...xs].sort((a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return a.sw.localeCompare(b.sw); })[0];
    for (const r of xs) if (r !== lead && r.code === "stack") { r.code = "family"; r.why = `同じ印 ${m} の ${lead.sw} を先に（1晩に1本）`; r.next = EXIT_NEXT.family; r.ids = []; r.capUsd = 0; }
  }
  const st = rows.filter((r) => r.code === "stack");
  const known = st.filter((r) => info.get(r.sw)!.hist?.touchedN).sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.sw.localeCompare(b.sw));
  const plus = known.filter((r) => (r.score ?? 0) >= 0), minus = known.filter((r) => (r.score ?? 0) < 0);
  const fresh = st.filter((r) => !info.get(r.sw)!.hist?.touchedN).sort((a, b) => Number(!!info.get(a.sw)!.one) - Number(!!info.get(b.sw)!.one) || (b.ledgerId ?? 0) - (a.ledgerId ?? 0) || a.sw.localeCompare(b.sw));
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
  return ["scripts/exam-conductor.ts", "--add", "--runner=cmd", `--cwd=${o.cwd}`, `--label=${o.label}`, "--owner=統括役", `--switch=${r.sw}`, `--env=LLM_TEST_MODE=deepseek-all,${r.sw}=on`, "--night", "--priority=9", `--cap-usd=${cap}`, "--notify=main",
    `--cmd=scripts/realmiss-table-run.ts --group=on --just=${r.sw} --label=${o.label} --main=${o.mainLabel} --only=${r.ids.join(",")} --recheck=2 --cap-usd=${cap}${r.nearPrep ? " --near-prep" : ""}`];
}
/** 一覧の1行（数）と、どの道にも次の手があるかの自己点検 */
export function exitPlanLine(p: ExitPlan): string {
  const c = EXIT_CODES.filter((k) => p.counts[k]).map((k) => `${EXIT_JA[k]} ${p.counts[k]}`).join("・");
  return `出口の計画: ${p.rows.length}本 ＝ ${c}`;
}
