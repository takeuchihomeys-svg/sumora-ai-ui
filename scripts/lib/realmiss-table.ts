// scripts/lib/realmiss-table.ts — 本物の外れの表を試験の問題にする（純関数・LLM なし・DB なし）
//
// 2026-12-23 W2（統括役の頼み・竹内さんの決め 12/23 KB a42e7458「試験の物差しは本物の外れの表1つ・毎晩 main と作った直しを全部 on を比べる」）:
//   見張り（line_watch_turns）の番を、そのまま試験の問題（scripts/brain-exam/spec.json）の正解にする。道（返信か AIX か・約束の種類）だけを見る。
//   ・外れの番: accept＝スタッフの実際の道、mustNot＝AI（本番のブレイン・下書き）が選んだ違う道
//   ・守りの番（合っていた番）: accept＝スタッフの道、mustNot は空。本番で AI の道がスタッフと同じ符号だった番だけ
//   道の符号は試験の採点（scripts/lib/brain-exam-score.ts）と同じ語彙:
//     返信／2段:check・2段:pickup・2段:estimate（約束の返信）／AIX:<種類>（物件の4種は AIX:物件・物件確認した の族は AIX:property_check_result）
//   本番の物差し（scripts/lib/reply-match-daily.classifyTurn）と揃える:
//     ・スタッフの道が AIX の番は、その AIX を果たす約束（確認→2段:check・物件→2段:pickup・見積書→2段:estimate）も正解に入れる（見張りの two_stage_fulfilled＝一致）
//     ・返信の言った事（約束）は見張りが付けた acts（verdict_detail.staff_acts／draft_acts）。無い番は同じ決まった網（customer-sim-shadow.staffActsOf）で読む
//   外す番（理由ごとに数える・黙って外さない）: 申込以降・スタッフだけが知る事・?（迷う）・道だけでは見えない（同じ符号）・目で読んで外す（理由は型の字のファイルの read）
//
// 2026-12-23 統括役の採用（W1 の穴1・穴2 の読みから・本番の物差し REPLY_MATCH_BURST_ROUTE（W1）と同じ3つの決め）:
//   ① まとまりだけで道を作る: 正解の道は、その番の返事のまとまり（最初の送信から10分以内のつながり・最長30分＝line-watch-judge の BURST_GAP_MIN=10・BURST_SPAN_MIN=30）の送信だけ
//   ② 挨拶だけを外す: 人の返事が無く、まとまりで押した AIX が内覧当日・内覧後の挨拶（greeting_viewing）だけ、かつ手打ちが全部 押した時刻の±3分の内（挨拶の文）の番は問題にしない
//   ③ 同じ窓の約束: まとまりの後、同じ窓（お客様の最後の通の後〜次のお客様の通の前・無ければ最長24時間＝staffWindowOf の DAY）で約束を果たす AIX
//      （確認の結果→2段:check・物件→2段:pickup・見積書→2段:estimate）を送った番は、その約束も正解に入れる。AIX の符号そのものは入れない
//   型M（スタッフの AIX が2時間後）: 外したのは 12/21 の統括役と W2 の決め（後の AIX が番の道になって正解がぶれる）で、①で理由が無くなった → 12/23 統括役「入れる」。
//     条件: 1番ずつ目で読み、まとまりが本当の一手でない番（例「少々お待ちください」だけで本当の一手が後の AIX）は外して理由を書く。札「型M」
import { staffActsOf } from "../../app/lib/customer-sim-shadow";
import { piiValueSignal } from "../../app/lib/test-pii-guard";

export type RealmissRow = {
  id: number;
  conversation_id: string;
  customer_turn_at: string;
  customer_last_at?: string | null;
  conv_status?: string | null;
  verdict: string | null;
  verdict_detail: Record<string, unknown> | null;
  brain_reply_mode?: string | null;
  brain_action?: string | null;
  scene_key?: string | null;
  draft_last?: string | null;
  staff_texts?: unknown;
  staff_aix?: unknown;
};
/** classifyTurn の結果のうち使う所（物差しの直し2つを on にした回） */
export type TurnClassLite = { skip: string | null; staffRoute: "reply" | "aix" | null; aiRoute: "reply" | "aix"; cause: string | null; judgeMatch: boolean | null; writerTakeuchi: boolean };

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textsOf = (v: unknown): string[] => arr(v).map((x) => (typeof x === "string" ? x : String((x as { text?: unknown })?.text ?? ""))).filter((s) => s.trim());
const uniq = <T,>(xs: T[]): T[] => [...new Set(xs)];

