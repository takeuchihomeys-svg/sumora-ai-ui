// app/lib/kb-situation-context.ts — 状況の表（BRAIN_PRIORITY_KB_SITUATION）の当て方の直し R2（純関数・DB/LLM なし）
//
// 2026-12-23 作業員W1（台帳 #818・統括役の頼み「R2 の当て方の直し（既定 off）」・一覧 .claude/exam-cache/decision-not-reached-1202-1219.json）:
//   本物の外れ70番（12/02〜12/19）のうち、竹内さんの決めが状況の表に入っているのに当て方で当たらない番（R2）が8番。読んだ原因は2つの型:
//   ① 一手を決める「中身」の決め（about=content）を引かない
//      ＝21626（216ef0bb・357b2fb6）・22221（9b8dbfca）・23580（fa3c2889）・25635（470df100）
//   ② 番の状況が今のお客様の文と台帳の印だけ＝前のこちらの通（直前に何を伝えたか）を見ない
//      ＝20123（入居が1年先の助言へのお礼）・21626（募集なしの結果へのお礼）・22221（最短の入居日の結果の後）・23580（2番手の申込の後）
// 直し（BRAIN_KB_SIT_CONTEXT=on の時だけ・既定 off。状況の表そのもの BRAIN_PRIORITY_KB_SITUATION が on の時だけ効く）:
//   (a) 中身の決めのうち、題が一手（都度確認・引き続き新着・毎日確認の約束・約束にしない・知識で答える・次の一手・誘う）を決めている物は
//       扱い（handling）として引く。文の書き方だけの決め（2通目・テンプレート・書き出し 等）は今まで通り引かない
//   (b) 前のこちらの通の条件 no_vacancy_result: 直前のこちらの通が「募集なし（別の間取りだけ募集中・募集終了）」を伝えた後。
//       題に「募集なし…と返した後」がある決めはこの条件付き（前のこちらの通が渡らない時＝確かめられない時は引かない）
//   (c) 前のこちらの通で確かめた決めが、同じきっかけの一般の決めに勝つ: 条件 no_vacancy_result で当たった決めがある時、
//       同じきっかけで当たった別の一手（返信／AIX・AIX の種類）の決めのうち、前のこちらの通の条件を持たない物は外す
//       （21626: 約束を果たす AIX の d9dbb756 が、募集なし後のお礼の決め 216ef0bb と一緒に引かれ、違う方へ導く恐れ）
//   (a)〜(c) どれも決まった計算（語の型・決めの題）だけ。決めの中身（何を返すか）はブレインが読む＝決め打ちしない
import type { KbSituation, Qualifier, SituationMatch } from "@/app/lib/brain-kb-situation";
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";

type Env = Record<string, string | undefined>;
const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});
/** BRAIN_KB_SIT_CONTEXT（段階で読む・既定 off） */
export function kbSitContextOn(env: Env = envOf()): boolean { return stagedOn("BRAIN_KB_SIT_CONTEXT", env, STAGE_OFF); }

/** (a) 題が一手を決めている（約束を付ける・付けない・知識で答える・次の一手・誘う） */
export const MOVE_TITLE_RE = /都度確認|引き続き(?:新着|ピックアップ)|新着でお送り|毎日確認|募集が出たら(?:すぐ)?連絡|約束を付ける|約束にしない|約束(?:は|を)?付けない|新しい提案は足さない|次の一手|知識[^。]{0,60}答える|と誘う/;
/** 文の書き方だけの決め（一手でなく、AIX の2通目・テンプレートの文・書き出し・呼び名・帖数の書き方）と知識の行（【業界の知識】【基本の知識】＝中身の材料・一手を決めない。34問で c2a70b6e が見積の確かめの番に引かれた） */
export const WORDING_ONLY_RE = /[12１２]通目|テンプレート|書き出し|呼び名|言い方|帖数|^【(?:業界|基本)の知識】/;
/** 中身（about=content）の決めのうち、題が一手を決めている物 */
export function decidesMove(s: Pick<KbSituation, "about" | "action" | "general" | "triggers">, title: string): boolean {
  if (s.about !== "content" || s.action === "style" || s.general || !s.triggers.length) return false;
  const t = String(title ?? "");
  return MOVE_TITLE_RE.test(t) && !WORDING_ONLY_RE.test(t);
}

