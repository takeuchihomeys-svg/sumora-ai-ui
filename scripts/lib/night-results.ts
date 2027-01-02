// scripts/lib/night-results.ts — 前の晩の試験の結果を組ごとに決まった計算で読む純関数（2026-11-29 作業員A・竹内さんの決め 11/29「自動で on にしてよい」・統括役の頼み）
//   今朝 作業員A が手でやった読み（a-mil・a-cog・a-route-next の朝の案）を決まった計算にする。scripts/audit-night-results.ts が使う。
//   組の分け: 係の結果の文（verdict）の頭で「悪化0（確かな悪化0）／悪化（確かな悪化 N）／少ない（比べた問題が少ない）／基準なし（比べられない）」、
//     加えて on の側の番に目当ての印（scripts/lib/exam-snapshot-need の SWITCH_TARGET_MARK）が1つも無い組は「届かず」。
//   効いた問題: 目当ての印が付いた問題で、前（off＝main の基準）の過半数が不合格・今（on）の過半数が合格。守りの問題: 組の --only のうち効く問題でない物（今の過半数が合格か）。
//   自動で on の条件（3つ）: ①DeepSeek の組で悪化0 ②効いた問題が1つ以上 ③同じスイッチの Claude の確かめ（LLM_TEST_FINAL_CLAUDE=1）の組も悪化0。
//     対象外: on にしたスイッチが2つ以上の組（どれが効いたか分からない）・AIX の文を変えるスイッチ（AIX_ で始まる・exam-aix-text の組）・段階で読む名簿に無いスイッチ（表に書いても効かない）・竹内さんの確認待ちの行。
import { ON_ONLY_MARKS, targetMarkOf } from "./exam-snapshot-need";
import { GUARD_KIND_JA, type GuardKind, type GuardGateMode } from "./exam-guard-kinds";
import type { OwnerStd } from "./exam-owner-standard";
import { parseStage, stageOf, stageText, type Stage } from "../../app/lib/rollout";

export type Kind = "悪化0" | "悪化" | "少ない" | "基準なし" | "届かず" | "その他";
/** err＝その回はブレインが答えを出さなかった（ブレインが null・失敗）。守りの比べ（guardWorse・guardKindsSeen）では数えない（splitWorse と同じ） */
export type ProbRow = { id: string; pass: boolean; marks: Record<string, unknown> | null; err?: boolean };
export type NightGroup = {
  label: string; switch: string; onSwitches: string[]; claude: boolean; at: string; kind: Kind; verdict: string;
  effect: string[]; guardsPass: string[]; guardsFail: string[]; reached: string[]; worse: string[];
  /** 2026-11-29 作業員A（統括役の決め）: 揺れる問題（係の揺れの記録・比べる元が当てにならない問題）の悪化＝判断に使わない */
  worseFlaky: string[];
  /** 2026-12-24 作業員W2（台帳 #1587 の足し・統括役 12/24 20時「一致が上がっても守りが悪くなったら上げない」）: 種類の付いた守りの問題（scripts/lib/exam-guard-kinds）で、
   *  前（基準）の過半数が合格・今の過半数が不合格の問題。揺れる問題も入れる（11/29 の「揺れる問題の悪化は判断に使わない」は種類の付かない問題にだけ残す）・失敗の回は数えない。kindsOf を渡した時だけ */
  guardWorse?: string[];
  /** 種類の付いた守りのうち、前も今も答えのある問題の種類（前と今で比べた守りの種類）。kindsOf を渡した時だけ */
  guardKindsSeen?: GuardKind[];
  /** 2026-12-24 作業員W2（台帳 #1640・竹内さんの決め c6366918「止める理由にしない」・KB 2cea51db）: 参考に回した問題（正解の元が従業員の送信・分からない）。
   *  良くなった（effect）・悪くなった（worse・guardWorse）の数に入れず、ここに並べて出す。ownerOf を渡した時だけ */
  worseRef?: string[]; effectRef?: string[]; guardWorseRef?: string[];
  /** 2026-12-24 作業員W2（#1606）: 判定で分母から外した「試行で測れない問題」（result の unmeasurable）と、組の --only */
  unmeasurable?: string[]; only?: string[];
  /** 2027-01-02 作業員W2（#2253 Q4）: on の時だけ立つ作りの印（ON_ONLY_MARKS）が比べる元（off の側）の答案に立った問題＝印の作りの外れ（効いた問題の数えは当てにならない） */
  offMarked?: string[];
};
/** 印の言い換え（目当ての印と同じ部品が付ける別の印・11/29 a-mil の far_move_in_search_now） */
export const MARK_ALIAS: Readonly<Record<string, readonly string[]>> = { ROUTE_MOVE_IN_LATER_SPLIT: ["far_move_in_search_now"] };
// 2027-01-02 作業員W2（#2253 Q4）: 書き手の段の印（writer-marks-table・答案の row.writerMarks）も目当ての印に（旧はブレインの段の表だけ＝書き手の部品の1本ずつの組は触れた問題が0）
const marksOf = (sw: string): string[] => [targetMarkOf(sw), ...(MARK_ALIAS[sw] ?? [])].filter((x): x is string => !!x);