/** 約束の種類（決まった順） */
const PROMISE_KIND: ReadonlyArray<[string, string]> = [["check_promise", "check"], ["pickup_promise", "pickup"], ["estimate_promise", "estimate"]];
/** 返信の言った事 → 道の符号（約束があれば 2段:<種類>・無ければ 返信） */
export function replyCodesOf(acts: Iterable<string>): string[] {
  const s = new Set([...acts].map(String));
  const kinds = PROMISE_KIND.filter(([a]) => s.has(a)).map(([, k]) => `2段:${k}`);
  return kinds.length ? kinds : ["返信"];
}
const PROP_RE = /^property_(?:send|recommendation|pickup|search)$/;
/** AIX の種類 → 道の符号（物件の4種は族・物件確認した の族は property_check_result） */
export function aixCodeOf(action: string | null | undefined): string | null {
  const a = String(action ?? "").trim();
  if (!a) return null;
  if (PROP_RE.test(a)) return "AIX:物件";
  if (a === "property_check_result" || a === "acknowledge_check") return "AIX:property_check_result";
  return `AIX:${a}`;
}
/** その AIX を果たす約束の返信（見張りの two_stage_fulfilled と同じ組） */
export function fulfilCodeOf(aixCode: string): string | null {
  if (aixCode === "AIX:property_check_result") return "2段:check";
  if (aixCode === "AIX:物件") return "2段:pickup";
  if (aixCode === "AIX:estimate_sheet") return "2段:estimate";
  return null;
}
// ─── 番の返事のまとまり（burst） ───
// 2026-12-23 W1 の読み（統括役の知らせ・穴1 の6番 19903・20390・22086・22126・21697・22179）: 番の後に来た送信（翌日の挨拶 AIX・内覧の場の申込 AIX・
//   7時間半後の見積 AIX）が番の道になっていた。→ 正解の道は、その番の返事のまとまり（line-watch-judge.staffWindowOf の burst＝最初の送信から
//   10分以内のつながり・最長30分）の送信だけで作る。見張りの行の staff_aix（aix_type・at・burst）と staff_texts（text・at・burst）の印を使う。
//   印の無い古い形は「まとまりの中」とみなす（今までどおり）
const msOf = (v: unknown): number | null => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? t : null; };
export type SentPress = { type: string; atMs: number | null; burst: boolean | null };
export type SentText = { text: string; atMs: number | null; burst: boolean | null };
/** まとまりの中か（印が無い時は中） */
export const inBurst = (x: { burst: boolean | null }): boolean => x.burst !== false;
/** スタッフが押した AIX（行の staff_aix・押した順。行が空の古い形だけ見張りの名前 verdict_detail.staff_aix＝まとまりか分からない） */
export function staffPressesOf(r: Pick<RealmissRow, "verdict_detail" | "staff_aix">): SentPress[] {
  const row = arr(r.staff_aix).map((x): SentPress => (typeof x === "string"
    ? { type: x.trim(), atMs: null, burst: null }
    : { type: String((x as { aix_type?: unknown })?.aix_type ?? "").trim(), atMs: msOf((x as { at?: unknown })?.at), burst: typeof (x as { burst?: unknown })?.burst === "boolean" ? (x as { burst: boolean }).burst : null }))
    .filter((p) => p.type);
  if (row.length) return row;
  return uniq(arr((r.verdict_detail ?? {}).staff_aix).map((s) => String(s).trim()).filter(Boolean)).map((type) => ({ type, atMs: null, burst: null }));
}
/** スタッフの手打ちの文（AIX の文は見張りが除いている） */
export function staffTextsOf(r: Pick<RealmissRow, "staff_texts">): SentText[] {
  return arr(r.staff_texts).map((x): SentText => (typeof x === "string"
    ? { text: x, atMs: null, burst: null }
    : { text: String((x as { text?: unknown })?.text ?? ""), atMs: msOf((x as { at?: unknown })?.at), burst: typeof (x as { burst?: unknown })?.burst === "boolean" ? (x as { burst: boolean }).burst : null }))
    .filter((t) => t.text.trim());
}
/** スタッフが押した AIX の種類（まとまりの中だけ＝"burst"・まとまりの後＝"later"・全部＝"all"） */
export function staffAixTypesOf(r: Pick<RealmissRow, "verdict_detail" | "staff_aix">, which: "burst" | "later" | "all" = "all"): string[] {
  const ps = staffPressesOf(r).filter((p) => (which === "all" ? true : which === "burst" ? inBurst(p) : !inBurst(p)));
  return uniq(ps.map((p) => p.type));
}
/** まとまりの道（AIX を押した→aix・手打ちだけ→reply・まとまりに何も無い→null） */
export function burstRouteOf(r: Pick<RealmissRow, "verdict_detail" | "staff_aix" | "staff_texts">): "reply" | "aix" | null {
  if (staffPressesOf(r).some(inBurst)) return "aix";
  if (staffTextsOf(r).some(inBurst)) return "reply";
  return null;
}
/** 内覧当日・内覧後の挨拶（greeting_viewing は内覧前の当日の挨拶と内覧後のお礼の両方） */
export const GREETING_ONLY_AIX: ReadonlySet<string> = new Set(["greeting_viewing"]);
/** 挨拶の文とみなす間（押した時刻から±3分・実物は同じ分〜2分後） */
const GREETING_TEXT_MS = 3 * 60_000;
/**
 * 人の返事が無く、最初の送信（まとまり）が内覧当日・内覧後の挨拶だけの番（統括役 12/23「問題にしない」）。
 *   まとまりで押した AIX が挨拶だけ、かつまとまりの手打ちが全部 挨拶を押した時刻の±3分の内（＝挨拶の文）。時刻の分からない手打ちは人の返事とみなす（外さない）
 */
export function greetingOnlyFirstSend(r: Pick<RealmissRow, "verdict_detail" | "staff_aix" | "staff_texts">): boolean {
  const ps = staffPressesOf(r).filter(inBurst);
  if (!ps.length || !ps.every((p) => GREETING_ONLY_AIX.has(p.type))) return false;
  return staffTextsOf(r).filter(inBurst).every((t) => t.atMs !== null && ps.some((p) => p.atMs !== null && Math.abs((t.atMs as number) - p.atMs) <= GREETING_TEXT_MS));
}
const actsField = (vd: Record<string, unknown>, k: string): string[] | null => (Array.isArray(vd[k]) ? (vd[k] as unknown[]).map(String) : null);
/**
 * スタッフの道の符号（正解の accept）。まとまりの送信だけで作る。
 *   ただし まとまりの後（同じ番の窓の中＝次のお客様の発言の前）に約束を果たす AIX（確認の結果・物件・見積書）を送った番は、その約束（2段:<種類>）も正解に入れる
 *   （穴2: 約束の後の AIX で二段を果たした番・19520・20643・21054・21342・25257。AIX の符号そのものは正解にしない＝穴1）
 */
