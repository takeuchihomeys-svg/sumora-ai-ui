// scripts/lib/switch-duty-gate.ts — on にする直しは受け持ち表に行があることを条件にする関所（純関数・DB/LLM なし・作業員L 2代目・2026-12-07）
//
// 竹内さんの決定 12/07（KB b250ded1「改善の循環はブレインと連携させる」P1）・統括役の頼み 2:
//   段上げ（自動で on・audit-night-results の autoOnCandidates）の前に、そのスイッチの部品が統括の受け持ち表に載っているかを確かめる。
//   載っている＝スイッチ → 材料の印（SWITCH_TARGET_MARK か部品の表の名前の括弧）→ 部品の表（OWN_ROWS）の行 → どれかの土台の partKeys に入っている。
//   載っていない直しを on にすると、統括がその部品を数えない（持つ・使う・反映の3段に出ない）＝ブレインと連携しない改善になる。
//   ブレインの材料ではない部品（audit-switch-marks の MARK_EXEMPT・理由つき）は関所の外（通す・理由を出す）。
// 止める: AUTO_ON_DUTY_GATE=off（関所を外す・前の3つの条件だけ）
export type DutyLite = { id: string; partKeys?: readonly string[] };
export type OwnLite = { key: string; name: string; mark: string | null };
export type SwitchDuty = { sw: string; ok: boolean; mark: string | null; part: string | null; duty: string | null; why: string };

/** 部品の表の名前に書いたスイッチの名前（「…（BRAIN_SEVEN_FIELDS）」「ACK_FORM_BRAIN・ACK_CONFIRM_AIX_PATH」） */
function namesSwitch(name: string, sw: string): boolean {
  return new RegExp(`(?:^|[^A-Z0-9_])${sw}(?:[^A-Z0-9_]|$)`).test(name);
}

export function switchDutyOf(sw: string, o: { targetMark: Readonly<Record<string, string>>; ownRows: readonly OwnLite[]; duty: readonly DutyLite[]; exempt?: Readonly<Record<string, string>> }): SwitchDuty {
  if (o.exempt?.[sw]) return { sw, ok: true, mark: null, part: null, duty: null, why: `関所の外（ブレインの材料ではない: ${o.exempt[sw].slice(0, 40)}）` };
  const mark = o.targetMark[sw] ?? o.ownRows.find((r) => namesSwitch(r.name, sw))?.mark ?? null;
  const part = o.ownRows.find((r) => (mark != null && r.mark === mark) || namesSwitch(r.name, sw)) ?? null;
  if (!part) return { sw, ok: false, mark, part: null, duty: null, why: mark ? `部品の表に印 ${mark} の行が無い` : "材料の印も部品の表の行も無い" };
  const d = o.duty.find((x) => (x.partKeys ?? []).includes(part.key));
  if (!d) return { sw, ok: false, mark, part: part.key, duty: null, why: `部品 ${part.key} がどの土台の下にも無い` };
  return { sw, ok: true, mark, part: part.key, duty: d.id, why: `受け持ち表 ${d.id} › ${part.key}` };
}

/** 関所の判定（on の候補ごと） */
export function switchDutyGate(sws: readonly string[], o: Parameters<typeof switchDutyOf>[1]): { pass: SwitchDuty[]; stop: SwitchDuty[] } {
  const all = [...new Set(sws)].map((sw) => switchDutyOf(sw, o));
  return { pass: all.filter((x) => x.ok), stop: all.filter((x) => !x.ok) };
}

export function autoOnDutyGateOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.AUTO_ON_DUTY_GATE ?? "on").trim().toLowerCase() !== "off";
}

/** 朝の1枚・点検の1行 */
export function switchDutyLine(g: { pass: readonly SwitchDuty[]; stop: readonly SwitchDuty[] }, max = 6): string {
  return `受け持ち表の関所: 通る ${g.pass.length}・止まる ${g.stop.length}${g.stop.length ? `（${g.stop.slice(0, max).map((x) => `${x.sw}: ${x.why}`).join("・")}${g.stop.length > max ? " ほか" : ""}）` : ""}`;
}
