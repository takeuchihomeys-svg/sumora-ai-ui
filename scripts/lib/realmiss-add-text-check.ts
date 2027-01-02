// scripts/lib/realmiss-add-text-check.ts — 本物の外れの表で新しく作る問題の「竹内さんの文の照らし」（純関数・DB/LLM なし・文は道の符号に読むだけで外に出さない）
//
// 2027-01-02 作業員W1（#2254 の C2・統括役 01/02 18時台「『竹内さんの送信の問題に文の照らし』は、足す時の関所として OK」）:
//   表の正解（スタッフの道）は、見張りの行の staff_acts（見張りがその番の時に読んだ言った事）があればそれで作る（realmiss-table.staffCodesOf）。
//   読み方が後で変わると、竹内さんが送った文そのものを今の試験の読み（realmiss-compare.finalRouteOf＝AI の下書きを採点する読みと同じ）で読んだ道が
//   正解を通らない＝竹内さんと同じ文を書いても外れになる問題ができる（#2254 の数え: 使い回しの q580・q609 は文が 2段 と読めるのに正解が 返信）。
//   → 新しく作る竹内さんの返信の番は、作る前に文を今の読みで読み、正解を通らなければ作らない（訳を残す＝竹内さんの番の行き先 skip:作れない（…））。
//
// 理解の書面（CLAUDE.md 8）:
//   ①形＝分かれ道（作る／作らずに訳付きで外す）。順に行う手ではない。
//   ②前提＝入口は新しく作る番だけ（使い回しは関所③・realmiss-reuse-check）。書き手が竹内さん（表の meta.writer）・番の道が返信
//     （まとまりで AIX を押した番は、手打ちの文だけでは道が読めない＝見ない）・正解が決めに基づかない（決めが元の正解は文と違ってよい）。
//     例外＝まとまりの手打ちが無い（見きれない＝作る）。出口＝作らない番の訳（読みの道と正解の符号だけ・文は出さない）。
//   ③入れ物＝訳の字1つ（ADD_TEXT_SKIP）＋番ごとの長い訳（符号つき）＋種類の数。
//   ④言い直し「竹内さんの送った文を試験の読み方で読んで、正解を通らない問題は足さない」。
// 戻す: REALMISS_ADD_TEXT_CHECK=off（今までと同じ＝見ずに作る）
import { judgePath } from "./brain-exam-score";
import { finalRouteOf } from "./realmiss-compare";
import { inBurst, staffTextsOf, type RealmissRow } from "./realmiss-table";
import { goldDecidedOf, type ReuseGoldSpec } from "./realmiss-reuse-check";

export function addTextCheckOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.REALMISS_ADD_TEXT_CHECK ?? "").trim().toLowerCase() !== "off";
}
/** 作れなかった訳の短い字（buildSkips・竹内さんの番の行き先に入る） */
export const ADD_TEXT_SKIP = "文の照らしで正解を通らない";
export const ADD_TEXT_JA = "竹内さんの文を試験の読み（finalRouteOf）で読んだ道が正解を通らない";
export type AddTextKind = "ok" | "mismatch" | "not_takeuchi" | "aix_route" | "decided" | "no_text";
export const ADD_TEXT_KIND_JA: Record<AddTextKind, string> = {
  ok: "通す", mismatch: "通らない（作らない）", not_takeuchi: "竹内さんの番でない", aix_route: "AIX を押した番（文で読まない）", decided: "決めが元の正解", no_text: "手打ちが無い",
};
export type AddTextCheck = { kind: AddTextKind; read: string | null; why: string | null };

/** 1番の照らし（文は読んで道の符号にするだけ・返すのは符号と訳の字だけ） */
export function addTextCheckOf(o: {
  writer: string; staffCodes: readonly string[]; ownerKb?: string | null;
  spec: ReuseGoldSpec & { accept: readonly string[]; mustNot?: readonly string[] | null };
  row: Pick<RealmissRow, "staff_texts">;
}): AddTextCheck {
  if (o.writer !== "takeuchi") return { kind: "not_takeuchi", read: null, why: null };
  if (o.staffCodes.some((c) => c.startsWith("AIX"))) return { kind: "aix_route", read: null, why: null };
  if ((o.ownerKb ?? "").trim() || goldDecidedOf(o.spec)) return { kind: "decided", read: null, why: null };
  const text = staffTextsOf(o.row).filter(inBurst).map((x) => x.text).join("\n").trim();
  const rt = text ? finalRouteOf({ id: "", rep: 0, brain: { reply_mode: "reply" }, draft: { text } }) : null;
  if (!rt) return { kind: "no_text", read: null, why: null };
  const mustNot = [...(o.spec.mustNot ?? [])];
  const v = judgePath(rt.code, [...o.spec.accept], mustNot);
  if (v.ok) return { kind: "ok", read: rt.code.label, why: null };
  const hit = v.mustNotHit ? `・言ってはいけない ${v.mustNotHit} に当たる` : "";
  return { kind: "mismatch", read: rt.code.label, why: `${ADD_TEXT_JA}（読み ${rt.code.label}・正解 ${o.spec.accept.join("|") || "なし"}${hit}）` };
}

/** 画面に出す1行（番の id・符号・数だけ） */
export function addTextTallyLine(kinds: Readonly<Record<string, number>>, mismatches: ReadonlyArray<{ watch: number; read: string | null; accept: readonly string[] }>): string {
  const kv = Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${ADD_TEXT_KIND_JA[k as AddTextKind] ?? k} ${v}`).join("・") || "なし";
  const ids = mismatches.map((m) => `#${m.watch}（読み ${m.read ?? "?"}→正解 ${m.accept.join("|") || "なし"}）`).join("・");
  return `  文の照らし（REALMISS_ADD_TEXT_CHECK・off で戻す・新しく作る番だけ）: ${kv}${ids ? ` → 作らない: ${ids}` : ""}`;
}