export function staffCodesOf(r: RealmissRow, staffRoute: "reply" | "aix"): string[] {
  const vd = r.verdict_detail ?? {};
  const later = staffAixTypesOf(r, "later").map(aixCodeOf).filter((x): x is string => !!x).map(fulfilCodeOf).filter((x): x is string => !!x);
  if (staffRoute === "aix") {
    const aix = staffAixTypesOf(r, "burst").map(aixCodeOf).filter((x): x is string => !!x);
    const ful = aix.map(fulfilCodeOf).filter((x): x is string => !!x);
    return uniq([...aix, ...ful, ...later]);
  }
  const acts = actsField(vd, "staff_acts") ?? [...staffActsOf(staffTextsOf(r).filter(inBurst).map((t) => t.text).join("\n"))];
  return uniq([...replyCodesOf(acts), ...later]);
}
/** 本番の AI の道の符号（ブレインが AIX ならその種類・返信なら下書きの言った事） */
export function aiCodesOf(r: RealmissRow, aiRoute: "reply" | "aix"): string[] {
  const vd = r.verdict_detail ?? {};
  if (aiRoute === "aix") { const c = aixCodeOf(r.brain_action || String(vd.brain_aix ?? "")); return c ? [c] : ["AIX"]; }
  const acts = actsField(vd, "draft_acts") ?? [...staffActsOf(String(r.draft_last ?? ""))];
  return replyCodesOf(acts);
}

/** 申込以降の語（送った文・お客様の文）。見張りの状態（conv_status）で外れない番の取りこぼし */
export const POST_APPLY_TEXT_RE = /重要事項説明|重説|審査(?:結果|通過|が通|に通)|契約書|ご契約|鍵の?(?:お)?受け?取り|初期費用の?(?:お)?(?:振込|お支払)|申込(?:書)?(?:を)?(?:頂き|いただき)ありがとう|お申し?込み(?:頂き|いただき)ありがとう|記入欄】|・\s*入居希望日[\s\S]{0,40}・\s*氏名|本人確認書類|運転免許証|マイナンバーカード|収入証明|住民票/;
/** 見張りが場面を「対象外:…」と付けた番（line-watch-turn.sceneKeyOf: 申込以降の状態・postApply・TPO の申込）。
 *  2026-12-23 W2: 1回目の表で守り q708（#23646・場面「対象外:申込以降」）が状態でも語でも外れずに入った → 場面の札でも外す */
export const OUT_OF_SCOPE_SCENE_RE = /^対象外:/;
const outOfScopeScene = (r: RealmissRow): boolean => OUT_OF_SCOPE_SCENE_RE.test(String(r.scene_key ?? ""));
/** 言ってはいけない側に約束（2段:…）がある外れの札＝AI がスタッフのしなかった約束をした番（機械で付ける）。
 *  2026-12-23 統括役: 「頼まれていない約束」（REPLY_NO_UNASKED_PROMISE の意味＝お客様に頼まれていない）と取り違えないよう名を分ける。
 *  あちらは目で読んで付ける札（型の字のファイルの tags・例「頼まれていない約束（入口で外れ）」） */
export const MUSTNOT_PROMISE_TAG = "言ってはいけない:スタッフに無い約束";

/** 外す理由（数える順） */
export const SKIP = {
  test: "テスト・社内の会話",
  notMiss: "外れでない（物差しの直し2つ on で一致）",
  post: "申込以降",
  staffOnly: "スタッフだけが知る事（スタッフが手打ちで書いた）",
  laterAix: "M（スタッフの AIX が2時間後）",
  unsure: "?（迷う）",
  readDrop: "目で読んで外す",
  greetingOnly: "内覧当日・内覧後の挨拶だけ（人の返事なし・最初の送信が挨拶）",
  burstSame: "まとまりだけで見ると道は一致（番の後の送信が道になっていた・約束の後の AIX で果たした）",
  sameCode: "道だけでは見えない（AI とスタッフの道の符号が同じ＝中身の外れ）",
  noAccept: "正解の道が作れない（スタッフの道の符号が無い）",
  guardCodeDiff: "守りにしない（本番の AI の道の符号がスタッフと違う・物差しの決まりで一致）",
  guardLaterAix: "守りにしない（後の AIX で一致）",
  noDraft: "AI の下書きが無い返信の番（AI の約束が見えない＝道が読めない）",
} as const;

const nonName = (v: unknown) => arr(v).map(String).filter((k) => k !== "name");
/** 外れの番の外す理由（無ければ null）。type は人が付けた型の字（M・?・S 等・無ければ "-"） */
/** 外れの番の扱いの選び（includeM: 型M も問題にする・drop: 目で読んで外す理由・tags: 目で読んで足す札・owner: 竹内さんの決めで正解を上書き） */
export type MissOpts = { includeM?: boolean; drop?: string | null; tags?: ReadonlyArray<string>; owner?: OwnerAccept | null; /** 2026-12-24 W2: 直し済みの印（外れから外さない・札で分けて数える） */ fixed?: FixedMark | null };
/**
 * 2026-12-24 W2（統括役 12/24「直し済み 6番は外れから外すのでなく、別の札で数える（直す前の番であることが分かる形）・測りの揺れ 4番は drop（理由つき）」・W1 の型 I・N・AB の読み）:
 *   read の fixed＝{ fix: 直した部品（スイッチの名か commit の頭）, why: 何をいつ直したか }。外れの問題のまま札 FIXED_TAG と「直し:<fix>」を付ける
 *   （毎晩の比べ realmiss-compare は SPLIT_TAGS で分けて出す＝直す前の番の動きが今夜の on の組の効き目に混ざらない）。drop と一緒には使わない（済みは外さない）
 */