export function kindOfVerdict(v: string): Kind {
  const s = String(v ?? "");
  if (/^確かな悪化0/.test(s)) return "悪化0";
  if (/^確かな悪化\s*[1-9]/.test(s)) return "悪化";
  if (/^比べた問題が少ない/.test(s)) return "少ない";
  if (/^比べられない/.test(s)) return "基準なし";
  return "その他";
}

/** 問題ごとの過半数の合格（同じ問題の回を束ねる） */
export function majorityPass(rows: readonly ProbRow[]): Map<string, boolean> {
  const by = new Map<string, { ok: number; n: number }>();
  for (const r of rows) { const c = by.get(r.id) ?? { ok: 0, n: 0 }; c.n++; if (r.pass) c.ok++; by.set(r.id, c); }
  return new Map([...by].map(([id, c]) => [id, c.ok * 2 > c.n]));
}

export function readGroup(o: {
  label: string; switch: string; env: Record<string, string>; at: string; verdict: string; worseSure?: string[];
  only: string[]; nowRows: readonly ProbRow[]; baseRows: readonly ProbRow[];
  /** 揺れる問題の id（係の揺れの記録 flaky・base-distrust.json）。この問題の悪化は「揺れ」に分け、効いた問題にも数えない */
  flaky?: ReadonlySet<string>;
  /** 2026-12-24 #1587 の足し: 問題の守りの種類（scripts/lib/exam-guard-kinds の guardKindIndex の byId）。渡すと guardWorse・guardKindsSeen を出す */
  kindsOf?: (id: string) => readonly GuardKind[];
  /** 2026-12-24 #1640（KB 2cea51db）: 問題ごとの数え方（scripts/lib/exam-owner-standard の ownerStandardIndex の of）。ref の問題は良くなった・悪くなったに数えず参考の欄へ。
   *  none（札なし・印が違う・正解の元なし）と owner は今まで通り数える。渡さなければ今まで通り */
  ownerOf?: (id: string) => OwnerStd;
  /** 2026-12-24 作業員W2（#1606）: result の unmeasurable（前も今も網の null 等・判定の分母から外した問題） */
  unmeasurable?: readonly string[];
}): NightGroup {
  const onSwitches = Object.entries(o.env).filter(([k, v]) => v === "on" && /^[A-Z][A-Z0-9_]+$/.test(k) && !/^EXAM_|^LLM_/.test(k)).map(([k]) => k);
  const claude = String(o.env.LLM_TEST_FINAL_CLAUDE ?? "") === "1";
  const keys = marksOf(o.switch);
  const reached = [...new Set(o.nowRows.filter((r) => keys.some((k) => r.marks && k in r.marks)).map((r) => r.id))];
  const onOnly = keys.filter((k) => ON_ONLY_MARKS.has(k));
  const offMarked = onOnly.length ? [...new Set(o.baseRows.filter((r) => onOnly.some((k) => Number((r.marks ?? {})[k] ?? 0) > 0)).map((r) => r.id))] : [];
  const now = majorityPass(o.nowRows), base = majorityPass(o.baseRows);
  const fl = o.flaky ?? new Set<string>();
  // 2026-12-24 #1640（竹内さんの決め c6366918・KB 2cea51db）: 正解の元が従業員の送信・分からない問題は、良くなった・悪くなったに数えない（参考の欄に並べる）
  const isRef = (id: string) => !!o.ownerOf && o.ownerOf(id) === "ref";
  const effectAll = reached.filter((id) => now.get(id) === true && base.get(id) === false && !fl.has(id));
  const effect = effectAll.filter((id) => !isRef(id));
  const guards = o.only.filter((id) => !effect.includes(id) && now.has(id));
  let kind = kindOfVerdict(o.verdict);
  const worseAll = o.worseSure ?? [];
  const worseFlaky = worseAll.filter((id) => fl.has(id)), worseRef = worseAll.filter((id) => !fl.has(id) && isRef(id)), worseReal = worseAll.filter((id) => !fl.has(id) && !isRef(id));
  // 悪化が全部揺れる問題（と参考の問題）なら、判断は悪化0（揺れ・参考は別の欄に残す）＝読みの分け方だけ（係の結果は変えない）
  if (kind === "悪化" && worseAll.length && !worseReal.length) kind = "悪化0";
  if (keys.length && !reached.length && (kind === "悪化0" || kind === "少ない")) kind = "届かず";
  // 2026-12-24 #1587 の足し: 種類の付いた守りの比べ（失敗の回を除いた過半数・揺れる問題も入れる）
  const typedAll = o.kindsOf ? [...new Set(o.only)].filter((id) => o.kindsOf!(id).length) : [];
  const typed = typedAll.filter((id) => !isRef(id)); // #1640（2cea51db）: 参考の問題の守りは数えない（守りの種類の比べも竹内さんの基準の問題で）
  const nowV = majorityPass(o.nowRows.filter((r) => !r.err)), baseV = majorityPass(o.baseRows.filter((r) => !r.err));
  const guardPart = o.kindsOf ? {
    guardWorse: typed.filter((id) => baseV.get(id) === true && nowV.get(id) === false),
    guardKindsSeen: [...new Set(typed.filter((id) => nowV.has(id) && baseV.has(id)).flatMap((id) => o.kindsOf!(id)))].sort() as GuardKind[],
  } : {};
  const refPart = o.ownerOf ? {
    worseRef, effectRef: effectAll.filter(isRef),
    guardWorseRef: o.kindsOf ? typedAll.filter((id) => isRef(id) && baseV.get(id) === true && nowV.get(id) === false) : [],
  } : {};
  return {
    label: o.label, switch: o.switch, onSwitches, claude, at: o.at, kind, verdict: o.verdict.slice(0, 120), effect,
    guardsPass: guards.filter((id) => now.get(id) === true), guardsFail: guards.filter((id) => now.get(id) === false && !fl.has(id)), reached, worse: worseReal, worseFlaky, ...guardPart, ...refPart,
    only: [...o.only], ...(o.unmeasurable?.length ? { unmeasurable: [...o.unmeasurable] } : {}), ...(offMarked.length ? { offMarked } : {}),
  };
}

