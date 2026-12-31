// app/lib/kb-sit-turn-qual.ts — 状況の表（BRAIN_PRIORITY_KB_SITUATION）の「番の側で作らない条件」を作る（純関数・DB/LLM なし）
//
// 2026-12-24 作業員W2（統括役 12/24 案2・KB 246945a7「決めたのに届いていない」）:
//   決めに付いた状況の条件のうち、番の側で一度も作らない4つ（出し切り exhausted・退去予定 vacating・古い資料 old_material・確認の結果 results_ready）は
//   「無い」として扱われ、その条件を持つ決め（今の現行の P1 の決めの行で 37本・引ける形は 22本）は状況の表でどの番にも当たらなかった。
//   引用（quoted）は意図して引かない（番で確かめられない・3本）ので作らない。
// 理解の書面（CLAUDE.md 8）:
//   ①形: 当て方の「条件の門」（matchOne の qualifiers）に番の側の材料を足す。順に行う手ではなく、決めが当たるかの前提の材料。
//   ②前提: 決めの条件は「全部が番に有る時だけ当たる」。番の側が作らない今は 37本とも当たらない（取り違えより引かない方が安全＝作った時の安全の線）。
//     入口＝brain-core がもう持っている材料（下の4つ）。出口＝TurnFacts.turnQualifiers → turnSituationOf の qualifiers。
//     例外: 申込の後（出し切りは作らない＝brain-core の出し切りの材料と同じ門）・材料が無い・読めない（作らない）。
//   ③入れ物: 条件は肯定の集合で、「退去予定でない」（否定）や「結果は揃ったがまだ送っていない」（スタッフだけが知る）は表せない。
//     → 番の側は確かめられる意味だけ作り、決めの側でその意味に合わない札（題の否定・括弧の中の列挙・結果を送る前の決め）は今まで通り引かない（refineForTurnQual）。
//   ④言葉の言い直し: 「番の側で作らない条件を作る（既定 off）。条件は brain-core がもう持っている材料から。brain-core は呼び出しの1行だけ。
//     off は今と1字も変わらない」＝4つの条件を決まった計算で作る部品を、スイッチ（段の表・既定 off）の下に置いた。
// 4つの意味（番の側）と材料:
//   exhausted    : 今の条件の物件を出し切った印が強い（search-exhausted の searchExhausted＋areaAllExhaustUpgrade＋effectiveExhaustStrength が strong）。
//                  brain-core の出し切りの材料（3949行あたり）と同じ関数・同じ入力（台帳の通・AIX の送付の時刻・送れる候補）。申込の後・SEARCH_EXHAUSTED_ZENRYOKU=off は作らない
//   vacating     : 退去予定・入居中の話のお部屋が今の話のお部屋（move-out-context の moveOutViewingVerdict。別のお部屋へ移った・お客様が別のお部屋を指した時は作らない）。
//                  退去予定の話が今の番の直前のこちらの通の塊にある・お客様の今の番がそのお部屋を名前で指す時だけ（古い束の1件の退去予定では作らない）
//   old_material : 物件ごとの状況の台帳（property-thread）が「・資料が古い:」の印を出した（stale-material の staleMaterialOf・7日の線・こちらが送った物件の空き・内覧・申込・費用の問い）
//   results_ready: お客様の前の番の後に、こちらが確認の結果の AIX（property_check_result＝物件確認した・確認した）を送った（＝結果を伝えた直後の番）。
//                  伝えた結果の種類（check_pattern）も facts.turnResultKinds で渡し、題が種類を名指す決め（専任・入居できる日 等）は同じ種類の時だけ当てる
// スイッチ: BRAIN_KB_SIT_TURN_QUAL（段階で読む・既定 off）。状況の表そのもの BRAIN_PRIORITY_KB_SITUATION が on の時だけ効く（off は pullPriorityKb が番の状況を作らない）。
import { priorityKbSituationOn, type KbSituation, type Qualifier } from "@/app/lib/brain-kb-situation";
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import { searchExhausted, areaAllExhaustUpgrade, effectiveExhaustStrength, searchExhaustedEnabled, exhaustedPickupReadyOn, type ExMsg } from "@/app/lib/search-exhausted";
import { moveOutViewingVerdict, moveOutPropRefs, samePropRef, moveOutEvidenceFromMsgs, MOVE_OUT_PATTERN } from "@/app/lib/move-out-context";
import { DRAFT_SKIP_STATUSES } from "@/app/lib/conversation-status";

