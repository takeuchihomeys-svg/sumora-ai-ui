// scripts/lib/duty-table-of.ts — 作ったまま off のスイッチが統括の受け持ち表に載っているかを、段上げの本当の関所と同じ表で読み、無ければどの表に何が無いかを分ける（純関数・読むだけ）
//
// 2027-01-02 作業員W2（#2253 の3歩目・統括役の頼み「②受け持ち表に行が無い 110 本を、どの表に行が無いかの種類ごとに数え、機械で決まる所だけ足す」）。
// 理解の書面（CLAUDE.md 8）
//   ① 形: 分かれ道（1つのスイッチを上から順に当てて、最初に当たった所で止まる）。
//      関所の外（MARK_EXEMPT）→ 部品の表（OWN_ROWS）の行が土台の下（partKeys）にある → 受け持ち表の部品の名（CONDUCTOR_DUTY.parts・off-backlog の前からの読み）
//      → ここまでで載っている。載っていない時の訳: 部品の表に行はあるが土台の下に無い／材料の印はあるが部品の表に行が無い／書き手の表の印だけ／
//      印が無く土台の表（FOUNDATION_N.parts）にだけ名がある／印が無く連携の地図に行がある／印が無く app にある／app に無い。
//   ② 前提: 表の正本はコードの表（DB に受け持ちの表は無い・01/02 に information_schema で確かめた）。段上げの本当の関所は
//      scripts/lib/switch-duty-gate.switchDutyOf（audit-night-results が SWITCH_TARGET_MARK・OWN_ROWS・CONDUCTOR_DUTY・MARK_EXEMPT で呼ぶ）。
//      off-backlog の前の読み（inTable）は MARK_EXEMPT を読まず、関所では通る 13 本（候補）を ② の欠けに数えていた＝同じ点検が2つの読みに割れていた。
//      例外: 受け持ち表の部品の名（CONDUCTOR_DUTY.parts）は関所は読まないが、off-backlog の前からの読みなので残す（候補には当たる行が無い・全行で1本）。
//   ③ 入れ物: 前の inTable は載っている／いないの真偽だけ＝訳を持てない → kind と why を返し、on-ready の②の欠けの字に訳を入れる。
//   ④ 言い直し: 「受け持ち表に行が無い」を、(a) 表にあるのに読んでいない（読みの割れ＝ここで直す）と (b) 本当に行が無い（誰がどの土台に置くかの決めが要る）に分ける。
//      (b) は足さずに種類ごとの一覧にする（土台の置き場は作った作業員が振り分ける決まり 11/30・印を足すのは問1）。
import { switchDutyOf, type DutyLite, type OwnLite } from "./switch-duty-gate";

export type DutyTableKind =
  | "exempt" | "part" | "duty_parts" | "placed"
  | "own_no_duty" | "mark_no_own" | "writer_mark" | "foundation_only" | "link_no_duty" | "markless_app" | "not_in_app";
export const DUTY_TABLE_OK_KINDS: ReadonlySet<DutyTableKind> = new Set<DutyTableKind>(["exempt", "part", "duty_parts", "placed"]);
export const DUTY_TABLE_KIND_JA: Readonly<Record<DutyTableKind, string>> = {
  exempt: "関所の外（ブレインの材料ではない・MARK_EXEMPT）",
  part: "部品の表の行が土台の下にある",
  duty_parts: "受け持ち表の部品の名にある（CONDUCTOR_DUTY.parts）",
  placed: "流れの置き場・連携の地図から自動で載せた（scripts/lib/duty-placed・2027-01-02）",
  own_no_duty: "部品の表に行はあるが、どの土台の下（partKeys）にも無い",
  mark_no_own: "材料の印はあるが、部品の表（OWN_ROWS）に行が無い",
  writer_mark: "書き手の表の印だけ（材料の印でない＝部品の表は材料の印で数える）",
  foundation_only: "印が無く、土台の表（FOUNDATION_N.parts）にだけ名がある（統括が番ごとに数えられない）",
  link_no_duty: "印が無く、連携の地図に行はあるが、どの土台の段にも無い",
  markless_app: "印が無く、app にあるが、どの表にも無い",
  not_in_app: "印が無く、app に名が無い（試験の道具など・本番の部品でない）",
};