/** 断った訳の短い名（毎晩 quality_daily auto_stage_refusals に数で残す・#1640 ③）。ok＝3つがそろった */
export type AutoOnCode = "ok" | "aix" | "pending" | "not_staged" | "bundle_only" | "no_deepseek" | "worse" | "guard_worse" | "no_ok" | "no_effect" | "guard_unseen" | "no_claude" | "claude_bundle_only" | "claude_not_ok" | "duty";
export const AUTO_ON_CODES: readonly AutoOnCode[] = ["ok", "aix", "pending", "not_staged", "bundle_only", "no_deepseek", "worse", "guard_worse", "no_ok", "no_effect", "guard_unseen", "no_claude", "claude_bundle_only", "claude_not_ok", "duty"];
export const AUTO_ON_CODE_JA: Record<AutoOnCode, string> = {
  ok: "そろった", aix: "AIX の文（提案タブ）", pending: "竹内さんの確認待ち", not_staged: "段階の名簿に無い", bundle_only: "束の組だけ", no_deepseek: "DeepSeek の組なし",
  worse: "悪化あり", guard_worse: "守りが悪くなった", no_ok: "悪化0の組なし", no_effect: "効いた問題0", guard_unseen: "守りの種類を比べていない", no_claude: "Claude の確かめがまだ", claude_bundle_only: "Claude の確かめが束だけ", claude_not_ok: "Claude で悪化0でない", duty: "受け持ち表に行なし",
};
export type AutoOnDecision = { switch: string; ok: boolean; why: string; groups: string[]; effect: string[]; code: AutoOnCode };
/** そのスイッチだけを on にした組（on のスイッチが1本以下＝env で on にした名がそのスイッチだけか、switch の欄だけ） */
export const isSingleGroup = (g: Pick<NightGroup, "onSwitches">) => g.onSwitches.length <= 1;
/** 3つの条件がそろったスイッチ（純関数）。staged＝段階で読む名簿の名前・pending＝竹内さんの確認待ちのスイッチ */
/** 2026-12-07 作業員L 2代目（竹内さんの決定 KB b250ded1・統括役の頼み 2）: dutyOf を渡すと、受け持ち表に行が無いスイッチは on にしない（段上げの前の関所・scripts/lib/switch-duty-gate.ts） */
/**
 * 2026-12-24 作業員W2（台帳 #1640 ①・統括役「そのスイッチだけ on の組があれば、その組で判定する」）:
 *   今までは2本以上 on の組が1つでもあると断っていた（単独の組があっても）。DeepSeek の組・Claude の組それぞれで、単独の組があれば単独の組だけで判定し、
 *   束の組は判定に使わない（どれが効いたか分からない・効いた問題も単独の組からだけ数える）。単独の組が無い時だけ今まで通り断る（束は #1640 ② の束の段上げで見る）。
 *   Claude の確かめも単独の組で（束の Claude の組しか無い時は断る＝単独の確かめにならない）。
 *   12/10〜12/23 の10晩の数え（conductor-marks の night-results.json）: 2本以上で断った 18 のうち、単独の組もあった物は 1（REPLY_NO_UNASKED_PROMISE・単独で効いた問題0＝この直しでも断る）・
 *   束だけ 17（16 は目当ての1本＋相方1〜2本・親子の組）＝この直しで上がる物は 0。束の側の3つ（同じ組み合わせ19）も そろった 0（効いた問題0 が 8・少ない 6・届かず 3・Claude の組 0）。
 */
