// scripts/lib/exam-shadow-gate.ts — 積む前の「影の比べの関所」（純関数・DB/LLM なし・2026-12-07 作業員D）
//
// 竹内さん 12/06 夕「影の比べと協力したら試験を回す速度が上がる」・統括役の決め（12/06 夜）:
//   本番の影の比べ（app/lib/brain-shadow.ts の shadowVerdictOf・判定の元はこの1か所）で
//     ・promote（近づいた 3 以上・遠のいた 0）… 効きがはっきりした直し → 重ねて試験しない
//         ただし DeepSeek の影の promote は、段上げの前の Claude の確かめ（LLM_TEST_FINAL_CLAUDE=1 の依頼）だけは通す（竹内さんの決め 12/06 21時台 ④）
//     ・stop（遠のいた 2 以上かつ近づいたより多い）… 悪化がはっきりした直し → 重ねて試験しない
//     ・split（割れ）・few（少ない）… 試験に回す（守りと確かめ）
//   判定は (switch_name, provider) の組ごと。claude と deepseek の判定が食い違う（片方 promote・片方 stop）時は止めない（試験で見る）。
//   影の行が無い直しは今までどおり（関所は何もしない）。越える: --force／止める: EXAM_SHADOW_GATE=off
import type { ShadowVerdict } from "../../app/lib/brain-shadow";

export type ShadowGateResult = { block: boolean; line: string; switches: string[] };

export function shadowGateOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_SHADOW_GATE ?? "").trim().toLowerCase() !== "off";
}

/** 依頼が見る直しの名前: --switch があればそれ、無ければ env で on にした名前 */
export function jobSwitchesOf(switchArg: string | null | undefined, env: Record<string, string> | null | undefined): string[] {
  const s = String(switchArg ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (s.length) return [...new Set(s)];
  return Object.entries(env ?? {}).filter(([, v]) => String(v).trim().toLowerCase() === "on").map(([k]) => k);
}

type One = { sw: string; decided: "promote" | "stop" | null; why: string };

function oneSwitch(sw: string, vs: ReadonlyArray<ShadowVerdict>, finalClaude: boolean): One {
  const mine = vs.filter((v) => v.switch_name === sw);
  if (!mine.length) return { sw, decided: null, why: `${sw}: 影の行なし` };
  const desc = mine.map((v) => `${v.provider} ${v.verdict}（${v.why}）`).join("・");
  const stop = mine.some((v) => v.verdict === "stop"), promote = mine.some((v) => v.verdict === "promote");
  if (stop && promote) return { sw, decided: null, why: `${sw}: 影の判定が食い違う＝試験で見る（${desc}）` };
  if (stop) return { sw, decided: "stop", why: `${sw}: 影で悪化がはっきり＝重ねて試験しない（${desc}）` };
  if (promote) {
    // DeepSeek の影だけの promote は Claude の確かめ待ち → Claude の確かめの依頼は通す・DeepSeek の試験は重ねない
    // 2027-01-01 作業員W1（台帳 #2185・統括役 01/01 1時台 OK）: openai の影（本番と同じ OpenAI で off と on・BRAIN_SHADOW_OPENAI_STAGE_UP）の promote も claude と同じ扱い＝本番のモデルで出た効き
    const claudePromote = mine.some((v) => v.verdict === "promote" && (v.provider === "claude" || v.provider === "openai"));
    if (!claudePromote && finalClaude) return { sw, decided: null, why: `${sw}: 影（DeepSeek）で段上げの候補＝Claude の確かめは通す（${desc}）` };
    return { sw, decided: "promote", why: `${sw}: 影で効きがはっきり＝重ねて試験しない${claudePromote ? "" : "（段上げの前の確かめは LLM_TEST_FINAL_CLAUDE=1 で）"}（${desc}）` };
  }
  return { sw, decided: null, why: `${sw}: 影の判定 ${desc}＝試験に回す` };
}

/** 関所: 依頼が見る直しが全部「影で決まった」（promote か stop）時だけ止める。1つでも決まっていなければ積む */
export function shadowGate(o: { switches: ReadonlyArray<string>; verdicts: ReadonlyArray<ShadowVerdict>; finalClaude: boolean }): ShadowGateResult {
  const sws = [...new Set(o.switches.filter(Boolean))];
  if (!sws.length) return { block: false, line: "影の関所: 直しの名前が無い（見ない）", switches: [] };
  const ones = sws.map((sw) => oneSwitch(sw, o.verdicts, o.finalClaude));
  const block = ones.every((x) => x.decided !== null);
  return { block, line: `影の関所: ${block ? "積まない" : "積む"}（${ones.map((x) => x.why).join("／")}）`, switches: sws };
}
