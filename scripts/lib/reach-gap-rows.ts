// scripts/lib/reach-gap-rows.ts — 連携の切れ（持つ→届く→使う→反映 のどこで切れたか）を毎晩の4つの数から見つけ、台帳の行にして数で閉じる（純関数・LLM なし・台帳 #1879）
//
// 2026-12-27 統括役（竹内さん 12/26 17時台「材料が届いていないと分かったら、届いたと本番の数で確かめられるまで直し切る輪」・23時台「土台足りてないとわかったら
//   ちゃんと強化する仕組み整える」「根本的原因みつけて改善するまでループちゃんとまわせるように」・12/27 0時台「仕組み作っていって」・KB 1bb0fcab・ddbba4b2・f06c2a00）:
//   晩の仕事「統括の受け持ち表」（scripts/audit-conductor-ownership.ts --days=7 --write・#1770 作業員W1）が quality_daily に部品ごとの
//   own:<部品>:delivered（持つ・届く・使う・反映）と own:<部品>:lift（届いた番と届かなかった番の、竹内さんとの一致の差）を書く。
//   ここはその行から部品ごとに「切れた段」を決め、同じ段が2晩続いた部品を段ごとに1行の台帳（題「連携の切れ: <段>」）に載せ、
//   段の部品が2晩続けて 0 になったら本番の数つきで閉じる（作業員が「直した」と言っただけでは閉じない＝数が完了の証拠・flow-ledger-sync と同じ考え）。
//
//   段（上流から・部品ごとに1つ）:
//     deliver（持つのに届かない）… 記録だけ（via record＝ブレインへ渡さない）か、届くの割合が 90% 未満
//     measure（使うが数えられない）… 持つのに使うの目印が無い（used.of 0）か、ブレインへ渡すのに届くの印が無い。仕組みの印（mech）は使うを数えず反映は lift で見るので外す。
//       #1770（W1・済みの線＝使うの目印が無い部品 0）と同じ仕事なので、その行が開いていれば結ぶだけ（行を作らない・書かない）
//     use（届くのに使われない）… 使うを 5番以上数えて、使われた割合が 50% 未満
//   reflect（使われるのに一致から遠のいた）は段と別に見る（上流の段があっても出す）: lift の差が揺れの幅の外（両側とも 8番以上・z ≤ −1.96・差 −5点以下）。
//     12/26 の晩の「遠のいた 17」は、比べる番が片側 3〜8番の物が多く、どれも z > −1.96（揺れの幅の中）だった（統括役が本番の数で確かめた）。
//     揺れの幅の中の物まで行にすると、作業員が揺れを追う（数の読み違いを直しの行にしない）。
import type { StallType } from "./stall-types";
import { foundationGapVerdict, type FoundationGapPlan } from "./foundation-gap-rows"; // 2027-01-01 作業員W1（#2221・統括役 問3＝ア）: 土台の穴の型の計画（既定 on の時に facts に入る・REACH_GAP_FOUNDATION=off で入らない）

export const REACH_STAGES = ["deliver", "measure", "use", "reflect"] as const;
export type ReachStage = (typeof REACH_STAGES)[number];
export const REACH_STAGE_JA: Readonly<Record<ReachStage, string>> = {
  deliver: "持つのに届かない（記録だけ・届く 90% 未満）",
  measure: "使うが数えられない（目印が無い）",
  use: "届くのに使われない（使われた 50% 未満）",
  reflect: "使われるのに一致から遠のいた（揺れの幅の外）",
};
export const REACH_LEDGER_PREFIX = "連携の切れ: ";
export const reachLedgerTitle = (s: ReachStage): string => `${REACH_LEDGER_PREFIX}${REACH_STAGE_JA[s]}`;

export const DELIVER_TARGET_PCT = 90;
export const USE_MIN_N = 5;
export const USE_TARGET = 0.5;
export const REFLECT_MIN_N = 8;
export const REFLECT_Z = 1.96;
export const REFLECT_MIN_PTS = 5;
/** 同じ段が何晩続いたら台帳に載せるか（閉じるのも同じ晩の数だけ 0 が続いた時） */
export const REACH_PERSIST_NIGHTS = 2;
/** 自動で書く行の頭（next_step の中で、輪が書いた行を見分ける） */
export const REACH_AUTO_HEAD = "連携の切れの輪";