/**
 * 2026-12-24 作業員W2（台帳 #1587 の足し・統括役 12/24 20時「研究の見方の足し: 守りの問題（間違った AIX・個人情報・約束の取りこぼし）を試験の土台に付け、一致が上がっても守りが悪くなったら上げない」）:
 *   guardGate（audit-night-results が AUTO_STAGE_GUARD_GATE から渡す・渡さなければ off＝今まで通り）:
 *   - guard_worse（on・worse）: 悪化の組が無くても、種類の付いた守りが 前 合格→今 不合格 の組（DeepSeek・Claude どちらも）があれば上げない。揺れる問題でも許さない
 *   - guard_unseen（on だけ）: 求める守りの種類（問題が1問以上ある種類＝requiredGuardKinds）を DeepSeek の単独の組で前と今で比べていなければ上げない（守りを足して回し直す）
 *   12/02〜12/23 の18晩 232組の数え（conductor-marks の night-results.json）: 悪化0で効いた問題のある組は 1組だけ（12/02 PROPERTY_CONDITION_TIERS・Claude の確かめがまだで断った）・
 *     その組は揺れる悪化 1（q545・種類なし）を悪化0に読み替えていた・種類の付いた守り q489 は合格＝この関所で変わる判定は 0
 */
export function autoOnCandidates(groups: readonly NightGroup[], o: { staged: ReadonlySet<string>; pending: ReadonlySet<string>; dutyOf?: (sw: string) => { ok: boolean; why: string }; guardGate?: GuardGateMode; guardKindsRequired?: readonly GuardKind[] }): AutoOnDecision[] {
  const gate: GuardGateMode = o.guardGate ?? "off";
  const out: AutoOnDecision[] = [];
  for (const sw of [...new Set(groups.map((g) => g.switch))]) {
    const gs = groups.filter((g) => g.switch === sw);
    const dsAll = gs.filter((g) => !g.claude), clAll = gs.filter((g) => g.claude);
    const dsOne = dsAll.filter(isSingleGroup), clOne = clAll.filter(isSingleGroup);
    const ds = dsOne.length ? dsOne : dsAll, cl = clOne.length ? clOne : clAll;
    const labels = [...ds, ...cl].map((g) => g.label);
    const effect = [...new Set(ds.flatMap((g) => g.effect))];
    const skippedBundles = gs.length - ds.length - cl.length;
    const note = skippedBundles > 0 ? `（束の組 ${skippedBundles} は判定に使わない）` : "";
    const no = (code: AutoOnCode, why: string) => out.push({ switch: sw, ok: false, why: why + note, groups: labels, effect, code });
    if (/^AIX_/.test(sw)) { no("aix", "AIX の文を変えるスイッチ＝提案タブ・竹内さんの見比べ"); continue; }
    if (o.pending.has(sw)) { no("pending", "竹内さんの確認待ち"); continue; }
    if (!o.staged.has(sw)) { no("not_staged", "段階で読む名簿に無い（表に書いても効かない）"); continue; }
    if (ds.some((g) => !isSingleGroup(g))) { no("bundle_only", "on にしたスイッチが2つ以上の組だけ（単独の組が無い＝どれが効いたか分からない・束の段上げで見る）"); continue; }
    if (!ds.length) { no("no_deepseek", "DeepSeek の組が無い"); continue; }
    if (ds.some((g) => g.kind === "悪化")) { no("worse", "悪化の組がある"); continue; }
    const gw = gate !== "off" ? [...new Set([...ds, ...cl].flatMap((g) => g.guardWorse ?? []))] : [];
    if (gw.length) { no("guard_worse", `守りが悪くなった（${gw.slice(0, 6).join(",")}${gw.length > 6 ? ` ほか ${gw.length - 6}` : ""} が 前 合格→今 不合格）＝一致が上がっても上げない（種類の付いた守りは揺れる問題でも許さない）`); continue; }
    if (!ds.some((g) => g.kind === "悪化0")) { no("no_ok", `悪化0の組が無い（${[...new Set(ds.map((g) => g.kind))].join("・")}）`); continue; }
    if (!effect.length) { no("no_effect", "効いた問題が無い（印の付いた問題で off 不合格→on 合格が0）"); continue; }
    if (gate === "on" && o.guardKindsRequired?.length) {
      const seen = new Set(ds.flatMap((g) => g.guardKindsSeen ?? []));
      const lack = o.guardKindsRequired.filter((k) => !seen.has(k));
      if (lack.length) { no("guard_unseen", `守りの問題（${lack.map((k) => GUARD_KIND_JA[k]).join("・")}）を前と今で比べていない＝守りが悪くなっていないか分からない（試験の土台の守りを組に足し、前（main）と今の両方で回し直す）`); continue; }
    }
    if (!cl.length) { no("no_claude", "Claude の確かめがまだ"); continue; }
    if (cl.some((g) => !isSingleGroup(g))) { no("claude_bundle_only", "Claude の確かめが束の組だけ（単独の確かめにならない）"); continue; }
    if (!cl.every((g) => g.kind === "悪化0")) { no("claude_not_ok", `Claude の確かめが悪化0でない（${cl.map((g) => g.kind).join("・")}）`); continue; }
    // 2026-12-24 作業員W2（#1606）: 試行で測れない問題を分母から外した悪化0の組は、その問題が同じスイッチの Claude の確かめで回っていなければ上げない（12/25 main と合わせた: 札は no_claude＝Claude の確かめがまだの一種・main の札の名簿は変えない）
    const um = [...new Set(ds.filter((g) => g.kind === "悪化0").flatMap((g) => g.unmeasurable ?? []))];
    if (um.length) { const ran = new Set(cl.flatMap((g) => g.only ?? [])); const miss = um.filter((id) => !ran.has(id)); if (miss.length) { no("no_claude", `試行で測れない問題 ${miss.join(",")} が Claude の確かめに入っていない（網の null の問題は Claude の最後の回で確かめる）`); continue; } }
    const du = o.dutyOf?.(sw);
    if (du && !du.ok) { no("duty", `受け持ち表に行が無い（${du.why}）＝統括が数えない部品は on にしない`); continue; }
    out.push({ switch: sw, ok: true, why: `3つがそろった（悪化0・効いた問題・Claude の確かめ）${du ? `・${du.why}` : ""}${note}`, groups: labels, effect, code: "ok" });
  }
  return out;
}

