// scripts/lib/bundle-stage.ts — 束で試した直しの段上げの判定と計画（純関数・LLM なし・DB なし・何も書かない）
//
// 2026-12-26 作業員W2（台帳 #1640 ②・竹内さんの決め 7baf1335＝答え a1b6d7a5「まとめて上げる」・a42e7458・
//   統括役 12/26 21時台「2つの段に分けるやり方でよいです…入る段（off／yuma → pct:10）: 7baf1335 の3つ（悪化0・効きあり・Claude の確かめ通過）がそろった束を、
//   まとめて1割に上げる。振り分けは束の名で行う。広げる段（pct:10 → pct:50 → all）: a42e7458 のとおり、表で悪化0＋効きあり → pct:50。見張りが静かなら次の日に all。
//   本番の見張りは束の単位で on と off を比べる。悪化が出たら束の半分を off にし、2晩見て1本まで狭める」）
//
// 理解の書面（CLAUDE.md 8）:
//   ①形: 朝の判定の分かれ道。単独の組がある名は今まで通り night-results.autoOnCandidates（#1640 ①）。束の組だけの名（bundle_only）は、
//        束（同じ on の名の組み合わせ）ごとに3つを見る → そろえば束の中の名を全部 入る段（pct:10・振り分けの鍵は束の名）へ。
//        広げる段は名ごと: pct:10 で表（全部 on の本物の外れの表 → switch-effect の判定）が悪化0＋効きあり → pct:50（鍵は入った時のまま）・
//        pct:50 で次の日以降に見張りが静か → all。本番の悪化（見張りが束の単位で見る）→ 束の半分を off → 2晩 → 1本まで（bisect*）。
//        どの道も段の表（rollout_overrides）と朝の1枚に合流する（書く口は audit-night-results --apply・列の答えの後につなぐ）。
//   ②前提: 入口＝前の晩の組（readGroup の NightGroup: onSwitches・claude・kind・effect・guardWorse・unmeasurable）・今の段（rollout.stageOf と表の行）・
//        段階の名簿・竹内さんの確認待ち・受け持ち表。出口＝計画の行（名・今の段・次の段・振り分けの鍵・決まり・訳）と断った訳。
//        例外: 束に AIX_ の名・名簿に無い名・確認待ちの名が混ざる（束ごと上げない＝試した形と本番の形が変わる）／同じ名が束の外の組で悪化（上げない）／
//        人や見張りが書いた表の行が束の中にある（書かない）／束の中に名前の鍵で 1割・5割の名がある（振り分け直すかは統括役＝書かない）／
//        同じ名が2つの束でそろう（名の順で先の束 1つ）／束が1本（束でない）／空の入力
//   ③入れ物: 段の表に振り分けの名を書く所が無い（列は確認事項 333879a3 の答え待ち）＝今夜は計画を返すだけ（書かない・つながない）。
//        束の判定の入れ物は「組」（NightGroup）＝on の名の組み合わせ（bundleKeyOf）で束を作る。
//   ④言い直し: 「束で試して3つそろった物は、束の中の名を全部、同じ会話の1割に入れる（同じ会話で全部 on になるように振り分けは束の名で）。
//        広げるのは名ごとに、表で悪化0＋効きありなら5割、見張りが静かなら次の日に全部。本番で悪化が出たら束の半分を off にして2晩見て、原因の1本まで狭める」
//   私の解釈（統括役が決め直せる）: (a) 束の中に上げられない名が1本でもあれば束ごと上げない (b) 同じ名が束の外の組で悪化していれば上げない
//        (c) 半分は名の順の前半（本数が奇数なら多い方を off）(d) 次の日＝pct:50 にしてから 20時間以上
//        (e) 見張りが戻した段は自動で上げ直さない（戻しを消さない）・人が書いた pct:10 は表で悪化0＋効きありなら広げる（今の朝の手と同じ）
import { isSingleGroup, type NightGroup, type AutoOnDecision } from "./night-results";
import { GUARD_KIND_JA, type GuardGateMode, type GuardKind } from "./exam-guard-kinds";
import { bundleKeyOf, bundleMembersOf } from "../../app/lib/rollout-bundle";
import { stageText, type Stage } from "../../app/lib/rollout";

