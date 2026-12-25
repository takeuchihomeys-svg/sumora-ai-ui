// app/lib/appeal-effect-stuck.ts — 打った手と効き → 書き手の訴求のつなぎ（作業員A・2026-12-01・統括役の頼み・#878 ④ の書き手の側）
//
// 作業員D の relation-wire は ④ 打った手と効き を入口の統括（conductor.focus）へつないだ。「書き手の訴求は作業員A の受け持ち」として残っていた所。
//   数え方は L の relation-meters（actionEffectOf と同じ: 同じ種類の手が間にお客様の通を挟まず続いた物は1回の送り・反応は reactionGroupOf）。
//   書き手に渡すのは、こちらの一番新しい手と同じ種類の手が、直近 minRun 回（既定 2）続けて「進んだ」にならなかった時だけ（止まり続けている時だけ）。
//   渡すのは事実の1行だけ（何をせよ・別の手にせよ、とは書かない＝訴求の切り口を決めるのは書き手）。
//   スイッチ APPEAL_EFFECT_STUCK_LINE（既定 off・段階の名簿・画面からも読まれ得るので globalThis.__switchStagedOn の口）。
//   印は書き手の印 appeal_effect_stuck（writer-mark・brain-exam の row.writerMarks）。申込以降の会話には使わない（呼ぶ側で外す）
import type { LedgerEntry } from "./action-ledger";
import { ACTION_KINDS, actionSendsOf, type MeterMsg } from "./relation-meters";
import { noteWriterMark } from "./writer-mark";

type Env = Record<string, string | undefined>;
type StagedFn = (name: string, env: Env, d: { kind: "off" }) => boolean;
export const appealEffectStuckLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  return g ? g("APPEAL_EFFECT_STUCK_LINE", env, { kind: "off" }) : (env.APPEAL_EFFECT_STUCK_LINE ?? "").trim().toLowerCase() === "on";
};

// msgs の本文（text）は手の後のお客様の通の分け直しに使う（2026-12-26・無い呼び方は空の文として分ける＝台帳 ⑦ と同じ）
type Msg = MeterMsg;
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
export type EffectStuck = { kind: string; ja: string; run: number; stopped: number; silent: number; other: number };

/** こちらの一番新しい手の種類が、直近 minRun 回続けて進まなかったか（純関数）。進まなかった＝止まった・返事なし・その他 */
export function effectStuckOf(i: { entries: readonly LedgerEntry[]; msgs: readonly Msg[]; minRun?: number }): EffectStuck | null {
  const minRun = i.minRun ?? 2;
  const kinds = new Map(ACTION_KINDS.map((a) => [a.kind, a.ja]));
  const done = i.entries.filter((e) => kinds.has(e.kind) && e.status === "done" && Number.isFinite(ms(e.at))).sort((x, y) => ms(x.at) - ms(y.at));
  const last = done[done.length - 1];
  if (!last) return null;
  // 2026-12-26 作業員W2（統括役の決め②・#878 ④・正本1つ）: 送りのまとめ（間にお客様の通が無い同じ種類の手は1回の送り）と手の反応は
  //   relation-meters.actionSendsOf（actionEffectOf と同じ関数）。台帳 ⑦ の none でもお客様が返していた手は、その通で分け直す（返事なしの誤りを消す）
  const sends = actionSendsOf({ entries: i.entries, msgs: i.msgs, kind: last.kind });
  if (sends.length < minRun) return null;
  let run = 0, stopped = 0, silent = 0, other = 0;
  for (let k = sends.length - 1; k >= 0; k--) {
    const g = sends[k].group;
    if (g === "進んだ") break;
    run++; if (g === "止まった") stopped++; else if (g === "返事なし") silent++; else other++;
  }
  return run >= minRun ? { kind: last.kind, ja: kinds.get(last.kind) ?? String(last.kind), run, stopped, silent, other } : null;
}

/** 書き手の訴求の材料の事実の1行（無ければ空）。on の時だけ・印を付ける */
export function appealEffectStuckLine(i: { entries: readonly LedgerEntry[]; msgs: readonly Msg[]; postApply?: boolean; env?: Env }): string {
  if (i.postApply || !appealEffectStuckLineOn(i.env)) return "";
  const s = effectStuckOf(i);
  if (!s) return "";
  const parts = [s.stopped ? `止まった${s.stopped}` : "", s.silent ? `返事なし${s.silent}` : "", s.other ? `その他${s.other}` : ""].filter(Boolean).join("・");
  const line = `【打った手と効き（事実だけ）】こちらの「${s.ja}」は、直近${s.run}回続けてお客様が先へ進んでいない（${parts}）。`;
  noteWriterMark("appeal_effect_stuck");
  return line;
}
