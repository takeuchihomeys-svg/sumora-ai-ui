// scripts/lib/exam-pick-switch.ts — スイッチ1つから「効く問題」と「守りの問題」を両方、覚えから自動で出す（台帳 #683・純関数・DB/LLM なし・費用0）
// 2026-12-16 作業員W1（統括役の頼み「スイッチ→効く材料→効く問題を自動で覚え、どの組でも問題を絞れる」）:
//   今ある物は全部「渡された問題の並び」を絞る側（試験の辞書 dictSelect・exam-narrow・selectMinimal・値打ちの関所 worthGate・自動の守り＝近さで1問）で、
//   スイッチから問題の並びそのものを出す所が手だった（12/16: W2・W1 の組で「守りが無い」の警告・値打ちの関所で効く問題を手で入れ替え）。
//   ここは辞書（build-exam-dictionary が前の on の回から覚えた hit＝入力が変わった問題・marked＝印が出た問題）と spec の札（スイッチの名前）から候補を集め、
//   今の off の答え（off の基準の置き場・loadOffPass）で分ける:
//     ・効く問題 ＝ 材料が届く × 今の off で過半数合格でない（余地がある・値打ちの関所を通る）
//     ・守り     ＝ 材料が届く × 今の off で過半数合格（届いても正解を崩さないかを見る）。一度も合格していない・揺れの大きい問題は後ろ／外す
//   材料が届かない問題は効きも守りも見られないので入れない（自動の守り＝近さの問題は、届かない時は守りの意味が薄い）。
//   係の既定は変えない（道具 scripts/exam-pick-for-switch.ts が --only と --eff の雛形を出すだけ）。
import type { ExamDictionary } from "./exam-dictionary";
import type { OffPass } from "./exam-worth";

export type PickSource = "hit" | "marked" | "tag" | "sibling";
export const PICK_SOURCE_JA: Record<PickSource, string> = { hit: "前の on の回で入力が変わった", marked: "前の on の回で印が出た", tag: "spec の札にスイッチの名前", sibling: "届いた問題と同じ場面の札" };
export type PickRow = { id: string; source: PickSource; off: OffPass | null; role: "eff" | "guard" | "skip"; why: string };
export type PickResult = { sw: string; eff: PickRow[]; guard: PickRow[]; skip: PickRow[]; note: string[] };
type SpecLite = { id: string; tags?: readonly string[] | null; type?: string | null };

const majorityPass = (o: OffPass | null | undefined) => !!o && o.n > 0 && o.pass * 2 > o.n;
const passShare = (o: OffPass | null | undefined) => (o && o.n ? o.pass / o.n : -1);

/** 場面の札として使う札の数の上限・使わない札（広い札・人の札・試験の作り方の札） */
export const SIBLING_TAG_MAX = 15;
export const SIBLING_TAG_STOP: ReadonlySet<string> = new Set(["竹内さんの決定", "竹内さんの番", "竹内さんの決め12/02", "効く問題", "守り", "回帰", "お手本", "直された番", "帳面", "帳面の効き目", "asks", "REPLY_HINT", "ヒントの言い直し"]);
/** 候補を集める（hit → marked → 札・同じ問題は先の出所だけ） */
export function pickCandidates(sw: string, dict: ExamDictionary | null, spec: readonly SpecLite[]): Array<{ id: string; source: PickSource }> {
  const out: Array<{ id: string; source: PickSource }> = [];
  const seen = new Set<string>();
  const add = (id: string, source: PickSource) => { if (!seen.has(id)) { seen.add(id); out.push({ id, source }); } };
  const ds = dict?.switches?.[sw] as { hit?: readonly string[]; marked?: readonly string[] } | undefined;
  for (const id of ds?.hit ?? []) add(id, "hit");
  for (const id of ds?.marked ?? []) add(id, "marked");
  for (const s of spec) if ((s.tags ?? []).some((t) => t === sw)) add(String(s.id), "tag");
  // 届いた問題（hit・marked・札）と同じ場面の札を持つ問題（場面の札＝spec で数の少ない札・広い札と人の札は使わない）。辞書の覚えが1問しかないスイッチでも同じ決めの問題に広げる
  const tagN = new Map<string, number>();
  for (const s of spec) for (const t of s.tags ?? []) tagN.set(t, (tagN.get(t) ?? 0) + 1);
  const sceneTag = (t: string) => (tagN.get(t) ?? 0) >= 2 && (tagN.get(t) ?? 0) <= SIBLING_TAG_MAX && !SIBLING_TAG_STOP.has(t) && !/^#|^作業員|^本番の再生|^本質の解き直し|^弱い所|^q\d/.test(t);
  const byId = new Map(spec.map((s) => [String(s.id), s] as const));
  const tags = new Set(out.flatMap((o) => (byId.get(o.id)?.tags ?? []).filter(sceneTag)));
  for (const s of spec) if ((s.tags ?? []).some((t) => tags.has(t))) add(String(s.id), "sibling");
  return out;
}