// ─── 束の判定（入る段の3つ）─────────────────────────────────────────────
export type BundleCode = "ok" | "aix_member" | "pending" | "not_staged" | "no_deepseek" | "worse" | "guard_worse" | "no_ok" | "no_effect" | "guard_unseen" | "member_worse" | "no_claude" | "claude_not_ok" | "duty";
export const BUNDLE_CODES: readonly BundleCode[] = ["ok", "aix_member", "pending", "not_staged", "no_deepseek", "worse", "guard_worse", "no_ok", "no_effect", "guard_unseen", "member_worse", "no_claude", "claude_not_ok", "duty"];
export const BUNDLE_CODE_JA: Record<BundleCode, string> = {
  ok: "そろった", aix_member: "束に AIX の文の名（提案タブ）", pending: "束に竹内さんの確認待ちの名", not_staged: "束に段階の名簿に無い名", no_deepseek: "DeepSeek の束の組なし",
  worse: "悪化あり", guard_worse: "守りが悪くなった", no_ok: "悪化0の組なし", no_effect: "効いた問題0", guard_unseen: "守りの種類を比べていない",
  member_worse: "束の中の名が束の外の組で悪化", no_claude: "同じ束の Claude の確かめがまだ", claude_not_ok: "Claude の確かめが悪化0でない", duty: "受け持ち表に行が無い名",
};
export type BundleDecision = { bundle: string; members: string[]; ok: boolean; code: BundleCode; why: string; groups: string[]; effect: string[] };
export type BundleSide = { members: string[]; ds: NightGroup[]; cl: NightGroup[] };

/** 束ごとの組（純）: on の名が2本以上の組を、on の名の組み合わせ（束の名）でまとめる。DeepSeek と Claude を分ける */
export function bundleGroupsOf(groups: readonly NightGroup[]): Map<string, BundleSide> {
  const out = new Map<string, BundleSide>();
  for (const g of groups) {
    if (isSingleGroup(g)) continue;
    const key = bundleKeyOf(g.onSwitches);
    if (!key) continue;
    const b = out.get(key) ?? { members: bundleMembersOf(g.onSwitches), ds: [], cl: [] };
    (g.claude ? b.cl : b.ds).push(g);
    out.set(key, b);
  }
  return new Map([...out].sort((a, b) => a[0].localeCompare(b[0])));
}

