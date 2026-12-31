// app/lib/second-takeuchi-coverage.ts — 第2の竹内の記録が元の表と同じ数か（種類ごとの「元の数＝入った数」・純関数・DB なし・LLM なし）
//
// 2026-12-24 作業員W1（台帳 #1635・統括役 12/24 20時「11種類すべて・元の数と takeuchi_records の数・2日続けば赤・書き手の分からない送信は別に数える」・C 確かめ）:
//   元の数＝取り込み（app/lib/second-takeuchi-import-server.ts）が窓の中で作った行（built）。入った数＝その origin_ref が表 takeuchi_records にある数。
//   元ごとの読んだ数（read）は、行き先の3つ＝記録（built）・ほかの行の二重の印（merged）・入れない理由（skipped）の和と同じはず（identity）。
//     和が合わない元は、途中で止まった（時間切れ）か読みの誤り＝その回は「数え切れない」（赤の判定に使わない）。
//   二重の印（also_in の op:・tc:・tx:・st2:）は、行き先の行の also_in にあれば入った。行き先の行が表に無い印は「行き先なし」（申込の書類の番を外した送信の写し等）＝赤にしない。
//   pointer・exemplar の2種類は作る口が無い（帳面の決めの写しは決めの行の印 op:・手本の表は送信の写し＝印 tc:・tx:・st2:）＝0 が正しい。
//   毎日の回（/api/cron/second-takeuchi-data・JST 5:20・月曜は作り直しに時間を回すので数えない）が閉じた窓（8日前〜1日前）で数え、result_json.coverage に数だけ残す。
//   流れの点検（scripts/lib/improve-flow-bottlenecks.ts の second_takeuchi_coverage）は、数え切れた新しい2回が続けて同じ所で抜けていれば赤（1回だけは待つ）。
//   書き手の分からない送信（messages.staff_writer が無い・sure でない）は、第2の竹内に入らない竹内さんの送信かもしれない＝別に数えて出す（赤にはしない）
//   2026-12-26 W1（#1763 (d)）: ②考えの種（お客様の番・仕事の進め方）＝表 takeuchi_thoughts も同じ回で数える（st2ThoughtCoverageOf・抜けの鍵「考え」「考え:work」）
// テスト: npx tsx app/lib/__tests__/second-takeuchi-coverage.test.ts（合成の値だけ）
import { ST2_KINDS, type St2Kind, type St2Merge, type St2Record } from "./second-takeuchi-records";

/** 二重の印の頭（also_in のうち、ほかの表の写しを指す物。msg: は記録の元の送信＝印ではない） */
export const ST2_MARK_PREFIXES = ["op", "tc", "tx", "st2"] as const;
export type St2MarkPrefix = (typeof ST2_MARK_PREFIXES)[number];
export const ST2_MARK_LABEL: Record<St2MarkPrefix, string> = {
  op: "帳面の決めの写し（owner_pointers の source=kb）", tc: "書き方の手本（takeuchi_compose_examples）", tx: "手本の解剖（takeuchi_exemplars）", st2: "AIX の2通目の手本（second_takeuchi_examples）",
};
export const st2MarkPrefixOf = (a: string): St2MarkPrefix | null => {
  const i = a.indexOf(":");
  const p = i > 0 ? a.slice(0, i) : "";
  return (ST2_MARK_PREFIXES as readonly string[]).includes(p) ? (p as St2MarkPrefix) : null;
};

/** 作る口の無い種類（0 が正しい） */
export const ST2_KINDS_NO_BUILDER: ReadonlyArray<St2Kind> = ["pointer", "exemplar"];
/** 種類ごとの元（報告の欄） */
export const ST2_KIND_SOURCE_LABEL: Record<St2Kind, string> = {
  decision: "設計知見の竹内さんの決め（P0/P1）", instruction: "設計知見の「竹内さんの指示」・帳面（台帳・会話）", correction: "設計知見の「竹内さんの訂正」",
  answer: "問いの答え（answered・答えあり）", meeting: "帳面（打ち合わせ）", pointer: "作る口なし（帳面の決めの写しは決めの行の印 op:）",
  memory_note: "このPCの記憶（feedback_・fact_）", sent_line: "竹内さんの送信（AIX でない・sure）", pressed_aix: "竹内さんの送信（押した AIX・sure）",
  edited_draft: "見張りの番（竹内さん・下書きと違う送信）", exemplar: "作る口なし（手本の表は送信の写し＝印 tc:・tx:・st2:）",
};