export type Frac = { ok: number; of: number };
export type ReachLift = { closeOn: number; judgedOn: number; closeOff: number; judgedOff: number };
export type ReachPartFact = {
  key: string;
  hold: number;
  /** own:<k>:delivered の value（届くの割合 %）。via のある部品・届くを数えられない部品は null */
  deliveredPct: number | null;
  via: string | null;
  mech: boolean;
  used: Frac;
  reflected: Frac;
  gaps: string[];
  lift: ReachLift | null;
};
export type ReachNight = { day: string; parts: ReachPartFact[] };
export type OwnQualityRow = { day: string; metric: string; value?: unknown; n?: unknown; detail?: unknown };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const frac = (v: unknown): Frac => { const o = obj(v); return { ok: num(o.ok) ?? 0, of: num(o.of) ?? 0 }; };

/** quality_daily の own:<部品>:delivered・lift の行（scope all）から晩ごとの部品の数（新しい晩が先）。own:_reach:summary など _ で始まる鍵は部品でない */
export function reachNightsOf(rows: ReadonlyArray<OwnQualityRow>): ReachNight[] {
  const byDay = new Map<string, Map<string, { d?: OwnQualityRow; l?: OwnQualityRow }>>();
  for (const r of rows) {
    const m = /^own:([^:]+):(delivered|lift)$/.exec(String(r.metric ?? ""));
    if (!m || m[1].startsWith("_")) continue;
    const day = String(r.day ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const parts = byDay.get(day) ?? new Map();
    const x = parts.get(m[1]) ?? {};
    if (m[2] === "delivered") x.d = r; else x.l = r;
    parts.set(m[1], x);
    byDay.set(day, parts);
  }
  return [...byDay.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, parts]) => ({
      day,
      parts: [...parts.entries()].filter(([, x]) => !!x.d).map(([key, x]): ReachPartFact => {
        const d = obj(x.d!.detail);
        const ld = x.l ? obj(x.l.detail) : null;
        const lift = ld && num(ld.judgedOn) != null && num(ld.judgedOff) != null
          ? { closeOn: num(ld.closeOn) ?? 0, judgedOn: num(ld.judgedOn) ?? 0, closeOff: num(ld.closeOff) ?? 0, judgedOff: num(ld.judgedOff) ?? 0 }
          : null;
        return {
          key,
          hold: num(d.hold) ?? num(x.d!.n) ?? 0,
          deliveredPct: num(x.d!.value),
          via: typeof d.via === "string" && d.via ? d.via : null,
          mech: d.mech === true,
          used: frac(d.used), reflected: frac(d.reflected),
          gaps: Array.isArray(d.gaps) ? d.gaps.map(String) : [],
          lift,
        };
      }).sort((a, b) => a.key.localeCompare(b.key)),
    }));
}

/** 部品の切れた段（上流から1つ・切れていなければ null）。reflect はここでは決めない（reflectDown で別に見る） */
export function linkStageOf(p: ReachPartFact): Exclude<ReachStage, "reflect"> | null {
  if (!(p.hold > 0)) return null;
  if (p.via === "record" || (p.deliveredPct != null && p.deliveredPct < DELIVER_TARGET_PCT)) return "deliver";
  if (p.mech) return null; // 仕組みの印は使うを数えない（反映は lift）＝切れではない
  if (p.used.of === 0) return "measure";
  if (p.deliveredPct == null && p.via == null) return "measure"; // ブレインへ渡すのに届くの印が無い（近い番の意見の型）
  if (p.used.of >= USE_MIN_N && p.used.ok / p.used.of < USE_TARGET) return "use";
  return null;
}