type Env = Record<string, string | undefined>;
const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});
export const KB_SIT_TURN_QUAL_ENV = "BRAIN_KB_SIT_TURN_QUAL";
/** BRAIN_KB_SIT_TURN_QUAL（段階で読む・既定 off） */
export function kbSitTurnQualOn(env: Env = envOf()): boolean { return stagedOn("BRAIN_KB_SIT_TURN_QUAL", env, STAGE_OFF); }

/** 番の側で作る条件（並びは固定） */
export const TURN_QUALIFIERS: readonly Qualifier[] = ["exhausted", "vacating", "old_material", "results_ready"];

export type TurnQualMsg = { sender: string; text?: string | null; createdAt?: string | null; isAix?: boolean | null };
export type TurnQualAixRow = { aix_type?: string | null; sent_at?: string | null; check_pattern?: string | null };
export type TurnQualInput = {
  /** 古い順の通（brain-core の brainLedgerInput.messages と同じ形・今の番のお客様の通を含む） */
  messages: ReadonlyArray<TurnQualMsg>;
  /** 読んだ AIX の行（brainLedgerInput.recentAixRows） */
  aixRows?: ReadonlyArray<TurnQualAixRow> | null;
  /** 送れる物件が手元にあるか（brain-core の pickupReadyMaterial・分からない時は null） */
  pickupReady?: boolean | null;
  /** 物件ごとの状況の台帳の文（brain-core の propertyThreadNoteText） */
  propertyThreadNote?: string | null;
  /** 会話の段（conversations.status） */
  status?: string | null;
  /** 今の番のお客様の文 */
  turnText?: string | null;
};

/** 出し切り: brain-core の出し切りの材料と同じ関数・同じ入力で、強い印の時だけ */
export function exhaustedTurn(i: TurnQualInput, env: Env = envOf()): boolean {
  if (!searchExhaustedEnabled(env) || DRAFT_SKIP_STATUSES.has(String(i.status ?? "").trim())) return false;
  const msgs: ExMsg[] = i.messages.filter((m) => !!m.createdAt).map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.createdAt as string, isAix: m.isAix ?? null }));
  const rows = i.aixRows ?? [];
  const at = (types: readonly string[]) => rows.filter((r) => !!r.sent_at && types.includes(String(r.aix_type))).map((r) => r.sent_at as string);
  const ex0 = searchExhausted(msgs, {
    conditionChangedThisTurn: false, pickupReady: exhaustedPickupReadyOn(env) ? i.pickupReady ?? null : null,
    deliveredAixAt: at(["property_send", "property_recommendation"]), zenryokuSentAt: at(["zenryoku_support"]),
  });
  const ex = areaAllExhaustUpgrade(ex0, i.turnText ?? "", env, msgs);
  return ex.exhausted && effectiveExhaustStrength(ex.strength, i.messages.map((m) => ({ sender: m.sender, text: m.text ?? "" })), env) === "strong";
}

/**
 * 退去予定: 退去予定・入居中の話のお部屋が今の話のお部屋（別のお部屋へ移った・お客様が別のお部屋を指した時は作らない）。
 *   さらに「今の話」の線: 退去予定の話がお客様の今の番の直前のこちらの通の塊にある（今伝えた）か、お客様の今の番がそのお部屋を名前で指す時だけ。
 *   実物（試験 q669・q375）: 6通前の物件オススメの束の1件が退去予定だっただけで退去予定の番とし、「退去予定の物件のいつ入居は確認の約束」（3b053f2f）が
 *   入って、禁じ手（2段:check）の向きへ導く恐れがあった。全部の問題 656問で 見立てだけ 112問 → この線 39問
 */