export type St2KindCoverage = { built: number; inTable: number; missing: number; missing8: string[] };
export type St2MarkCoverage = { built: number; inTable: number; missing: number; missing8: string[]; noTarget: number; noTargetWhy: Record<string, number> };
export type St2Coverage = { kinds: Record<St2Kind, St2KindCoverage>; marks: Record<St2MarkPrefix, St2MarkCoverage> };
/** 表の行（引いた分だけ） */
export type St2TableRow = { origin_ref: string; kind?: string | null; also_in?: ReadonlyArray<string> | null };
export type St2Identity = { read: number; built: number; merged: number; skipped: number; gap: number };
export type St2SourceTally = { built: number; merged: number; skipped: number };

const MISSING_SHOW = 5;
/** 頭と id の8字（例: msg:3f2a9c1b）。文は持たない */
export const st2Ref8 = (r: string): string => { const i = r.indexOf(":"); return i < 0 ? r.slice(0, 8) : r.slice(0, i + 9); };

/**
 * 種類ごとの「元の数＝入った数」と、二重の印の入り方。
 *   records … 取り込みが作った行（二重を外した後）・unresolved … 窓の中に行き先の無かった印
 *   table … origin_ref → 表の行（records の origin_ref と unresolved の into を引いた物）
 *   pressedByMsg … msg:<id> → also_in にそれを持つ押した AIX の表の行（AIX の送信の写しの行き先）
 *   skippedRefs … 窓の中で入れなかった元（msg:<id> → 「msg:apply_docs」等）＝行き先なしの理由
 */
export function st2CoverageOf(o: {
  records: ReadonlyArray<Pick<St2Record, "origin_ref" | "kind" | "also_in">>;
  unresolved: ReadonlyArray<St2Merge>;
  table: ReadonlyMap<string, St2TableRow>;
  pressedByMsg?: ReadonlyMap<string, St2TableRow>;
  skippedRefs?: ReadonlyMap<string, string>;
}): St2Coverage {
  const kinds = Object.fromEntries(ST2_KINDS.map((k) => [k, { built: 0, inTable: 0, missing: 0, missing8: [] as string[] }])) as Record<St2Kind, St2KindCoverage>;
  const marks = Object.fromEntries(ST2_MARK_PREFIXES.map((p) => [p, { built: 0, inTable: 0, missing: 0, missing8: [] as string[], noTarget: 0, noTargetWhy: {} as Record<string, number> }])) as Record<St2MarkPrefix, St2MarkCoverage>;
  const miss = (c: { missing: number; missing8: string[] }, ref: string) => { c.missing++; if (c.missing8.length < MISSING_SHOW) c.missing8.push(st2Ref8(ref)); };
  const has = (row: St2TableRow, also: string) => row.origin_ref === also || (row.also_in ?? []).includes(also);
  for (const r of o.records) {
    const k = kinds[r.kind];
    if (!k) continue;
    k.built++;
    const row = o.table.get(r.origin_ref);
    if (row) k.inTable++;
    else miss(k, r.origin_ref);
    for (const a of r.also_in) {
      const p = st2MarkPrefixOf(a);
      if (!p) continue;
      marks[p].built++;
      if (row && has(row, a)) marks[p].inTable++;
      else miss(marks[p], a);
    }
  }
  for (const m of o.unresolved) {
    const p = st2MarkPrefixOf(m.also);
    if (!p) continue;
    const c = marks[p];
    c.built++;
    const row = o.table.get(m.into) ?? (m.into.startsWith("msg:") ? o.pressedByMsg?.get(m.into) : undefined);
    if (!row) {
      c.noTarget++;
      const why = o.skippedRefs?.get(m.into) ?? "表にも窓にも無い";
      c.noTargetWhy[why] = (c.noTargetWhy[why] ?? 0) + 1;
    } else if (has(row, m.also)) c.inTable++;
    else miss(c, m.also);
  }
  return { kinds, marks };
}

