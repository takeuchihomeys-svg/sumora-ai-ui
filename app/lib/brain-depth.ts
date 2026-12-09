// app/lib/brain-depth.ts — 統括の③「どこまで深く読むか」を番ごとに決める（純関数・まずは記録だけ）
//
// 2026-10-29 竹内さんの答え③「軽い番は前の判断の引き継ぎと安い AI・送れる物の確かめは残す」・10/28「深く読む部分なら深く読むなどの判断を強化」。
// 学び（project_brain_weaknesses）: 「速く・じっくり」を全部の番に一律で試して効かなかった → 深さは場面と状態で決める。
// 第1段（この版）: 深さと理由を毎回ログ（brain:depth）に残すだけ。判断・費用は変えない。数えてから（浅すぎ＝材料が届かない外れ／深すぎ＝読み直しの費用）
//   軽い番の引き継ぎ（LLM を安い物にする・呼ばない）を次の段で入れる。テスト: app/lib/__tests__/brain-depth.test.ts
import { stagedOnGlobal } from "./staged-global"; // 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）
import { stagedOn, STAGE_OFF } from "./switch-stage";
export type BrainDepth = "light" | "normal" | "deep";
export type DepthInput = {
  /** 今のお客様の連投の文 */
  turnText: string;
  /** スタンプ・画像だけ（文字が無い） */
  stampOnly: boolean;
  /** お礼・了承だけ（問い・依頼が無い） */
  ackOnly: boolean;
  /** 前のこちらの通が締め（ご検討・何卒・新着が出次第 等） */
  closedBefore: boolean;
  /** 売上サポに送れる新しい候補がある（ある時は軽くしない＝送れる物の確かめは残す） */
  pickupReady: boolean | null;
  /** こちらのまだ果たしていない約束の数 */
  openPromises: number;
  /** 前のお客様の通からの空き（時間） */
  gapHours: number | null;
  /** 2026-11-13（v2）: 今の連投が名指す物の数（送った物件の名前・号室。作業員4 の ref_resolve が入ったら差し替え） */
  refCount?: number | null;
  /** 2026-11-13（v2）: 持ち込み（URL・ポータルの画像） */
  brought?: boolean;
};

const DEEP_WORDS: ReadonlyArray<[string, RegExp]> = [
  ["申込", /申込|申し込|契約/],
  ["審査", /審査|保証人|名義|在籍確認/],
  ["費用の不満", /高い|高すぎ|安く(?:なら|でき)|値引|割引|予算(?:オーバー|を超)/],
  ["条件の言い直し", /(?:やっぱり|やはり|でも大丈夫|じゃなくても|に変え|変更|広げ|上げても)/],
  ["キャンセル・断り", /キャンセル|やめ(?:ます|とき)|見送|他で決め|他社/],
];