/** 届いた番と届かなかった番の一致の差の z（2つの割合の差・合わせた割合で揺れを見る）。どちらかが REFLECT_MIN_N 番未満なら null（言えない） */
export function liftZ(l: ReachLift | null | undefined): number | null {
  if (!l || l.judgedOn < REFLECT_MIN_N || l.judgedOff < REFLECT_MIN_N) return null;
  const pooled = (l.closeOn + l.closeOff) / (l.judgedOn + l.judgedOff);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / l.judgedOn + 1 / l.judgedOff));
  if (!(se > 0)) return null;
  return (l.closeOn / l.judgedOn - l.closeOff / l.judgedOff) / se;
}
export const liftPts = (l: ReachLift): number => Math.round((l.closeOn / Math.max(1, l.judgedOn) - l.closeOff / Math.max(1, l.judgedOff)) * 1000) / 10;

/** 使われるのに一致から遠のいた（揺れの幅の外だけ） */
export function reflectDown(p: ReachPartFact): boolean {
  if (!(p.hold > 0) || !p.lift) return false;
  const z = liftZ(p.lift);
  return z != null && z <= -REFLECT_Z && liftPts(p.lift) <= -REFLECT_MIN_PTS;
}

/** 1晩の段ごとの部品 */
export function stagePartsOf(n: ReachNight): Record<ReachStage, string[]> {
  const out: Record<ReachStage, string[]> = { deliver: [], measure: [], use: [], reflect: [] };
  for (const p of n.parts) {
    const s = linkStageOf(p);
    if (s) out[s].push(p.key);
    if (reflectDown(p)) out.reflect.push(p.key);
  }
  return out;
}

const pct = (f: Frac) => (f.of ? `${f.ok}/${f.of}（${Math.round((f.ok / f.of) * 100)}%）` : "—");
/** 部品の1行の数（本文・目印の中身は出さない） */
export function partNums(p: ReachPartFact, s: ReachStage): string {
  const head = `持つ ${p.hold}`;
  if (s === "deliver") return `${head}・${p.via === "record" ? "記録だけ（ブレインへ渡さない）" : `届く ${p.deliveredPct}%`}・使う ${pct(p.used)}`;
  if (s === "measure") {
    const why = p.gaps.filter((g) => g.startsWith("使う") || g.startsWith("届く") || g.startsWith("型: (a)")).map((g) => g.replace(/^(使う|届く|型): ?/, "")).slice(0, 2).join("／");
    return `${head}・使う ${pct(p.used)}${why ? `（${why}）` : ""}`;
  }
  if (s === "use") return `${head}・使う ${pct(p.used)}・反映 ${pct(p.reflected)}`;
  const l = p.lift;
  if (!l) return `${head}・lift の数なし`;
  const z = liftZ(l);
  return `${head}・一致 届いた番 ${pct({ ok: l.closeOn, of: l.judgedOn })} 対 届かない番 ${pct({ ok: l.closeOff, of: l.judgedOff })}・${liftPts(l)}点${z != null ? `・z ${Math.round(z * 100) / 100}` : ""}`;
}

export type ReachLedgerRow = { id: number; title: string; stage: string; next_step?: string | null };
export type ReachPartLine = { key: string; name: string | null; nums: string };
export type ReachGapCreate = { stage: ReachStage; title: string; parts: ReachPartLine[]; next: string; done: string };
export type ReachGapUpdate = { ledgerId: number; stage: ReachStage; added: string[]; fixed: string[]; parts: ReachPartLine[]; line: string };
export type ReachGapClose = { ledgerId: number; stage: ReachStage; before: number; line: string };
export type ReachGapLink = { stage: ReachStage; ledgerId: number; parts: ReachPartLine[] };
export type ReachGapPlan = {
  nights: string[];
  /** 新しい晩の段ごとの部品（揺れも含む） */
  latest: Record<ReachStage, string[]>;
  /** 2晩続いた部品（台帳に載せる物） */
  persistent: Record<ReachStage, string[]>;
  create: ReachGapCreate[]; update: ReachGapUpdate[]; close: ReachGapClose[]; linked: ReachGapLink[];
  /** 晩の数が REACH_PERSIST_NIGHTS に足りない（最初の晩の後）＝何も書かない */
  waiting: boolean;
};

