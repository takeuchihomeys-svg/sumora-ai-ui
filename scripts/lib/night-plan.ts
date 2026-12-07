// scripts/lib/night-plan.ts — その晩の積み計画のファイルを試験の係が自分で積む口（作業員L・2026-12-01・純関数・既定 off）
//   統括役の頼み（12/01）: 昨夜は統括役が起きていなくて試験が0組になった。統括役が昼に <exam-cache>/night-plan-<晩の日>.json を置き、
//   係（exam-conductor --run）が 22:00 を過ぎたら自分で積む（EXAM_NIGHT_PLAN=on の時だけ・係の env）。
//   積み方は手と同じ `exam-conductor.ts --add <args>`（上限 EXAM_NIGHT_CAP_USD・夜だけ・env の名前の点検はそのまま効く）。
//   needsCommit（その組が要るコミット）が係の作業ツリー（exam-night）の HEAD に入っていない組は積まずに飛ばして記録（古いコードで流さない）。
//   ファイルの形: { "day": "2026-12-02", "items": [ { "label": "l-fso-1202", "args": ["--switch=…", "--env=…", "--only=…", "--night", …], "needsCommit": ["413412fe0"] } ] }
export type NightPlanItem = { label: string; args: string[]; needsCommit?: string[]; note?: string };
export type NightPlan = { day: string; items: NightPlanItem[] };

/** 晩の日（JST）: 22:00〜24:00 はその日・0:00〜8:00 は前の日。昼（8:00〜22:00）は null＝積まない */
export function nightDayOf(nowMs: number): string | null {
  const jst = new Date(nowMs + 9 * 3_600_000);
  const h = jst.getUTCHours();
  if (h >= 22) return jst.toISOString().slice(0, 10);
  if (h < 8) return new Date(nowMs + 9 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);
  return null;
}
export const nightPlanFileOf = (day: string) => `night-plan-${day}.json`;
export const nightPlanDoneFileOf = (day: string) => `night-plan-done-${day}.json`;

/** 積む物・飛ばす物を分ける（純関数）。done＝前に積んだか飛ばした組（同じ晩に2度積まない）。queued＝今の列と結果にある組の名前 */
export function nightPlanPick(plan: NightPlan, o: { day: string; done: ReadonlySet<string>; queued: ReadonlySet<string>; hasCommit: (c: string) => boolean }): { add: NightPlanItem[]; skip: Array<{ label: string; why: string }> } {
  const add: NightPlanItem[] = [], skip: Array<{ label: string; why: string }> = [];
  if (plan.day !== o.day) return { add, skip: plan.items.map((x) => ({ label: x.label, why: `計画の日 ${plan.day} が今夜 ${o.day} と違う` })) };
  for (const it of plan.items) {
    if (!it.label || !/^[A-Za-z0-9._-]+$/.test(it.label)) { skip.push({ label: String(it.label), why: "組の名前が無い・形が違う" }); continue; }
    if (o.done.has(it.label)) continue;
    if (o.queued.has(it.label)) { skip.push({ label: it.label, why: "もう列か結果にある（手で積んだ）" }); continue; }
    if (it.args.some((a) => /^--label=/.test(a) || /^--force$/.test(a))) { skip.push({ label: it.label, why: "args に --label か --force がある（名前は label で渡す・--force は使わない）" }); continue; }
    const missing = (it.needsCommit ?? []).filter((c) => !o.hasCommit(c));
    if (missing.length) { skip.push({ label: it.label, why: `係の作業ツリーに要るコミットが無い: ${missing.join(",")}（古いコードで流さない）` }); continue; }
    add.push(it);
  }
  return { add, skip };
}
/** --add に渡す引数（label を足す） */
export const nightPlanAddArgs = (it: NightPlanItem): string[] => ["--add", `--label=${it.label}`, ...it.args];