/** 効く問題と守りを分けて選ぶ（純関数） */
export function pickForSwitch(i: {
  sw: string; dict: ExamDictionary | null; spec: readonly SpecLite[]; off: ReadonlyMap<string, OffPass>;
  /** 試験に使えない問題（申込の書類の関所・従業員の番など）: id → 訳 */ excluded?: ReadonlyMap<string, string>;
  maxEff?: number; maxGuard?: number;
}): PickResult {
  const maxEff = i.maxEff ?? 3, maxGuard = i.maxGuard ?? 2;
  const specIds = new Set(i.spec.map((s) => String(s.id)));
  const rank: Record<PickSource, number> = { hit: 0, marked: 1, tag: 2, sibling: 3 };
  const flaky = (id: string) => !!i.dict?.problems?.[id]?.flake?.flaky;
  const never = (id: string) => !!i.dict?.problems?.[id]?.neverPassed; // 一度も合格していない効く問題は一番後ろ（効きが見えにくい）
  const rows: PickRow[] = pickCandidates(i.sw, i.dict, i.spec).map(({ id, source }) => {
    const off = i.off.get(id) ?? null;
    const p = i.dict?.problems?.[id];
    if (!specIds.has(id)) return { id, source, off, role: "skip", why: "今の spec に無い" };
    if (i.excluded?.has(id)) return { id, source, off, role: "skip", why: `試験に使えない（${i.excluded.get(id)}）` };
    if (i.dict && !p) return { id, source, off, role: "skip", why: "問題の写しが無い（辞書に無い＝brain-exam-add --rebuild が要る）" };
    if (majorityPass(off)) {
      if (p?.neverPassed) return { id, source, off, role: "skip", why: "一度も合格していない（守りの意味がない）" };
      return { id, source, off, role: "guard", why: `今の off で過半数合格 ${off!.pass}/${off!.n}${p?.flake?.flaky ? "・揺れが大きい" : ""}` };
    }
    return { id, source, off, role: "eff", why: (off ? `今の off で ${off.pass}/${off.n}（余地あり）` : "今の off の答えが無い（余地不明）") + (flaky(id) ? "・揺れが大きい" : "") + (never(id) ? "・一度も合格していない" : "") };
  });
  const eff = rows.filter((r) => r.role === "eff")
    // 揺れの小さい物（揺れる問題の ✕ は効きか揺れか分からない）→ 出所（hit が先）→ off の答えがある物（余地が確か）→ off の合格の割合が低い順
    .sort((a, b) => Number(never(a.id)) - Number(never(b.id)) || Number(flaky(a.id)) - Number(flaky(b.id)) || rank[a.source] - rank[b.source] || Number(!a.off) - Number(!b.off) || passShare(a.off) - passShare(b.off) || a.id.localeCompare(b.id));
  const guard = rows.filter((r) => r.role === "guard")
    // 揺れの小さい物 → 出所 → 合格の割合が高い → 観測が多い
    .sort((a, b) => Number(flaky(a.id)) - Number(flaky(b.id)) || rank[a.source] - rank[b.source] || passShare(b.off) - passShare(a.off) || (b.off?.n ?? 0) - (a.off?.n ?? 0) || a.id.localeCompare(b.id));
  const note: string[] = [];
  if (!rows.length) note.push("候補0: 辞書に覚えが無く・spec の札にも名前が無い（前の on の回が無い＝一度手で積むか、spec に札を足す）");
  if (rows.length && !eff.length) note.push("効く問題0: 届く問題は全部 off で合格（余地0＝値打ちの関所で止まる）");
  if (rows.length && !guard.length) note.push("守り0: 届く問題で off で合格している物が無い（係の近さの守りに任せる）");
  return { sw: i.sw, eff: eff.slice(0, maxEff), guard: guard.slice(0, maxGuard), skip: rows.filter((r) => r.role === "skip"), note };
}

/** 係に積む時の引数の雛形（--only は効く＋守り・--eff は効くだけ） */
export function pickConductorArgs(r: PickResult): string {
  const eff = r.eff.map((x) => x.id), all = [...eff, ...r.guard.map((x) => x.id)];
  return all.length ? `--switch=${r.sw} --env=${r.sw}=on --only=${all.join(",")}${eff.length ? ` --eff=${eff.join(",")}` : ""}` : "";
}

/** 手で選んだ並びと比べる（同じ・自動だけ・手だけ） */
export function compareWithHand(r: PickResult, hand: { eff: readonly string[]; guard: readonly string[] }): Array<{ id: string; auto: string; hand: string }> {
  const auto = new Map<string, string>([...r.eff.map((x) => [x.id, "効く"] as const), ...r.guard.map((x) => [x.id, "守り"] as const)]);
  const handM = new Map<string, string>([...hand.eff.map((id) => [id, "効く"] as const), ...hand.guard.map((id) => [id, "守り"] as const)]);
  const ids = [...new Set([...auto.keys(), ...handM.keys()])];
  return ids.map((id) => ({ id, auto: auto.get(id) ?? "-", hand: handM.get(id) ?? "-" }));
}