const CLOSED = new Set(["on", "done", "dropped"]);
const MARK_RE = /〔部品: ([^〕]*)〕/g;
/** 輪が最後に書いた部品の名簿（next_step の最後の〔部品: a,b〕）。無ければ null（作った時の名簿も同じ印で書く） */
export function lastRecordedParts(nextStep: string | null | undefined): string[] | null {
  let last: string | null = null;
  for (const m of (nextStep ?? "").matchAll(MARK_RE)) last = m[1];
  if (last == null) return null;
  return last.split(",").map((s) => s.trim()).filter(Boolean).sort();
}
const md = (day: string) => day.slice(5).replace("-", "/");
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/**
 * nights は reachNightsOf の結果（新しい晩が先）。ledger は題が REACH_LEDGER_PREFIX の行（段は問わない）と linkTo の行。
 *   2晩続いた部品がある段: 開いた行が無い → 作る ／ 開いた行の最後の名簿と違う → 名簿を書き直す（直った・新しく出た部品を数つきで）
 *   2晩続けて段の部品が 0: 開いた行 → 数つきで閉じる（done）
 *   linkTo の段（measure→#1770）: その行が開いていれば結ぶだけ（作らない・書かない）。閉じていれば自分の行で回す（取りこぼさない）
 *   晩が足りない時（最初の晩）は何もしない（waiting）。1晩だけ出た部品は揺れとして待つ
 */
export function planReachGapLedger(
  nightsIn: ReadonlyArray<ReachNight>,
  ledger: ReadonlyArray<ReachLedgerRow>,
  o: { names?: ReadonlyMap<string, string>; linkTo?: Partial<Record<ReachStage, number>> } = {},
): ReachGapPlan {
  const nights = [...nightsIn].sort((a, b) => b.day.localeCompare(a.day)).slice(0, REACH_PERSIST_NIGHTS);
  const empty = (): Record<ReachStage, string[]> => ({ deliver: [], measure: [], use: [], reflect: [] });
  const per = nights.map((n) => stagePartsOf(n));
  const latest = per[0] ?? empty();
  const plan: ReachGapPlan = { nights: nights.map((n) => n.day), latest, persistent: empty(), create: [], update: [], close: [], linked: [], waiting: nights.length < REACH_PERSIST_NIGHTS };
  if (plan.waiting) return plan;
  // 部品の数は新しい晩から（その晩に持つの無い部品は前の晩から）
  const factOf = new Map<string, ReachPartFact>();
  for (const n of nights) for (const p of n.parts) if (!factOf.has(p.key)) factOf.set(p.key, p);
  const nameOf = (k: string) => (o.names?.get(k) ?? null);
  const byHold = (a: string, b: string) => (factOf.get(b)?.hold ?? 0) - (factOf.get(a)?.hold ?? 0) || a.localeCompare(b);
  const lineOf = (s: ReachStage) => (k: string): ReachPartLine => ({ key: k, name: nameOf(k), nums: factOf.has(k) ? partNums(factOf.get(k)!, s) : "この2晩は持つ 0" });
  const byId = new Map(ledger.map((r) => [r.id, r] as const));
  const days = nights.map((n) => md(n.day)).reverse().join("・");
  for (const s of REACH_STAGES) {
    const persistent = per.reduce<string[]>((acc, x, i) => (i === 0 ? [...x[s]] : acc.filter((k) => x[s].includes(k))), []).sort(byHold);
    plan.persistent[s] = persistent;
    const anyNight = new Set(per.flatMap((x) => x[s]));
    const linkId = o.linkTo?.[s];
    const link = linkId != null ? byId.get(linkId) : undefined;
    if (link && !CLOSED.has(link.stage)) {
      if (persistent.length) plan.linked.push({ stage: s, ledgerId: link.id, parts: persistent.map(lineOf(s)) });
      continue;
    }
    const open = ledger.filter((r) => r.title === reachLedgerTitle(s) && !CLOSED.has(r.stage)).sort((a, b) => a.id - b.id);
    if (!open.length) {
      if (persistent.length) {
        const parts = persistent.map(lineOf(s));
        plan.create.push({
          stage: s, title: reachLedgerTitle(s), parts,
          next: reachRowText(s, parts, days, [], []),
          done: `晩の4つの数（quality_daily own:<部品>:delivered・lift／scripts/audit-conductor-ownership.ts）で、この段の部品が${REACH_PERSIST_NIGHTS}晩続けて 0（scripts/reach-gap-ledger.ts が本番の数つきで閉じる・作業員が直したと言うだけでは閉じない）`,
        });
      }
      continue;
    }
    if (!anyNight.size) {
      // 2晩続けて段の部品が 0 ＝数つきで閉じる（同じ題の開いた行が2本あれば両方）
      for (const row of open) {
        const before = lastRecordedParts(row.next_step) ?? [];
        plan.close.push({ ledgerId: row.id, stage: s, before: before.length, line: `[${md(nights[0].day)} ${REACH_AUTO_HEAD}] 本番の数: ${REACH_STAGE_JA[s]}の部品 ${before.length}個→0個（${days} の晩の4つの数・${REACH_PERSIST_NIGHTS}晩続けて 0）〔部品: 〕` });
      }
      continue;
    }
    // 開いた行の名簿: 載っている部品は2晩この段の外に出るまで残す（1晩だけ外れた揺れで「直った」にしない）・2晩続いた新しい部品を足す
    const row = open[0];
    const before = lastRecordedParts(row.next_step) ?? [];
    const keep = before.filter((k) => anyNight.has(k));
    const added = persistent.filter((k) => !before.includes(k));
    const fixed = before.filter((k) => !anyNight.has(k));
    const list = [...new Set([...keep, ...added])].sort(byHold);
    if (!sameSet(before, list)) {
      const parts = list.map(lineOf(s));
      plan.update.push({ ledgerId: row.id, stage: s, added, fixed, parts, line: reachRowText(s, parts, days, added, fixed) });
    }
  }
  return plan;
}

