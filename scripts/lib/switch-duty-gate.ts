// scripts/lib/switch-duty-gate.ts — on にする直しは受け持ち表に行があることを条件にする関所（純関数・DB/LLM なし・作業員L 2代目・2026-12-07）
//
// 竹内さんの決定 12/07（KB b250ded1「改善の循環はブレインと連携させる」P1）・統括役の頼み 2:
//   段上げ（自動で on・audit-night-results の autoOnCandidates）の前に、そのスイッチの部品が統括の受け持ち表に載っているかを確かめる。
//   載っている＝スイッチ → 材料の印（SWITCH_TARGET_MARK か部品の表の名前の括弧）→ 部品の表（OWN_ROWS）の行 → どれかの土台の partKeys に入っている。
//   載っていない直しを on にすると、統括がその部品を数えない（持つ・使う・反映の3段に出ない）＝ブレインと連携しない改善になる。
//   ブレインの材料ではない部品（audit-switch-marks の MARK_EXEMPT・理由つき）は関所の外（通す・理由を出す）。
// 強さ（2026-12-07 統括役の決め: 180/245 が止まり循環が遅くなる＝今の強さでは入れない）: AUTO_ON_DUTY_GATE=off|warn|block（既定 warn）
//   warn  … 止めずに理由に ⚠ を付けて出す（1枚と点検に出る）。ただし 12/07 の名簿（switch-duty-baseline.json）に無い＝12/08 以降に作った新しいスイッチは止める
//   block … 行の無いスイッチは全部止める（受け持ち表の載り率が9割を超えたら統括役が切り替える）
//   off   … 関所を外す（前の3つの条件だけ）
/** placed＝流れの置き場と連携の地図から自動で載せたスイッチの名（2027-01-02 統括役・scripts/lib/duty-placed） */
export type DutyLite = { id: string; partKeys?: readonly string[]; placed?: readonly string[] };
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
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 手で書いた行が無ければ、流れの置き場から自動で載せた行で見る（作った時に置き場は必ず書く決まり＝同じ事を2回書かせない）
  const placed = o.duty.find((x) => (x.placed ?? []).includes(sw)) ?? null;
  const byPlace = (): SwitchDuty => ({ sw, ok: true, mark, part: part?.key ?? null, duty: placed!.id, why: `受け持ち表 ${placed!.id}（流れの置き場から自動）` });
  if (!part && placed) return byPlace();
  if (!part) return { sw, ok: false, mark, part: null, duty: null, why: mark ? `部品の表に印 ${mark} の行が無い` : "材料の印も部品の表の行も無い" };
  const d = o.duty.find((x) => (x.partKeys ?? []).includes(part.key));
  if (!d && placed) return byPlace();
  if (!d) return { sw, ok: false, mark, part: part.key, duty: null, why: `部品 ${part.key} がどの土台の下にも無い` };
  return { sw, ok: true, mark, part: part.key, duty: d.id, why: `受け持ち表 ${d.id} › ${part.key}` };
}

/** 関所の判定（on の候補ごと） */
export function switchDutyGate(sws: readonly string[], o: Parameters<typeof switchDutyOf>[1]): { pass: SwitchDuty[]; stop: SwitchDuty[] } {
  const all = [...new Set(sws)].map((sw) => switchDutyOf(sw, o));
  return { pass: all.filter((x) => x.ok), stop: all.filter((x) => !x.ok) };
}

export type DutyGateMode = "off" | "warn" | "block";
export function dutyGateMode(env: Record<string, string | undefined> = process.env): DutyGateMode {
  const v = (env.AUTO_ON_DUTY_GATE ?? "").trim().toLowerCase();
  return v === "off" || v === "block" ? v : "warn";
}
/** 段上げの判定に渡す形（ok=false で止める）。warn は名簿にある古いスイッチを止めずに ⚠ だけ・名簿に無い新しいスイッチは止める */
export function dutyGateDecision(d: SwitchDuty, mode: DutyGateMode, baseline: ReadonlySet<string>): { ok: boolean; why: string } {
  if (d.ok || mode === "off") return { ok: true, why: d.why };
  if (mode === "block") return { ok: false, why: d.why };
  if (baseline.has(d.sw)) return { ok: true, why: `⚠ 受け持ち表に行が無い（${d.why}・警告だけ・12/07 の名簿）` };
  return { ok: false, why: `${d.why}・12/08 以降の新しいスイッチ` };
}
/** 12/07 の名簿（この時点で受け持ち表に行の無い既定 off のスイッチ）。足さない＝新しいスイッチは表に載せてから on にする */
export const DUTY_BASELINE_FILE = "scripts/lib/switch-duty-baseline.json";
export function loadDutyBaseline(read: () => string): Set<string> {
  try { return new Set((JSON.parse(read()) as { switches?: string[] }).switches ?? []); } catch { return new Set(); }
}
/** 受け持ち表の載り率（仕組みの点検の1行・毎朝増えていくのを見る）。9割で block に切り替えを統括役へ */
export function dutyCoverageRateLine(g: { pass: readonly SwitchDuty[]; stop: readonly SwitchDuty[] }): { line: string; rate: number; n: number } {
  const n = g.pass.length + g.stop.length, rate = n ? Math.round((g.pass.length / n) * 1000) / 10 : 0;
  return { line: `受け持ち表の載り率（既定 off のスイッチ）: ${g.pass.length}/${n}（${rate}%）${rate >= 90 ? "・9割を超えた→関所を block に切り替えるか統括役へ" : "・9割で関所を block へ"}`, rate, n };
}

/** 朝の1枚・点検の1行 */
export function switchDutyLine(g: { pass: readonly SwitchDuty[]; stop: readonly SwitchDuty[] }, max = 6): string {
  return `受け持ち表の関所: 通る ${g.pass.length}・止まる ${g.stop.length}${g.stop.length ? `（${g.stop.slice(0, max).map((x) => `${x.sw}: ${x.why}`).join("・")}${g.stop.length > max ? " ほか" : ""}）` : ""}`;
}