/**
 * 2026-12-31 統括役（台帳 #2059 (a) の守り）: 自動で on の最初の段（AUTO_STAGE_ON_FIRST・既定 pct:10）を表に書く前に、表に行が無い時の今の段
 *   （本番の env → コードの既定・rollout.stageOf と同じ順）を見る。今の段が最初の段と同じか上なら書かない＝表の行は env と既定より強いので、書くと下がる。
 *   見つけた抜け（12/31 の試運転）: 作業員の対で試したスイッチのうち ESTIMATE_PROMISE_FIRST・NEAR_OPINION_LINE_TO_COMPOSE はその後コードの既定が all（12/27 作業員W1）
 *   ＝3つがそろうと表に pct:10 を書き、お客様の 100% → 10% に下げていた（毎晩の --apply は AUTO_STAGE_ON_FROM_EXAM=on で書く設定）。係の組でも同じ形で起き得た。
 *   本番の env の控え（exam-queue/prod-env.json）が読めない時は今の段が分からない＝書かない（下げる恐れを残さない・訳は applySkip.already に出る）。純関数
 */
export function autoOnWriteBlock(name: string, o: { first: string; defaultStage: Stage | null | undefined; prodEnv: Readonly<Record<string, string>> | null | undefined }): string | null {
  const f = parseStage(o.first);
  if (!f) return `最初の段（${o.first}）が読めない＝書かない`;
  if (!o.prodEnv) return "本番の env の控えが読めない（今の段が分からない）＝書かない（下げる恐れ）";
  const rank = (x: Stage) => (x.kind === "off" ? 0 : x.kind === "yuma" ? 1 : x.kind === "pct" ? 1 + x.pct : 101);
  const env = o.prodEnv as Record<string, string | undefined>;
  const cur = stageOf(name, env, [], o.defaultStage ?? { kind: "off" });
  if (rank(cur) < rank(f)) return null;
  const from = env[`${name}_STAGE`] != null || env[name] != null ? "本番の env" : "コードの既定";
  return `今の段がもう ${stageText(cur)}（${from}）＝${o.first} を書くと${rank(cur) > rank(f) ? "下がる" : "同じ"}＝書かない`;
}