/** 部品の名の短い形（終わりのかっこ＝コードの名を落とし、30字で切る） */
export function shortName(name: string): string {
  const base = name.replace(/（[^（）]*）\s*$/, "").trim() || name;
  return base.length > 30 ? `${base.slice(0, 30)}…` : base;
}

/** 行の next_step に書く1行（部品ごとの数・直った部品・直し方）。〔部品: …〕は次の晩の比べに使う */
export function reachRowText(s: ReachStage, parts: ReadonlyArray<ReachPartLine>, days: string, added: readonly string[], fixed: readonly string[]): string {
  const list = parts.map((p) => `${p.key}${p.name ? `（${shortName(p.name)}）` : ""} ${p.nums}`).join("／");
  // 作った時は added・fixed とも空（全部が新しい）。書き直しの時だけ動いた部品を出す
  const moved = [fixed.length ? `直った（${REACH_PERSIST_NIGHTS}晩この段の外）: ${fixed.join("・")}` : "", added.length ? `新しく: ${added.join("・")}` : ""].filter(Boolean).join("｜");
  const how = s === "reflect"
    ? "直し方: 部品ごとに深掘りの書面（#1885: 実物→出所→全体で数える）を書いてから、部品の中身か届け方を直す（揺れの幅の外の物だけがここに載る）"
    : s === "use"
      ? "直し方: 届いているのにブレインが使わない訳を、使われなかった番の実物で読む（並びの位置・言い方・他の材料とのぶつかり）→深掘りの書面（#1885）→直す"
      : s === "deliver"
        ? "直し方: 記録だけの部品は、ブレインへ渡すかを試験で決める（渡すなら段を上げ、上げた後の晩の4つの数で確かめる）"
        : "直し方: 使うの目印（1行の文・勧めの一手）を記録に残し、晩の4つの数で使うを数えられるようにする（#1770）";
  return `[${days.split("・").pop()} ${REACH_AUTO_HEAD}] 今 ${parts.length}部品（${days} の晩の4つの数で2晩続いた）〔部品: ${parts.map((p) => p.key).join(",")}〕: ${list}${moved ? `｜${moved}` : ""}｜${how}・直したら同じ物差しで翌晩に測り直し、${REACH_PERSIST_NIGHTS}晩この段の外に出た部品は自動で「直った」に移る`;
}