export const VACATING_REASONS: ReadonlySet<string> = new Set(["viewing_offered", "hold_advised", "no_hold_advice"]);
export function vacatingTurn(i: TurnQualInput): boolean {
  const ms = i.messages.map((m) => ({ sender: m.sender, text: m.text ?? "" }));
  const v = moveOutViewingVerdict(ms, "oldest_first");
  if (!VACATING_REASONS.has(v.reason)) return false;
  let k = ms.length - 1;
  while (k >= 0 && ms[k].sender === "customer") k--;
  const tailStart = k + 1;
  let b = k;
  while (b >= 0 && ms[b].sender !== "customer") b--;
  const justTold = ms.slice(b + 1, tailStart).some((m) => MOVE_OUT_PATTERN.test(moveOutEvidenceFromMsgs([m])));
  const cust = ms.slice(tailStart).map((m) => m.text).join("\n");
  const named = moveOutPropRefs(cust).some((x) => v.moveOutProps.some((y) => samePropRef(x, y)));
  return justTold || named;
}

/** 古い資料: 物件ごとの状況の台帳の「資料が古い」の印（stale-material.staleMaterialLine の書き出し） */
export const STALE_NOTE_RE = /(?:^|\n)\s*・資料が古い:/;
export function oldMaterialTurn(i: TurnQualInput): boolean { return STALE_NOTE_RE.test(String(i.propertyThreadNote ?? "")); }

/** 確認の結果を伝えた直後: お客様の前の番の後に、確認の結果の AIX を送った */
export const RESULT_AIX_TYPES: ReadonlySet<string> = new Set(["property_check_result"]);
/** 伝えた確認の結果の種類（AIX の check_pattern: available・unavailable・alternative・exclusive・mgmt_move_in 等・無ければ unknown）。伝えていなければ [] */
export function resultsReadyKinds(i: TurnQualInput): string[] {
  const ms = i.messages;
  let k = ms.length - 1;
  while (k >= 0 && ms[k].sender === "customer") k--; // 今の番のお客様の通
  if (k < 0 || k === ms.length - 1) return []; // こちらの通が無い・今の番がお客様でない
  while (k >= 0 && ms[k].sender !== "customer") k--; // こちらの通の塊
  const prevCustomerAt = k >= 0 ? Date.parse(String(ms[k].createdAt ?? "")) : -Infinity;
  const turnAt = Date.parse(String(ms[ms.length - 1].createdAt ?? ""));
  if (k >= 0 && !Number.isFinite(prevCustomerAt)) return []; // 時刻が読めない時は作らない
  const kinds = (i.aixRows ?? []).filter((r) => {
    if (!RESULT_AIX_TYPES.has(String(r.aix_type)) || !r.sent_at) return false;
    const t = Date.parse(r.sent_at);
    return Number.isFinite(t) && t > prevCustomerAt && (!Number.isFinite(turnAt) || t <= turnAt);
  }).map((r) => String(r.check_pattern ?? "").trim() || "unknown");
  return [...new Set(kinds)];
}
export function resultsReadyTurn(i: TurnQualInput): boolean { return resultsReadyKinds(i).length > 0; }

/** 番の側の条件（純関数・スイッチは見ない） */
export function turnQualifiersOf(i: TurnQualInput, env: Env = envOf()): Qualifier[] {
  const out: Qualifier[] = [];
  if (exhaustedTurn(i, env)) out.push("exhausted");
  if (vacatingTurn(i)) out.push("vacating");
  if (oldMaterialTurn(i)) out.push("old_material");
  if (resultsReadyTurn(i)) out.push("results_ready");
  return out;
}

/**
 * brain-core の pullPriorityKb の facts に足す物（呼び出しの1行・分岐と try はここに置く＝設計知見 ac338e01）。
 *   off は {}（facts は今と同じ）。状況の表（BRAIN_PRIORITY_KB_SITUATION）が off の時も {}（使われない物を作らない）。on で読めない時も {}（材料が無い＝作らない・ブレインの道は止めない）
 */
