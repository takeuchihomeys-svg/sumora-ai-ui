// app/lib/apply-check-first.ts — 申込の意思の番で「すぐ申込の案内」か「先に管理会社で確かめる（物件確認した）」かの分かれ道の印（純関数・DB/LLM なし）
//
// 2026-12-13 作業員W3（竹内さんの決め 12/13 未明・KB a2b2056b P1「確かめるのが基本」・統括役の頼み・W2 の調べ C1 の3件 f2967621／a3cc571e／3bc32fb5）:
//   問い「申込の意思を出した番で、物件を送ってから日が経っている時や入居時期がずれる時は、申込書類より先に管理会社で空き・入居時期を確かめて結果を送るのが基本か」
//   → 答え「確かめるのが基本」。
//   地図は apply-route-map.ts の分かれ道（ROUTE_BRANCHES.apply_check_first）。入口＝申込の意思の番（apply_prep の手前）／出口＝確かめた結果を【物件確認した】で送り、
//   空いていて入居時期が合えば申込準備（apply_prep）へ合流・空いていなければ提案（proposing）へ戻る。
//   ※ 統括役の頼みは「loop-flow-map.ts に branch」だったが、loop-flow-map.ts は Chrome 拡張の物件検索の1客の流れ（リセット→入れる→検索→…→客完了）で、
//     LINE の会話の申込の流れの入れ物ではない（分かれ道は全部 客完了→リセット に合流する決まり）。会話の流れの正本は apply-route-map.ts なので、そこに足した。
//
// 線（何日・どのずれ）は scripts/audit-apply-check-first.ts で 30日・60日の実送信から数えて決める（推測で決めない）。
// 既定 off（APPLY_INTENT_CHECK_FIRST=on／段の表で上がる）。off の時は材料は1文字も変わらない（apply-route-map の分かれ道も開かない）。
import { stagedOn } from "./switch-stage";
import { moveInRangeOf } from "./move-in-range";
import { isApplyIntentTurn } from "./apply-info-state";

/**
 * 申込の意思の網（isApplyIntentTurn ＋ それが拾わない言い方）。W2 の C1 の3件はどれも isApplyIntentTurn に当たらなかった
 *   （「押さえといて欲しい」f2967621 12/08・「2番手で申し込みだけお願いしたい」a3cc571e 12/12・「こっちのマンションにしようと思います」3bc32fb5 12/12）。
 *   広げた分は60日で3番だけ・3番とも本当の申込の意思（scripts/audit-apply-check-first.ts の［広］）。isApplyIntentTurn 自体は変えない（他の読み手がある）
 */
export const WIDE_APPLY_RE = /(?:押さえ|抑え)とい?て|申し?込み?だけ(?:お願い|したい)|(?:マンション|お?部屋|物件|ここ|こちら|そちら|そこ|こっち)(?:の(?:マンション|お?部屋|物件))?に(?:しよう|決め)(?:と思|ます|まし)/;
export function isApplyIntentForCheck(text: string | null | undefined): boolean {
  return isApplyIntentTurn(text) || WIDE_APPLY_RE.test(String(text ?? "").normalize("NFKC"));
}

type Env = Record<string, string | undefined>;
export const APPLY_INTENT_CHECK_FIRST = "APPLY_INTENT_CHECK_FIRST";
export function applyCheckFirstOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("APPLY_INTENT_CHECK_FIRST", env); // 2026-12-16 W1: 名前を直書き（stage-coverage が数える・値は APPLY_INTENT_CHECK_FIRST と同じ）
}

/**
 * 線（2026-12-13 scripts/audit-apply-check-first.ts・60日 26番／30日 6番の実送信・スタッフの最初の番）:
 *   ・物件を送ってからの日数: どの線（1・2・3・5・7・14日）でも「確かめた」が「申込の案内」を上回らない（7日以上 5番＝確かめ1・案内2／未満 20番＝確かめ5・案内10）。
 *     スタッフは送った当日の番でも確かめていた（f2967621 12/08・3bc32fb5 12/12）＝日数は分かれ目になっていない → 線は決めない（null＝使わない）。竹内さんに確認待ち。
 *   ・入居の始まりまでの日数: 60日より先 1番（確かめ1）／30日より先 3番（確かめ1・案内2）＝数が少なく決めない（null）。
 *   ・こちらの直近の文に「退去予定」（入居可能日が未確定の部屋）が出ていて、その後に確かめた結果を送っていない: 下の vacateOpen（数は報告の表）。
 *   ・番手（2番手）: 1番・スタッフは申込の案内（番手は確かめ済みで分かっていた）＝開く理由にしない。
 *   null の線は env（APPLY_CHECK_FIRST_STALE_DAYS・APPLY_CHECK_FIRST_LEAD_DAYS）で入れて試すだけ。
 */