/**
 * 2027-01-02 統括役（台帳 #2253・KB 180ef0ef）: 段の表が効かない訳（stageUpHold の文）のうち、コードの既定（app/lib/switch-stage.ts の defaultStage）を on にすれば効く物か（純関数）。
 *   読み込み時の定数・入れ物の外だけで読む・画面が会話なしに読む＝表の pct では比べられないが、既定を all にすれば効く。
 *   なぜ: 試験で効いた MINDSET_GAP_NEAR_ONLY が「段が効かない」で最後の確かめも止まり、出口がどこにも無かった。共有の時計（#1830＝呼ぶ所を直してから）と要確認は今まで通り止める
 */
export function codeDefaultOnable(stageHold: string | null | undefined): boolean {
  const s = String(stageHold ?? "");
  return /読み込み時の定数|入れ物の外だけ|画面が会話なしに読む/.test(s) && !/共有の時計|要確認/.test(s);
}

/** 毎晩の断った訳の数（#1640 ③・純）: 訳ごとの数とスイッチの名（訳ごとに30本まで）。書くのは audit-night-results の --apply の時（quality_daily auto_stage_refusals） */
export function refusalCounts(ds: readonly AutoOnDecision[]): { total: number; refused: number; byCode: Record<AutoOnCode, number>; names: Partial<Record<AutoOnCode, string[]>> } {
  const byCode = Object.fromEntries(AUTO_ON_CODES.map((c) => [c, 0])) as Record<AutoOnCode, number>;
  const names: Partial<Record<AutoOnCode, string[]>> = {};
  for (const d of ds) { byCode[d.code]++; const xs = (names[d.code] ??= []); if (xs.length < 30) xs.push(d.switch); }
  return { total: ds.length, refused: ds.filter((d) => !d.ok).length, byCode, names };
}
export const REFUSAL_METRIC = "auto_stage_refusals";
/** quality_daily に書く1行（純）。top＝断った訳の上位5つの1行（朝の流れの点検 試験の PDCA の A の段が同じ行で出す） */
/** 2026-12-31 統括役（台帳 #2059 (a)）: cmdPairs＝作業員の対の読み（読んだ対の数・名・読まない訳ごとの数・scripts/lib/night-cmd-pairs.ts）。渡さなければ detail に出さない（今まで通り） */
export function refusalRowOf(day: string, ds: readonly AutoOnDecision[], ctx: { hours: number; groups: number; autoOn: boolean; applied: readonly string[]; applySkip: Readonly<Record<string, readonly string[]>>; cmdPairs?: { read: number; names: readonly string[]; skipped: Readonly<Record<string, number>> };
  /** 2027-01-02 統括役（#2253）: 1本だけ on の組の控えを何本読んで何本のスイッチを判定に入れたか・使わない控えと訳（流れの点検が「控えはあるのに判定が読んでいない」を見る） */ oneOnly?: { read: number; switches: readonly string[]; dropped: ReadonlyArray<{ label: string; why: string }> } }) {
  const rc = refusalCounts(ds);
  const top = (Object.entries(rc.byCode) as Array<[AutoOnCode, number]>).filter(([c, n]) => c !== "ok" && n > 0).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, n]) => `${AUTO_ON_CODE_JA[c]} ${n}`).join("・");
  return {
    day, metric: REFUSAL_METRIC, scope: "all", value: rc.refused, n: rc.total,
    detail: { hours: ctx.hours, groups: ctx.groups, byCode: rc.byCode, names: rc.names, top: top || (rc.total ? "断った物なし" : "判定の組が無い"), autoOn: ctx.autoOn, applied: [...ctx.applied], applySkip: ctx.applySkip, ...(ctx.cmdPairs ? { cmdPairs: { read: ctx.cmdPairs.read, names: [...ctx.cmdPairs.names], skipped: { ...ctx.cmdPairs.skipped } } } : {}),
      ...(ctx.oneOnly ? { oneOnly: { read: ctx.oneOnly.read, switches: ctx.oneOnly.switches.slice(0, 60), dropped: ctx.oneOnly.dropped.slice(0, 12) } } : {}) },
    source: "scripts/audit-night-results.ts（作業員W2・#1640 ③）",
  };
}