export type FixedMark = { fix: string; why: string };
export const FIXED_TAG = "直し済み（直す前の番）";
const FIX_LABEL_RE = /^(?:[A-Z][A-Z0-9_]{2,}|[0-9a-f]{7,12})$/;
/** read の fixed の欄（fix がスイッチの名か commit の頭・why が空でない時だけ） */
export function fixedMarkOf(note: { fixed?: unknown } | null | undefined): FixedMark | null {
  const f = note?.fixed as { fix?: unknown; why?: unknown } | null | undefined;
  const fix = String(f?.fix ?? "").trim(), why = String(f?.why ?? "").trim();
  return FIX_LABEL_RE.test(fix) && why ? { fix, why } : null;
}
/** read の fixed の欄の誤り（無ければ null）: 形が違う・drop と一緒（済みは外れから外さない） */
export function fixedNoteProblem(note: { decision?: unknown; fixed?: unknown } | null | undefined): string | null {
  if (!note || note.fixed === undefined) return null;
  if (!fixedMarkOf(note)) return "fixed は { fix: スイッチの名か commit の頭, why: 何をいつ直したか } の両方が要る";
  if (note.decision === "drop") return "fixed（直し済み）は drop と一緒に使わない（済みは外れから外さず札で数える）";
  return null;
}
/**
 * 2026-12-23 W2（統括役 12/23「試験の正解は竹内さんの決め（P1）に合わせる・スタッフの一手が決めと違う番は決めの方を正解に」・#1415 の正解の根拠の KB と同じ考え）:
 *   実物 22252（q778・会話 58c6fcc5）: スタッフ（従業員）は物件番号を聞いて AIX【条件ヒアリング】、竹内さんの決め b13a287b は AIX【物件確認した】。
 *   表の正解はスタッフの道で作るので、決めの直し（FIRST_CONTACT_SNS_DETAIL_CHECK）が当たっても外れに数えた。→ 型の字のファイルの read に accept・kb を書いた番は決めの道を正解にする。
 *   kb は KB の id 頭8字（札「決め:<kb>」にもする）。スタッフの道は表の staff のまま残す（何と違ったかを見える形に）
 */
export type OwnerAccept = { accept: ReadonlyArray<string>; kb: string; why?: string; /** 2026-12-23 W2: 決めが2つ以上の番の1つずつの id（kb は「,」でつないだ字） */ kbs?: ReadonlyArray<string>;
  /** 2026-12-24 W2（統括役 12/24・決め 5cb26143「AIX→返信の2つ」）: 組の後の手（決めで正解の手の後に一緒に要る返信）。
   *  accept は「どれか1つで合格」なので、組の後の手を accept に入れると、それだけの答え（本番の AI の外れそのもの）が合格になる。
   *  → accept は最初の手だけ・組の後の手は pair に書く＝言ってはいけない側に入れない・それだけでは外れのまま（後の手は spec の asks の約束で見る） */
  pair?: ReadonlyArray<string> };
export const OWNER_KB_RE = /^[0-9a-f]{8}$/;
/**
 * 正解を上書きする決め（read の欄）。accept が空・kb が id 頭8字でない物は使わない（null）。
 * 2026-12-23 W2（統括役 12/23「q680 は探している番の決めと見積の依頼の決めの KB id を必ず欄の kb に」）: kb は id 頭8字を「,」でつないだ字か配列でもよい
 *   （1つでも id 頭8字でなければ使わない）。札「決め:<id>」は1つずつ付ける
 */
export function ownerAcceptOf(note: { accept?: unknown; kb?: unknown; why?: unknown; pair?: unknown } | null | undefined): OwnerAccept | null {
  const accept = arr(note?.accept).map(String).map((x) => x.trim()).filter(Boolean);
  const raw = note?.kb;
  const kbs = uniq((Array.isArray(raw) ? raw.map(String) : String(raw ?? "").split(",")).map((x) => x.trim()).filter(Boolean));
  if (!accept.length || !kbs.length || !kbs.every((k) => OWNER_KB_RE.test(k))) return null;
  const pair = uniq(arr(note?.pair).map(String).map((x) => x.trim()).filter(Boolean)).filter((x) => !accept.includes(x));
  return { accept: uniq(accept), kb: kbs.join(","), kbs, why: typeof note?.why === "string" ? note.why : undefined, ...(pair.length ? { pair } : {}) };
}
/** 上書きの決めの KB id（1つずつ） */
export const ownerKbsOf = (o: OwnerAccept): string[] => [...(o.kbs ?? o.kb.split(","))];
/**
 * 2026-12-23 W2: 決めで正解を上書きする番（read の accept・kb）が、作り直した表でどうなったか（表の窓の ownerOutcome に書く）。
 *   表に行が無い番（決めの道が AI の道と同じ＝同じ符号・数えない番・合っていた番）も理由を残す＝試験が「read・spec・表」の3つを作り直した後も確かめられる
 *   （統括役 12/23 の見張りの付け直しで #19198・#19520 は数えない番 staff_only_turn に移った）
 */
export function ownerOutcomeOf(c: TurnClassLite | undefined, o: { skip: string } | { spec: unknown } | null): string {
  if (!c) return "窓に無い";
  if (c.skip) return `数えない（${c.skip}）`;
  if (o && "spec" in o) return "表の行"; // 2026-12-24 W2: 合っていた番でも決めで外れ（OWNER_FLIP_TAG）なら表の行
  if (!c.cause) return "合っていた番";
  return o && "skip" in o ? `外す: ${o.skip}` : "表の行";
}
export function missSkipReason(r: RealmissRow, c: TurnClassLite, type: string, opts: MissOpts = {}): string | null {
  if (c.skip === "test") return SKIP.test;
  if (c.skip === "post_apply" || c.skip === "out_of_scope" || outOfScopeScene(r)) return SKIP.post;
  // 2026-12-24 W2（統括役 12/24「保留の問題の正解を決めに」）: 合っていた番（cause なし）でも read に決めの上書きがあれば先へ（AI の道が決めの外なら「決めで外れ」）
  if (c.skip || (!c.cause && !opts.owner)) return SKIP.notMiss;
  const texts = textsOf(r.staff_texts).join("\n");
  if (POST_APPLY_TEXT_RE.test(texts.normalize("NFKC"))) return SKIP.post;
  if (greetingOnlyFirstSend(r)) return SKIP.greetingOnly;
  const vd = r.verdict_detail ?? {};
  const staffOnly = nonName((vd.facts as { staffOnly?: unknown } | undefined)?.staffOnly);
  const route = burstRouteOf(r) ?? c.staffRoute;
  if (type === "S" || (staffOnly.length && route === "reply")) return SKIP.staffOnly;
  if (type === "M" && !opts.includeM) return SKIP.laterAix;
  if (type === "?") return SKIP.unsure;
  // 2026-12-24 W2（統括役 12/24・型なしの読み）: 返信の番なのに下書きが空＝AI の約束（2段）が見えず、AI の道は「返信」とだけ数えられて偽の外れになる
  //   （30日の外れ 161 のうち4番: #22615・#23717 はブレインが持ち込みの確認＋見積の約束を決めていた・#23263・#24873 は判断も無い）。表では数えない（毎日の見張りの物差しは触らない）。
  //   AIX の番（aiRoute aix）は下書きが無いのが普通なので外さない。見張りが下書きの約束（draft_acts）を記録した番は約束が見えるので外さない（実物4番はどれも draft_acts が無い）
  if (c.aiRoute === "reply" && !String(r.draft_last ?? "").trim() && actsField(vd, "draft_acts") === null) return SKIP.noDraft;
  return null;
}