/** 元ごとの「読んだ数＝行き先の和」（sources は窓で読んだ元・msg は送信を作った時だけ数える＝turn だけの時は送信の読みが行き先を持たない） */
export function st2IdentityOf(read: Readonly<Record<string, number>>, tally: Readonly<Record<string, St2SourceTally>>, sources: ReadonlyArray<string>): Record<string, St2Identity> {
  const out: Record<string, St2Identity> = {};
  for (const s of sources) {
    if (read[s] == null) continue;
    const t = tally[s] ?? { built: 0, merged: 0, skipped: 0 };
    out[s] = { read: read[s], built: t.built, merged: t.merged, skipped: t.skipped, gap: read[s] - t.built - t.merged - t.skipped };
  }
  return out;
}

/** 書き手の分からない送信（30日・テストの会話を除く・スタッフの送信のうち竹内さん sure・従業員 sure でない物） */
export type St2UnknownWriter = { days: number; staffSends: number; takeuchiSure: number; employeeSure: number; unknown: number; unknownAix: number | null };

// ─── ②考えの種＝表（#1763）────────────────────────────────────────────────────────────────
/**
 * 2026-12-26 作業員W1（台帳 #1763 (d)・統括役「#1635 の見張りで、種の数＝表に入った数を work の分も数える」）:
 *   種＝コードの考え（scripts/lib/second-takeuchi-thoughts.ts の seedThoughts＝お客様の番・workThoughts＝仕事の進め方 em:）。表＝takeuchi_thoughts。
 *   種が表に無い＝取り込み（scripts/second-takeuchi-import.ts --thoughts-only --write）を流していないか、根拠の記録が無い（表の CHECK で入らない）。
 *   毎日の回の数え（st2CoverageRunOf）の抜けの鍵「考え」「考え:work」に入れる＝数え切れた2回続けば赤（記録の種類と同じ線）。
 *   表にあって種に無い・退役した種・id の形が違う種は数えるだけ（赤にしない）。持つのは考えの id と数だけ（考えの文は持たない）
 */
export const ST2_THOUGHT_MISS_KEYS = { customer: "考え", work: "考え:work" } as const;
export type St2ThoughtPart = { seeds: number; inTable: number; missing: number; missing8: string[]; noEvidence: number; retired: number };
export type St2ThoughtCoverage = { customer: St2ThoughtPart; work: St2ThoughtPart; extra: number; badId: number };
export function st2ThoughtCoverageOf(o: {
  /** お客様の番の種の id（seedThoughts）・仕事の進め方の種の id（workThoughts） */
  customer: ReadonlyArray<string>; work: ReadonlyArray<string>;
  /** 根拠の記録が無い種（thoughtRows の noEvidence）・id の形が違う／重なった種（thoughtRows の badId） */
  noEvidence?: ReadonlyArray<string> | null; badId?: ReadonlyArray<string> | null;
  /** 表の id（退役した行も入れる）と退役した行の id */
  table: { ids: ReadonlyArray<string>; retired?: ReadonlyArray<string> | null };
}): St2ThoughtCoverage {
  const inTable = new Set(o.table.ids), retired = new Set(o.table.retired ?? []), noEv = new Set(o.noEvidence ?? []);
  const part = (ids: ReadonlyArray<string>): St2ThoughtPart => {
    const u = [...new Set(ids)];
    const miss = u.filter((id) => !inTable.has(id));
    return { seeds: u.length, inTable: u.length - miss.length, missing: miss.length, missing8: miss.slice(0, MISSING_SHOW), noEvidence: miss.filter((id) => noEv.has(id)).length, retired: u.filter((id) => retired.has(id)).length };
  };
  const all = new Set([...o.customer, ...o.work]);
  return { customer: part(o.customer), work: part(o.work), extra: [...inTable].filter((id) => !all.has(id) && !retired.has(id)).length, badId: (o.badId ?? []).length };
}
/** 考えの種＝表の1行（数だけ） */
export function st2ThoughtText(t: St2ThoughtCoverage | null | undefined): string {
  if (!t) return "";
  const ne = t.customer.noEvidence + t.work.noEvidence, rt = t.customer.retired + t.work.retired;
  const notes = [ne ? `根拠の記録が無い ${ne}` : "", rt ? `退役した種 ${rt}` : "", t.extra ? `表にあって種に無い ${t.extra}` : "", t.badId ? `id の形が違う ${t.badId}` : ""].filter(Boolean).join("・");
  return `考えの種＝表 お客様の番 ${t.customer.inTable}/${t.customer.seeds}・仕事の進め方 ${t.work.inTable}/${t.work.seeds}${notes ? `（${notes}）` : ""}`;
}