// 2026-11-13 作業員5（統括役・竹内さん「Claude Code にあって統括に無い部分」・KB ef6626d7「状況に応じて読む深さを変える」）: 札を足す第3段（BRAIN_DEPTH_V2=on・既定 off・記録だけ）。
//   疑い（「おとり物件てことですか」11865 は今「一般」）・指す物が2つ以上・72時間ぶりの再開・持ち込みは普通以上・お礼と了承だけは40字まで浅い（12592「こちらこそありがとうございました！分かりました！」は今「一般」）
export const brainDepthV2On = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("BRAIN_DEPTH_V2", env);
const DOUBT_RE = /おとり|囮|本当(?:に|ですか)|怪し|騙|詐欺|嘘|大丈夫なんですか|信用|不安/;
export function decideBrainDepth(i: DepthInput, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): { depth: BrainDepth; reason: string } {
  const v2 = brainDepthV2On(env);
  const t = String(i.turnText ?? "").normalize("NFKC");
  const deep = DEEP_WORDS.find(([, re]) => re.test(t));
  if (deep) return { depth: "deep", reason: deep[0] };
  if (v2 && DOUBT_RE.test(t)) return { depth: "deep", reason: "疑い" };
  const asks = (t.match(/[?？]/g) ?? []).length + (t.match(/(?:ますか|ですか|でしょうか|ください|下さい|ほしい|欲しい)/g) ?? []).length;
  if (asks >= 2) return { depth: "deep", reason: "複数の依頼" };
  if (v2 && (i.refCount ?? 0) >= 2) return { depth: "deep", reason: "指す物が複数" };
  if (i.gapHours !== null && i.gapHours >= 24 * 7) return { depth: "deep", reason: "久しぶりの連絡" };
  if (v2 && i.gapHours !== null && i.gapHours >= 72) return { depth: "deep", reason: "数日ぶりの再開" };
  if (i.openPromises > 0 && !i.ackOnly && !i.stampOnly) return { depth: "deep", reason: "約束の結果待ちの番" };
  if ((i.stampOnly || i.ackOnly) && i.closedBefore && !i.pickupReady && i.openPromises === 0) return { depth: "light", reason: i.stampOnly ? "締めの後のスタンプ" : "締めの後の短いお礼" };
  if (v2 && i.brought) return { depth: "normal", reason: "持ち込み" };
  // v2 の40字は問いが無い時だけ（「ありがとうございます！駐車場ありますか？」を浅くしない）
  if (i.ackOnly && Array.from(t.trim()).length <= (v2 && asks === 0 ? 40 : 20) && !i.pickupReady) return { depth: "light", reason: "短いお礼・了承" };
  return { depth: "normal", reason: "一般" };
}

// ── v2 の記録（BRAIN_DEPTH_V2=on の時だけ・判断と費用は変えない）──────────────────────
//   ①深い時だけ動かす物: 取りに行く段（BRAIN_MATERIAL_FETCH）・読みの候補（brain-read-candidates・BRAIN_READ_CANDIDATES）・深い調べ（brain-deep-check・BRAIN_DEEP_CHECK）。
//     今は深さに関係なく動く。「深い番だけにしたら止まる物」（skip）を数えて、深さで絞るかを決める材料にする。
//   ②浅い時に軽くする所: 竹内さん 10/29「軽い番は前の判断の引き継ぎと安い AI・送れる物の確かめは残す」。
//     軽い番は system と会話の前置きを読み直さず、今の番の塊だけを安い AI に渡す形を想定し、呼び出しの字数を前と後で出す（推定・実際の呼び出しは変えない）。
export const DEPTH_DEEP_ONLY = ["material_fetch", "reading_candidates", "deep_check"] as const;
export type DeepOnlyStep = typeof DEPTH_DEEP_ONLY[number];
export type DepthGateRecord = { run: DeepOnlyStep[]; skip: DeepOnlyStep[] };
/** running: 今この番で動く設定の物。深い番は全部 run・深くない番で動く物は skip（深さで絞ったら止まる物） */
export function depthGateRecord(depth: BrainDepth, running: Partial<Record<DeepOnlyStep, boolean>>): DepthGateRecord {
  const on = DEPTH_DEEP_ONLY.filter((k) => running[k]);
  return depth === "deep" ? { run: on, skip: [] } : { run: [], skip: on };
}
export type DepthCostRecord = { before: number; after: number; saved: number };
/** 浅い番だけ: before＝今の呼び出しの字数（system＋会話の前置き＋今の番の塊）・after＝今の番の塊だけ（前の判断の引き継ぎ＋安い AI の想定） */
export function depthCostRecord(depth: BrainDepth, c: { sysChars: number; convChars: number; turnChars: number }): DepthCostRecord | null {
  if (depth !== "light") return null;
  const n = (x: number) => (Number.isFinite(x) && x > 0 ? Math.round(x) : 0);
  const before = n(c.sysChars) + n(c.convChars) + n(c.turnChars), after = n(c.turnChars);
  return { before, after, saved: before - after };
}