export const APPLY_CHECK_FIRST_LINES: { staleDays: number | null; moveInLeadDays: number | null } = { staleDays: null, moveInLeadDays: null };
const numEnv = (v: string | undefined): number | null => { const n = Number(String(v ?? "").trim()); return String(v ?? "").trim() && Number.isFinite(n) && n > 0 ? n : null; };

/** スタッフの番の中身の種類（監査用） */
export type StaffAfterApplyKind = "check_result" | "check_promise" | "apply_guide" | "other" | "none";
const CHECK_RESULT_RE = /確認させて(?:頂|いただ)きました|確認(?:致|いた)しました|確認(?:した|しました)ところ|現在(?:まだ)?募集中|募集(?:終了|が終了|停止)|掲載(?:が)?消え|申込(?:が)?入って|入居可能(?:時期|日)[^。\n]{0,12}(?:交渉|確認)|番手(?:に|での|で)?(?:なり|となり)/;
const CHECK_PROMISE_RE = /(?:管理会社|オーナー)[^。\n]{0,20}確認(?:させて|致|いた|し)|(?:募集状況|空き状況|入居可能(?:時期|日)|退去日|番手)[^。\n]{0,16}確認(?:させて|致|いた|し)|確認(?:させて(?:頂|いただ)きます|(?:致|いた)します)/;
const APPLY_GUIDE_RE = /お申し?込み?(?:させて(?:頂|いただ)|の(?:フォーマット|際|流れ)|フォーム)|申込(?:書|フォーム|のフォーマット)|本人確認書類|【(?:お)?申込】|審査(?:に)?(?:出させて|かけさせて|進めさせて)/;
/** スタッフの最初の番（お客様の次の発言の前まで）を種類に分ける（確かめた結果 > 確かめる約束 > 申込の案内 の順に見る） */
export function classifyStaffAfterApplyIntent(msgs: ReadonlyArray<{ text: string | null; isAix: boolean }>): StaffAfterApplyKind {
  if (!msgs.length) return "none";
  const all = msgs.map((m) => String(m.text ?? "").normalize("NFKC")).join("\n");
  if (CHECK_RESULT_RE.test(all)) return "check_result";
  if (CHECK_PROMISE_RE.test(all)) return "check_promise";
  if (APPLY_GUIDE_RE.test(all)) return "apply_guide";
  return "other";
}

const RANK2_RE = /[2２二]番手|番手で|番手に/;
const VACATE_RE = /退去予定|退去日|[0-9０-９]{1,2}\s*月[^。\n]{0,6}(?:上旬|中旬|下旬|末|頃)?[^。\n]{0,4}退去/;
const DAY = 86_400_000;
/** 退去予定の文に、入居・ご案内のできる時期まで書いてある */
const VACATE_DATE_GIVEN_RE = /(?:[0-9０-９]{1,2}\s*[\/月][0-9０-９]{0,2}\s*日?|上旬|中旬|下旬|月末|以降)[^。\n]{0,12}(?:ご?入居|ご案内|ご内覧|内見)(?:が|を)?(?:可能|頂け|いただけ|出来|でき)/;
/** 新しい物件の提案・御見積（その部屋の話に移った） */
const PROPOSAL_RE = /🌟|【[^】\n]{1,40}号室】|オススメ出来るお部屋|御見積書(?:を)?(?:同封|お送り)/;
/** こちらがもう抑える・申込を強く勧めた（「お気に召されましたらお申込しお部屋抑えさせて頂きます」は提案の締めの決まり文句＝数えない・f2967621 12/07） */
const HOLD_PUSH_RE = /(?:抑え|押さえ)られるのを推奨|(?:抑え|押さえ)(?:て頂く|ていただく|る)(?:の|こと)を(?:推奨|おすすめ|オススメ)/;

export type ApplyCheckFirstSignal = {
  /** 最後に物件を送ってからの日数（送付の記録が無い時は null） */
  gapDays: number | null;
  moveInLabel: string | null;
  /** 入居の始まりまでの日数（読めない・急ぎ・未定は null） */
  leadDays: number | null;
  /** 直近のこちらの文に退去予定（入居可能日がまだ決まっていない部屋） */
  vacateInSent: boolean;
  /** 退去予定の文の後に確かめた結果を送っていない（入居可能時期が未確定のまま） */
  vacateOpen: boolean;
  /** 番手（2番手）の言葉（記録だけ・開く理由にしない） */
  rank2: boolean;
  /** 分かれ道を開く理由（空＝開かない）: stale（日が経っている・線は未定＝env で入れた時だけ）／move_in_gap（入居時期がずれる） */
  reasons: Array<"stale" | "move_in_gap">;
};
/**
 * 申込の意思の番で「先に確かめる」の分かれ道を開くか（決まった計算）。申込の意思の番かどうかは呼び手が決める（isApplyIntentTurn）。
 *   入居時期のずれ: 入居の始まりが moveInLeadDays より先（即入居の部屋は申込から1か月で入居日を決める＝合わない）か、退去予定の部屋（入居可能日が未確定）。
 */