/** 毎日の回が result_json.coverage に残す数（文は入れない） */
export type St2CoverageRun = {
  from: string; to: string; complete: boolean; why: string[];
  built: number; inTable: number;
  /** 抜けのある所だけ（鍵は種類の名か「印:<頭>」） */
  missing: Record<string, number>;
  missing8: Record<string, string[]>;
  noTarget: number;
  /** 2026-12-24 夜 W1（#1635 の found_gap・統括役「見張りの1行」）: 印の行き先なしの理由（<頭>:<理由>）と、竹内さんの決めの印なのに P2/P3 で入らなかった決め（kb:not_p01）。前の版の回には無い */
  noTargetWhy?: Record<string, number>;
  kbNotP01?: number;
  /** 読んだ数と行き先の和が違う元だけ */
  identityGaps: Record<string, number>;
  unknownWriter: St2UnknownWriter | null;
  ms: number;
  /** 2026-12-26 W1（#1763 (d)）: ②考えの種＝表（抜けは missing の「考え」「考え:work」にも入る）。読めなかった回は thoughtsError（記録の数え切れたかには入れない）。前の版の回には無い */
  thoughts?: St2ThoughtCoverage | null;
  thoughtsError?: string;
};
export function st2CoverageRunOf(o: {
  from: string; to: string; coverage: St2Coverage | null | undefined; identity: Readonly<Record<string, St2Identity>> | null | undefined;
  timeBudgetHit: boolean; errors: ReadonlyArray<string>; unknownWriter: St2UnknownWriter | null; ms: number;
  /** 取り込みの入れなかった数（rep.skipped・"kb:not_p01" 等） */
  skipped?: Readonly<Record<string, number>> | null;
  /** ②考えの種＝表（st2ThoughtCoverageOf）・読めなかった時の誤り（#1763 (d)） */
  thoughts?: St2ThoughtCoverage | null;
  thoughtsError?: string | null;
}): St2CoverageRun {
  const why: string[] = [];
  if (o.timeBudgetHit) why.push("時間切れ");
  if (o.errors.length) why.push(`読みの誤り ${o.errors.length}（${String(o.errors[0]).slice(0, 80)}）`);
  if (!o.coverage) why.push("表を引けなかった");
  const identityGaps: Record<string, number> = {};
  for (const [s, v] of Object.entries(o.identity ?? {})) if (v.gap !== 0) identityGaps[s] = v.gap;
  if (Object.keys(identityGaps).length) why.push(`読んだ数と行き先の和が違う（${Object.entries(identityGaps).map(([s, g]) => `${s} ${g > 0 ? "+" : ""}${g}`).join("・")}）`);
  const missing: Record<string, number> = {}, missing8: Record<string, string[]> = {};
  let built = 0, inTable = 0, noTarget = 0;
  const noTargetWhy: Record<string, number> = {};
  if (o.coverage) {
    for (const k of ST2_KINDS) {
      const c = o.coverage.kinds[k];
      built += c.built; inTable += c.inTable;
      if (c.missing) { missing[k] = c.missing; missing8[k] = c.missing8; }
    }
    for (const p of ST2_MARK_PREFIXES) {
      const c = o.coverage.marks[p];
      noTarget += c.noTarget;
      for (const [w, k] of Object.entries(c.noTargetWhy ?? {})) noTargetWhy[`${p}:${w}`] = (noTargetWhy[`${p}:${w}`] ?? 0) + k;
      if (c.missing) { missing[`印:${p}`] = c.missing; missing8[`印:${p}`] = c.missing8; }
    }
  }
  // #1763 (d): 考えの種が表に無い＝抜け（記録の built／inTable には足さない＝元の数＝入った数 の分母は記録のまま）
  if (o.thoughts) {
    for (const side of ["customer", "work"] as const) {
      const c = o.thoughts[side];
      if (c.missing) { missing[ST2_THOUGHT_MISS_KEYS[side]] = c.missing; missing8[ST2_THOUGHT_MISS_KEYS[side]] = c.missing8; }
    }
  }
  return {
    from: o.from, to: o.to, complete: why.length === 0, why, built, inTable, missing, missing8, noTarget, noTargetWhy, kbNotP01: o.skipped?.["kb:not_p01"] ?? 0, identityGaps, unknownWriter: o.unknownWriter, ms: o.ms,
    ...(o.thoughts ? { thoughts: o.thoughts } : {}), ...(o.thoughtsError ? { thoughtsError: o.thoughtsError.slice(0, 120) } : {}),
  };
}