/** 束が3つそろったか（純・autoOnCandidates の束の版）。staged＝段階で読む名簿・pending＝竹内さんの確認待ち */
export function bundleAutoOnCandidates(groups: readonly NightGroup[], o: {
  staged: ReadonlySet<string>; pending: ReadonlySet<string>; dutyOf?: (sw: string) => { ok: boolean; why: string };
  guardGate?: GuardGateMode; guardKindsRequired?: readonly GuardKind[];
}): BundleDecision[] {
  const gate: GuardGateMode = o.guardGate ?? "off";
  const out: BundleDecision[] = [];
  for (const [key, b] of bundleGroupsOf(groups)) {
    const labels = [...b.ds, ...b.cl].map((g) => g.label);
    const effect = [...new Set(b.ds.flatMap((g) => g.effect))].sort();
    const no = (code: BundleCode, why: string) => { out.push({ bundle: key, members: b.members, ok: false, code, why, groups: labels, effect }); };
    const aix = b.members.filter((m) => /^AIX_/.test(m));
    if (aix.length) { no("aix_member", `${aix.join(",")} は AIX の文を変える名＝提案タブ・竹内さんの見比べ（束ごと上げない）`); continue; }
    const pend = b.members.filter((m) => o.pending.has(m));
    if (pend.length) { no("pending", `${pend.join(",")} は竹内さんの確認待ち（束ごと上げない）`); continue; }
    const ns = b.members.filter((m) => !o.staged.has(m));
    if (ns.length) { no("not_staged", `${ns.join(",")} は段階で読む名簿に無い＝表に書いても効かない（束ごと上げない）`); continue; }
    if (!b.ds.length) { no("no_deepseek", "DeepSeek の束の組が無い（Claude の組だけ）"); continue; }
    if (b.ds.some((g) => g.kind === "悪化")) { no("worse", "悪化の組がある"); continue; }
    const gw = gate !== "off" ? [...new Set([...b.ds, ...b.cl].flatMap((g) => g.guardWorse ?? []))].sort() : [];
    if (gw.length) { no("guard_worse", `守りが悪くなった（${gw.slice(0, 6).join(",")}${gw.length > 6 ? ` ほか ${gw.length - 6}` : ""} が 前 合格→今 不合格）`); continue; }
    if (!b.ds.some((g) => g.kind === "悪化0")) { no("no_ok", `悪化0の組が無い（${[...new Set(b.ds.map((g) => g.kind))].join("・")}）`); continue; }
    if (!effect.length) { no("no_effect", "効いた問題が無い（印の付いた問題で off 不合格→on 合格が0）"); continue; }
    if (gate === "on" && o.guardKindsRequired?.length) {
      const seen = new Set(b.ds.flatMap((g) => g.guardKindsSeen ?? []));
      const lack = o.guardKindsRequired.filter((k) => !seen.has(k));
      if (lack.length) { no("guard_unseen", `守りの問題（${lack.map((k) => GUARD_KIND_JA[k]).join("・")}）を前と今で比べていない`); continue; }
    }
    // 私の解釈 (b): 束の中の名が束の外の組（単独・別の束・どちらの目でも）で悪化していれば上げない
    const inBundle = new Set([...b.ds, ...b.cl]);
    const outside = groups.filter((g) => !inBundle.has(g) && g.kind === "悪化" && (b.members.includes(g.switch) || g.onSwitches.some((s) => b.members.includes(s))));
    if (outside.length) { no("member_worse", `束の外の組で悪化（${outside.map((g) => g.label).slice(0, 4).join(",")}）`); continue; }
    if (!b.cl.length) { no("no_claude", "同じ束（同じ on の名の組み合わせ）の Claude の確かめがまだ"); continue; }
    if (!b.cl.every((g) => g.kind === "悪化0")) { no("claude_not_ok", `Claude の確かめが悪化0でない（${b.cl.map((g) => g.kind).join("・")}）`); continue; }
    // autoOnCandidates と同じ: 試行で測れない問題を分母から外した悪化0の組は、その問題が Claude の確かめで回っていなければ上げない
    const um = [...new Set(b.ds.filter((g) => g.kind === "悪化0").flatMap((g) => g.unmeasurable ?? []))];
    if (um.length) {
      const ran = new Set(b.cl.flatMap((g) => g.only ?? []));
      const miss = um.filter((id) => !ran.has(id));
      if (miss.length) { no("no_claude", `試行で測れない問題 ${miss.join(",")} が Claude の確かめに入っていない`); continue; }
    }
    const du = o.dutyOf ? b.members.map((m) => ({ m, d: o.dutyOf!(m) })).filter((x) => !x.d.ok) : [];
    if (du.length) { no("duty", `受け持ち表に行が無い（${du.map((x) => `${x.m}: ${x.d.why}`).join("・")}）`); continue; }
    out.push({ bundle: key, members: b.members, ok: true, code: "ok", why: `3つがそろった（悪化0・効いた問題 ${effect.length}・Claude の確かめ）・${b.members.length}本をまとめて`, groups: labels, effect });
  }
  return out;
}

// ─── どの名をどの段へ（入る段・広げる段）──────────────────────────────────
export type PlanRule = "enter" | "widen50" | "widen_all";
export const PLAN_RULE_JA: Record<PlanRule, string> = { enter: "入る段（3つがそろった）", widen50: "広げる段（表で悪化0＋効きあり）", widen_all: "広げる段（見張りが静か・次の日）" };
/** 今の段: 表の行を誰が書いたか（auto＝この自動の段上げ・watch＝本番の見張りが戻した・human＝人・null＝表に行が無い）・
 *  振り分けの鍵（表の列の答えの後に入る・今は null）・その段になった時刻 */