export type TableSpec = {
  conv: string; at: string; type: string; accept: string[]; mustNot: string[]; why: string; tags: string[]; stage: "draft"; source: string; addedBy: string;
  /** 作った見張りの番（line_watch_turns.id）＝作り直しの時に同じ番の問題を当てる */
  watch: number;
};
/** burstMoved: まとまりの道が本番の物差し（classifyTurn・まとまりの外の AIX も数える）と違う番 */
export type TableMeta = { watchId: number; kind: "miss" | "guard"; scene: string; missType: string; aiCodes: string[]; staffCodes: string[]; writer: "takeuchi" | "employee"; staffOnlyAix: boolean; burstMoved: boolean; ownerAccept?: string[]; ownerKb?: string; /** 2026-12-24 W2: 組の後の手（read の pair） */ ownerPair?: string[]; /** 2026-12-24 W2: 直し済みの印の部品 */ fixed?: string };
/** 竹内さんの決めで正解を上書きした番の札（決め:<kb> と一緒に付ける） */
export const OWNER_ACCEPT_TAG = "正解:竹内さんの決め";
/**
 * 2026-12-24 W2（統括役 12/24・竹内さんの決め 470df100「刺さっていない保留は引き続き新着で〜お送りの一言を付ける」）:
 *   見張りでは AI とスタッフが同じ道（合っていた番＝守りの候補）でも、決めの道が AI の道と違う番は決めで外れ（例 #19240 q674: 社員も AI も受け止めだけ・決めは新着の一言＝2段:pickup）。
 *   形は上の上書きの逆向き（スタッフの外れを決めが認める＝外す ⇔ スタッフの一致を決めが認めない＝外れにする）。守りの候補からは外す（守りの accept はスタッフの道のため）
 */
export const OWNER_FLIP_TAG = "決めで外れ（見張りでは合っていた番）";
export const TABLE_SOURCE = "本物の外れの表（line_watch_turns・scripts/realmiss-table-build.ts）";
/** 札（spec.json の tags）。期間ごと: realmiss-<窓>・guard-<窓> */
export function tableTag(kind: "miss" | "guard", windowKey: string): string { return `${kind === "miss" ? "realmiss" : "guard"}-${windowKey}`; }