const isRun = (x: unknown): x is St2CoverageRun => !!x && typeof x === "object" && typeof (x as St2CoverageRun).complete === "boolean" && typeof (x as St2CoverageRun).missing === "object";
const md = (iso: string) => (Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 10) : "?");
const missText = (m: Readonly<Record<string, number>>, keys: ReadonlyArray<string>) => keys.map((k) => `${k} ${m[k]}`).join("・");
export function st2UnknownWriterText(u: St2UnknownWriter | null | undefined): string {
  if (!u) return "";
  const pct = u.staffSends ? Math.round((u.unknown / u.staffSends) * 1000) / 10 : 0;
  return `書き手の分からない送信 ${u.unknown}/${u.staffSends}（${u.days}日・${pct}%${u.unknownAix != null ? `・うち AIX ${u.unknownAix}` : ""}）`;
}

/**
 * 竹内さんの決めの段の外（kb:not_p01）と印の行き先なし（理由の多い順3つ）の1行。前の版の回（数が無い）は空
 *   2026-12-24 夜 W1（#1635 の found_gap・統括役「second_takeuchi_coverage に kb:not_p01 と行き先なしの数」）
 */
export function st2GapText(c: Pick<St2CoverageRun, "kbNotP01" | "noTarget" | "noTargetWhy">): string {
  const parts: string[] = [];
  if (c.kbNotP01 != null) parts.push(`竹内さんの決めの段の外 ${c.kbNotP01}`);
  if (c.noTargetWhy != null) {
    const top = Object.entries(c.noTargetWhy).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([w, k]) => `${w} ${k}`).join("・");
    parts.push(`印の行き先なし ${c.noTarget}${top ? `（${top}）` : ""}`);
  }
  return parts.join("・");
}

/**
 * 流れの点検の判定（新しい回から順の毎日の回・coverage の無い回＝月曜・前の版は飛ばす）。
 *   赤: 数え切れた新しい2回が続けて同じ所（種類か印）で抜けた／新しい2回が続けて数え切れなかった。1回だけの抜けは待つ（次の回の取り込みが埋める事がある）
 */