export function applyCheckFirstSignalOf(i: {
  customerText: string | null | undefined; nowIso: string; lastSentAt: string | null | undefined;
  moveInRaw: string | null | undefined;
  /** こちら（スタッフ・AIX）の直近の文。新しい順 */
  recentStaffTexts: readonly string[];
}, o: { staleDays?: number | null; moveInLeadDays?: number | null; env?: Env } = {}): ApplyCheckFirstSignal {
  const env = o.env ?? (typeof process !== "undefined" ? process.env : {});
  const now = Date.parse(i.nowIso);
  const staleDays = o.staleDays !== undefined ? o.staleDays : numEnv(env.APPLY_CHECK_FIRST_STALE_DAYS) ?? APPLY_CHECK_FIRST_LINES.staleDays;
  const leadLine = o.moveInLeadDays !== undefined ? o.moveInLeadDays : numEnv(env.APPLY_CHECK_FIRST_LEAD_DAYS) ?? APPLY_CHECK_FIRST_LINES.moveInLeadDays;
  const sentMs = i.lastSentAt ? Date.parse(i.lastSentAt) : NaN;
  const gapDays = Number.isFinite(sentMs) && Number.isFinite(now) ? Math.floor((now - sentMs) / DAY) : null;
  const r = moveInRangeOf(i.moveInRaw ?? null, { nowIso: i.nowIso });
  const leadDays = r.from && Number.isFinite(now) && !r.deadline && !r.earlyOk && r.urgency == null ? Math.max(0, Math.round((Date.parse(`${r.from}T00:00:00+09:00`) - now) / DAY)) : null;
  const cust = String(i.customerText ?? "").normalize("NFKC");
  const staff = i.recentStaffTexts.map((t) => String(t ?? "").normalize("NFKC"));
  const vacateIdx = staff.findIndex((t) => VACATE_RE.test(t)); // 新しい順の一番新しい退去予定の文
  const vacateInSent = vacateIdx >= 0;
  // 「もう決まっている」を外す（12/13 60日の目読み 5番: 22b2511e 10/23・3db9db75 11/06・f2967621 10/21・f4ecb148 11/04・95019eb8 10/16）:
  //   ①退去予定の文に入居・ご案内の可能な時期を書いた（f2967621 10/21「最短で12/1日よりご案内が可能」・f4ecb148「12月下旬にご入居可能」）
  //   ②退去予定の文より新しい「確かめた結果」か、退去予定の無い新しい物件の提案がある（退去予定は前の別の部屋の話: 22b2511e・3db9db75）
  //   ③こちらが退去予定の文と同じか後で、もう抑える・申込を勧めた（95019eb8「お部屋抑えられるのを推奨」）
  const newer = staff.slice(0, Math.max(0, vacateIdx));
  const vacateOpen = vacateInSent
    && !VACATE_DATE_GIVEN_RE.test(staff[vacateIdx])
    && !newer.some((t) => (CHECK_RESULT_RE.test(t) || PROPOSAL_RE.test(t)) && !VACATE_RE.test(t))
    && !staff.slice(0, vacateIdx + 1).some((t) => HOLD_PUSH_RE.test(t));
  const rank2 = RANK2_RE.test(cust);
  const reasons: ApplyCheckFirstSignal["reasons"] = [];
  if (staleDays != null && gapDays != null && gapDays >= staleDays) reasons.push("stale");
  if ((leadLine != null && leadDays != null && leadDays > leadLine) || vacateOpen) reasons.push("move_in_gap");
  return { gapDays, moveInLabel: r.label, leadDays, vacateInSent, vacateOpen, rank2, reasons };
}

const REASON_WORD: Record<ApplyCheckFirstSignal["reasons"][number], string> = {
  stale: "物件をお送りしてから日が経っている",
  move_in_gap: "お部屋が退去予定で入居可能時期がまだ確かめられていない（ご入居の時期とずれうる）",
};
/** ブレインへの材料の1行（off・申込の意思の番でない・理由なしは空文字） */
export function applyCheckFirstBrainLine(sig: ApplyCheckFirstSignal | null, env?: Env): string {
  if (!sig || !sig.reasons.length || !applyCheckFirstOn(env)) return "";
  const why = sig.reasons.map((x) => REASON_WORD[x]).join("・");
  const gap = sig.gapDays != null ? `（最後にお送りしてから${sig.gapDays}日）` : "";
  return `\n\n【申込の前の確かめ（決まった計算・竹内さんの決め a2b2056b）】${why}${gap}。申込の意思の番でも、申込のご案内（フォーマット・書類）より先に管理会社で空き・入居可能時期を確かめるのが基本＝まず確かめる約束の返信、結果は【物件確認した】。空いていて時期が合えば申込のご案内へ。判断はブレインが決める（この行は候補の網）。`;
}
