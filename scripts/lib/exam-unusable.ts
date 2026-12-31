// scripts/lib/exam-unusable.ts — 試験の回ごとの「判断に使えなかった訳」の型と振り分け（純関数・LLM なし・DB なし）
// 2026-12-09 作業員D（竹内さん 12/09「試験もやり方悪ければ改善されていく土台つける」・「１つ見つかればそこの改善に徹底する」00a691b7・統括役の頼み）:
//   12/08 の晩: 比べられない（基準の回が無い）4・比べた問題が少ない 8・env の入れ忘れ 1・断った依頼 36（作業ツリーが古い 14 等）＝ほとんど判断に使えなかった。
//   関所は人が気づいてから足していた。ここは毎晩の回を訳ごとに数え、一番多い訳に決まった直しの候補を付け、使えなかった回は翌晩の積み直しの案まで出す。
//   既存の物を広げる: 節約の台帳 exam_savings（99f936a0・kind は other・key は unusable:<訳>）／積む前の関所の断り exam-refusals.jsonl（exam-add-gates）／
//   各回の verdict と replan.cmd（brain-exam の決め直しの案）。点検表 e702e4ec の③（印の無いスイッチで比べない）・⑦⑧（見込み・窓）に沿う。

export type UnusableReason =
  | "env_missing" | "parent_missing" | "no_reach" | "no_base" | "few_compared" | "flaky_single" | "build_fail"
  | "stale_tree" | "store_mismatch" | "night_cap" | "overlap" | "no_prev" | "check" | "other_refused"
  /** 2026-12-24 作業員W2（#1669 追記）: 係の cmd の試験（本物の外れの表 rt-main/rt-on 等）で結果の付かない回 */ | "no_result";

export const UNUSABLE_JA: Record<UnusableReason, string> = {
  env_missing: "スイッチが届いていない（env の入れ忘れ＝off 同士）", parent_missing: "親のスイッチの抜け", no_reach: "スイッチが届いていない（印が0）",
  no_base: "基準の回が無い（比べられない）", few_compared: "両方で解いた問題が少ない", flaky_single: "揺れ（悪化が1回ずつだけ）", build_fail: "ビルド失敗",
  stale_tree: "作業ツリーが古い", store_mismatch: "問題の置き場の食い違い", night_cap: "晩の上限", overlap: "重なり", no_prev: "前（main）が作れない", check: "点検で止めた", other_refused: "その他の断り",
  no_result: "結果の付かない回（終わりの番号が 0 でない・比べが空か使えない）",
};
/** 訳ごとの決まった直しの候補（一番多い訳に付ける） */
export const UNUSABLE_FIX: Record<UnusableReason, string> = {
  env_missing: "積む前の関所（--env=<スイッチ>=on が無い依頼を断る・12/09 から）が効いているか確かめる。台本で積む時は --switch と --env を同じ所で組む",
  parent_missing: "前提のスイッチの関所（12/09 から）の表に親子を足す。積む台本は親を --env に一緒に入れる",
  no_reach: "積む前に本物の関数で印が出る問題だけ選ぶ（exam-switch-reach の eff・exam-preflight-reach）。印0の問題は積まない",
  no_base: "同じ問題を夜の基準（night-base）の後の同じ晩に続けて積む／積む前に前の回の記録（夜の基準）がある問題か確かめる",
  few_compared: "夜の基準があり安定な問題だけで組む（replan の案の問題に替える）。両方で解けた問題が5問を切る組は積まない",
  flaky_single: "悪化した問題だけ --repeat=3（--flaky）で確かめ直す。1回ずつの比べは判断に使わない",
  build_fail: "積む前に tsc-remote を通す（型以外の失敗は作業ツリーの依存を確かめる）",
  stale_tree: "積む台本の最初に origin/main を取り込む（merge→係の起動し直し）。古い作業ツリーは積まない",
  store_mismatch: "作業ツリーの problems.json を置き場から書き直してから積む（brain-exam.ts の置き場からの書き直し・brain-exam-add は足す時に置き場にも置く）",
  night_cap: "晩の予算を組ごとに先に割り振る（効く問題の少ない組から削る）",
  overlap: "同じスイッチ・同じ問題の依頼を1つにまとめる（統括役が積む前に見る）",
  no_prev: "前（main）の基準の作業ツリーに写しを作ってから積む（brain-exam-main を新しくする）",
  check: "点検で止めた訳を依頼者に返し、直してから積み直す",
  other_refused: "断りの訳（why）を型に足す（その他を減らす）",
  no_result: "積む前の関所（係の材料の関所・brain-exam の網の関所・全部 on は main を見てから＝#1669 e4040df6d）が回っているか係の記録で確かめる。終わりの番号 1 がテストの歯止めだけなら完走の印で比べる",
};
/** 依頼の側で直せば翌晩に積み直せる訳（作業ツリー・費用の訳は積み直しの案を出さない） */
const REQUEUE: ReadonlySet<UnusableReason> = new Set<UnusableReason>(["env_missing", "parent_missing", "no_base", "few_compared", "flaky_single"]);