const atOf = (r: RealmissRow) => String(r.customer_last_at || r.customer_turn_at);
/** 外れの番 → 問題の正解（作れない時は理由） */
export function missSpecOf(r: RealmissRow, c: TurnClassLite, type: string, windowKey: string, opts: MissOpts = {}): { spec: TableSpec; meta: TableMeta } | { skip: string } {
  const why0 = missSkipReason(r, c, type, opts);
  if (why0) return { skip: why0 };
  if (opts.drop) return { skip: `${SKIP.readDrop}: ${opts.drop}` };
  const staffRoute = burstRouteOf(r) ?? c.staffRoute;
  if (!staffRoute) return { skip: SKIP.noAccept };
  const burstMoved = staffRoute !== c.staffRoute;
  const staffAccept = staffCodesOf(r, staffRoute);
  if (!staffAccept.length) return { skip: SKIP.noAccept };
  const owner = opts.owner ? ownerAcceptOf(opts.owner) : null;
  const accept = owner ? [...owner.accept] : staffAccept;
  const ai = aiCodesOf(r, c.aiRoute);
  // 2026-12-24 W2（統括役 12/24「表の4行は、決めに合わせて」・決め 5cb26143／ebf25577・9c749549）: 言ってはいけない側に入れない物が2つ
  //   ① 組の後の手（read の pair）: q587 #22160 は決めが AIX【待ち合わせ】→ その後の返信で見積書の約束。AI の 2段:estimate は組の後の手（言ってはいけないではない）だが、
  //      それだけでは最初の手（AIX）が無い＝外れのまま
  //   ② 正解がピッカーまでの符号（AIX:property_check_result/<ピッカー>）の時の AI の族の符号: 見張りの行は AI のピッカーを持たない（brain_action だけ）ので、
  //      族（AIX:property_check_result）を言ってはいけない側に入れると、正しいピッカーの答えも止まる。族だけでは正解に当たらない（試験の codeMatches と同じ）＝外れのまま
  //   外れかどうかは「AI の符号が全部 正解の中か」で決める（①②が無い番は言ってはいけない側が空かと同じ）
  const ownerPair = owner?.pair ?? [];
  const pickerOf = (x: string) => accept.some((a) => a.startsWith(`${x}/`));
  const mustNot = ai.filter((x) => !accept.includes(x) && !ownerPair.includes(x) && !pickerOf(x));
  // 道の符号が同じ: まとまりで見て道が動いた番・まとまりの後の AIX で約束を果たした番は「まとまりで一致」、それ以外は中身だけの外れ
  if (ai.every((x) => accept.includes(x))) return { skip: !owner && (burstMoved || accept.length > staffCodesBurstOnly(r, staffRoute).length) ? SKIP.burstSame : SKIP.sameCode };
  const vd = r.verdict_detail ?? {};
  const staffOnlyAix = staffRoute === "aix" && nonName((vd.facts as { staffOnly?: unknown } | undefined)?.staffOnly).length > 0;
  const writer: TableMeta["writer"] = c.writerTakeuchi ? "takeuchi" : "employee";
  const pair = `${c.aiRoute === "aix" ? "AIX" : "返信"}→${staffRoute === "aix" ? "AIX" : "返信"}`;
  const tags = [tableTag("miss", windowKey), `外れ:${pair}`, `型:${type || "-"}`, writer === "takeuchi" ? "書き手:竹内さん" : "書き手:従業員", ...(staffOnlyAix ? ["スタッフだけ:AIX"] : []), ...(burstMoved ? ["まとまりで道が動いた"] : []),
    ...(type === "M" ? ["型M"] : []), ...(mustNot.some((x) => x.startsWith("2段:")) ? [MUSTNOT_PROMISE_TAG] : []), ...(owner ? [...ownerKbsOf(owner).map((k) => `決め:${k}`), OWNER_ACCEPT_TAG] : []), ...(owner && !c.cause ? [OWNER_FLIP_TAG] : []),
    ...(opts.fixed ? [FIXED_TAG, `直し:${opts.fixed.fix}`] : []), ...(opts.tags ?? [])];
  const main = staffAccept.filter((x) => !x.startsWith("2段") || (staffRoute === "reply" && replyCodesOfRow(r).includes(x)));
  // 2026-12-24 W1（統括役 12/24・決め 9391e150）: 決めで外した約束（言ってはいけない側）を「も可」と書かない（#19605 q719 の why が「2段:check も可」と言ってはいけない 2段:check で食い違っていた）
  const extra = staffAccept.filter((x) => !main.includes(x) && accept.includes(x));
  // 2026-12-24 W1（統括役 12/24・q792 #22018 決め f86ec2de）: 決めの正解がスタッフの一手も残す番（見送り＋他を頼む＝スタッフの探す約束も正解）は、why に「残した一手」と「足した決めの道」を両方書く（W2 の組の文はその前にそのまま）
  const ownerKept = owner ? main.filter((x) => accept.includes(x)) : [];
  const ownerAdded = owner ? accept.filter((x) => !staffAccept.includes(x)) : [];
  const why = `本物の外れ（見張り #${r.id}・${r.scene_key || "場面なし"}）: 本番の AI は ${ai.join("・")}、スタッフは返事のまとまりで ${main.join("・") || "返信"}${extra.length ? `（その AIX を果たす約束 ${extra.join("・")} も可）` : ""}。道だけを見る（言葉の採点なし）${owner ? `。正解は竹内さんの決め ${ownerKbsOf(owner).join("・")} の ${accept.join("・")}${ownerPair.length ? `（組: その後の返信で ${ownerPair.join("・")}＝それだけでは足りない）` : ""}（${ownerKept.length && ownerAdded.length ? `スタッフの一手 ${ownerKept.join("・")} は残し、決めの ${ownerAdded.join("・")} を足した` : "スタッフの一手と決めが違う番＝決めを正解に"}）` : ""}`;
  return { spec: { conv: r.conversation_id, at: atOf(r), watch: r.id, type: "本物の外れ", accept, mustNot, why, tags, stage: "draft", source: TABLE_SOURCE, addedBy: "W2 realmiss-table-build" }, meta: { watchId: r.id, kind: "miss", scene: r.scene_key || "場面なし", missType: type || "-", aiCodes: ai, staffCodes: staffAccept, writer, staffOnlyAix, burstMoved, ...(owner ? { ownerAccept: accept, ownerKb: owner.kb, ...(ownerPair.length ? { ownerPair: [...ownerPair] } : {}) } : {}), ...(opts.fixed ? { fixed: opts.fixed.fix } : {}) } };
}
/** まとまりの送信だけの符号（まとまりの後に果たした約束を足す前） */
function staffCodesBurstOnly(r: RealmissRow, staffRoute: "reply" | "aix"): string[] {
  if (staffRoute === "aix") { const aix = staffAixTypesOf(r, "burst").map(aixCodeOf).filter((x): x is string => !!x); return uniq([...aix, ...aix.map(fulfilCodeOf).filter((x): x is string => !!x)]); }
  return replyCodesOfRow(r);
}
/** 返信の番のまとまりの言った事の符号 */
function replyCodesOfRow(r: RealmissRow): string[] {
  const acts = actsField(r.verdict_detail ?? {}, "staff_acts") ?? [...staffActsOf(staffTextsOf(r).filter(inBurst).map((t) => t.text).join("\n"))];
  return replyCodesOf(acts);
}
/** 守りの番（合っていた番）→ 問題の正解。本番の AI の道がスタッフの符号に入っていた番だけ */
export function guardSpecOf(r: RealmissRow, c: TurnClassLite, windowKey: string): { spec: TableSpec; meta: TableMeta } | { skip: string } {
  if (c.skip === "test") return { skip: SKIP.test };
  if (c.skip === "post_apply" || c.skip === "out_of_scope" || outOfScopeScene(r)) return { skip: SKIP.post };
  if (c.skip || c.cause || !c.staffRoute) return { skip: SKIP.notMiss };
  if (POST_APPLY_TEXT_RE.test(textsOf(r.staff_texts).join("\n").normalize("NFKC"))) return { skip: SKIP.post };
  if (greetingOnlyFirstSend(r)) return { skip: SKIP.greetingOnly };
  const vd = r.verdict_detail ?? {};
  const route = burstRouteOf(r) ?? c.staffRoute;
  if (nonName((vd.facts as { staffOnly?: unknown } | undefined)?.staffOnly).length && route === "reply") return { skip: SKIP.staffOnly };
  if (c.aiRoute === "reply" && route === "aix" && r.verdict !== null && /^(?:same|same_meaning)$/.test(String(r.verdict)) && !/^(?:aix_|two_stage_)/.test(String(vd.reason ?? ""))) return { skip: SKIP.guardLaterAix };
  const accept = staffCodesOf(r, route);
  if (!accept.length) return { skip: SKIP.noAccept };
  const ai = aiCodesOf(r, c.aiRoute);
  if (!ai.some((x) => accept.includes(x))) return { skip: SKIP.guardCodeDiff };
  const writer: TableMeta["writer"] = c.writerTakeuchi ? "takeuchi" : "employee";
  const burstMoved = route !== c.staffRoute;
  const tags = [tableTag("guard", windowKey), `守り:${route === "aix" ? "AIX" : "返信"}`, writer === "takeuchi" ? "書き手:竹内さん" : "書き手:従業員", ...(burstMoved ? ["まとまりで道が動いた"] : [])];
  const why = `守りの番（見張り #${r.id}・${r.scene_key || "場面なし"}）: 本番の AI もスタッフ（返事のまとまり）も ${ai.filter((x) => accept.includes(x)).join("・")}＝合っていた番。悪くならないかを見る（道だけ）`;
  return { spec: { conv: r.conversation_id, at: atOf(r), watch: r.id, type: "守り", accept, mustNot: [], why, tags, stage: "draft", source: TABLE_SOURCE, addedBy: "W2 realmiss-table-build" }, meta: { watchId: r.id, kind: "guard", scene: r.scene_key || "場面なし", missType: "-", aiCodes: ai, staffCodes: accept, writer, staffOnlyAix: false, burstMoved } };
}