export function kbSitTurnQualFacts(i: TurnQualInput, env: Env = envOf()): { turnQualifiers?: Qualifier[]; turnResultKinds?: string[] } {
  if (!kbSitTurnQualOn(env) || !priorityKbSituationOn(env)) return {};
  try {
    const q = turnQualifiersOf(i, env);
    return q.includes("results_ready") ? { turnQualifiers: q, turnResultKinds: resultsReadyKinds(i) } : { turnQualifiers: q };
  } catch { return {}; }
}

// ── 決めの側（on の時だけ・brain-priority-server の状況の枝） ─────────────────────
/** 題で「結果を送った・伝えた後」の決め（番の側の results_ready の意味と同じ） */
export const RESULT_SENT_TITLE_RE = /送った後|伝えた後|を送っても|伝え済み|物件確認した ?の[^。]{0,40}(?:合えば|合わなければ)/;
/** 括弧の中を外した題（列挙・補足の中の語で条件を付けない） */
export function titleOutsideParens(title: string): string {
  let t = String(title ?? "");
  for (let i = 0; i < 3; i++) t = t.replace(/（[^（）]*）|\([^()]*\)/g, "");
  return t;
}
const VACATING_WORD_RE = /退去予定(?!(?:で|では)(?:な|無)い|日)|居住中/;
/**
 * 題が名指す確認の結果の種類（番の伝えた結果の種類＝check_pattern と同じ時だけ当てる）。
 *   実物（表 q580・q801）: 結果は「募集中」（available）なのに「専任と伝えた後は代わりの物件」（afd42bea）が当たり、正解（返信）と逆の向きへ導く恐れがあった。
 *   押さえ（申込で押さえられる・押さえられない）は check_pattern に無い＝番で確かめられない（引かない）。題が種類を名指さない決めは種類を問わない
 */
export const RESULT_KIND_BY_TITLE: ReadonlyArray<readonly [RegExp, ((k: string) => boolean) | "unknowable"]> = [
  [/専任/, (k) => k === "exclusive"],
  [/押さえ|抑え/, "unknowable"],
  [/入居(?:できる日|可能日|日|時期)/, (k) => k === "mgmt_move_in" || k === "about_move_in"],
  [/募集(?:なし|終了)|なかった/, (k) => k === "unavailable"],
  [/別の部屋/, (k) => k === "alternative" || k === "other_room_check"],
  [/室内写真/, (k) => k === "interior_photo"],
  [/条件の確認|交渉/, (k) => k.startsWith("mgmt_")],
];
export function resultKindNeedOf(title: string): ((k: string) => boolean) | "unknowable" | null {
  const t = String(title ?? "");
  return RESULT_KIND_BY_TITLE.find(([re]) => re.test(t))?.[1] ?? null;
}
/**
 * 決めの側の直し（on の時だけ）: 番の側の4つの意味に合わない札は今まで通り引かない（general にする＝状況で引かない）。
 *   ・results_ready: 題が「結果を送った・伝えた後」でない決め（結果は揃ったがまだ送っていない・数分で済むか・申込の前に確かめる）＝番の側で確かめられない。
 *     題が結果の種類を名指す決めは、番の伝えた結果の種類（turn.resultKinds）が同じ時だけ（押さえは種類で分からない＝引かない）
 *   ・vacating を題の語から付けた決め（表の札に無く refineKbSituation が足した物）: 括弧の外に「退去予定（日でない）・居住中」が無い（列挙・否定）
 */
export function refineForTurnQual<T extends KbSituation>(s: T, base: Pick<KbSituation, "qualifiers"> | undefined, title: string, turn?: { resultKinds?: readonly string[] } | null): T {
  const qs = s.qualifiers ?? [];
  if (qs.includes("results_ready")) {
    if (!RESULT_SENT_TITLE_RE.test(String(title ?? ""))) return { ...s, general: true };
    const need = resultKindNeedOf(title);
    if (need === "unknowable" || (need && !(turn?.resultKinds ?? []).some(need))) return { ...s, general: true };
  }
  if (qs.includes("vacating") && !(base?.qualifiers ?? []).includes("vacating") && !VACATING_WORD_RE.test(titleOutsideParens(title))) return { ...s, general: true };
  return s;
}