export type StageSetBy = "auto" | "watch" | "human";
export type StageNow = { stage: Stage; setBy: StageSetBy | null; bucket: string | null; sinceMs: number | null };
const SET_BY_JA: Record<StageSetBy, string> = { auto: "自動", watch: "見張り", human: "人" };
export type StagePlanRow = { name: string; from: string; to: string; bucket: string | null; rule: PlanRule; why: string; bundle: string | null };
/** 次の日＝pct:50 にしてからこの時間以上（私の解釈 (d)・朝の判定が毎朝1回なので 24時間ちょうどだと1日遅れる） */
export const WIDEN_ALL_MIN_HOURS = 20;

export function stagePlanOf(i: {
  singles: readonly AutoOnDecision[];
  bundles: readonly BundleDecision[];
  /** 広げる段を見る名（今 pct:10・pct:50 の名） */
  widenNames: readonly string[];
  now: (name: string) => StageNow;
  /** 表（switch-effect の判定）で悪化0＋効きあり。分からない＝null */
  widenOk: (name: string) => { ok: boolean; why: string } | null;
  /** 本番の見張りが静か（束の単位の比べを含む）。分からない＝null */
  watchQuiet: (name: string) => { quiet: boolean; why: string } | null;
  nowMs: number;
}): { rows: StagePlanRow[]; skipped: Array<{ name: string; why: string }> } {
  const rows: StagePlanRow[] = [], skipped: Array<{ name: string; why: string }> = [];
  const planned = new Set<string>();
  const offish = (s: Stage) => s.kind === "off" || s.kind === "yuma";
  // 入る段: 単独
  for (const d of i.singles) {
    if (!d.ok || planned.has(d.switch)) continue;
    const n = i.now(d.switch);
    if (n.setBy) { skipped.push({ name: d.switch, why: `表に行がある（${SET_BY_JA[n.setBy]}が書いた・${stageText(n.stage)}）＝書かない` }); continue; }
    if (!offish(n.stage)) { skipped.push({ name: d.switch, why: `もう ${stageText(n.stage)}＝入る段ではない` }); continue; }
    rows.push({ name: d.switch, from: stageText(n.stage), to: "pct:10", bucket: null, rule: "enter", why: d.why, bundle: null });
    planned.add(d.switch);
  }
  // 入る段: 束（中の名を全部まとめて・振り分けの鍵は束の名）
  for (const b of i.bundles) {
    if (!b.ok) continue;
    const now = b.members.map((m) => ({ m, n: i.now(m) }));
    const dup = b.members.filter((m) => planned.has(m));
    if (dup.length) { skipped.push({ name: b.bundle, why: `${dup.join(",")} はもう別の計画に入った（名の順で先の束・単独を採る）` }); continue; }
    const table = now.filter((x) => x.n.setBy);
    if (table.length) { skipped.push({ name: b.bundle, why: `束の中に表の行がある名（${table.map((x) => `${x.m} ${stageText(x.n.stage)}・${SET_BY_JA[x.n.setBy!]}`).join("・")}）＝束ごと書かない` }); continue; }
    const pctOwn = now.filter((x) => x.n.stage.kind === "pct" && x.n.bucket !== b.bundle);
    if (pctOwn.length) { skipped.push({ name: b.bundle, why: `束の中に名前の鍵で ${pctOwn.map((x) => `${x.m} ${stageText(x.n.stage)}`).join("・")}＝束の名で振り分け直すかは統括役（書かない）` }); continue; }
    const enter = now.filter((x) => offish(x.n.stage));
    if (!enter.length) { skipped.push({ name: b.bundle, why: "束の中に入る段の名が無い（全部 on）" }); continue; }
    for (const x of enter) { rows.push({ name: x.m, from: stageText(x.n.stage), to: "pct:10", bucket: b.bundle, rule: "enter", why: b.why, bundle: b.bundle }); planned.add(x.m); }
  }
  // 広げる段: 名ごと（鍵は入った時のまま）
  for (const name of [...new Set(i.widenNames)].sort()) {
    if (planned.has(name)) continue;
    const n = i.now(name);
    if (n.stage.kind !== "pct") continue;
    // 見張りが戻した段は自動で上げ直さない（戻しを消さない）。人が書いた pct:10 は表で悪化0なら広げる（a42e7458 の朝の手を機械にする所）
    if (n.setBy === "watch") { skipped.push({ name, why: `見張りが戻した段（${stageText(n.stage)}）＝自動で上げ直さない` }); continue; }
    if (n.stage.pct < 50) {
      const w = i.widenOk(name);
      if (!w) { skipped.push({ name, why: "表の判定が無い（全部 on の表に印が立たない・晩が足りない）" }); continue; }
      if (!w.ok) { skipped.push({ name, why: `表の判定: ${w.why}` }); continue; }
      rows.push({ name, from: stageText(n.stage), to: "pct:50", bucket: n.bucket, rule: "widen50", why: w.why, bundle: n.bucket });
      planned.add(name);
      continue;
    }
    const hours = n.sinceMs == null ? null : (i.nowMs - n.sinceMs) / 3_600_000;
    if (hours == null || hours < WIDEN_ALL_MIN_HOURS) { skipped.push({ name, why: `pct:50 にしてから ${hours == null ? "時刻が分からない" : `${Math.floor(hours)}時間`}＝次の日まで待つ` }); continue; }
    const q = i.watchQuiet(name);
    if (!q) { skipped.push({ name, why: "見張りの結果が無い＝広げない" }); continue; }
    if (!q.quiet) { skipped.push({ name, why: `見張り: ${q.why}` }); continue; }
    rows.push({ name, from: stageText(n.stage), to: "all", bucket: n.bucket, rule: "widen_all", why: q.why, bundle: n.bucket });
    planned.add(name);
  }
  return { rows, skipped };
}