// ── 第2段（2026-11-05 作業員4・竹内さんの決定 KB P1 077d6e18「深く読むのは複雑な番だけ」）──────────────────────
//   竹内さんの番 680（conductor_turn_vectors・最初の一手）で、判断のブレインの外れが寄っていた理由だけを深く読む:
//     申込・審査の言葉 41〜42%・複数の依頼 34.5%（普通 24.5%・短いお礼 12.3%・約束の結果待ち 25%・久しぶり 27%＝寄っていない）。
//     外れの向きは「AIX と読み・竹内さんは返信」が 52/65（brain_weaknesses meeting-gap:brain-apply-multi-ask-over-aix）。
//   形: 最初の判断の後に1回だけ、読み直しの口（brain-recheck の from=deep・kind=reread）で、依頼を1つずつ分けて決め直させる（決めるのはブレイン・答えは差し替えない）。
//   切替: BRAIN_DEEP_RECHECK（既定 off・=on で読み直す）。10/22 の「速く・じっくり」を全部の番に一律にした形（効かなかった）は繰り返さない。
export const DEEP_RECHECK_REASONS = ["複数の依頼", "申込", "審査"] as const;
export const deepRecheckOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.BRAIN_DEEP_RECHECK ?? "").trim().toLowerCase() === "on";

/** 深く読む材料の1行（理由ごと）。竹内さんの P0（スタッフだけが知る事は AIX・返信は AI が知り得る事だけ）と 9/30 の決定（審査・入居までの流れ・必要書類の質問は返信）に沿う */
//   2026-11-05 竹内さんの決定（悪化を掘る時は竹内さんならこの番でどうするかを先に見る）: q217 と近い竹内さんの番5つ（申込・抑える・内見の番・conductor_turn_vectors 距離 0.10〜0.16）は
//     どれも最初の一手が返信。順番は ①お客様の言葉を受けて答える返信（「かしこまりました！！抑えさせて頂きます」「大丈夫です」「お申込みさせて頂きます」）
//     → ②その後の2通目に AIX（申込フォーマット・内覧の候補日）。見送り・様子見の番（q217）は返信だけで、新しいやる事を作らない。
//     前の材料「依頼を1つずつ分けて決め直す」は、依頼の無い番で依頼を作り AIX に寄せた（q217 返信→AIX【挨拶（内覧前）】）＝竹内さんの順番に寄せて言い直す。
/**
 * 2026-12-05 作業員A（夜の見回り・q554・BRAIN_DEEP_RECHECK_MULTI_ASK 既定 off）: 依頼が2つ（「〇〇はいつ空きますか」「8日は厳しいですか」）の番で、
 *   読み直しが動いても内覧調整の AIX のままだった。今の材料は「スタッフだけが知る事は2通目の AIX」とだけ言い、
 *   「その結果がまだ無い（管理会社に確かめないと答えられない）」依頼を、AIX で送れる物と読み違えていた（日程の誘いの AIX は、空く日・日程の可否が決まってから）。
 *   スタッフは営業時間外なので明日確認すると返信で約束した＝依頼を1つずつ分けると、どちらも「確認して連絡する」の約束。
 *   足す: 依頼ごとに「今すぐ答え・送れるか／確かめないと答えられないか（結果がまだ無い）」を分け、全部の依頼に答えられる一手を選ばせる（決めるのはブレイン）
 */
