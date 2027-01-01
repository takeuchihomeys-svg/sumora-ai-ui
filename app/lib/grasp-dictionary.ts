// app/lib/grasp-dictionary.ts — 判断の記録（brain_decision_logs.digest）の欄の辞書と、その時の把握（grasp）を作る所（台帳 #1769・柱1・柱5・純関数・LLM 0・DB 0）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「バックデータをちゃんと整える形で」・統括役 12/26 0時台の頼み #1769「① digest を書いている所から欄を全部出す（LLM 0）
//   ② 欄ごとに意味・値の例・出どころ・読む所（ブレイン・見張り・監査のどれが読むか）③ grasp には辞書の名前で入れる（本文・名前は入れない）」・
//   KB c464b0ad（把握＝その時の 今の状況・お客様の気持ちと温度・手元にある物 を番の id で backdata の grasp に）・a32945e2（digest の短い欄の辞書を版つきで））:
//   理解の書面 ① 形: 辞書＝表（欄ごとに1行）。grasp は順に行う手（表の行ごとに: 送信の時刻と束の最初の時刻 → その会話の判断の記録から「束のお客様の通を読んだ・
//      送信より前に作られた」一番新しい行を選ぶ → 辞書で grasp に入れる欄だけを辞書の名前で写す）。分かれ道は1つ（判断が無い番＝grasp は null・理由を5つに分けて数える）。
//      どちらも同じ行の書き込みに合流する。
//   ② 前提: 入口＝表の行（送信の時刻・turn_at＝束の最初）と判断の記録（digest は 9/13 18:32 JST から・analyzed_msg_ts＝判断が読んだ最後のお客様の通の時刻）。
//      （turn_at の正本は app/lib/conductor-turn-vectors.ts の TurnVectorRow・ここは同じ列の言い方・2027-01-02 #2252）
//      例外: digest の始まりより前の番（before_digest）／束を読んだ判断が送信の後にしか無い番（late＝竹内さんは見ていない・送信を読んだかもしれない＝入れない）／
//      前の束の判断だけ（stale・入れない）／判断が無い番（none）／送信の通が見つからない（no_send）／欄の値が null（入れない・aix だけは null＝返信）／
//      本文・名前を持つ欄（q・li・dir・prop・concern の語・ta の物件 等）は入れない（数か札の部分だけ）。
//   ③ 入れ物: conductor_turn_vectors.grasp（jsonb・NULL 可・統括役が足した列）と、この辞書（版 GRASP_DICT_VERSION）。辞書に無い欄を書く所が増えたら試験
//      （app/lib/__tests__/grasp-dictionary.test.ts が DIGEST_WRITERS を走査）が止める。同じ鍵を別の意味で書く所（衝突）も試験が止める（clash に書いた物だけ通す）。
//   ④ 言い直し: 「竹内さんが送る前に、ブレインがその番のお客様の通を読んで持っていた把握（今の状況・気持ちと温度・手元にある物）を、決まった名前の札だけで表の行に写す。
//      名前と意味は1つの辞書に置き、辞書に無い欄が増えたら試験で止める」。
//   数の出どころ: seen・since は 12/26 01時の brain_decision_logs（値が null の番は数えない・since は欄が最初に出た判断の日 UTC）。
//     reads・files は 12/26 01時の走査（鍵の名前が出るファイルの種類・書く所は除いた目安。"-"＝どこにも出ない＝書くだけ）。
//   版を上げる時: grasp に入れる欄・名前・取り出し方を変えたら GRASP_DICT_VERSION を上げる（表の backdata_src が変わり、埋める台本が埋め直す）。
import type { GraspLeaf } from "./grasp-linkage";

export const GRASP_DICT_VERSION = "grasp-dict@1";
/** 本番の判断の記録に digest が入り始めた時刻（2層ブレイン・これより前の番は grasp を作れない） */
export const DIGEST_SINCE = "2026-09-13T09:32:57Z";

/** 値の形: label＝札1つ・labels＝札の並び・code＝札を | などでつないだ短い形・number・flag・object＝物・text＝文（本文・名前を含みうる）・time＝時刻 */
export type DigestKind = "label" | "labels" | "code" | "number" | "flag" | "object" | "text" | "time";
/** grasp に: in＝そのまま入れる・part＝札・数の部分だけ入れる（pick）・out＝入れない（why） */
export type GraspUse = "in" | "part" | "out";
export type DigestField = {
  /** digest の鍵 */ key: string;
  /** 辞書の名前（grasp の f の鍵・snake_case） */ name: string;
  /** 日本語の短い名前 */ ja: string;
  kind: DigestKind;
  grasp: GraspUse;
  /** 把握の葉（grasp-linkage の12の葉・当たる物だけ） */ leaf?: GraspLeaf;
  /** 何を表すか（形の説明も） */ meaning: string;
  /** 値の例（札だけ・本文や名前は書かない） */ values?: string;
  /** 2026-12-31 #2148: 値の全部（組・任意の欄）。values（値の例）とは別に、作る所に決まった組がある札1つの欄だけが持つ。組の外の札＝辞書に無い札 */ set?: readonly string[];
  /** 2026-12-31 #2148: 組の正本の場所（ファイルと名前・試験がその字と突き合わせる） */ setFrom?: string;
  /** 2026-12-31 #2147: 旧の札（任意の欄・組のある欄だけ）。前に作る所が出していて今は出さない札（昔の番にだけ残る）。数えは辞書に無い札に入れず「旧の札」に分ける */ setOld?: readonly string[];
  /** 2026-12-31 #2147: 作る所が札を切る字数（任意の欄・組のある欄だけ）。組の札がこれより長いと切れた字が残る＝数えは、その字数の頭が組の札1つだけに当たる時、その札に寄せる */ setCap?: number;
  /** 出どころ（meta の欄・作る関数） */ from: string;
  /** 本番で最初に出た日（UTC・コードだけの欄は「コード」） */ since: string;
  /** 本番で値があった判断の数（12/26 01時・0＝本番に出ていない） */ seen: number;
  /** 読む所の種類（目安） */ reads: string;
  /** 読む主なファイル（3つまで・s: は scripts・api: は app/api） */ files?: string;
  /** grasp に入れない・部分だけの理由 */ why?: string;
  /** 意味・値で確かめていない所 */ unclear?: string;
  /** 同じ鍵を別の意味で書く所（衝突） */ clash?: string;
  /** null の時に入れる値（aix は null＝返信） */ nullAs?: string;
  /** part の取り出し方（札・数だけを返す・取れなければ null） */ pick?: (v: unknown) => unknown;
};