/**
 * 守りの番を場面（scene_key）ごとに偏らないように選ぶ（決まった順・同じ入力なら同じ答え）。
 *   場面の名前の順に1番ずつ回す。場面の中は 道の符号（返信／2段／AIX）ごとに回し、同じ符号の中は時刻の順に均して取る。
 *   同じ会話はまず perConv まで。それで n に届かない時だけ、1つずつ緩めて残りから取る（緩めた分は後ろに並ぶ）
 */
export function pickGuards<T extends { conv: string; at: string; scene: string; code: string }>(cands: ReadonlyArray<T>, n: number, perConv = 2): T[] {
  const byScene = new Map<string, T[]>();
  for (const c of cands) byScene.set(c.scene, [...(byScene.get(c.scene) ?? []), c]);
  const queues = [...byScene.keys()].sort().map((k) => {
    const xs = byScene.get(k)!.slice().sort((a, b) => a.at.localeCompare(b.at));
    const byCode = new Map<string, T[]>();
    for (const x of xs) byCode.set(x.code, [...(byCode.get(x.code) ?? []), x]);
    // 符号ごとに時刻の真ん中から外へ（同じ日に寄らない）→ 符号を回して1列に
    const lanes = [...byCode.keys()].sort().map((c) => spread(byCode.get(c)!));
    const out: T[] = [];
    for (let i = 0; out.length < xs.length; i++) for (const l of lanes) if (i < l.length) out.push(l[i]);
    return out;
  });
  const picked: T[] = [], convN = new Map<string, number>();
  let cap = Math.max(1, perConv);
  while (picked.length < n) {
    let any = false;
    for (const q of queues) {
      const i = q.findIndex((x) => (convN.get(x.conv) ?? 0) < cap);
      if (i < 0) continue;
      const [x] = q.splice(i, 1);
      picked.push(x); convN.set(x.conv, (convN.get(x.conv) ?? 0) + 1); any = true;
      if (picked.length >= n) break;
    }
    if (!any) { if (queues.every((q) => !q.length)) break; cap++; }
  }
  return picked;
}
/** 時刻の順の列を、真ん中・端・その間…の順に並べ直す（少なく取っても期間に均す） */
export function spread<T>(xs: ReadonlyArray<T>): T[] {
  if (xs.length <= 2) return xs.slice();
  const out: T[] = [], seen = new Set<number>();
  for (let parts = 1; out.length < xs.length; parts *= 2) {
    for (let k = 0; k <= parts; k++) {
      const i = Math.round((k * (xs.length - 1)) / parts);
      if (!seen.has(i)) { seen.add(i); out.push(xs[i]); }
    }
  }
  return out;
}