export const deepRecheckMultiAskOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOn("BRAIN_DEEP_RECHECK_MULTI_ASK", env, STAGE_OFF);
export const MULTI_ASK_RECHECK_LINE = "依頼が2つ以上ある時は、依頼ごとに「今すぐ答えられる・送れる物がある」か「管理会社などに確かめないと答えられない（その結果がまだ無い）」かを分け、全部の依頼に答えられる一手を選ぶ。確かめないと答えられない依頼が1つでもあり結果がまだ無いなら、AIX（結果や日程を送る物）ではなく、全部の依頼に触れて「確認してご連絡します」と約束する返信にする（内覧の日程の誘い・物件の AIX は、空く日・日程の可否が分かってから）。";
export function deepRecheckMaterial(reason: string, env?: Record<string, string | undefined>): string {
  const multi = reason === "複数の依頼" && deepRecheckMultiAskOn(env) ? MULTI_ASK_RECHECK_LINE : "";
  const order = "竹内さんの順番で決め直す: ①まずお客様の言葉を受けて、会話・送った資料・会社の事実で答えられる事を返信で答える（了承・抑える・申込を受ける・聞かれた事への答え）。②スタッフだけが知る事（管理会社の確認の結果・募集状況・見積の金額・内覧の日程の確定）や送る物（申込フォーマット・内覧の候補日）は、その後の2通目の AIX か次の番。③見送り・様子見・了承だけの番は返信だけで、新しいやる事を作らない。";
  const p0 = "今の番の最初の一手が①の返信で受ける番なら返信に、受ける言葉が無く今すぐスタッフだけが知る事を送る番だけ AIX のままにする。";
  if (reason === "申込" || reason === "審査") return `${order}申込・審査の流れ・必要書類・審査の目安・入居までの期間は会社の事実で答えられる（返信）。${p0}`;
  return `${order}${multi}${p0}`;
}

/** 深く読む番なら読み直しの材料を返す（深く読む理由が DEEP_RECHECK_REASONS の時だけ・それ以外は null＝普通の番は今まで通り） */
/**
 * 2026-11-05 P0 575a7cd5（統括は重点を先に決め、必要なブレインだけを動かし、返ってきた答えを確かめて1つにまとめる）:
 *   この読み直しは統括の後半（確かめて決め直す）。前半の「重点」（作業員5・meta.conductor_focus）がある時は、重点に沿って決め直すよう材料の先頭に書く。
 *   重点が無い時は今まで通り（材料は変えない）。
 */
export type ConductorFocusLite = { focus: string; why?: string | null } | null | undefined;
export function deepRecheckFor(dep: { depth: BrainDepth; reason: string } | null | undefined, firstAix: string | null, focus?: ConductorFocusLite): { from: "deep"; kind: "reread"; why: string; firstAix: string | null; material: string } | null {
  if (!dep || dep.depth !== "deep" || !(DEEP_RECHECK_REASONS as readonly string[]).includes(dep.reason)) return null;
  // 2026-11-05 試験 deep-on1 の悪化 q217（申込を見送る了承の番・最初は返信＝正解 → 読み直しで AIX【挨拶（内覧前）】に変わった）:
  //   外れの寄りは「AIX と読み・竹内さんは返信」が 52/65 で、逆向き（返信と読み・竹内さんは AIX）は 13/65。最初が返信の番を読み直すと、
  //   依頼の無い番で「何かやる事」を作って AIX に寄せる（場面・決まりの読み違えを読み直しが作る）。→ 最初の判断が AIX（reply_mode=aix の action）の番だけ読み直す（返信・2段の約束の番は読み直さない）。
  if (!firstAix) return null;
  const f = focus && String(focus.focus ?? "").trim() ? `統括の重点「${String(focus.focus).trim().slice(0, 40)}」${focus.why ? `（${String(focus.why).trim().slice(0, 60)}）` : ""}に沿って決め直す。` : "";
  return { from: "deep", kind: "reread", why: `複雑な番（${dep.reason}）`, firstAix, material: `${f}${deepRecheckMaterial(dep.reason)}` };
}

/** digest.dr: "理由:最初→最後"（AIX の鍵・返信は r） */
export const deepRecheckDigest = (reason: string, first: string | null, last: string | null) => `${reason}:${first ?? "r"}→${last ?? "r"}`.slice(0, 60);
