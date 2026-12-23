// app/lib/aix-desk-promise-recheck.ts — AIX の机の「差し戻し promise」だけを読み直しの口へ1回回す（AIX_DESK_PROMISE_RECHECK・既定 off）
//
// 2026-12-24 作業員W2（統括役の頼み・shadow の数え 12/02〜12/19 の363番）:
//   机（AIX_DESK_COMMAND）の答えの形ごとに数えると、差し戻し promise だけが 直る6／悪化0（not_aix は +11／−6・違う札は +3／−4）。
//   そこで答えの形が promise の時だけ、ブレインに読み直しを1回させる。not_aix・違う札・同じ答え・相談（AIX_DESK_CONSULT）の答えは今のまま。
//
// 流れの形（分かれ道）: ブレインの1回目（analyzeConversationDeep）の後ろの分かれ道。
//   入口＝1回目の判断（meta.aix_recheck＝机・相談・材料の取り寄せのどれか1つ）／出口＝読み直した判断か1回目の判断のどちらか1つ。
//   ・机の promise でない → 何もしない（印も付けない）
//   ・机の promise だが回さない → 1回目のまま（印 desk_promise_recheck_due と digest.dpr="due:<理由>"）
//   ・回す → 同じ材料＋差し戻しの1行で analyzeConversationCore を1回（読み直しの中ではもう回さない）。落ちたら1回目のまま
// 前提:
//   ・AIX_DESK_COMMAND の on は印（aix_desk_recheck）を付けるだけで、読み直しを実際に回すのは analyzeAndSaveBrainMeta の BRAIN_RECHECK の輪（本番は shadow＝回さない）。
//     試験（brain-exam）は analyzeConversation を直に呼ぶので、その輪を通らない。だからこの部品は analyzeConversation の中（深い読み直しの隣）に置く＝本番と試験の両方で同じに効く。
//   ・どの番も戻すのは1回だけ（KB bc174a27）: 深い読み直し（BRAIN_DEEP_RECHECK）が既に回った番・BRAIN_RECHECK=on（輪が同じ promise を回す）の時は回さない。
//   ・決めるのはブレイン（材料の1行を足して読み直すだけ・答えを差し替えない＝brain-recheck の約束のまま）。
// 戻す: AIX_DESK_PROMISE_RECHECK=off（既定 off・段階で読む）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { pickRecheck, recheckMode, type BrainRecheck, type RecheckMode } from "./brain-recheck";

type Env = Record<string, string | undefined>;

export function aixDeskPromiseRecheckOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("AIX_DESK_PROMISE_RECHECK", env, STAGE_OFF);
}

export type DeskPromiseSkip = "off" | "in_recheck" | "source" | "deep_ran" | "loop_on";
export type DeskPromisePlan =
  | { due: false }
  | { due: true; run: false; skip: DeskPromiseSkip; rc: BrainRecheck }
  | { due: true; run: true; rc: BrainRecheck };

/** 1回目の判断から、机の差し戻し promise の読み直しを回すかを決める（純関数） */
export function deskPromiseRecheckPlan(
  meta: Record<string, unknown> | null | undefined,
  o: { on: boolean; source: string | null | undefined; inRecheck: boolean; brainRecheck: RecheckMode },
): DeskPromisePlan {
  const rc = pickRecheck(meta);
  if (!rc || rc.from !== "aix_desk" || rc.kind !== "promise") return { due: false };
  const deep = String((meta as { deep_recheck_digest?: unknown } | null | undefined)?.deep_recheck_digest ?? "");
  const skip: DeskPromiseSkip | null =
    o.inRecheck ? "in_recheck"
    : (o.source ?? "brain") !== "brain" ? "source"
    : deep && !deep.endsWith(":fail") ? "deep_ran"
    : o.brainRecheck === "on" ? "loop_on"
    : !o.on ? "off"
    : null;
  return skip ? { due: true, run: false, skip, rc } : { due: true, run: true, rc };
}

/** 最終の AIX（返信なら null）。深い読み直しの aixOf と同じ読み */
export const finalAixOf = (m: Record<string, unknown> | null | undefined): string | null =>
  m && m.action && m.reply_mode !== "auto_reply" ? String(m.action) : null;

/** digest.dpr の短い形: 出た（due:<理由>）／効いた（ran:reply＝返信に・ran:other＝別の AIX に）／変わらず（ran:same）／落ちた（ran:fail） */
export function deskPromiseRecheckDigest(plan: DeskPromisePlan, first: string | null, after: string | null | undefined): string | null {
  if (!plan.due) return null;
  if (!plan.run) return `due:${plan.skip}`;
  if (after === undefined) return "ran:fail";
  if (after === first) return "ran:same";
  return after === null ? "ran:reply" : "ran:other";
}

/** analyzeConversation の引数（6番目が opts）に読み直しを足した写し（元は変えない） */
export function withRecheckArgs<A extends readonly unknown[]>(args: A, rc: BrainRecheck): A {
  const next = [...args] as unknown[];
  while (next.length < 6) next.push(undefined);
  next[5] = { ...((args[5] as Record<string, unknown> | undefined) ?? {}), recheck: rc };
  return next as unknown as A;
}

const mark = (m: Record<string, unknown>, keys: string[], dpr: string | null) => {
  m.material_marks = { ...((m.material_marks as Record<string, number> | undefined) ?? {}), ...Object.fromEntries(keys.map((k) => [k, 1])) };
  if (dpr) m.desk_promise_recheck = dpr;
};

/**
 * brain-core の analyzeConversation から1行で呼ぶ。1回目の判断を受け取り、机の差し戻し promise の時だけ core を1回回して返す。
 *   印: desk_promise_recheck_due（出た・off でも付く）／desk_promise_recheck（回した）・meta.desk_promise_recheck（digest.dpr）
 */
export async function deskPromiseRecheck<M, A extends readonly unknown[]>(
  meta: M | null,
  args: A,
  core: (...a: A) => Promise<M | null>,
  env: Env = typeof process !== "undefined" ? process.env : {},
): Promise<M | null> {
  if (!meta) return meta;
  const m0 = meta as unknown as Record<string, unknown>;
  const opts = args[5] as { recheck?: unknown } | undefined;
  const plan = deskPromiseRecheckPlan(m0, { on: aixDeskPromiseRecheckOn(env), source: args[4] as string | undefined, inRecheck: !!opts?.recheck, brainRecheck: recheckMode(env) });
  if (!plan.due) return meta;
  const first = finalAixOf(m0);
  if (!plan.run) {
    if (plan.skip !== "in_recheck") mark(m0, ["desk_promise_recheck_due"], deskPromiseRecheckDigest(plan, first, first));
    return meta;
  }
  const t0 = Date.now();
  const again = await core(...withRecheckArgs(args, plan.rc)).catch(() => null);
  const after = again ? finalAixOf(again as unknown as Record<string, unknown>) : undefined;
  const dpr = deskPromiseRecheckDigest(plan, first, after);
  console.log(JSON.stringify({ tag: "brain:desk-promise-recheck", conversationId: args[0], dpr, first, after: after ?? null, ms: Date.now() - t0 }));
  if (!again) { mark(m0, ["desk_promise_recheck_due"], dpr); return meta; }
  mark(again as unknown as Record<string, unknown>, ["desk_promise_recheck_due", "desk_promise_recheck"], dpr);
  return again;
}