export type RunLite = {
  label: string; verdict: string; usd: number; at: string;
  req?: { switch?: string | null; env?: Record<string, string> | null; runner?: string | null; only?: string | null; repeat?: number | null; cwd?: string | null; owner?: string | null; stage?: string | null; readOnly?: boolean | null } | null;
  /** 2026-12-24 W2（#1669 追記）: 係の cmd の試験の事実（終わりの番号・本物の外れの表の組と比べの数） */
  cmd?: CmdFacts | null;
  replanCmd?: string | null;
  /** 対象のスイッチの印が出た問題の数（読めない時は null＝届きは判断しない） */
  reachMarked?: number | null; reachRows?: number | null;
};
/** 係の cmd の試験の事実。realmiss＝本物の外れの表の組（main の組は対になる全部 on の組の比べを見る）。compared＝比べた問題の数・groupsOk＝2つの組の点検（false＝途中で止まった等） */
export type CmdFacts = { codes: ReadonlyArray<number | null>; realmiss: "main" | "on" | null; compared: number | null; groupsOk: boolean | null };
/** 本物の外れの表の組の引数を読む（純）。--group=main|on・--label・--main（全部 on の組が比べる main の組） */
export function realmissGroupOf(cmds: ReadonlyArray<string>): { group: "main" | "on"; label: string | null; main: string | null } | null {
  const c = cmds.find((x) => /realmiss-table-run\.ts/.test(x) && /--group=(main|on)\b/.test(x));
  if (!c) return null;
  const g = c.match(/--group=(main|on)\b/)![1] as "main" | "on";
  return { group: g, label: c.match(/--label=(\S+)/)?.[1] ?? null, main: c.match(/--main=(\S+)/)?.[1] ?? null };
}
export type RefusalLite = { at: string; label: string; kind: string; why: string; usd?: number | null };

const usdOf = (s: unknown): number => { const m = String(s ?? "").match(/[\d.]+/); return m ? Number(m[0]) : 0; };
export const parseUsd = usdOf;
const envOn = (env: Record<string, string> | null | undefined, sw: string) => { const names = String(sw).split(",").map((x) => x.trim()).filter((x) => /^[A-Z][A-Z0-9_]*$/.test(x)); if (!names.length) return true; return names.every((n) => { const v = String(env?.[n] ?? "").trim().toLowerCase(); return v === "on" || /^(all|pct:|yuma)/.test(v); }); };