/** 問題がどの見張りの番から作られたか（新しい物は spec.watch・前の物は why の「見張り #<id>」） */
export function watchIdOfSpec(s: { watch?: unknown; why?: unknown }): number | null {
  if (typeof s.watch === "number" && Number.isFinite(s.watch)) return s.watch;
  const m = String(s.why ?? "").match(/見張り #(\d+)/);
  return m ? Number(m[1]) : null;
}
/**
 * 表の番ごとに、もう試験にある問題の id を当てる（同じ id を2つの番に当てない）。
 *   ①この作りの問題で同じ見張りの番（watch）から作った物 ②無ければ同じ会話・10分以内で一番近い物（他の番から作ったこの作りの問題・もう当てた id は使わない）
 *   並びの先（外れ→守りの順）が先に取る
 *   2027-01-02 作業員W1（#2256 の子・統括役の決め #2254「使い回しも切れの一致を見るように直す」）: o.refuse が訳を返した候補は使い回さない
 *     （自分の問題なら近い問題へ・近い問題なら次に近い問題へ・無ければ null＝新しく作る側）。訳は o.onRefuse へ（数える）。o が無ければ今までと同じ。
 *     決め（切れの一致・資料の読み・自分の問題は断らない）は scripts/lib/realmiss-reuse-check.ts
 */
export type ReuseRefuse<T> = (it: T, s: { id: string; conv: string; at: string }, own: boolean) => string | null;
export function assignExisting<T extends { watchId: number; conv: string; ats: ReadonlyArray<string> }>(
  items: ReadonlyArray<T>, spec: ReadonlyArray<{ id: string; conv: string; at: string; watch?: unknown; why?: unknown }>, isMine: (s: { id: string }) => boolean, windowMs = 10 * 60_000,
  o: { refuse?: ReuseRefuse<T>; onRefuse?: (r: { index: number; id: string; own: boolean; why: string }) => void } = {},
): Array<{ id: string; mine: boolean } | null> {
  const mineByWatch = new Map<number, string>();
  for (const s of spec) { if (!isMine(s)) continue; const w = watchIdOfSpec(s); if (w !== null && !mineByWatch.has(w)) mineByWatch.set(w, s.id); }
  const specById = new Map(spec.map((s) => [s.id, s]));
  const watchesInTable = new Set(items.map((x) => x.watchId));
  const claimed = new Set<string>();
  return items.map((it, index) => {
    const refused = new Set<string>();
    const refuseWhy = (id: string, own: boolean): string | null => {
      const s = specById.get(id);
      const why = o.refuse && s ? o.refuse(it, s, own) : null;
      if (why) { refused.add(id); o.onRefuse?.({ index, id, own, why }); }
      return why;
    };
    const own = mineByWatch.get(it.watchId);
    if (own && !claimed.has(own) && !refuseWhy(own, true)) { claimed.add(own); return { id: own, mine: true }; }
    const pool = spec.filter((s) => !claimed.has(s.id) && !(isMine(s) && (() => { const w = watchIdOfSpec(s); return w !== null && w !== it.watchId && watchesInTable.has(w); })()));
    for (;;) {
      const near = existingIdNear(pool.filter((s) => !refused.has(s.id)), it.conv, it.ats, windowMs);
      if (!near) return null;
      if (refuseWhy(near.id, near.id === own)) continue;
      claimed.add(near.id);
      return { id: near.id, mine: isMine({ id: near.id }) };
    }
  });
}
/** 試験にもうある番（同じ会話・10分以内）→ その id（無ければ null） */
export function existingIdNear(spec: ReadonlyArray<{ id: string; conv: string; at: string }>, conv: string, ats: ReadonlyArray<string>, windowMs = 10 * 60_000): { id: string; deltaMs: number } | null {
  let best: { id: string; deltaMs: number } | null = null;
  for (const s of spec) {
    if (s.conv !== conv) continue;
    for (const a of ats) {
      const d = Math.abs(Date.parse(s.at) - Date.parse(a));
      if (Number.isFinite(d) && d <= windowMs && (!best || d < best.deltaMs)) best = { id: s.id, deltaMs: d };
    }
  }
  return best;
}

/**
 * 作った問題に個人の値が残っていないか（理由・無ければ null）。伏せた後の文（会話の写し・お客様の文・スタッフの文）だけを見る。
 *   ①携帯の番号・生年月日の値・メール・記入済みの申込フォーム（test-pii-guard.piiValueSignal）②お客様の名前そのもの（2字以上・英字は3字以上）
 */
export function problemPiiLeft(p: { context?: ReadonlyArray<{ t?: string | null }>; customer?: string | null; staffText?: string | null }, names: ReadonlyArray<string | null | undefined> = []): string | null {
  // 伏せた印（maskExamText のメールの置き換え yuma@example.com）は個人の値ではない
  const texts = [...(p.context ?? []).map((m) => String(m.t ?? "")), String(p.customer ?? ""), String(p.staffText ?? "")].map((s) => s.split("yuma@example.com").join("（メール）"));
  for (const t of texts) { const sig = piiValueSignal(t); if (sig) return sig; }
  const ns = uniq(names.map((x) => String(x ?? "").normalize("NFKC").trim()).filter((x) => (/^[\x00-\x7f]+$/.test(x) ? x.length >= 3 : x.length >= 2)).filter((x) => x !== "YUMA" && !/^(?:お客様|様|さん)$/.test(x)));
  for (const t of texts) {
    const tn = t.normalize("NFKC");
    for (const nm of ns) {
      if (/^[\x00-\x7f]+$/.test(nm) ? new RegExp(`(^|[^A-Za-z0-9])${nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9]|$)`, "i").test(tn) : tn.includes(nm)) return "お客様の名前";
    }
  }
  return null;
}

/** 外す理由ごとの数（理由 → 数・出た順） */
export function tallyReasons(xs: ReadonlyArray<string>): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m];
}

/** 2027-01-01 統括役（#1428 ②・#2182 ④・#2160）: 表の窓を毎朝ずらす（realmiss-table-build --roll）。
 *  なぜ: 表を作る台本は窓を手で決める1回の作りで、12/02〜12/19 の1窓のまま、12/20〜12/31 の本物の外れ 63番が試験に0問だった
 *  （#1428 ②「新しい候補を足すか」の統括役の決め待ち・流れの点検の赤 #2160 も 15時間動かなかった）＝外れ→問題が輪になっていなかった。
 *  形（繰り返し）: 前の窓の until の翌日〜今日（JST）の settleDays+1 日前。見張りの判定（verdict）がそろうまで settleDays 日待つ
 *  （12/30・12/31 は年末で判定の無い番が4つ残った＝判定前の番を窓に入れると、後で判定が付いても二度と表に入らない）。
 *  分かれ道: 表に窓が無い（最初の窓は --since・--until で決める）・日が minDays に足りない → 足さない（理由を返す＝朝の束は何もせず次の朝に回す）。
 *  読めない until（形の違う字・無い）は数えない */
export const ROLL_SETTLE_DAYS = 2;
export const ROLL_MIN_DAYS = 3;
export type RollWindow = { since: string; until: string } | { since: null; why: string };
const ROLL_DAY_MS = 86_400_000;
const rollYmdOk = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00Z`); // 月13・日40 は NaN（toISOString は投げる）＝読めない字
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s;
};
const rollYmdAdd = (s: string, days: number) => new Date(Date.parse(`${s}T00:00:00Z`) + days * ROLL_DAY_MS).toISOString().slice(0, 10);
export function rollWindowOf(windows: Readonly<Record<string, { until?: unknown } | null | undefined>> | null | undefined, todayJst: string, o: { settleDays?: number; minDays?: number } = {}): RollWindow {
  if (!rollYmdOk(todayJst)) return { since: null, why: `今日の日付が読めない（${todayJst}）` };
  const settle = Math.max(0, Math.floor(o.settleDays ?? ROLL_SETTLE_DAYS)), minDays = Math.max(1, Math.floor(o.minDays ?? ROLL_MIN_DAYS));
  const untils = Object.values(windows ?? {}).map((w) => w?.until).filter(rollYmdOk).sort();
  if (!untils.length) return { since: null, why: "表に窓が無い（最初の窓は --since・--until で決める）" };
  const since = rollYmdAdd(untils[untils.length - 1], 1), until = rollYmdAdd(todayJst, -(settle + 1));
  const days = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / ROLL_DAY_MS) + 1;
  if (days < minDays) return { since: null, why: `足す窓なし: 前の窓の翌日 ${since}〜判定がそろった日 ${until} は ${Math.max(0, days)}日（${minDays}日に足りない）＝次の朝に回す` };
  return { since, until };
}