/** (b) 前のこちらの通で確かめる条件（番の側は lastStaff から・決めの側は題から） */
export const CONTEXT_QUALIFIERS: ReadonlySet<Qualifier> = new Set<Qualifier>(["no_vacancy_result"]);
/** 直前のこちらの通が募集なし（募集終了・別の間取りだけ募集中・申込が入っている）を伝えた */
export const NO_VACANCY_RE = /募集(?:は|が|を)?終了|募集(?:は|が)?(?:ございません|ありません|しておりません|出ておりません)|(?:のみ|だけ)(?:の)?(?:お部屋)?(?:が|は)?募集中|申(?:し)?込(?:み)?(?:が)?(?:既に|すでに)?入って(?:しまって)?(?:おり|い)|満室/;
/** 決めの題: 「募集なし…と返した後」 */
const NO_VACANCY_TITLE_RE = /(?:募集なし|募集終了)[^。]{0,20}(?:と)?(?:返した|伝えた|お伝えした)後/;

/** 番の側: 前のこちらの通 → 確かめられた条件 */
export function contextQualifiersOf(lastStaff: string | null | undefined): Qualifier[] {
  const t = String(lastStaff ?? "").normalize("NFKC");
  if (!t.trim()) return [];
  const out: Qualifier[] = [];
  if (NO_VACANCY_RE.test(t)) out.push("no_vacancy_result");
  return out;
}

/** 前のこちらの通: 新しい順の通の並びで、お客様でない通のうち文のある一番新しい物（無ければ null）。
 *  brain-core の考え方の本の lastStaffForBook（:5252 の式）と同じ答え＝試験で確かめる。brain-core は facts.lastStaff にこれを渡す1つだけ（分岐はここに置く・設計知見 ac338e01）。
 *  使うのは BRAIN_KB_SIT_CONTEXT=on の時だけ（pullPriorityKb の context）＝off の時の答えは変わらない。DB は読まない（既に読んだ通の並びから） */
export function lastStaffOf(messagesNewestFirst: ReadonlyArray<{ sender: string; text?: string | null }>): string | null {
  return messagesNewestFirst.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? null;
}

/** 決めの側: (a) 一手を決める中身の決めは handling に・(b) 題に前のこちらの通の条件がある決めはその条件付き */
export function refineForContext<T extends KbSituation>(s: T, title: string): T {
  const q = new Set(s.qualifiers ?? []);
  if (NO_VACANCY_TITLE_RE.test(String(title ?? ""))) q.add("no_vacancy_result");
  return { ...s, qualifiers: [...q], about: decidesMove(s, title) ? "handling" : s.about };
}

/** (c) 前のこちらの通で確かめた決めがある時、同じきっかけで一手の違う一般の決めを外す（並びは保つ） */
export function preferContextMatches(ms: ReadonlyArray<SituationMatch>, sitOf: (id: string) => KbSituation | undefined): SituationMatch[] {
  const moveOf = (s: KbSituation | undefined) => `${s?.action ?? ""}|${s?.aix ?? ""}`;
  const ctxOf = (s: KbSituation | undefined) => (s?.qualifiers ?? []).some((q) => CONTEXT_QUALIFIERS.has(q));
  const strong = ms.filter((m) => ctxOf(sitOf(m.id)));
  if (!strong.length) return [...ms];
  return ms.filter((b) => {
    const sb = sitOf(b.id);
    if (ctxOf(sb)) return true;
    return !strong.some((a) => a.on.some((t) => b.on.includes(t)) && moveOf(sitOf(a.id)) !== moveOf(sb));
  });
}