/** next_step に輪の1行を足す（長くなったら輪が書いた古い行から落とす・人の書いた行は残す） */
export function appendReachLine(old: string | null | undefined, line: string, max = 3000, head: string = REACH_AUTO_HEAD): string {
  const lines = (old ?? "").split("\n").filter((l) => l.length > 0);
  lines.push(line);
  const isAuto = (l: string) => l.includes(` ${head}]`);
  while (lines.join("\n").length > max) {
    const i = lines.findIndex((l, j) => isAuto(l) && j < lines.length - 1);
    if (i < 0) break;
    lines.splice(i, 1);
  }
  const s = lines.join("\n");
  return s.length > max ? s.slice(s.length - max) : s;
}

/** foundation: 土台の穴の型の計画（既定で入る・REACH_GAP_FOUNDATION=off で入らない＝無い時は今までと1文字も変わらない判定） */
export type ReachGapFacts = { plan: ReachGapPlan; foundation?: FoundationGapPlan | null } | null | undefined;
export type ReachGapVerdict = { state: "ok" | "bad" | "unknown"; why: string; stall?: StallType };

/** 流れの点検の判定: 2晩続いた切れの部品が全部、開いた行か結んだ行に載っていて、0 になった段の行は閉じているか（＋ on の時は土台の穴の型も同じ線で見る） */
export function reachGapVerdict(f: ReachGapFacts): ReachGapVerdict {
  const v = reachGapVerdictBase(f);
  if (!f || f.foundation === undefined) return v;
  const fv = foundationGapVerdict(f.foundation);
  if (fv.state === "bad") return { state: "bad", why: `${v.why}｜${fv.why}`, stall: v.state === "bad" ? v.stall : "owner_stalled" };
  return { ...v, why: `${v.why}｜${fv.why}` };
}
function reachGapVerdictBase(f: ReachGapFacts): ReachGapVerdict {
  if (!f) return { state: "unknown", why: "quality_daily の own:* か台帳を読めなかった" };
  const p = f.plan;
  if (p.waiting) {
    return { state: "unknown", why: `晩の4つの数が ${p.nights.length}晩（${p.nights.map(md).join("・") || "なし"}）＝${REACH_PERSIST_NIGHTS}晩目の後に台帳へ写す（次の晩の回待ち）`, stall: "wait_next_run" };
  }
  const cnt = (s: ReachStage) => p.persistent[s].length;
  const head = `2晩続いた切れ（${p.nights.map(md).reverse().join("・")}）: 届かない ${cnt("deliver")}・数えられない ${cnt("measure")}・使われない ${cnt("use")}・遠のいた ${cnt("reflect")}`;
  const pending = [
    p.create.length ? `作る ${p.create.length}（${p.create.map((c) => `${REACH_STAGE_JA[c.stage].split("（")[0]} ${c.parts.length}部品`).join("・")}）` : "",
    p.update.length ? `名簿の書き直し ${p.update.length}（${p.update.map((u) => `#${u.ledgerId}`).join("・")}）` : "",
    p.close.length ? `数つきで閉じる ${p.close.length}（${p.close.map((c) => `#${c.ledgerId}`).join("・")}）` : "",
  ].filter(Boolean);
  if (pending.length) return { state: "bad", why: `${head}｜台帳へ写していない: ${pending.join("・")}＝晩の仕事「連携の切れを台帳へ」（scripts/reach-gap-ledger.ts --apply）が回っていない`, stall: "owner_stalled" };
  const linked = p.linked.map((l) => `${REACH_STAGE_JA[l.stage].split("（")[0]}→#${l.ledgerId}`).join("・");
  return { state: "ok", why: `${head}＝どれも台帳の行にある${linked ? `（結んだ: ${linked}）` : ""}` };
}