/** 悪化した組で on にしたスイッチが2つ以上なら、1つずつの組の案（次の晩の候補の md の行） */
export function splitPlanLines(g: NightGroup, only: readonly string[]): string[] {
  if (g.kind !== "悪化" || g.onSwitches.length < 2) return [];
  return g.onSwitches.map((sw) => `- ${g.label}-${sw.toLowerCase().replace(/_/g, "-").slice(0, 24)}: --switch=${sw} --env=${sw}=on,EXAM_STOP_EARLY=off --stage=brain --repeat=2 --only=${only.join(",")}（悪化した問題 ${g.worse.join(",") || "—"} を守りに・${g.label} の原因を1つずつ分ける）`);
}

/** 2026-11-29 作業員A（統括役の決め 2・L の試験の土台）: <exam-cache>/exam-foundation.json の flags（いつも落ちる＝6回以上で合格0・いつも割れる）を揺れる問題の元に足す。
 *  毎晩 build-exam-foundation が書く。古い表（at が maxAgeH 時間より前・読めない）は使わない＝昨日より前の印で今夜の悪化を消さない */
export type FoundationFlagLite = { id: string; kind: string; n?: number; why?: string };
export function foundationFlakyIds(json: unknown, nowMs: number, maxAgeH = 20): { ids: Set<string>; fresh: boolean; at: string | null } {
  const j = (json && typeof json === "object" ? json : {}) as { at?: unknown; flags?: unknown };
  const at = typeof j.at === "string" ? j.at : null;
  const t = at ? Date.parse(at) : NaN;
  const fresh = Number.isFinite(t) && nowMs - t >= -3_600_000 && nowMs - t <= maxAgeH * 3_600_000;
  if (!fresh || !Array.isArray(j.flags)) return { ids: new Set(), fresh, at };
  const ids = new Set<string>();
  for (const f of j.flags as FoundationFlagLite[]) if (f && typeof f.id === "string" && (f.kind === "いつも落ちる" || f.kind === "いつも割れる")) ids.add(f.id);
  return { ids, fresh, at };
}