// ─── 本番の悪化: 束の半分を off にして2晩ずつ狭める（7baf1335）──────────────
export type BisectState = { bundle: string; candidates: string[]; off: string[]; since: string };
/** 2晩見てから次へ */
export const BISECT_MIN_NIGHTS = 2;
const halfOf = (xs: readonly string[]) => [...xs].sort().slice(0, Math.ceil(xs.length / 2));

/** 始め（純）: 束の名の順の前半を off（奇数なら多い方を off・私の解釈 (c)） */
export function bisectStart(bundle: string, members: readonly string[], night: string): BisectState {
  const c = bundleMembersOf(members);
  return { bundle, candidates: c, off: c.length > 1 ? halfOf(c) : [...c], since: night };
}

/** 1歩（純）: 2晩たったら、悪化が消えた→原因は off の半分・続いた→原因は on の半分。1本になったら原因（その名だけ off のまま） */
export function bisectStep(s: BisectState, r: { night: string; nights: number; regressed: boolean }): { state: BisectState | null; culprit: string | null; wait: boolean; why: string } {
  if (s.candidates.length <= 1) return { state: null, culprit: s.candidates[0] ?? null, wait: false, why: s.candidates.length ? "原因は1本" : "候補が無い" };
  if (r.nights < BISECT_MIN_NIGHTS) return { state: s, culprit: null, wait: true, why: `${r.nights}晩＝${BISECT_MIN_NIGHTS}晩まで見る` };
  const next = r.regressed ? s.candidates.filter((m) => !s.off.includes(m)) : [...s.off];
  if (!next.length) return { state: null, culprit: null, wait: false, why: "候補が無くなった（悪化が on の半分にも off の半分にも無い＝束の組み合わせの悪化か揺れ）" };
  if (next.length === 1) return { state: null, culprit: next[0], wait: false, why: `原因は ${next[0]}（${r.regressed ? "off の半分で悪化が続いた" : "off にした半分で悪化が消えた"}）` };
  return { state: { bundle: s.bundle, candidates: next, off: halfOf(next), since: r.night }, culprit: null, wait: false, why: `${r.regressed ? "悪化が続いた＝on の半分" : "悪化が消えた＝off の半分"} ${next.length}本に狭めた` };
}