export type DutyTableOpts = {
  /** 段上げの本当の関所と同じ印の表（SWITCH_TARGET_MARK） */
  targetMark: Readonly<Record<string, string>>;
  /** 書き手の表の印（writerMarkTable・関所は読まない・訳の分けだけ） */
  writerMark?: Readonly<Record<string, string>>;
  ownRows: readonly OwnLite[];
  duty: ReadonlyArray<DutyLite & { parts?: readonly string[]; have?: readonly string[]; use?: readonly string[]; reflect?: readonly string[] }>;
  exempt?: Readonly<Record<string, string>>;
  foundations?: ReadonlyArray<{ id: string; parts: readonly string[] }>;
  /** 連携の地図（スイッチ → 行の id）。無ければ link_no_duty は出ない */
  links?: ReadonlyArray<{ id: string; switches: readonly string[] }>;
  /** app に名があるか（無ければ not_in_app は出ない） */
  inApp?: (sw: string) => boolean;
};
export type DutyTable = { sw: string; ok: boolean; kind: DutyTableKind; duty: string | null; gate: boolean; why: string };

const nameHas = (name: string, sw: string) => new RegExp(`(?<![A-Z0-9_])${sw}(?![A-Z0-9_])`).test(name);

/** 受け持ち表に載っているか（ok＝関所で通る か 受け持ち表の部品の名にある）と、載っていない訳 */
export function dutyTableOf(sw: string, o: DutyTableOpts): DutyTable {
  const g = switchDutyOf(sw, { targetMark: o.targetMark, ownRows: o.ownRows, duty: o.duty, exempt: o.exempt });
  const mk = (k: DutyTableKind, duty: string | null, why: string): DutyTable => ({ sw, ok: DUTY_TABLE_OK_KINDS.has(k), kind: k, duty, gate: g.ok, why });
  if (o.exempt?.[sw]) return mk("exempt", null, g.why);
  if (g.ok && o.duty.some((d) => (d.placed ?? []).includes(sw)) && /流れの置き場から自動/.test(g.why)) return mk("placed", g.duty, g.why);
  if (g.ok) return mk("part", g.duty, g.why);
  const dp = o.duty.find((d) => (d.parts ?? []).includes(sw));
  if (dp) return mk("duty_parts", dp.id, `受け持ち表 ${dp.id} の部品の名（段上げの関所は部品の表の行で見る＝${g.why}）`);
  const mark = o.targetMark[sw] ?? null;
  const own = o.ownRows.find((r) => (mark != null && r.mark === mark) || nameHas(r.name, sw));
  if (own) return mk("own_no_duty", null, `部品 ${own.key} がどの土台の下にも無い`);
  if (mark) return mk("mark_no_own", null, `部品の表に印 ${mark} の行が無い`);
  const wm = o.writerMark?.[sw];
  if (wm) return mk("writer_mark", null, `書き手の表の印 ${wm} だけ`);
  const f = (o.foundations ?? []).filter((x) => x.parts.includes(sw)).map((x) => x.id);
  if (f.length) return mk("foundation_only", f.join("+"), `土台の表 ${f.join("・")} の部品に名があるが印が無い`);
  const ls = (o.links ?? []).filter((l) => l.switches.includes(sw)).map((l) => l.id);
  if (ls.length) {
    const ds = [...new Set(o.duty.filter((d) => [...(d.have ?? []), ...(d.use ?? []), ...(d.reflect ?? [])].some((x) => ls.includes(x))).map((d) => d.id))];
    if (!ds.length) return mk("link_no_duty", null, `連携の地図の行 ${ls.join("・")} がどの土台の段にも無い`);
  }
  if (o.inApp && !o.inApp(sw)) return mk("not_in_app", null, "app に名が無い");
  return mk("markless_app", null, ls.length ? `印が無い（連携の地図の行 ${ls.join("・")}）` : "材料の印も部品の表の行も無い");
}

/** 種類ごとの数（載っていない物だけ・多い順） */
export function dutyTableCounts(ts: readonly DutyTable[]): Array<{ kind: DutyTableKind; n: number }> {
  const m = new Map<DutyTableKind, number>();
  for (const t of ts) if (!t.ok) m.set(t.kind, (m.get(t.kind) ?? 0) + 1);
  return [...m].map(([kind, n]) => ({ kind, n })).sort((a, b) => b.n - a.n || a.kind.localeCompare(b.kind));
}