/** 1回を振り分ける（使えた回は null）。順: 依頼の作り（env）→ 届き → 結果の verdict */
export function classifyRun(r: RunLite): UnusableReason | null {
  const v = r.verdict ?? "";
  if (/^tsc /.test(v)) return null;
  // 2026-12-31 統括役（台帳 #2173）: 係の cmd で brain-exam が1問も回さなかった回（exam-conductor の判定「0問（…）」）は結果の付かない回
  if (/^0問（/.test(v)) return "no_result";
  // 2026-12-24 作業員W2（#1669 追記・統括役「結果の付かない回の費用を無駄として数えて」）: 係の cmd の試験。12/23 の rt-main-1223・rt-on-1223 は
  //   2本とも終わりの番号 1・比べは2つの組の点検で使えない（groupsOk false）・$6.79 だったが、cmd は数えていなかった＝使えなかった額 $0 と出た
  if ((r.req?.runner ?? "") === "cmd") {
    const c = r.cmd;
    if (!c) return /^失敗あり/.test(v) ? "no_result" : null;
    if (c.codes.some((x) => x !== 0)) return "no_result";
    if (c.realmiss && (!((c.compared ?? 0) > 0) || c.groupsOk === false)) return "no_result";
    return null;
  }
  if (/^流し終えた/.test(v)) return null; // cmd の成功の verdict（流し終えた（採点は依頼者））は上で比べまで見る
  if (/^ビルド失敗/.test(v)) return "build_fail";
  const sw = r.req?.switch ?? null;
  // env に無くても印が出ていれば届いている（段の表の pct・作業ツリーの既定 on 等）＝env の入れ忘れにしない
  if (sw && (r.req?.runner ?? "brain-exam") === "brain-exam" && !envOn(r.req?.env, sw) && !((r.reachMarked ?? 0) > 0)) return "env_missing";
  if (r.reachMarked === 0 && (r.reachRows ?? 0) > 0) return "no_reach";
  if (/^比べられない（基準の回が無い/.test(v)) return "no_base";
  if (/^比べた問題が少ない/.test(v)) return "few_compared";
  const m = v.match(/^確かな悪化 (\d+)（(.*?)）(?:（早めの打ち切り）)?・/);
  if (m && Number(m[1]) > 0) {
    const parts = m[2].split("／");
    if (parts.length && parts.every((p) => /前も今も1回ずつ/.test(p) || /前 1\/1 → 今 0\/1/.test(p))) return "flaky_single";
  }
  return null;
}
/** 断りを振り分ける（exam-refusals.jsonl の kind・why） */
export function classifyRefusal(x: RefusalLite): UnusableReason {
  const k = x.kind ?? "", w = x.why ?? "";
  if (/問題の置き場/.test(k) || /問題の置き場/.test(w)) return "store_mismatch";
  if (/作業ツリーが古い/.test(k)) return "stale_tree";
  if (/晩の上限/.test(k)) return "night_cap";
  if (/重なり/.test(k)) return "overlap";
  if (/前が作れない/.test(k)) return "no_prev";
  if (/点検/.test(k)) return "check";
  if (/--env=.*が無い|off 同士/.test(w)) return "env_missing";
  if (/前提のスイッチが無い|親/.test(w)) return "parent_missing";
  if (/古い|origin\/main より/.test(w)) return "stale_tree";
  return "other_refused";
}

/** 翌晩の積み直しの案（コマンドの形・流さない）。直せない訳は null */
export function requeuePlan(r: RunLite, reason: UnusableReason): string | null {
  if (!REQUEUE.has(reason) || !r.req) return null;
  if (reason === "few_compared" && r.replanCmd) return r.replanCmd;
  const env = { ...(r.req.env ?? {}) };
  if (reason === "env_missing" && r.req.switch) env[r.req.switch] = "on";
  let only = r.req.only ?? "", repeat = r.req.repeat ?? 2;
  if (reason === "flaky_single") {
    const ids = [...new Set([...(r.verdict.match(/q\d{3}/g) ?? [])])];
    if (ids.length) only = ids.join(",");
    repeat = 3;
  }
  const envArg = Object.keys(env).length ? ` --env=${Object.entries(env).map(([k, v]) => `${k}=${v}`).join(",")}` : "";
  const note = reason === "no_base" ? "（夜の基準 night-base の後の同じ晩に積む）" : reason === "parent_missing" ? "（親のスイッチを --env に足してから）" : "";
  return `npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=${r.label}-re --owner=${r.req.owner ?? "?"}${r.req.switch ? ` --switch=${r.req.switch}` : ""}${envArg}${only ? ` --only=${only}` : ""} --repeat=${repeat}${r.req.cwd ? ` "--cwd=${r.req.cwd}"` : ""}${note}`;
}