// ─── 取り出しの部品（どれも札・数だけを返す） ─────────────────────────
const strOf = (v: unknown, max = 80): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && Array.from(t).length <= max ? t : null;
};
const asciiOf = (v: unknown, max = 100): string | null => { const t = strOf(v, max); return t && /^[\x20-\x7E]+$/.test(t) ? t : null; };
/** | でつないだ短い形の頭 n 個（1つでも長すぎる部分があれば null） */
const headParts = (v: unknown, n: number, maxPart = 24, sep = "|"): string | null => {
  const t = strOf(v, 300);
  if (!t) return null;
  const ps = t.split(sep).slice(0, n);
  return ps.every((p) => Array.from(p).length <= maxPart) ? ps.join(sep) : null;
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const numsOf = (v: unknown, keys: readonly string[]): Record<string, number | boolean> | null => {
  if (!isObj(v)) return null;
  const out: Record<string, number | boolean> = {};
  for (const k of keys) { const x = v[k]; if (typeof x === "number" && Number.isFinite(x)) out[k] = x; else if (typeof x === "boolean") out[k] = x; }
  return Object.keys(out).length ? out : null;
};
const labelsOfObj = (v: unknown, keys: readonly string[], max = 60): Record<string, string | number | boolean> => {
  const out: Record<string, string | number | boolean> = {};
  if (!isObj(v)) return out;
  for (const k of keys) {
    const x = v[k];
    if (typeof x === "boolean" || (typeof x === "number" && Number.isFinite(x))) out[k] = x;
    else { const s = strOf(x, max); if (s) out[k] = s; }
  }
  return out;
};
/** customer_concern.topic の12の話題（brain-core の出力の決まり） */
export const CONCERN_TOPICS: readonly string[] = ["階数", "築年数", "費用", "駅距離", "広さ", "日当たり", "審査", "騒音治安", "家族構成", "設備", "ペット駐車場", "時期"];
/**
 * 2026-12-31 作業員W2（台帳 #2148・統括役 12/31 13時台の OK「案A」）: お客様の意図の組（7つ）＝ブレインが出す customer_intent の全部。
 *   正本は app/lib/brain-core.ts の enum の門（CUSTOMER_INTENTS）と出力の型（SuggestedAixMeta の customer_intent）。values（値の例・6つ）は今まで通り（例に consultation が無いだけ）。
 *   組と正本・写し（scripts/lib/grasp-reread.ts の INTENT_LABELS・app/api/save-reply-example の CUSTOMER_INTENTS）の字の突き合わせは app/lib/__tests__/grasp-dictionary.test.ts。
 *   読む所は無い（辞書の関数は set を読まない＝grasp・select・数えの出す物は1字も変わらない・版 GRASP_DICT_VERSION も同じ）。毎朝の「辞書に無い札」の数えは #2148 の案B
 */
export const CUSTOMER_INTENT_SET: readonly string[] = ["question", "consultation", "desire", "decision", "positive", "negative", "chat"];
/**
 * 2026-12-31 作業員W2（台帳 #2147・統括役 12/31 14時台の OK）: お客様の気持ち（emo）の組（14）・旧の札（7）・作る所が切る字数（10）。
 *   正本は app/lib/customer-mindset.ts の MINDSET_STATES（12種）と mindsetEmotionLabel（不安ありの 審査の不安・先に取られる不安 は「(前向き)」付き）。
 *   辞書は customer-mindset を import しない（辞書を読む台本に重い import を持ち込まない）＝試験（app/lib/__tests__/grasp-dictionary.test.ts）が
 *   mindsetEmotionLabel の出す物の全部と、字数（mindsetEmotionLabel の slice・brain-layers の digest の emo）を字で突き合わせる。
 *   切れ: 先に取られる不安(前向き)（13字）は作る所で「先に取られる不安(前」に切れて残る（12/31 の本番の竹内さんの本線の番 728 のうち 5・直近14日 22番のうち 1）。
 *     数え（scripts/lib/grasp-hit.ts）は切れを組の札に寄せて別に数える。作る所の直しはブレインに届く字が変わる＝別の行 #2167（スイッチと晩の試験）。
 *   旧の札: 10/09 より前の旧の4択（前向き・普通・不安・冷めかけ＝customer-mood-flow の注記・本番の最後は 10/06）と、CUSTOMER_MINDSET=off の時の旧の7択
 *     （customer-mindset の LEGACY_EMOTION_CHOICES）のうち組に無い物。本番で 10/09 から 0 番。
 *   emoF（emotion_filled）には組を付けない: 作る所 customer-emotion-fill に言葉の仮の札（迷い・不安・乗り気でない・前向き）があり組が違う
 *     （12/31 の本番で札のある番 202 のうち切れ 3・直近14日 1 は控えるだけ）。values・GRASP_DICT_VERSION は今まで通り（辞書の関数は組を読まない）
 */
export const EMOTION_SET: readonly string[] = ["刺さっている", "興味が薄い", "急いでいる", "審査の不安", "先に取られる不安", "抑えたい", "安くしたい", "内覧したい", "時間が無い", "迷い", "不満・離れかけ", "普通の依頼", "審査の不安(前向き)", "先に取られる不安(前向き)"];
export const EMOTION_SET_OLD: readonly string[] = ["前向き", "普通", "不安", "冷めかけ", "不満", "急ぎ", "離れかけ"];
export const EMOTION_CAP = 10;

// ─── 辞書（108の欄・書く所ごと） ─────────────────────────────────
// 書く所: A＝app/lib/brain-layers.ts toFreshDigest／B＝app/lib/brain-core.ts の保存（cw・emoF・emoSrc）／C＝app/lib/brain-decision-ledger.ts brainDecisionDigestExtra／
//   D＝app/lib/turn-read.ts turnReadDigestExtra（TURN_READ）／E＝下書きの後（app/api/generate-reply rdir・rst・app/lib/conductor-replan-server rp）
export const DIGEST_FIELDS: readonly DigestField[] = [
  // ── A: 判断の要点（毎回） ──
  { key: "ts", name: "msg_at", ja: "読んだ通の時刻", kind: "time", grasp: "out", meaning: "判断が読んだ最後のお客様の通の時刻", from: "A meta.analyzed_msg_ts", since: "2026-09-13", seen: 6317, reads: "見張り・本番・監査・台本・朝の点検", files: "action-ledger-digest・api:cron/design-knowledge", why: "grasp では欄の外の msg_at に入れる（列 analyzed_msg_ts と同じ）" },
  { key: "intent", name: "customer_intent", ja: "お客様の意図", kind: "label", grasp: "in", leaf: "substate", meaning: "この番のお客様の意図（20字）", values: "question・desire・chat・decision・positive・negative", from: "A meta.customer_intent", since: "2026-09-13", seen: 6155, reads: "本番・監査", files: "automation-readiness・line-watch-turn・s:audit-aix-item-cleanup", set: CUSTOMER_INTENT_SET, setFrom: "app/lib/brain-core.ts の CUSTOMER_INTENTS（customer_intent の enum の門）と出力の型" },
  { key: "q", name: "questions_n", ja: "お客様の質問の数", kind: "text", grasp: "part", leaf: "substate", meaning: "お客様の質問（頭2つ・40字ずつ）", from: "A meta.customer_questions", since: "2026-09-13", seen: 6330, reads: "監査・台本", files: "s:audit-first-move・s:audit-hidden-subject・s:audit-image-turn-reach", why: "本文＝数だけ入れる", pick: (v) => (Array.isArray(v) ? v.length : null) },
  { key: "concern", name: "concern_topic", ja: "懸念の話題", kind: "text", grasp: "part", leaf: "temp_doubt", meaning: "提案物件・見積・条件への懸念（topic:object・40字）。topic は12の決まった話題・object はお客様の語", values: "審査・費用・設備・時期・ペット駐車場・駅距離・広さ", from: "A meta.customer_concern", since: "2026-09-13", seen: 1301, reads: "台本", files: "s:anatomy-aix-second-pairs", why: "object はお客様の語＝12の話題の札だけ入れる", pick: (v) => { const t = strOf(v, 60); const topic = t ? t.split(":")[0] : ""; return CONCERN_TOPICS.includes(topic) ? topic : null; } },
  { key: "cond", name: "condition_change", ja: "条件の変わり方", kind: "label", grasp: "in", leaf: "substate", meaning: "条件の変わり方の型", values: "pickup_request・area_change・equip_add・multi・rent_change・condition_relax", from: "A meta.condition_change_type", since: "2026-09-13", seen: 1009, reads: "監査", files: "s:audit-first-move・s:audit-no-unasked-promise・s:audit-rent-raise-restate" },
  { key: "hes", name: "hesitancy", ja: "迷いの型", kind: "label", grasp: "in", leaf: "temp_doubt", meaning: "迷いの型", values: "undecided・timeline・thinking・waiting・callback", from: "A meta.hesitancy_pattern", since: "2026-09-13", seen: 648, reads: "監査", files: "s:audit-aix-item-cleanup・s:audit-brain-handoff-signals" },
  { key: "emo", name: "emotion", ja: "お客様の気持ち", kind: "label", grasp: "in", leaf: "temp_doubt", meaning: "お客様の気持ち（10字）", values: "前向き・普通の依頼・普通・急いでいる・内覧したい・審査の不安(前向き)・安くしたい・不安", from: "A meta.customer_emotion", since: "2026-09-13", seen: 6315, reads: "本番・台本・監査・試験", files: "customer-emotion-fill・customer-memo-server・customer-mood-flow", set: EMOTION_SET, setFrom: "app/lib/customer-mindset.ts の MINDSET_STATES と mindsetEmotionLabel（不安ありの2つは「(前向き)」付き・切る字数は brain-layers の digest の emo と同じ）", setOld: EMOTION_SET_OLD, setCap: EMOTION_CAP },
  { key: "aix", name: "brain_move", ja: "ブレインの一手", kind: "label", grasp: "in", leaf: "next_move", meaning: "ブレインが最後に選んだ AIX（初回の守りの行は要対応に出した最初の一手）。null＝返信", values: "property_check_result・property_send・viewing_invite・estimate_sheet・application_push・meeting_place・acknowledge_check・guarantor_info", from: "A meta.action ／ meta.first_contact_pickup", since: "2026-09-13", seen: 3140, reads: "本番・監査・台本", files: "brain-gap-finder・conductor-decision・conductor-ownership", nullAs: "reply" },
  { key: "prop", name: "has_property", ja: "物件を見ている", kind: "text", grasp: "part", leaf: "substate", meaning: "今の話の物件（40字・実在の関門の後）", from: "A meta.current_property", since: "2026-09-13", seen: 4092, reads: "監査・試験・台本", files: "s:audit-brain-handoff-signals・s:audit-hidden-subject・s:audit-image-turn-reach", why: "物件の名前＝有る無しだけ入れる", pick: (v) => (strOf(v, 200) ? true : null) },
  { key: "sig", name: "purchase_signal", ja: "買う気の強さ", kind: "label", grasp: "in", leaf: "temp_doubt", meaning: "買う気の強さ（10字）", values: "soft・strong・peak・none", from: "A meta.purchase_signal_level", since: "2026-09-13", seen: 6319, reads: "本番・台本", files: "recommend-cta・s:lib/writer-push-on-hold" },
  { key: "dir", name: "reply_direction", ja: "返信の方向", kind: "text", grasp: "out", meaning: "返信の方向（60字の文）", from: "A meta.reply_direction", since: "2026-09-13", seen: 6301, reads: "本番・台本・監査・試験", files: "brain-core・rent-negotiation-guard・s:anatomy-aix-second-pairs", why: "文＝入れない（向きの札は表の direction 列）" },
  { key: "timeline", name: "has_timeline", ja: "先の予定がある", kind: "text", grasp: "part", leaf: "move_in", meaning: "これからの予定（40字の文）", from: "A meta.future_timeline", since: "2026-09-13", seen: 3105, reads: "-", why: "文＝有る無しだけ入れる", pick: (v) => (strOf(v, 200) ? true : null) },
  { key: "shift", name: "strategy_shift", ja: "戦略が変わる発言", kind: "label", grasp: "in", leaf: "substate", meaning: "戦略が変わる発言の型（決断・断り・条件・段の語から）", values: "condition_change・decision・decision_or_decline・phase_change", from: "A toFreshDigest の shift（brain-core の strategyShift）", since: "2026-09-13", seen: 2659, reads: "監査", files: "s:audit-sent-scope-similar" },
  { key: "drop", name: "dropped_direction", ja: "落とした約束", kind: "text", grasp: "out", meaning: "入口で落とした していない約束（60字）", from: "A meta.dropped_direction", since: "2026-09-23", seen: 6, reads: "本番・監査・台本", files: "brain-core・s:audit-s7-rent-concern・s:yuma-scene-gap-s7", why: "文＝入れない" },
  { key: "tc", name: "ask_routes", ja: "依頼の数と道", kind: "code", grasp: "part", leaf: "reply_or_aix", meaning: "この番の依頼の数と道ごとの数（数:r返信p約束aAIXnなし・:c 閉じる番・:w 待ちの一言・:o 受け取りだけ）", values: "1:r0p1a0n0・1:r0p0a1n0・2:r0p2a0n0・1:r1p0a0n0", from: "A meta.turn_contract.asks", since: "2026-10-08", seen: 3982, reads: "本番・監査・台本・朝の点検", files: "brain-core・check-question-brain-first・conductor-linkage", clash: "11/06 より前の行は tc=true（2択の印・今は tw）が混ざる＝文字列だけ入れる", why: "2択の古い印（true）は入れない", pick: (v) => asciiOf(v, 30) },
  { key: "la", name: "llm_aix", ja: "LLM の最初の AIX", kind: "label", grasp: "out", meaning: "決まりで変わる前の LLM の AIX", from: "A meta.aix_llm ／ llm_raw.action", since: "2026-10-09", seen: 1781, reads: "本番・監査・台本・試験", files: "brain-gap-finder・conductor-linkage・s:audit-guard-hidden-source", why: "途中の記録（最終は brain_move）" },
  { key: "ds", name: "decision_source", ja: "判断の出どころ", kind: "code", grasp: "out", meaning: "最終の判断の出どころ（60字）", values: "rule・llm・promise・signal・guard・brain", from: "A meta.decision_source ／ decision_source_no_aix", since: "2026-10-09", seen: 2648, reads: "本番・監査", files: "brain-gap-finder・first-contact-ds0・s:audit-conductor-states", why: "作りの記録" },
  { key: "rw", name: "rule_rewrite", ja: "後ろの決まりの書き換え", kind: "code", grasp: "out", meaning: "LLM の AIX→最終@出どころ（違う番だけ）", from: "A meta.aix_llm・action・decision_source", since: "2026-11-03", seen: 866, reads: "本番・台本・監査", files: "aix-miss-layer・override-watch・s:brain-link-map", why: "作りの記録" },
  { key: "dm", name: "demoted_n", ja: "下げた上書きの数", kind: "number", grasp: "out", meaning: "下げた上書き（規則は当たったがブレインのまま）の数", from: "A meta.demoted_overrides", since: "2026-11-03", seen: 453, reads: "台本", files: "s:lib/brain-link-map・s:lib/brain-override-ledger・s:lib/override-recount", why: "作りの記録" },
  { key: "nd", name: "need", ja: "要る物", kind: "code", grasp: "out", meaning: "need の短い形（難しさと自信の頭文字＋:足りない材料・brain-need）", from: "A meta.need", since: "コード", seen: 0, reads: "本番・監査", files: "brain-core・conductor-linkage・s:audit-undecidable-kinds", why: "本番に出ていない（既定 off）" },
  { key: "pa", name: "plan_ahead", ja: "次の数手の計画", kind: "text", grasp: "out", leaf: "ahead", meaning: "次の数手の計画（goal 15字|先頭の手|変）", from: "A meta.plan_ahead", since: "コード", seen: 0, reads: "本番", files: "brain-core", why: "本番に出ていない（既定 off）・goal は文" },
  { key: "tl", name: "worry_core", ja: "3段の奥の心配", kind: "text", grasp: "out", meaning: "3段の奥の心配（先頭20字）", from: "A meta.three_layer", since: "コード", seen: 0, reads: "本番", files: "brain-core・conductor-linkage", why: "文・本番に出ていない" },
  { key: "ci", name: "intake_scene", ja: "入口の場面と自信", kind: "code", grasp: "part", leaf: "station", meaning: "入口の最初の読み（場面|自信|作り置きの読み|DeepSeek と合ったか）", values: "ack|h・question|m・viewing|m・apply|m・conditions|m", from: "A meta.conductor_intake（conductor-intake.intakeDigestLine）", since: "2026-11-04", seen: 1794, reads: "本番・監査・朝の点検", files: "brain-core・conductor-intake・conductor-linkage", why: "場面|自信だけ入れる", pick: (v) => { const h = headParts(v, 2, 24); return h && /^[\x20-\x7E]+$/.test(h) ? h : null; } },
  { key: "hc", name: "handoff_check", ja: "受け渡しの落ち", kind: "code", grasp: "out", meaning: "受け渡しの落ちの確かめ（ax AIX の統括と最終・it 要点が文に届いたか・bp 設計図・rc 読み直しの回数・ck 確かめの指摘）", values: "ax:x|it:-|bp:-|rc:0|ck:-", from: "A meta.handoff_check（conductor-handoff.handoffChecks）", since: "2026-11-04", seen: 986, reads: "本番", files: "brain-core・conductor-handoff", why: "作りの記録" },
  { key: "cm", name: "conductor_scene", ja: "統括の場面", kind: "code", grasp: "part", leaf: "station", meaning: "統括メタ（場面|担当|倉庫の数|自信）", values: "other・conditions・apply・question・property_share", from: "A meta.conductor_meta（conductor-meta.conductorMetaDigest）", since: "2026-11-04", seen: 2549, reads: "本番", files: "brain-core・conductor-meta", why: "場面だけ入れる（担当・倉庫は作りの記録）", pick: (v) => asciiOf(headParts(v, 1, 30), 30) },
  { key: "rk", name: "recheck", ja: "読み直しの回数", kind: "code", grasp: "out", meaning: "読み直しの回数/上限:最後の理由（shadow は s が前）", values: "s0/1", from: "A meta.recheck_digest（brain-recheck）", since: "2026-11-04", seen: 986, reads: "本番", files: "brain-recheck", why: "作りの記録" },
  { key: "dr", name: "deep_recheck", ja: "深い読み直し", kind: "code", grasp: "out", meaning: "複雑な番だけ深く読み直した（理由:最初→最後・BRAIN_DEEP_RECHECK）", from: "A meta.deep_recheck_digest", since: "コード", seen: 0, reads: "本番", files: "brain-core・brain-depth", why: "本番に出ていない" },
  { key: "dpr", name: "desk_promise_recheck", ja: "差し戻し promise の読み直し", kind: "code", grasp: "out", meaning: "AIX の机の差し戻し promise の読み直し（due:<回さない理由>／ran:reply|other|same|fail）", from: "A meta.desk_promise_recheck", since: "コード", seen: 0, reads: "本番", files: "aix-desk-promise-recheck・brain-core", why: "作りの記録（本番にまだ出ていない）" },
  { key: "dp", name: "depth", ja: "考える深さと番の型", kind: "code", grasp: "in", leaf: "substate", meaning: "深さの判定（d=deep・n=normal・l=light:理由12字）。理由は番の型（複数の依頼・申込・約束の結果待ち 等）", values: "d:複数の依頼・n:一般・d:申込・d:約束の結果待ちの番・l:短いお礼・了承", from: "A meta.brain_depth（brain-depth）", since: "2026-11-05", seen: 2173, reads: "-" },
  { key: "rl", name: "roles", ja: "呼ぶ役の候補", kind: "code", grasp: "out", meaning: "この番に呼ぶ役の候補（ad AIX の机・wr 書き手・ck 確かめ ほか）", values: "cp,wr,ck・ad,cp,wr,ck,s2・wr", from: "A meta.conductor_roles（conductor-handoff）", since: "2026-11-03", seen: 2578, reads: "本番", files: "brain-core・conductor-handoff", why: "作りの記録", unclear: "cp・fe・dp・s2・ln の役の名前を確かめていない（コードの注に略しかない）" },
  { key: "fc", name: "focus", ja: "統括の重点", kind: "code", grasp: "part", leaf: "substate", meaning: "統括の重点（focus:focus_sub|near）", values: "relation・close・promise_make:check・promise_make:search・answer:fact・promise_keep:fulfill_now", from: "A meta.conductor_focus", since: "2026-11-06", seen: 1680, reads: "本番・台本", files: "conductor-linkage・s:conductor-focus-prod-check・s:lib/brain-link-map", why: "near（24字）は語の事がある＝重点:下の段だけ入れる", pick: (v) => asciiOf(headParts(v, 1, 40), 40) },
  { key: "tt", name: "topics", ja: "話題の数", kind: "code", grasp: "in", leaf: "substate", meaning: "この番の話題の数（統括の重点の turn_topics＝m主の数s従の数）", values: "m1s0・m1s1・m1s2・m1s3", from: "A meta.conductor_focus.turn_topics", since: "2026-11-15", seen: 1275, reads: "本番", files: "brain-core", clash: "D（turn-read.turnReadDigestExtra）も tt（数|主の数|前の話の持ち出しの数）を書く＝TURN_READ=on で meta.turn_topics がある番は上書きされる（本番は m..s.. の形だけ）" },
  { key: "fg", name: "focus_guard", ja: "条件の繰り返しの範囲", kind: "code", grasp: "out", meaning: "条件の繰り返しの範囲の頭文字＋触れない話題の数（CONDUCTOR_FOCUS_GUARD）", from: "A meta.conductor_focus.repeat_scope・no_touch", since: "コード", seen: 0, reads: "-", why: "本番に出ていない" },
  { key: "tm", name: "two_message_plan", ja: "何通で返すか", kind: "code", grasp: "in", leaf: "reply_or_aix", meaning: "この番の通の組み立て（single:R 返信1通・single:A AIX・three:R>A>T・reply_first:R>A ほか）", values: "single:R・single:A・three:R>A>T・reply_first:R>A・single:A>T", from: "A meta.two_message_plan_digest（CONDUCTOR_COMBINE）", since: "2026-11-18", seen: 1734, reads: "本番・監査・台本", files: "conductor-linkage・reply-compose-conductor・s:audit-read-to-use" },
  { key: "or", name: "conductor_order", ja: "使った部品の順", kind: "code", grasp: "out", meaning: "統括が使った部品の順", values: "judge>compose>writer・judge>writer", from: "A meta.conductor_order", since: "2026-11-18", seen: 1211, reads: "本番", files: "conductor-allocation・conductor-linkage", why: "作りの記録" },
  { key: "al", name: "allocation", ja: "部品の配分", kind: "code", grasp: "out", meaning: "番ごとの部品の配分（T型/d か s:部品の順）", values: "T9/d:judge>fetch>deep>…・T5/s:judge>writer", from: "A meta.conductor_allocation（conductor-allocation.allocationMetaDigest）", since: "2026-11-18", seen: 1547, reads: "本番", files: "conductor-allocation", why: "作りの記録", unclear: "d: と s: の意味（深い・浅い？）を確かめていない" },
  { key: "co", name: "check_order", ja: "判断の順番の型", kind: "code", grasp: "out", meaning: "判断の順番の型の候補（T4>T2|場面）", values: "T5|ack・T9>T2|apply・T1|conditions", from: "A meta.check_order（check-order-wire.checkOrderDigest）", since: "2026-11-18", seen: 1547, reads: "本番", files: "check-order-wire", why: "作りの記録（場面は intake_scene・conductor_scene）" },
  { key: "itm", name: "intake_timing", ja: "入口の秒", kind: "code", grasp: "out", meaning: "入口を始めた秒|材料を組み終えた秒|その時に答えがあったか", values: "13.5|16.2", from: "A meta.intake_timing", since: "2026-11-26", seen: 1001, reads: "本番", files: "aix-miss-layer", why: "作りの記録" },
  { key: "ht", name: "human_type_label", ja: "お客様の型", kind: "label", grasp: "out", meaning: "ブレインがその番で使ったお客様の型（winning_patterns の RAG の当たりの札・2層の時は戦略の層の値で当たりが無ければ前の戦略から引き継ぐ・30字まで）", values: "（型の札・winning_patterns の human_type_label）", from: "A meta.human_type_label（brain-core・winning_patterns の上位）", since: "コード", seen: 0, reads: "-", why: "記録だけ（2026-12-29 W1 #2064 F・⓪ の鍵に使うかは当てはめの後に統括役が決める・grasp に入れると版を上げて表を埋め直すため今は入れない）" },
  { key: "mpr", name: "material_priority", ja: "材料の優先順位", kind: "code", grasp: "out", meaning: "版|mode|入口が間に合ったか|選んだキー|動かしたキー", values: "mp-v2|s…", from: "A meta.material_priority（material-priority）", since: "2026-11-26", seen: 1001, reads: "本番・監査・台本・朝の点検", files: "conductor-ownership・material-priority・s:audit-material-priority-hit", why: "作りの記録" },
  { key: "cpf", name: "check_promise_flow", ja: "確認の約束の流れの場面", kind: "code", grasp: "out", meaning: "材料に入った確認の約束の場面（a=ack_wait・q=question・b=brought・p=ack_plus）", from: "A meta.flow_marks.cpf", since: "コード", seen: 0, reads: "本番", files: "material-priority", why: "使った目印（本番に出ていない）" },
  { key: "ppf", name: "pickup_promise_flow", ja: "探す約束の後のお礼", kind: "code", grasp: "out", meaning: "探す約束の後のお礼（r=候補が揃っている・n=揃っていない）", from: "A meta.flow_marks.ppf", since: "コード", seen: 0, reads: "本番", files: "material-priority", why: "使った目印（本番に出ていない）" },
  { key: "bpn", name: "backplan_next", ja: "逆算の1手先の駅", kind: "code", grasp: "out", leaf: "ahead", meaning: "逆算の計画の1手先の駅", from: "A meta.flow_marks.bpn", since: "コード", seen: 0, reads: "本番", files: "material-priority", why: "使った目印（本番に出ていない）" },
  { key: "abd", name: "aix_boundary", ja: "AIX と返信の境目", kind: "code", grasp: "out", meaning: "AIX と返信の境目の当たった行の一手（AIX の種類か reply）", from: "A meta.flow_marks.abd", since: "コード", seen: 0, reads: "本番", files: "material-priority", why: "使った目印・12/16 に aix_boundary の行を退役（印は出ない）" },
  { key: "dct", name: "aix_dict_cands", ja: "AIX の辞書の候補", kind: "code", grasp: "out", meaning: "AIX の辞書の候補の AIX（+ でつなぐ）", from: "A meta.flow_marks.dct", since: "コード", seen: 0, reads: "本番", files: "material-priority", why: "使った目印（本番に出ていない）" },
  { key: "msm", name: "mindset_station_move", ja: "気持ち×駅の表の1位の一手", kind: "code", grasp: "out", meaning: "気持ち×駅の表の1位の一手（a:<AIX>／r:<返信の形>）", from: "A meta.flow_marks.msm（mindset-station-move）", since: "2026-12-10", seen: 80, reads: "本番", files: "material-priority・mindset-station-move", why: "材料に入った印（ブレインの読みではない）" },
  // 2026-12-28 作業員W1（#1964・統括役 12/28 11時台「読みの時間の記録は digest の欄に・ms と ok の2つ」）: STATION_EXPECT_LINE（既定 off）が on の番だけ出る
  { key: "sxt", name: "station_expect_read", ja: "駅の想定の読みの時間", kind: "code", grasp: "out", meaning: "駅の想定の表の読みの ms（c＝置いていた答え・DB を読んでいない）|使える表があったか（1/0）", values: "312|1・c|1・1500|0", from: "A meta.flow_marks.sxt（interest-leaf.routeEvidenceMarks）", since: "コード", seen: 0, reads: "朝の点検", files: "s:ext-speed-daily・s:audit-ext-speed-daily", why: "読みの時間の記録（ブレインの読みではない・時間切れは mtk の station_expect_timeout）" },
  { key: "mtt", name: "map_tree_read", ja: "木の節の読みの時間", kind: "code", grasp: "out", meaning: "地図の木の読みの ms（c＝置いていた答え・DB を読んでいない）|使える木があったか（1/0）", values: "312|1・c|1・1500|0", from: "A meta.flow_marks.mtt（interest-leaf.routeEvidenceMarks）", since: "コード", seen: 0, reads: "朝の点検", files: "s:ext-speed-daily・s:audit-ext-speed-daily", why: "読みの時間の記録（ブレインの読みではない・時間切れは mtk の map_tree_timeout・2026-12-28 W1 #2004 ④）" },
  // 2026-12-29 作業員W1（#2064・統括役 12/29 17時台「② の読みの駅を、判断の記録（digest）に残してください。置き場は JSON の中の欄…on の脚だけ書き、off は今と同じ」・#2077 の元・
  //   18時台「② の形を3案で比べる…3案とも同じ書き方の印」）: BRAIN_READ_INTAKE（案1）・BRAIN_READ_FIRST（案2）・BRAIN_READ_ORDER（案3・3つとも既定 off）が on の番だけ出る（rfs の形は統括役「この後は変えない」）
  { key: "rfs", name: "read_first_station", ja: "② の読みの駅と決まりの駅", kind: "code", grasp: "out", meaning: "案（p1 入口が読む・p2 ブレイン2回・p3 1回の中の順・2つ以上 on は p1+p2）|印（1＝② の読みで決めた・3＝駅が食い違った・2:<訳>＝今の1回に合流）|② の読みの駅（地図の駅の id・無ければ -）|決まりの駅（地図の位置の node・無ければ -）", values: "p2|1|viewing_arrange|viewing_arrange・p1|3|interested|viewing_arrange・p2|2:read_timeout|-|pickup・p1+p3|2:multi|-|pickup", from: "A meta.flow_marks.rfs（brain-read-first.brainReadFirstCaller の finish）", since: "コード", seen: 0, reads: "-", why: "本番に出ていない（3案とも既定 off）・試験の比べは scripts/audit-read-step.ts・駅の当たりの段は #2077 で作る" },
  { key: "rft", name: "read_first_ms", ja: "② に足した時間", kind: "code", grasp: "out", meaning: "② に足した ms（案1＝ブレインが入口の統括の答えを待った ms・上限 READ_INTAKE_WAIT_MS・案2＝1回目の呼び出しの ms・案3 は出さない）", values: "4210・8000・6120", from: "A meta.flow_marks.rft（brain-read-first.brainReadFirstCaller の finish）", since: "コード", seen: 0, reads: "-", why: "本番に出ていない（3案とも既定 off）・ブレインの時間切れが増えないかの見張り（統括役 12/29 18時台・scripts/audit-read-step.ts）" },
  // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・統括役 12/30 21時台の決め「digest の rfa」）: BRAIN_ROUTE_FIT（既定 off）の段を地図の文に残した番だけ出る
  { key: "rfa", name: "brain_route_fit_answer", ja: "判断する道の答え", kind: "code", grasp: "out", meaning: "当てはまる（fit yes）と書いた道の本数/見せた道の本数:この番で向かう道の番号（-＝まだどれにも向かわない・!＝当てはまらない道を指した＝材料の印 brain_route_fit_clash）。?/本数＝頼んだのに欄が無い・形が違う", values: "2/5:3・0/4:-・3/5:!・?/5", from: "A meta.route_fit と meta.flow_marks.rfc（brain-route-answer.brainRouteAnswerDigestOf）", since: "コード", seen: 0, reads: "夜の数え（#2003 L2 の4段目）", why: "本番に出ていない（BRAIN_ROUTE_FIT 既定 off）・ブレインが道ごとに埋めたかと向かう道の散らばりの見張り（道ごとの答えと札は meta.route_fit）" },
  { key: "mtk", name: "material_mark_keys", ja: "材料の印の鍵", kind: "code", grasp: "out", meaning: "材料の印（material_marks）の鍵の一覧（30まで）", from: "A meta.material_marks", since: "2026-11-26", seen: 1327, reads: "見張り・本番・監査・台本・試験・朝の点検", files: "api:cron/rollout-watch・conductor-ownership・linkage-readers", why: "作りの記録（連携の数え）" },
  { key: "obc", name: "owner_book_cards", ja: "考え方の本のカード", kind: "code", grasp: "out", meaning: "考え方の本で引いたカードの id（5つ・8字）", from: "A meta.owner_book_cards", since: "コード", seen: 0, reads: "-", why: "本番に出ていない" },
  { key: "cb", name: "brief", ja: "統括の指示書の型と目的", kind: "code", grasp: "part", leaf: "station", meaning: "統括の指示書の1行（型|目的|足りない情報|照らし合わせ|事実|疑いの印|確かさ|未の数）", values: "T9|p:answer・T2|p:answer・未|p:?・T1|p:answer・T5|p:keep_result", from: "A meta.conductor_brief（conductor-brief.conductorBriefDigest）", since: "2026-11-18", seen: 1734, reads: "本番", files: "conductor-brief", why: "型|目的だけ入れる", pick: (v) => headParts(v, 2, 30) },
  { key: "fl", name: "feeling_table", ja: "気持ち・状況の表", kind: "code", grasp: "part", leaf: "temp_doubt", meaning: "気持ち・状況の表（m:約束・結果・強さ・引っかかり|当たった行|f:重点|p:押す|n:次|?:決まっていない）", values: "viewing_flow・estimate_asked・want_cheaper・taken_worry", from: "A meta.feeling_conductor（feeling-conductor-table.feelingDigest）", since: "2026-11-21", seen: 1574, reads: "-", why: "札だけ（ASCII の時だけ）入れる", pick: (v) => asciiOf(v, 100) },
  { key: "fa", name: "feeling_aix_order", ja: "次に送る物→AIX の指示", kind: "code", grasp: "out", meaning: "次に送る物 → AIX ツールへの指示（? は決まっていない案）", values: "viewing_invite:viewing_invite・estimate:estimate_sheet・apply:", from: "A meta.feeling_aix_order（feeling-aix-tool.aixToolDigest）", since: "2026-11-21", seen: 831, reads: "-", why: "表からの案（ブレインの一手は brain_move）" },
  { key: "dv", name: "delivery", ja: "書き手まで届いた数", kind: "code", grasp: "out", meaning: "決めた事が書き手まで届いた数（欄の届き/値あり|下の欄の届き/値あり）", values: "4/4|8/10", from: "A meta.delivery_check（delivery-check）", since: "2026-11-23", seen: 1481, reads: "本番", files: "delivery-check", why: "連携の数え" },
  { key: "mh", name: "on_hand", ja: "手元にあった材料", kind: "code", grasp: "in", meaning: "足りない材料（mm）が手元にあった数/mm の数", values: "2/2・1/1・3/3・1/2", from: "A meta.material_on_hand（material-on-hand）", since: "2026-12-02", seen: 941, reads: "本番", files: "material-on-hand" },
  { key: "td", name: "todos", ja: "やる事の一覧", kind: "code", grasp: "in", leaf: "open_promise", meaning: "やる事の一覧（約 約束・答 答える・A AIX の 済み/全部）", values: "約0/1・答0/1・A0/1・約0/2・約0/1,A0/1", from: "A meta.conductor_todos.td", since: "2026-12-02", seen: 1066, reads: "本番", files: "brain-core・conductor-ownership・conductor-roles" },
  { key: "tb", name: "think_budget", ja: "考える力の配分", kind: "code", grasp: "out", meaning: "やる事の考える力の配分（使うモデル）", values: "sonnet", from: "A meta.conductor_todos.tb", since: "2026-12-02", seen: 1179, reads: "本番", files: "brain-core・conductor-todos", why: "作りの記録" },
  { key: "rp", name: "replan", ja: "立て直し・ピッカーの書き換え", kind: "code", grasp: "out", meaning: "途中の新しい通で立て直したか（keep/reread/replan/t2）か、物件確認した のピッカーの書き換え（LLM→最終）", from: "A meta.replan_digest ／ llm_raw.cpat→check_pattern ／ E conductor-replan-server.markReplanDigest", since: "2026-11-28", seen: 42, reads: "本番・朝の点検", files: "brain-core・conductor-replan・s:sql/replan-keep-daily.sql", why: "作りの記録", clash: "同じ rp に2つの意味（立て直し と ピッカーの書き換え）。物件確認した の番は書き換えが上書き・後から markReplanDigest も rp を足す" },
  { key: "mp", name: "main_point", ja: "一番の要点", kind: "text", grasp: "out", meaning: "一番の要点（30字）", from: "A meta.main_point", since: "コード", seen: 0, reads: "本番", files: "brain-core・conductor-linkage", why: "文・本番に出ていない" },
  { key: "fs", name: "flow_signals", ja: "流れの合図", kind: "code", grasp: "part", leaf: "sent_reaction", meaning: "流れの合図（, でつなぐ・40字）", values: "sent_ignored・sent_reacted・shorter・slower・consult・emoji_gone", from: "A meta.flow_signals ／ C meta.fast_slow", since: "2026-12-10", seen: 561, reads: "本番", files: "brain-core・brain-fast-slow・flow-signals", clash: "C（brain-decision-ledger）も fs に fast_slow（速い・遅いの判断の物）を書く＝BRAIN_FAST_SLOW=on の番は流れの合図が消える（本番は文字列だけ・物は 0）", why: "流れの合図の文字列だけ入れる（物は入れない）", pick: (v) => asciiOf(v, 60) },
  { key: "cf", name: "material_conflicts", ja: "材料の食い違い", kind: "code", grasp: "out", meaning: "材料の食い違い（stage,sent・20字）", from: "A meta.material_conflicts", since: "コード", seen: 0, reads: "本番", files: "brain-core・conductor-focus", why: "本番に出ていない" },
  { key: "lp", name: "llm_property", ja: "LLM の物件", kind: "text", grasp: "out", meaning: "LLM が出した current_property（実在の関門の前）", from: "A llm_raw.cp", since: "2026-10-13", seen: 2515, reads: "-", why: "物件の名前＝入れない" },
  { key: "ltc", name: "llm_ask_routes", ja: "LLM の依頼の数と道", kind: "code", grasp: "out", meaning: "生の本質の道の数（reconcile の前）", from: "A llm_raw.tc", since: "2026-10-14", seen: 3704, reads: "本番・監査", files: "override-demote・s:audit-two-stage-vs-takeuchi", why: "途中の記録（最後は ask_routes）" },
  { key: "zc", name: "zenryoku_candidate", ja: "全力サポートの候補", kind: "flag", grasp: "out", meaning: "ブレインの全力サポートの候補（出していない番は欄なし）", from: "A llm_raw.zc", since: "2026-10-15", seen: 542, reads: "台本", files: "s:kb-zenryoku-exit-1015.json", why: "出口と比べる記録" },
  { key: "op", name: "reply_opener", ja: "書き出し", kind: "text", grasp: "out", meaning: "ブレインの書き出し（20字）", from: "A meta.reply_opener", since: "2026-10-15", seen: 3055, reads: "本番・監査", files: "opener-rates・s:kb-audit-rest-1015.json", why: "文（名前が入る事がある）", clash: "11/25 より前は期日超えの約束の数（今の odp）が op を上書きした番がある" },
  { key: "ms", name: "mindset", ja: "お客様の状態", kind: "code", grasp: "in", leaf: "temp_doubt", meaning: "お客様の状態（状態|不安の向き|迷い|決め手の残り 点:解き方|gl:葉・どれも決まった札）", values: "急いでいる・普通の依頼・内覧したい・審査の不安・安くしたい・迷い・刺さっている", from: "A meta.customer_mindset（customer-mindset.mindsetDigest）", since: "2026-10-09", seen: 3812, reads: "本番・台本・監査", files: "customer-memo-server・customer-mindset・proposal-range-server", clash: "11/11 より前は材料の鍵（今の mk）が ms を上書きした番がある" },
  { key: "mg", name: "decide_gap", ja: "決め手の残りの中身", kind: "object", grasp: "out", meaning: "決め手の残りの中身（p 物件・pt 点・s 解き方・q お客様の言葉）", from: "A meta.customer_mindset.decideGap", since: "2026-10-09", seen: 1310, reads: "本番・台本・試験", files: "aix-second-link・customer-memo-server・s:anatomy-aix-second-pairs", why: "物件の名前とお客様の言葉＝入れない（点と解き方は mindset に入っている）" },
  { key: "shr", name: "shadow_reach", ja: "影の届き", kind: "code", grasp: "out", meaning: "影の届き（印:字数,…|ms）", values: "aix_dictionary:298|2ms", from: "A meta.shadow_reach（SHADOW_REACH）", since: "2026-12-02", seen: 1161, reads: "本番", files: "shadow-reach", why: "連携の数え" },
  { key: "mif", name: "move_in_fit", ja: "入居の期限に向いた一手か", kind: "label", grasp: "in", leaf: "move_in", meaning: "入居の期限に向いた一手か（判断の後の記録・12字）", values: "期限なし・余裕あり・期限を過ぎた・期限の内で外れ・期限に向く・期限を過ぎて向く", from: "A meta.after_records.mif", since: "2026-12-02", seen: 1161, reads: "本番", files: "after-decision-records・brain-core" },
  { key: "nl", name: "next_line_top2", ja: "次に来やすい通", kind: "label", grasp: "in", leaf: "next_line", meaning: "次に来やすい通の種類の上位2つ（・でつなぐ）", values: "お礼・了承・質問／質問・返事なし／お礼・了承・その他", from: "A meta.after_records.nl", since: "2026-12-02", seen: 851, reads: "本番・監査", files: "after-decision-records・brain-core・s:audit-next-line-ready" },
  // ── B: 保存の時（brain-core） ──
  { key: "cw", name: "cache_warm", ja: "温めのスイッチ", kind: "object", grasp: "out", meaning: "温めのスイッチの判断（on・r 理由・n 今日のやり取り・th 閾値・m mode・h 会話専用ブロックの指紋・bn 影の N ごとの ON）", values: "r: below_threshold・on・night・quiet", from: "B cache-warm-switch.compactCacheWarm", since: "2026-10-02", seen: 4344, reads: "本番・監査", files: "brain-core・cache-warm-switch-server・s:audit-cache-warm-switch", why: "費用の記録" },
  { key: "emoF", name: "emotion_filled", ja: "気持ち（空にしない）", kind: "label", grasp: "in", leaf: "temp_doubt", meaning: "空にしない気持ち（気持ち→要約→前の判断→言葉の仮の値）", values: "普通の依頼・急いでいる・内覧したい・審査の不安(前向き)・安くしたい・迷い・刺さっている・抑えたい", from: "B customer-emotion-fill.fillCustomerEmotion", since: "2026-10-28", seen: 2819, reads: "-" },
  { key: "emoSrc", name: "emotion_source", ja: "気持ちの出どころ", kind: "label", grasp: "out", meaning: "emoF の出どころ", values: "brain", from: "B customer-emotion-fill.fillCustomerEmotion", since: "2026-10-28", seen: 2819, reads: "-", why: "作りの記録（本番は全部 brain）" },
  // ── C: 判断の記録の足し（brain-decision-ledger） ──
  { key: "rv", name: "last_review", ja: "前回の提案の振り返り", kind: "object", grasp: "part", leaf: "sent_reaction", meaning: "前回の提案の振り返り（p 前のブレインの一手・s スタッフの実際・m same|reply_ok|diff・w 書き手 employee|takeuchi・g 進み forward|same|back|unknown）", values: "m: reply_ok・diff・same／g: same・forward・back", from: "C meta.last_turn_review（brain-last-turn-review）", since: "2026-11-04", seen: 1632, reads: "本番・監査", files: "brain-core・brain-last-turn-review・s:line-watch-miss-causes", why: "札の5つだけ入れる", pick: (v) => { const o = labelsOfObj(v, ["p", "s", "m", "w", "g"], 30); return Object.keys(o).length ? o : null; } },
  { key: "sg", name: "stage_now", ja: "今の段階", kind: "label", grasp: "in", leaf: "station", meaning: "今の段階（進んだかを次の番で見る）", values: "searching・applying・proposing・viewing_arranging・estimate_sent・interested", from: "C meta.customer_stage_now", since: "2026-11-03", seen: 2588, reads: "本番・監査・台本・朝の点検", files: "aix-miss-layer・apply-route-next・brain-core" },
  { key: "mx", name: "material_read_misses", ja: "材料の読み落とし", kind: "labels", grasp: "out", meaning: "材料の読み落とし（10まで）", from: "C meta.material_read_misses", since: "コード", seen: 0, reads: "本番・台本", files: "brain-core・material-gap-weekly・unknowns-intake-server", why: "本番に出ていない" },
  { key: "mm", name: "material_missing", ja: "足りない材料の自己申告", kind: "text", grasp: "out", meaning: "判断に要ったのに無かった物の自己申告（5まで・[] は足りていた）", from: "C meta.material_missing", since: "2026-11-03", seen: 2588, reads: "見張り・本番", files: "api:cron/link-brain-watch・brain-core・brain-material-self-report", why: "自己申告の文＝入れない（決まった鍵は material_missing_keys）" },
  { key: "mk", name: "material_missing_keys", ja: "足りない材料の鍵", kind: "labels", grasp: "in", meaning: "自己申告を決まった鍵に直した物（material-missing-key の鍵）", values: "screening_status・viewing_slot・estimate_amount・mgmt_answer・vacancy_status・sendable_candidates・move_in_date", from: "C material-missing-key.materialMissingKey", since: "2026-11-11", seen: 1690, reads: "本番・監査・朝の点検", files: "conductor-ownership・metric-map・s:audit-aix-turn-judgment" },
  { key: "mks", name: "material_missing_staff", ja: "スタッフ側の材料が足りない", kind: "flag", grasp: "in", leaf: "waiting_for", meaning: "mk に staff の鍵がある（AIX／約束の番の候補）", from: "C MATERIAL_KEY_SIDE", since: "2026-11-11", seen: 1066, reads: "監査", files: "s:audit-aix-turn-judgment" },
  { key: "pr", name: "priority_counts", ja: "優先順位の段の数", kind: "object", grasp: "part", leaf: "substate", meaning: "優先順位の段（項目の数 n・依頼 asks・聞いた asked・伝える convey・落とした dropped・確かめる toConfirm・食い違い mismatch・項目なし noItem・h・pulled）", from: "C meta.priority_step（BRAIN_PRIORITY_STEP）", since: "2026-10-27", seen: 2939, reads: "本番・監査・台本・試験", files: "brain-core・brain-priority・kb-reach-gap", why: "数だけ入れる", unclear: "h と pulled（物）の中身を確かめていない", pick: (v) => numsOf(v, ["n", "asks", "asked", "convey", "dropped", "toConfirm", "mismatch", "noItem"]) },
  { key: "ad", name: "aix_desk", ja: "AIX の統括", kind: "object", grasp: "part", leaf: "next_move", meaning: "AIX の統括（cands 候補・pick 選んだ鍵・brain ブレインの鍵・changed 違ったか・sb 差し戻し・also・why 理由・cf・mode）", values: "pick: viewing_invite/通常・estimate_sheet/single・meeting_place／sb: promise・not_aix", from: "C meta.aix_desk（AIX_DESK_COMMAND）", since: "2026-11-03", seen: 709, reads: "本番・監査・台本", files: "aix-desk-types・brain-core・conductor-linkage", why: "pick・brain・changed・sb と候補の数だけ入れる（why・cf は文）", unclear: "also と cf の中身を確かめていない", pick: (v) => { if (!isObj(v)) return null; const o: Record<string, unknown> = labelsOfObj(v, ["pick", "brain", "changed", "sb"], 60); if (Array.isArray(v.cands)) o.n_cands = v.cands.length; return Object.keys(o).length ? o : null; } },
  { key: "am", name: "aix_missing", ja: "合う AIX が無い", kind: "object", grasp: "part", leaf: "next_move", meaning: "返信を選んだ番でブレインが言った「合う AIX が無い」（want・why・topic）", from: "C meta.aix_missing（AIX_MISSING_BRAIN）", since: "2026-12-10", seen: 33, reads: "本番・監査", files: "aix-missing-brain・brain-core・switch-stage", why: "want・why は文＝有る印だけ入れる", pick: (v) => (isObj(v) ? true : null) },
  { key: "ac", name: "aix_consult", ja: "逆向きの相談", kind: "object", grasp: "part", leaf: "next_move", meaning: "逆向きの相談（answer promise|keep|aix・key・cands・why・note・skip・mode）", values: "answer: promise・keep・aix", from: "C meta.aix_consult", since: "2026-11-04", seen: 838, reads: "本番・監査", files: "brain-core・s:audit-aix-turn-judgment", why: "answer・key と候補の数だけ入れる（why・note は文）", pick: (v) => { if (!isObj(v)) return null; const o: Record<string, unknown> = labelsOfObj(v, ["answer", "key"], 60); if (Array.isArray(v.cands)) o.n_cands = v.cands.length; return Object.keys(o).length ? o : null; } },
  { key: "rc", name: "aix_recheck", ja: "読み直しの口に渡した物", kind: "code", grasp: "in", leaf: "next_move", meaning: "読み直しの口に渡した物（aix:鍵／promise／not_aix／reread／keep）", values: "promise・keep・not_aix・aix:property_check_result/available・aix:phone_call・reread", from: "C meta.aix_recheck ／ aix_consult.answer", since: "2026-11-04", seen: 1214, reads: "本番・監査・台本", files: "aix-commander・brain-core・s:audit-aix-turn-judgment" },
  { key: "dc", name: "deep_check", ja: "追加の調査", kind: "object", grasp: "out", meaning: "追加の調査（before/after 依頼の数と道・by net|brain・changed・second・src・topics）", from: "C meta.deep_check（brain-deep-check）", since: "2026-10-16", seen: 59, reads: "本番・台本", files: "brain-core・s:kb-brain-deep-check-1015.json", why: "作りの記録（topics は語の事がある）" },
  { key: "ver", name: "switch_version", ja: "スイッチの組の指紋", kind: "object", grasp: "out", meaning: "この判断が出た時のスイッチの組の指紋（sw・中身は brain_switch_versions）", values: "sw: 8字の指紋", from: "C switch-fingerprint.switchFingerprint", since: "2026-11-03", seen: 2588, reads: "見張り・本番", files: "api:cron/ops-anomaly・api:migrate-schema・switch-fingerprint", why: "版の記録" },
  { key: "nop", name: "near_opinion", ja: "近い番の意見", kind: "code", grasp: "in", leaf: "next_move", meaning: "入口の近い番の意見（返信/promise_make:数:近さ／-|束の数／timeout）", values: "timeout・-|40・-|0", from: "C meta.near_opinion（CONDUCTOR_NEAR_OPINION）", since: "2026-11-11", seen: 1526, reads: "本番・監査・朝の点検", files: "brain-core・s:audit-ext-speed-daily・s:audit-near-opinion-daily" },
  // 2026-12-26 統括役（合流の組で W1 #1789 a3f7b9568 と W2 #1769 ad2e5b704 が出会い、辞書の試験が「辞書に無い鍵 noe」で止めた）: 把握ではなく材料の読みの時計の記録＝out・版は上げない（grasp の中身は変わらない）
  { key: "noe", name: "near_opinion_end", ja: "近い番の意見の終わり方", kind: "code", grasp: "out", meaning: "nop が timeout の番で先に終えた側（clock＝時計で切れた／cut・sit・emb・rpc・err＝読みが空で返した理由／unk＝印の付け忘れ）。nop は変えない", values: "clock・cut・sit・emb・rpc・err・unk", from: "C meta.near_opinion_end（#1789・記録だけ）", since: "コード", seen: 0, reads: "朝の点検（brain:material_timeout:near_opinion_clock）", files: "brain-core・s:audit-ext-speed-daily", why: "本番に出ていない（12/26 の合流の後に出る）・お客様の把握ではなく材料の読みの時計" },
  { key: "tw", name: "two_choice", ja: "2択の番", kind: "flag", grasp: "in", leaf: "reply_or_aix", meaning: "2択の番", from: "C meta.two_choice_mode", since: "2026-11-06", seen: 208, reads: "監査", files: "s:audit-brain-handoff-signals・s:audit-split-reply-aix" },
  { key: "pp", name: "pending_pickup", ja: "ピックアップ待ち", kind: "flag", grasp: "in", leaf: "waiting_for", meaning: "物件ピックアップがまだの番", from: "C meta.pending_pickup", since: "2026-10-08", seen: 1053, reads: "監査", files: "s:audit-aix-turn-judgment" },
  { key: "cdv", name: "conductor_decision", ja: "統括の判断書", kind: "object", grasp: "part", leaf: "next_move", meaning: "統括の判断書 v1（p 選んだ手・r 順位・c 候補・mp 地図 0/1・dk AIX の机と合う 0/1・n 駅・b 分かれ道・sc 場面・o 開いている約束・sg 提案の短い形・t 試験）", values: "p: reply／n: pickup・proposing／sc: ack・conditions", from: "C conductor-decision.conductorDecisionDigest", since: "2026-12-25", seen: 26, reads: "見張り・本番・台本", files: "api:cron/line-watch-eval・conductor-decision-hand・conductor-ownership", why: "札と数（候補・約束は数だけ）入れる", unclear: "sg（物）の中身を確かめていない", pick: (v) => { if (!isObj(v)) return null; const o: Record<string, unknown> = labelsOfObj(v, ["v", "p", "r", "n", "b", "sc", "mp", "dk"], 40); if (Array.isArray(v.c)) o.n_cands = v.c.length; if (Array.isArray(v.o)) o.n_open = v.o.length; return Object.keys(o).length ? o : null; } },
  { key: "ds0", name: "source_before_guard", ja: "初回の守りの前の出どころ", kind: "code", grasp: "out", meaning: "初回の守りが ds を上書きする前の出どころ（印 ds0:<出所> から）", from: "C first-contact-ds0.ds0FromMarks", since: "コード", seen: 0, reads: "本番・監査・台本", files: "first-contact-ds0・s:audit-guard-hidden-source・s:lib/guard-hidden-source", why: "作りの記録（本番にまだ出ていない）" },
  { key: "cp", name: "checkpoint_stage", ja: "段の点検", kind: "label", grasp: "in", leaf: "station", meaning: "段の点検（20字）", values: "proposing・viewing・applying・hearing・contract", from: "C meta.checkpoint_stage", since: "2026-10-08", seen: 4024, reads: "本番・監査・試験・台本", files: "aix-miss-layer・s:audit-aix-turn-judgment・s:audit-apply-stage" },
  { key: "cs", name: "closing_strategy", ja: "締めの方針", kind: "text", grasp: "out", meaning: "締めの方針（60字の文）", from: "C meta.closing_strategy", since: "2026-10-08", seen: 4024, reads: "本番", files: "conductor-search", why: "文" },
  // 2026-12-28 作業員W2（台帳 #2025 ②）: 返信＋AIX の当たりの数えが読む記録だけの欄＝out。版は上げない（grasp の中身は変わらない・12/26 の noe と同じ）
  { key: "aat", name: "after_aix_template", ja: "AIX の後のテンプレ", kind: "label", grasp: "out", meaning: "AIX を送った直後に続けて送るテンプレの名前（ブレインが書いた名前・40字まで・本文ではない）", values: "テンプレの名前", from: "C meta.after_aix_template（BRAIN_DIGEST_AFTER_AIX_TEMPLATE・既定 all 12/29）", since: "コード", seen: 0, reads: "台本", files: "s:map-tree-both-hit", why: "記録だけ（返信＋AIX の当たりの数え #2025 が digest->>aat で読む）・本番は表で 12/28 19時台から on（名前が入るのはほぼ物件を送る AIX の番だけ＝12/29 13時までの AIX の番 7 は 0・since と seen は辞書の数え直しで直す）・把握に入れるかは本番に出てから決める（入れる時に版を上げる）", unclear: "テンプレの名前に当たるかは post-aix-template-rec が後で当てる（当たらない語も残る）" },
  // 2026-12-28 作業員W2（台帳 #2025 ③・統括役「send_combo も同じ型なら…1つの鍵で済まない時は、次の手に分けてください」）: aat の鍵に入らないので次の手の鍵に分けた。記録だけ＝out・版は上げない（aat と同じ）
  { key: "cmb", name: "send_combo", ja: "組の表の選び", kind: "label", grasp: "out", meaning: "組の表（send-combo-table・SEND_COMBO_TABLE 既定 shadow）が選んだ組の短い字（組|型の頭|手がかりの字#行・24字まで・本文ではない）。組の字 rq＝返信→AIX・ar＝AIX→返信・a＝AIX だけ・aa＝AIX→AIX・p2＝約束→後で AIX・r／rr＝返信だけ", values: "rq|T11|fh#0 の形", from: "C meta.send_combo（brain-decision-ledger.sendComboDigestWordOf・BRAIN_DIGEST_AFTER_AIX_TEMPLATE＝aat と同じスイッチ・既定 all 12/29）", since: "コード", seen: 0, reads: "台本", files: "s:map-tree-both-hit", why: "記録だけ（返信＋AIX の当たりの数え #2025 が組の表の役目を竹内さんの役目と比べる）・本番は表で 12/28 19時台から on（12/29 13時まで 17行中16行・since と seen は辞書の数え直しで直す）・把握に入れるかは本番に出てから決める（入れる時に版を上げる）", unclear: "行の番号は表 SEND_COMBO_ROWS の並び（表に行を足すとずれる）＝数える時は組の字と手がかりの字を正にする" },
  { key: "st", name: "situation", ja: "今の状況の文", kind: "text", grasp: "out", meaning: "ブレインの今の状況（80字の文・BRAIN_DIGEST_SITUATION）", from: "C meta.turn_contract.situation", since: "2026-10-28", seen: 2862, reads: "本番", files: "brain-last-turn-review", why: "文（数は situation_counts）" },
  { key: "jbr", name: "judge_basis", ja: "判断の根拠のメモ", kind: "object", grasp: "out", meaning: "判断の根拠（d 深さ・f 重点・p 優先・o 順番・r 読みの候補の重点・c 選んだ読み・u 目的・m 足りない情報の種類）", from: "C brain-judge-basis.judgeBasisRecDigest", since: "コード", seen: 0, reads: "本番・台本", files: "brain-core・brain-judge-basis・s:judge-basis-score", why: "本番に出ていない（既定 off）" },
  { key: "mcl", name: "material_clash", ja: "材料どうしの食い違い", kind: "object", grasp: "out", meaning: "材料どうしの食い違いの見張り（o・os・w・s・t 番の形の頭文字・p 最初の組の名前 40字）", from: "C material-clash.materialClashDigest", since: "2026-12-02", seen: 1129, reads: "本番", files: "material-clash", why: "見張りの記録" },
  { key: "cxw", name: "cancel_wide", ja: "広げたキャンセルの網", kind: "flag", grasp: "out", meaning: "広げたキャンセルの網だけに当たった番（COMPANY_FACT_CANCEL_WIDE=shadow）", from: "C meta.cancel_wide_shadow", since: "コード", seen: 0, reads: "本番", files: "company-facts", why: "本番に出ていない" },
  { key: "sn", name: "situation_counts", ja: "今の状況の記録の数", kind: "object", grasp: "part", leaf: "sent_reaction", meaning: "今の状況の記録の数（tw 予定の語・tv 内覧・se 送った・ch 確かめた・oi こちらの項目・ou 答えていない項目・po 開いている約束・ao 開いている頼み・cf 食い違い）", from: "C situation-now.situationNowDigest（BRAIN_SITUATION_NOW）", since: "2026-11-18", seen: 1734, reads: "監査・台本", files: "s:audit-aix-turn-judgment・s:check-exam-situation-now・s:lib/situation-check", why: "数だけ入れる", pick: (v) => numsOf(v, ["tw", "tv", "se", "ch", "oi", "ou", "po", "ao", "cf"]) },
  { key: "ls", name: "lesson_ids", ja: "読んだ学び", kind: "code", grasp: "out", meaning: "読んだ学びの id（CONDUCTOR_LESSONS）", from: "C meta.conductor_lessons.ids", since: "コード", seen: 0, reads: "-", why: "本番に出ていない" },
  { key: "lsm", name: "lesson_marks", ja: "同じ型の外れの印", kind: "code", grasp: "out", meaning: "同じ型の外れの印（CONDUCTOR_LESSONS）", from: "C meta.conductor_lessons.mark", since: "コード", seen: 0, reads: "-", why: "本番に出ていない" },
  { key: "ar", name: "route", ja: "申込までの地図の駅", kind: "code", grasp: "in", leaf: "station", meaning: "番ごとの申込までの地図の駅（node|branch|substate|網の版）", values: "applying・pickup・proposing・viewing_arrange・interested・estimate・hearing", from: "C route-digest.routeDigestOf（ROUTE_DIGEST）", since: "2026-11-23", seen: 1493, reads: "本番・監査・試験", files: "api:generate-reply・apply-route-next・metric-map" },
  { key: "ld", name: "action_ledger", ja: "行動台帳の行の数", kind: "code", grasp: "out", meaning: "行動台帳の行の数（e:行|p:約束|d:済み|k:種類）", from: "C meta.action_ledger_counts", since: "コード", seen: 0, reads: "本番", files: "action-ledger-digest", why: "本番に出ていない" },
  { key: "odp", name: "overdue_promises", ja: "期日超えの約束", kind: "code", grasp: "in", leaf: "open_promise", meaning: "統括に渡した期日超えの約束（数|種類+…|果たす一手か 0/1）", from: "C conductor-overdue-promises.overduePromisesDigest", since: "2026-12-22", seen: 6, reads: "監査・台本・試験", files: "s:audit-promise-lifecycle・s:dump-decision-odp・s:lib/exam-night-jobs" },
  { key: "odn", name: "overdue_now", ja: "期日超えの約束の今の数", kind: "code", grasp: "in", leaf: "open_promise", meaning: "渡した数と本当の今の数（渡した|今|差の時間・OVERDUE_NOW_CLOCK）", values: "0|0|0・-|0|0・0|0|8", from: "C meta.overdue_now", since: "2026-11-25", seen: 1047, reads: "朝の点検", files: "s:self-improve" },
  { key: "ck", name: "check_tag", ja: "確認の札", kind: "code", grasp: "part", leaf: "waiting_for", meaning: "確認の札（状態|要件|約束からの時間|閉じた証拠）", values: "closed|募集状況・closed|初期費用・closed|管理会社・open|募集状況", from: "C check-tag.checkTagDigestStr", since: "2026-12-10", seen: 528, reads: "本番", files: "brain-core・check-tag・compose-sentence-plan", why: "状態|要件|時間だけ入れる", unclear: "閉じた証拠（4つ目）の値の形を確かめていない", pick: (v) => headParts(v, 3, 16) },
  // ── D: 番の読み（turn-read・TURN_READ） ──
  { key: "ta", name: "asks_about", ja: "依頼の対象の種類", kind: "labels", grasp: "part", leaf: "substate", meaning: "今ある読み（turn_contract.asks の about:物件・4つまで）", values: "procedure・search_condition・viewing_day・vacancy・property_cost・property_equipment・reaction_to_sent", from: "D turn-read.askAboutDigest", since: "2026-11-11", seen: 2005, reads: "監査", files: "s:audit-turn-read-1111", why: "about だけ入れる（物件の名前・話題の語は入れない）", pick: (v) => { if (!Array.isArray(v)) return null; const xs = [...new Set(v.map((x) => (typeof x === "string" ? x.split(":")[0] : "")).filter((x) => /^[a-z_?]{1,30}$/.test(x)))]; return xs.length ? xs : null; } },
  { key: "li", name: "latent_intent", ja: "奥の意図", kind: "text", grasp: "out", meaning: "奥の意図（50字の文）", from: "D meta.latent_intent", since: "2026-11-11", seen: 2059, reads: "-", why: "文" },
  { key: "tr", name: "turn_read", ja: "番の読み", kind: "code", grasp: "out", meaning: "turn_read（種類|物件|意図|誘導:答え|気持ち・TURN_READ=on）", from: "D turn-read.turnReadDigest", since: "コード", seen: 0, reads: "本番", files: "brain-core", why: "物件の名前が入る・本番に出ていない" },
  { key: "tf", name: "turn_focus", ja: "主と従の話", kind: "code", grasp: "out", meaning: "主の種類×意図>従の種類×意図:扱い（TURN_READ=on）", from: "D turn-read.turnFocusDigest", since: "コード", seen: 0, reads: "本番", files: "brain-core", why: "本番に出ていない" },
  // ── E: 下書きの後（送信の時の把握ではない） ──
  { key: "rdir", name: "reply_close", ja: "返信の締めの型", kind: "label", grasp: "out", meaning: "下書きの締めの型（下書きの後に generate-reply が足す）", values: "promise・answer・invite_estimate・invite_viewing・wait・invite_apply・ask_schedule", from: "E reply-direction.replyStoneOf（generate-reply）", since: "2026-09-15", seen: 489, reads: "本番・監査", files: "api:generate-reply・reply-direction・s:audit-sent-scope-similar", why: "下書きの後に足す＝その時の把握ではない（向きは表の direction 列）" },
  { key: "rst", name: "reply_stone", ja: "石の向き", kind: "label", grasp: "out", meaning: "地図の駅と下書きの締めからの石の向き", values: "promise・hold・next_stone・plant_ahead・same・back・unknown・skip_apply", from: "E reply-direction.replyStoneOf（generate-reply）", since: "2026-09-15", seen: 489, reads: "本番", files: "reply-direction", why: "下書きの後に足す" },
];

/** grasp に入れる欄（in と part） */
export const GRASP_FIELDS: readonly DigestField[] = DIGEST_FIELDS.filter((f) => f.grasp !== "out");
export const digestFieldOf = (key: string): DigestField | undefined => DIGEST_FIELDS.find((f) => f.key === key);

// ─── grasp を作る ─────────────────────────────────────────
const pickDefault = (kind: DigestKind, v: unknown): unknown => {
  if (kind === "label" || kind === "code") return strOf(v, 80);
  if (kind === "labels") { if (!Array.isArray(v)) return null; const xs = v.filter((x): x is string => typeof x === "string" && !!x.trim() && Array.from(x).length <= 40).slice(0, 12); return xs; }
  if (kind === "number") return typeof v === "number" && Number.isFinite(v) ? v : null;
  if (kind === "flag") return v === true || v === 1 ? true : v === false || v === 0 ? false : null;
  return null; // object・text・time はそのままは入れない（pick が要る）
};
/** digest（の欄）→ 辞書の名前の札と数（本文・名前は入れない） */
export function graspFieldsOf(digest: Readonly<Record<string, unknown>> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!digest) return out;
  for (const f of GRASP_FIELDS) {
    if (!(f.key in digest)) continue;
    const raw = digest[f.key];
    if (raw === null || raw === undefined) { if (raw === null && f.nullAs !== undefined) out[f.name] = f.nullAs; continue; }
    const v = f.pick ? f.pick(raw) : pickDefault(f.kind, raw);
    if (v !== null && v !== undefined) out[f.name] = v;
  }
  return out;
}

