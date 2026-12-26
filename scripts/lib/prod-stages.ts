// scripts/lib/prod-stages.ts — 台本を本番と同じ段（rollout_overrides）で読む入口（2026-12-10 作業員L2・統括役の頼み・#1080 の根・#1019 と同じ根本①）
//
// 台本は入れ物（ALS）の外で読むので、段の表が効かず env だけ（表が all でも既定の off）で読んでいた。本番の保存物を作り直す台本・見張りの台本の
//   数え・書き込みが本番とずれる（12/10 --requote で 7人の字を本番と違う読みで直そうとした）。
// 使い方（台本の main の最初に1行）:
//   const stages = await useProdStages({ label: "backfill-floor-min", strict: true });
//   さらに会話 id の無い入れ物にも入れたい時は、同じ async 関数の中で enterSwitchStage(stages.ctx)（async の関数の中の enterWith は呼んだ側に届かない）
// 何をするか:
//   ① サーバーの鍵で rollout_overrides を読む。読めない・0行なら止める（requireTable=false の時だけ警告して env だけで続ける）
//   ② 入れ物の外の読み（stagedOn の no-ctx の道＝SWITCH_NO_CTX_TABLE が all の時は前に読めた表で読む）が、この表で読むように控えを置き、30秒ごとに読み直す
//      （控えは 5分で切れて、切れた間は env だけに戻るため。読み直しの timer は unref＝台本の終わりを止めない）
//   ③ 会話 id が無いので、効くのは表の all と off だけ。pct の名前は off 側で読む＝この台本が import で届く pct の名前を起動時に1行で警告する
//   ④ env で名前（NAME=on/off・NAME_STAGE）を入れていて表と食い違う時: strict は止める（起動の時に見る）
//      それ以外（setupLlmTest の道）は env を勝たせて警告だけ。起動の後に台本が env を入れた名前も、読む時に env を見て表の行を飛ばす
//      （12/10 統括役: 表で off の物を env=on にして off/on を比べる台本が、表が勝つと on の回も off で回り「悪化0・効き0」の偽りになる）
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { __setRolloutCacheForTest, parseStage, type RolloutOverride } from "../../app/lib/rollout";
import { loadSwitchStageCtx, type SwitchStageCtx } from "../../app/lib/switch-stage";

export type ProdStagesOpts = {
  /** 警告の頭に出す名前 */
  label?: string;
  /** env と表の食い違いで止める（本番の保存物を書く台本） */
  strict?: boolean;
  /** 表が読めない時に止める（既定 true）。false は警告して env だけで続ける */
  requireTable?: boolean;
  /** pct の警告に使う入口のファイル（既定は process.argv[1]） */
  entry?: string;
  /** 表を読む関数（試験用） */
  load?: () => Promise<RolloutOverride[]>;
  /** 読み直しの間（ms・既定 30秒・0 で読み直さない） */
  refreshMs?: number;
  env?: Record<string, string | undefined>;
};
export type ProdStages = { rows: RolloutOverride[]; ctx: SwitchStageCtx | null; pctReached: string[]; envConflicts: EnvConflict[]; fromTable: boolean };
export type EnvConflict = { name: string; env: string; table: string };

/** env の名前の値と表の段の食い違い（純関数）。env が無い名前は食い違いにしない */
export function envConflictsOf(rows: ReadonlyArray<RolloutOverride>, env: Record<string, string | undefined>): EnvConflict[] {
  const out: EnvConflict[] = [];
  for (const r of rows) {
    const raw = env[`${r.switch_name}_STAGE`] ?? env[r.switch_name];
    if (raw == null || String(raw).trim() === "") continue;
    const e = parseStage(String(raw)), t = parseStage(r.stage);
    if (!e || !t) continue;
    const same = e.kind === t.kind && (e.kind !== "pct" || (t.kind === "pct" && e.pct === t.pct));
    if (!same) out.push({ name: r.switch_name, env: String(raw).trim(), table: r.stage });
  }
  return out;
}

/** env がその名前を明示しているか（NAME_STAGE が段の字・NAME が on/off） */
export function envExplicitStage(name: string, env: Record<string, string | undefined>): string | null {
  const st = env[`${name}_STAGE`];
  if (st != null && parseStage(String(st))) return String(st).trim();
  const v = String(env[name] ?? "").trim().toLowerCase();
  return v === "on" || v === "off" ? v : null;
}
/** 読む時に env が勝つ表（rollout の stageOf は overrides.find で行を探す＝env が明示した名前の行は見つからない扱いにする）。
 *  同じ配列が入れ物の外の控え（lastKnownOverrides）と ctx.overrides の両方に入る。食い違いは名前ごとに1回だけ警告 */
export function envYieldingRows(rows: RolloutOverride[], env: Record<string, string | undefined>, warn: (msg: string) => void = (m) => console.warn(m)): RolloutOverride[] {
  const a = rows.slice();
  const warned = new Set<string>();
  Object.defineProperty(a, "find", {
    enumerable: false,
    value(this: RolloutOverride[], pred: (r: RolloutOverride, i: number, arr: RolloutOverride[]) => unknown, thisArg?: unknown) {
      return Array.prototype.find.call(this, (r: RolloutOverride, i: number, arr: RolloutOverride[]) => {
        if (!pred.call(thisArg, r, i, arr)) return false;
        const e = envExplicitStage(r.switch_name, env);
        if (e == null) return true;
        if (envConflictsOf([r], env).length && !warned.has(r.switch_name)) { warned.add(r.switch_name); warn(`⚠ env と段の表が食い違う（${r.switch_name}: env=${e}・表=${r.stage}）＝env の方で読む`); }
        return false;
      });
    },
  });
  return a;
}