export type NightUnusable = {
  night: string; runs: number; usable: number; usdAll: number; usdUnusable: number; refused: number;
  byReason: Array<{ reason: UnusableReason; ja: string; runs: number; refused: number; usd: number; labels: string[] }>;
  top: { reason: UnusableReason; ja: string; fix: string } | null;
  requeue: Array<{ label: string; reason: UnusableReason; cmd: string }>;
};
/** 1晩の数え（回と断り）。一番多い訳＝回＋断りの数が最大（同数は $ の大きい方） */
export function summarizeNight(night: string, runs: ReadonlyArray<RunLite>, refusals: ReadonlyArray<RefusalLite>): NightUnusable {
  const by = new Map<UnusableReason, { runs: number; refused: number; usd: number; labels: string[] }>();
  const get = (k: UnusableReason) => { let x = by.get(k); if (!x) by.set(k, (x = { runs: 0, refused: 0, usd: 0, labels: [] })); return x; };
  let usable = 0, usdAll = 0, usdUn = 0;
  const requeue: NightUnusable["requeue"] = [];
  for (const r of runs) {
    usdAll += r.usd;
    const k = classifyRun(r);
    if (!k) { usable++; continue; }
    const x = get(k); x.runs++; x.usd += r.usd; x.labels.push(r.label); usdUn += r.usd;
    const cmd = requeuePlan(r, k);
    if (cmd) requeue.push({ label: r.label, reason: k, cmd });
  }
  const seenRef = new Set<string>();
  let refused = 0;
  for (const f of refusals) {
    const key = `${f.label}|${f.why}`; if (seenRef.has(key)) continue; seenRef.add(key); // 同じ依頼の同じ断りは1つ
    refused++;
    const x = get(classifyRefusal(f)); x.refused++; if (!x.labels.includes(f.label)) x.labels.push(f.label);
  }
  const r2 = (n: number) => Math.round(n * 1000) / 1000;
  const byReason = [...by.entries()].map(([reason, x]) => ({ reason, ja: UNUSABLE_JA[reason], runs: x.runs, refused: x.refused, usd: r2(x.usd), labels: x.labels.slice(0, 20) }))
    .sort((a, b) => (b.runs + b.refused) - (a.runs + a.refused) || b.usd - a.usd);
  const t = byReason[0];
  return { night, runs: runs.length, usable, usdAll: r2(usdAll), usdUnusable: r2(usdUn), refused, byReason, top: t ? { reason: t.reason, ja: t.ja, fix: UNUSABLE_FIX[t.reason] } : null, requeue };
}

/** 2晩続いた訳（前の晩と今の晩の両方で上位3つに入った物）＝台帳に行を作る候補 */
export function repeatedReasons(prev: NightUnusable | null | undefined, cur: NightUnusable): UnusableReason[] {
  if (!prev) return [];
  const top3 = (n: NightUnusable) => new Set(n.byReason.slice(0, 3).filter((x) => x.runs + x.refused > 0).map((x) => x.reason));
  const a = top3(prev), b = top3(cur);
  return [...b].filter((k) => a.has(k));
}

/** 朝の1行 */
export function morningLine(n: NightUnusable): string {
  if (!n.runs && !n.refused) return `- 判断に使えなかった試験（${n.night} の晩）: 回も断りも無い`;
  const parts = n.byReason.slice(0, 4).map((x) => `${x.ja} ${x.runs + x.refused}${x.usd ? `（$${x.usd}）` : ""}`).join("・");
  return `- 判断に使えなかった試験（${n.night} の晩）: 回 ${n.runs - n.usable}/${n.runs}・$${n.usdUnusable}/$${n.usdAll}・断り ${n.refused}｜${parts}${n.top ? `｜一番多い訳の直し: ${n.top.fix}` : ""}${n.requeue.length ? `｜翌晩の積み直しの案 ${n.requeue.length}本` : ""}`;
}

/** exam_savings に書く行（kind other・safe＝質を変えない＝open）。key は unusable:<訳> */
export function savingHitsOf(n: NightUnusable, at: string): Array<{ key: string; title: string; kind: "other"; detail: string; usd: number; safe: true; evidence: { run_labels: string[]; counts: Record<string, number> }; at: string }> {
  return n.byReason.filter((x) => x.runs > 0 || x.refused > 0).map((x) => ({
    key: `unusable:${x.reason}`, title: `判断に使えなかった試験: ${x.ja}`, kind: "other" as const,
    detail: `直しの候補: ${UNUSABLE_FIX[x.reason]}`, usd: x.usd, safe: true as const,
    evidence: { run_labels: x.labels.slice(0, 10), counts: { runs: x.runs, refused: x.refused } }, at,
  }));
}