export type GraspDecision = { id: string; createdMs: number; /** analyzed_msg_ts（無い行は null） */ msgMs: number | null; digest: Readonly<Record<string, unknown>> | null };
export type GraspCell = {
  /** 辞書の版 */ v: string;
  /** 元の判断の記録（brain_decision_logs.id） */ id: string;
  /** 判断を作った時刻 */ at: string;
  /** 判断が読んだ最後のお客様の通の時刻 */ msg_at: string | null;
  /** 判断から送信までの分 */ lag_min: number;
  /** 束を読んで送信より前に作られた判断の数 */ n: number;
  /** 辞書の名前 → 札・数 */ f: Record<string, unknown>;
};
/** grasp が無い理由: before_digest＝digest の始まりより前・no_send＝送信の時刻が無い・late＝束を読んだ判断が送信の後にしか無い・stale＝前の束の判断だけ（24時間の内）・none＝判断が無い */
export type GraspMiss = "ok" | "before_digest" | "no_send" | "late" | "stale" | "none";
export const GRASP_MISS_JA: Record<GraspMiss, string> = { ok: "作れた", before_digest: "digest の始まりより前", no_send: "送信の通が無い", late: "送信の後にしか判断が無い", stale: "前の束の判断だけ", none: "判断が無い" };

/** その番の把握: 束（turnAtMs〜送信）のお客様の通を読み、送信より前に作られた判断のうち一番新しい物（純関数） */
export function graspOfTurn(ds: ReadonlyArray<GraspDecision>, turnAtMs: number, sendMs: number, sinceMs = Date.parse(DIGEST_SINCE)): { cell: GraspCell | null; why: GraspMiss } {
  if (!Number.isFinite(sendMs)) return { cell: null, why: "no_send" };
  if (sendMs < sinceMs) return { cell: null, why: "before_digest" };
  const lo = (Number.isFinite(turnAtMs) ? Math.min(turnAtMs, sendMs) : sendMs) - 1000;
  const withDg = ds.filter((d) => !!d.digest && Number.isFinite(d.createdMs));
  const readsBurst = withDg.filter((d) => (d.msgMs !== null && Number.isFinite(d.msgMs) ? d.msgMs >= lo && d.msgMs <= sendMs : d.createdMs >= lo && d.createdMs <= sendMs));
  const before = readsBurst.filter((d) => d.createdMs <= sendMs);
  if (!before.length) {
    if (readsBurst.length) return { cell: null, why: "late" };
    return { cell: null, why: withDg.some((d) => d.createdMs <= sendMs && d.createdMs >= sendMs - 24 * 3_600_000) ? "stale" : "none" };
  }
  const key = (d: GraspDecision) => (d.msgMs !== null && Number.isFinite(d.msgMs) ? d.msgMs : d.createdMs);
  const best = [...before].sort((a, b) => key(a) - key(b) || a.createdMs - b.createdMs)[before.length - 1];
  return {
    cell: {
      v: GRASP_DICT_VERSION, id: best.id, at: new Date(best.createdMs).toISOString(),
      msg_at: best.msgMs !== null && Number.isFinite(best.msgMs) ? new Date(best.msgMs).toISOString() : null,
      lag_min: Math.round(((sendMs - best.createdMs) / 60_000) * 10) / 10, n: before.length, f: graspFieldsOf(best.digest),
    },
    why: "ok",
  };
}