/** 入口のファイルから import で届くファイルの中の、段で読む名前（stagedOn("X")・__switchStagedOn("X")・g("X")）を集める（DB なし・fs だけ） */
export function reachedSwitchNames(entry: string, root = resolve(__dirname, "..", "..")): Set<string> {
  const names = new Set<string>();
  const seen = new Set<string>();
  const resolveSpec = (from: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith("@/")) base = join(root, spec.slice(2));
    else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
    else return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) if (existsSync(c) && statSync(c).isFile()) return c;
    return null;
  };
  const stack = [resolve(entry)];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    let s = "";
    try { s = readFileSync(f, "utf8"); } catch { continue; }
    for (const m of s.matchAll(/(?:__switchStagedOn|\bstagedOn|\bg)\(\s*"([A-Z0-9_]+)"/g)) names.add(m[1]);
    for (const m of s.matchAll(/(?:import|export)[^'"`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
      const r = resolveSpec(f, m[1] || m[2]);
      if (r && !seen.has(r)) stack.push(r);
    }
  }
  return names;
}

let refreshTimer: ReturnType<typeof setInterval> | null = null;

async function readTable(env: Record<string, string | undefined>): Promise<RolloutOverride[]> {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（段の表は公開の鍵で読めない）");
  // 2026-12-26 作業員W2（#1640 ③）: 振り分けの名 bucket_key も本番と同じに読む（列を名指ししない＝列の無い表でも落ちない・rollout.ts の読みと同じ）
  const { data, error } = await createClient(url, key, { auth: { persistSession: false } }).from("rollout_overrides").select("*");
  if (error) throw new Error(error.message);
  return (data ?? []) as RolloutOverride[];
}

/** 台本を本番と同じ段で読む（上の説明）。返り値の ctx は、呼んだ async 関数の中で enterSwitchStage(ctx) すると入れ物にも入る */
export async function useProdStages(opts: ProdStagesOpts = {}): Promise<ProdStages> {
  const env = opts.env ?? process.env;
  const label = opts.label ? `[prod-stages ${opts.label}]` : "[prod-stages]";
  const load = opts.load ?? (() => readTable(env));
  let rows: RolloutOverride[];
  try {
    if (String(env.ROLLOUT_OVERRIDES ?? "").trim().toLowerCase() === "off") throw new Error("ROLLOUT_OVERRIDES=off");
    rows = await load();
    if (!rows.length) throw new Error("0行");
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (opts.requireTable !== false) throw new Error(`${label} 段の表（rollout_overrides）が読めない（${why}）＝本番と同じ段で読めないので止めた。サーバーの鍵のある env（--env-file=…/exam-night/.env.local）で回す`);
    console.warn(`${label} ⚠ 段の表が読めない（${why}）＝env だけで読む（本番の段とずれる恐れ）`);
    return { rows: [], ctx: null, pctReached: [], envConflicts: [], fromTable: false };
  }
  const conflicts = envConflictsOf(rows, env);
  if (conflicts.length) {
    const txt = conflicts.map((c) => `${c.name}: env=${c.env}・表=${c.table}`).join("／");
    if (opts.strict) throw new Error(`${label} env と段の表が食い違う（${txt}）＝本番の保存物を書く台本なので止めた（env を外すか、表を直してから）`);
    console.warn(`${label} ⚠ env と段の表が食い違う（${txt}）＝この台本では env の方で読む`);
  }
  // strict は食い違いで止めた後なので表のまま。それ以外は読む時に env を勝たせる（起動の後に入れた env も）
  const wrap = (r: RolloutOverride[]) => (opts.strict ? r : envYieldingRows(r, env, (m) => console.warn(`${label} ${m}`)));
  const used = wrap(rows);
  // ② 入れ物の外の読みの控え（30秒ごとに読み直し・控えは5分で切れるため）
  __setRolloutCacheForTest({ at: Date.now(), rows: used });
  if (refreshTimer) clearInterval(refreshTimer);
  const ms = opts.refreshMs ?? 30_000;
  if (ms > 0) {
    refreshTimer = setInterval(() => {
      void load().then((r) => { if (r.length) __setRolloutCacheForTest({ at: Date.now(), rows: wrap(r) }); }).catch(() => undefined);
    }, ms);
    (refreshTimer as { unref?: () => void }).unref?.();
  }
  // ③ pct の名前（この台本が届く物）＝会話 id が無いので off 側で読む
  const entry = opts.entry ?? process.argv[1] ?? "";
  let pctReached: string[] = [];
  try {
    const reached = entry ? reachedSwitchNames(entry) : new Set<string>();
    pctReached = used.filter((r) => /^pct:/i.test(r.stage) && reached.has(r.switch_name) && (opts.strict || envExplicitStage(r.switch_name, env) == null)).map((r) => `${r.switch_name}(${r.stage})`);
  } catch { /* 警告だけ */ }
  const allN = used.filter((r) => parseStage(r.stage)?.kind === "all").length;
  console.log(`${label} 段の表 ${rows.length}行で読む（all ${allN}・会話 id なし）${pctReached.length ? `／⚠ pct の物は off 側で読む: ${pctReached.join("・")}` : ""}`);
  const ctx = await loadSwitchStageCtx(null, async () => used);
  return { rows: used, ctx, pctReached, envConflicts: conflicts, fromTable: true };
}
/** 試験用: 読み直しを止める */
export function stopProdStagesRefresh(): void { if (refreshTimer) clearInterval(refreshTimer); refreshTimer = null; }