export function st2CoverageVerdict(runs: ReadonlyArray<{ at: string; coverage: unknown }>): { state: "ok" | "bad" | "unknown"; why: string } {
  const cov = runs.filter((r) => isRun(r.coverage)).map((r) => ({ at: r.at, c: r.coverage as St2CoverageRun }));
  if (!cov.length) return { state: "unknown", why: "数えた回がまだ無い（毎日の回 JST 5:20 の中で数える・月曜は数えない）" };
  const [a, b] = cov;
  const uw = st2UnknownWriterText(a.c.unknownWriter);
  // #1763 (d): 考えの種＝表（前の版の回は空）
  const th = a.c.thoughts ? st2ThoughtText(a.c.thoughts) : a.c.thoughtsError ? `考えの表を読めない（${a.c.thoughtsError}）` : "";
  const tail = [st2GapText(a.c), uw, th].filter(Boolean).map((x) => `・${x}`).join("");
  if (!a.c.complete && b && !b.c.complete) return { state: "bad", why: `2回続けて数え切れなかった（${md(a.at)}: ${a.c.why.join("・")}／${md(b.at)}: ${b.c.why.join("・")}）${tail}` };
  const keysA = a.c.complete ? Object.keys(a.c.missing) : [];
  const keysB = b?.c.complete ? Object.keys(b.c.missing) : [];
  const both = keysA.filter((k) => keysB.includes(k));
  if (both.length) {
    const ex = both.flatMap((k) => (a.c.missing8[k] ?? []).slice(0, 2)).slice(0, 4);
    return { state: "bad", why: `2回続けて同じ所が抜けた: ${missText(a.c.missing, both)}（窓 ${md(a.c.from)}〜${md(a.c.to)}${ex.length ? `・例 ${ex.join(" ")}` : ""}）${tail}` };
  }
  // 2026-12-24 夜 W1（#1635）: 竹内さんの決めの印なのに P2/P3 で第2の竹内に入らない決めが、数え切れた新しい2回とも残る＝赤（週の整理の直しを待たない）
  if (a.c.complete && b?.c.complete && (a.c.kbNotP01 ?? 0) > 0 && (b.c.kbNotP01 ?? 0) > 0) return { state: "bad", why: `2回続けて竹内さんの決めが段の外（P2/P3）で第2の竹内に入らない: ${a.c.kbNotP01}（kb:not_p01・kb-priority で P1 に／週の整理が直す・窓 ${md(a.c.from)}〜${md(a.c.to)}）${tail}` };
  if (!a.c.complete) return { state: "ok", why: `新しい回は数え切れなかった（${a.c.why.join("・")}・次の回も続けば赤）${tail}` };
  if (keysA.length) return { state: "ok", why: `抜け 1回目（次の回も続けば赤）: ${missText(a.c.missing, keysA)}（窓 ${md(a.c.from)}〜${md(a.c.to)}）${tail}` };
  return { state: "ok", why: `元の数＝入った数 ${a.c.inTable}/${a.c.built}（窓 ${md(a.c.from)}〜${md(a.c.to)}${a.c.noTarget && a.c.noTargetWhy == null ? `・印の行き先なし ${a.c.noTarget}` : ""}）${tail}` };
}

const n = (x: number) => x.toLocaleString("en-US");
/** 手元の台本の報告（種類ごとの「元の数＝入った数」・元ごとの読んだ数・印・書き手の分からない送信）。数と8字の id だけ */
export function st2CoverageLines(c: St2Coverage, identity: Readonly<Record<string, St2Identity>>, uw?: St2UnknownWriter | null): string[] {
  const out = ["種類ごとの元の数＝入った数（元＝取り込みが作った行・入った＝takeuchi_records にある行）:"];
  for (const k of ST2_KINDS) {
    const v = c.kinds[k];
    const eq = v.built === v.inTable ? "＝" : "≠";
    out.push(`- ${k}（${ST2_KIND_SOURCE_LABEL[k]}）: 元 ${n(v.built)} ${eq} 入った ${n(v.inTable)}${v.missing ? `・抜け ${n(v.missing)}（例 ${v.missing8.join(" ")}）` : ""}`);
  }
  out.push("二重の印（行き先の行の also_in）:");
  for (const p of ST2_MARK_PREFIXES) {
    const v = c.marks[p];
    if (!v.built) { out.push(`- ${p}: ${ST2_MARK_LABEL[p]}: 窓の中に無い`); continue; }
    const why = Object.entries(v.noTargetWhy).sort((x, y) => y[1] - x[1]).map(([w, k]) => `${w} ${n(k)}`).join("・");
    out.push(`- ${p}: ${ST2_MARK_LABEL[p]}: 印 ${n(v.built)}・入った ${n(v.inTable)}${v.missing ? `・抜け ${n(v.missing)}（例 ${v.missing8.join(" ")}）` : ""}${v.noTarget ? `・行き先なし ${n(v.noTarget)}（${why}）` : ""}`);
  }
  out.push("元ごとの読んだ数＝行き先の和（作った＋印＋入れない）:");
  for (const [s, v] of Object.entries(identity)) {
    out.push(`- ${s}: 読んだ ${n(v.read)} ${v.gap === 0 ? "＝" : "≠"} 作った ${n(v.built)}＋印 ${n(v.merged)}＋入れない ${n(v.skipped)}${v.gap === 0 ? "" : `（差 ${v.gap > 0 ? "+" : ""}${n(v.gap)}＝途中で止まったか読みの誤り）`}`);
  }
  if (uw) out.push(`- ${st2UnknownWriterText(uw)}・竹内さん sure ${n(uw.takeuchiSure)}・従業員 sure ${n(uw.employeeSure)}`);
  return out;
}