// ─── 読む所（DB から grasp に要る欄だけを取る・本文の欄は取り出しにだけ使う） ─────────
export const GRASP_SELECT_PREFIX = "g_";
/** PostgREST の select（"g_intent:digest->intent, …"） */
export function graspSelectOf(): string { return GRASP_FIELDS.map((f) => `${GRASP_SELECT_PREFIX}${f.key}:digest->${f.key}`).join(", "); }
/** select の行 → digest の形（取った欄は null も入れる＝aix の null は返信） */
export function digestFromSelected(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of GRASP_FIELDS) { const k = `${GRASP_SELECT_PREFIX}${f.key}`; out[f.key] = k in row ? row[k] ?? null : null; }
  return out;
}

// ─── 書く所の走査（試験が使う・純関数） ─────────────────────────────
/** digest を書く所。until: fn＝関数の終わり（行頭の "}"）まで・obj＝その後の最初の "}," の行まで・line＝その行だけ */
export type DigestWriter = { file: string; anchor: string; until: "fn" | "obj" | "line"; note: string };
export const DIGEST_WRITERS: readonly DigestWriter[] = [
  { file: "app/lib/brain-layers.ts", anchor: "export function toFreshDigest(", until: "fn", note: "A 判断の要点（毎回）" },
  { file: "app/lib/brain-core.ts", anchor: "...toFreshDigest(metaObj, strategyShift)", until: "obj", note: "B 保存の時（cw・emoF・emoSrc）" },
  { file: "app/lib/brain-decision-ledger.ts", anchor: "export function brainDecisionDigestExtra(", until: "fn", note: "C 判断の記録の足し（毎回）" },
  { file: "app/lib/turn-read.ts", anchor: "export function turnReadDigestExtra(", until: "fn", note: "D 番の読み（TURN_READ）" },
  { file: "app/api/generate-reply/route.ts", anchor: "{ ...dg, ", until: "line", note: "E 下書きの後（rdir・rst）" },
  { file: "app/lib/conductor-replan-server.ts", anchor: "{ ...(row.digest ?? {}),", until: "line", note: "E 立て直しの後（rp）" },
];
/** 走査で拾うが digest の鍵ではない物（toFreshDigest の mg の中の物 { p, pt, s, q }） */
export const SCAN_IGNORE: readonly string[] = ["p", "pt", "s"];
/** 書く所の文 → その範囲（見つからない時は null） */
export function digestWriterRegion(text: string, w: DigestWriter): string | null {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => l.includes(w.anchor));
  if (i < 0) return null;
  if (w.until === "line") return lines[i];
  let j = i + 1;
  if (w.until === "fn") while (j < lines.length && lines[j] !== "}") j++;
  else while (j < lines.length && !/^\s*\},?\s*$/.test(lines[j])) j++;
  return j < lines.length ? lines.slice(i, j + 1).join("\n") : null;
}
/** 書く所の範囲 → 書いている鍵（(out as …).鍵 = ／ out.鍵 = ／ o.鍵 = ／ ? { 鍵: ／ { ...dg, 鍵 } ／ 物の字の4字下げの行） */
export function digestKeysInSource(src: string): string[] {
  const keys = new Set<string>();
  const add = (k: string | undefined) => { if (k && /^[A-Za-z][A-Za-z0-9]{0,9}$/.test(k) && !SCAN_IGNORE.includes(k)) keys.add(k); };
  const keysOfList = (s: string) => { for (const part of s.split(",")) add(/^\s*([A-Za-z][A-Za-z0-9]*)\s*(?::|$)/.exec(part)?.[1]); };
  for (const m of src.matchAll(/\(out as Record<string, unknown>\)\.([A-Za-z][A-Za-z0-9]*)\s*=(?!=)/g)) add(m[1]);
  for (const m of src.matchAll(/\b(?:out|o)\.([A-Za-z][A-Za-z0-9]*)\s*=(?!=)/g)) add(m[1]);
  for (const m of src.matchAll(/\?\s*\{\s*([A-Za-z][A-Za-z0-9]*)\s*[:},]/g)) add(m[1]);
  for (const m of src.matchAll(/\?\s*\{([^{}()]*)\}/g)) keysOfList(m[1]);
  for (const m of src.matchAll(/\{\s*\.\.\.(?:dg|\(row\.digest \?\? \{\}\)),\s*([^}]*)\}/g)) keysOfList(m[1]);
  for (const line of src.split(/\r?\n/)) add(/^ {4}([a-z][A-Za-z0-9]*)\s*(?::|,)/.exec(line)?.[1]);
  return [...keys].sort();
}
/** 辞書に無い鍵（走査で見つけた物のうち） */
export function undocumentedKeys(keys: readonly string[]): string[] { return keys.filter((k) => !digestFieldOf(k)); }

/** 7:30 の報告の数（欄の数・本番に出た数・grasp に入れる数・確かめていない数・衝突・誰も読まない欄） */
export function digestDictSummary(): { fields: number; inProd: number; codeOnly: number; grasp: number; graspIn: number; graspPart: number; unclear: string[]; clash: string[]; noReader: string[] } {
  return {
    fields: DIGEST_FIELDS.length, inProd: DIGEST_FIELDS.filter((f) => f.seen > 0).length, codeOnly: DIGEST_FIELDS.filter((f) => f.seen === 0).length,
    grasp: GRASP_FIELDS.length, graspIn: DIGEST_FIELDS.filter((f) => f.grasp === "in").length, graspPart: DIGEST_FIELDS.filter((f) => f.grasp === "part").length,
    unclear: DIGEST_FIELDS.filter((f) => f.unclear).map((f) => f.key), clash: DIGEST_FIELDS.filter((f) => f.clash).map((f) => f.key),
    noReader: DIGEST_FIELDS.filter((f) => f.reads === "-").map((f) => f.key),
  };
}
