// scripts/lib/grasp-reread.ts — 読みの無い古い番の AIX-META を、今回の層の LLM の欄だけ読み直す道具の純関数（台帳 #2081 (d)・作業員W2 12/30・既定 off）
//
// 統括役 12/30 0時台の OK と条件（言葉のまま）:
//   「材料は試験と同じく、申込の書類の手前で切り、個人情報を伏せる。」「係の列に OpenAI で積み、1日の OpenAI の上限の関所を通す。確かめの 60番は上限 $1.0。」
//   「結果は exam-cache に src=reread@版 で置き、DB には書かない。」「全部を埋めるのは、確かめの数（欄ごとの合う割合と結末の効き）を統括役に送り、欄ごとの線を通ってから。」
//   「積むのは 12/30 の昼の束の後。」「「推定の印」を本物の読みと必ず分けたままにしてください。」
//   訂正の OK: 「読み直すのは、今回の層の LLM の欄だけです（intent・emo・hes・sig は今回の発言だけ・cp は LLM の部分）。brain-core の字と同じかを試験で止める形も良いです。
//     brain-core そのものは直さないでください。」「sg は customer_state の段の写しなので、ar と同じ「決まりが作る欄」で数えてください。LLM の読み直しからも外します。」
//
// 理解の書面（4点）:
//   ①形＝順に行う手（選ぶ --plan → 回す --run → 数える --score）。回すは番ごとの繰り返し（申込の門 → 伏せる → 網 → 呼ぶ → 札に直す）。
//     分かれ道は番ごとの「送らない」だけ（理由ごとに数える）。合流は --score の1か所。埋める（古い番に当てる）はこの版に無い＝欄ごとの線を通ってから作る。
//   ②前提＝入口は表 conductor_turn_vectors（竹内さん本人の番）。確かめの番は、本物の読み（grasp）があり、5つの欄（意図・気持ち・買う合図・段の点検・考え方）が揃い、
//     判断が今回の層（brain_decision_logs.analysis_mode＝fresh）で、申込の後の駅でない番を、新しい方から会話ごとに2番まで。
//     材料の切り目＝判断が読んだ会話の終わり（grasp.msg_at＝判断が読んだ最後のお客様の通まで・無ければ判断の時刻 grasp.at より前）。
//       表の turn_at は番の最初のお客様の通で切り目に使わない（今回の発言が落ちる）。送信（outcome.at）でも切らない（判断の後・送信の前の通は判断が読んでいない）。
//     読み直す欄（今回の層の LLM の欄だけ）: 意図 intent・気持ち emo（brain-core と同じ customer-mindset の部品で組む）・迷い hes・
//       買う合図 sig（今回の発言だけ＝purchase_signal_event・digest の sig は合成の前の今回の層の値）・段の点検 cp（LLM の値・brain-core と同じ correctBrainStage の直しを、その時の sg で当てた値も並べる）。
//     読み直さない欄: 段 sg（customer_state の段の写し＝brain-core の customer_stage_now）・駅 ar・考え方 ms・状況の数 sn（どれも決まりが作る欄）。
//     読み直しで作れない所（数えの時に分けて読む）: 意図の後ろの決まり（条件の変更→desire・送った物件の一部の見送り→desire）・cp の戦略の値での埋め・
//       内覧の調整中に条件の変更を言われた番の段の直しの例外（condition_change_type は頼まない＝読み直しは viewing に直す側）・
//       ブレインの材料（メモ・台帳・物件・前回の分析）は渡さない＝会話の直近 12通だけ。
//     例外（送らない）: テストの会話・申込の記録が番の時刻より前（turn-application-gate）・申込の書類／個人の値の名残・審査の事情・最後の通がお客様でない・会話が読めない。
//     送り先が OpenAI でなければ1回も呼ばない（plain-reply-control の守り）。上限の前で止める。
//     気持ちの項目の字は mindsetFreshOutputItem({})＝既定の段（MINDSET_GAP_NEAR_ONLY は読み込み時の定数で env だけを見る＝{} では off）。
//       本番の env で on でも足されるのは decide_gap の決まりだけで、気持ちの12種の選択肢は同じ（試験で止める）。番の表に指示の字の指紋 sys を残し、回す時に違えば止める。
//     本物の気持ちの札には旧の7択の字（前向き・普通・不安 など）が混ざる（本番の今回の層は mindset が読めない時に emotion の字を使う）。
//       読み直しは mindset だけを頼むので旧の字にはならない＝気持ちは「本物が今の12種の番だけ」の合う割合（emo12）も並べて読む。
//   ③入れ物＝置き場 exam-cache/grasp-reread（番の表・読み直しの行・数えの表を別のファイルに）。中身は札と数だけ（本文・名前は書かない・会話は頭8字）。DB には書かない。
//     読み直しの行の印は src＝reread@<版>（本物の読み grasp と混ぜない・朝の数えも足し合わせない）。
//   ④言い直し（私の要約）: 本物の読みのある番 60 を、試験と同じ切りと伏せで OpenAI に読み直させ、欄ごとに本物の読みと合う割合と、
//     買う合図・迷いの札の効き（申込30日・内覧14日の Brier）が本物の読み並みかを数えて統括役へ送る。線を通った欄だけ、後で古い番を埋める。
// 試験: scripts/lib/__tests__/grasp-reread.test.ts（LLM も DB も使わない・brain-core の字の写しが本物と同じかも止める）
import { createHash } from "node:crypto";
import { join } from "node:path";
import { addressNamesOf, maskExamText } from "../../app/lib/text-mask-names";
import { cutBeforeApplicationMaterial, piiValueSignal } from "../../app/lib/test-pii-guard";
import { screeningSensitiveSignal } from "../../app/lib/screening-sensitive";
import { stripScreeningStaticTexts } from "../../app/lib/screening-static-texts";
import { MINDSET_STATES, mindsetEmotionLabel, mindsetFreshOutputItem, normalizeMindset } from "../../app/lib/customer-mindset";
import { correctBrainStage } from "../../app/lib/brain-stage";
import type { CustomerStage } from "../../app/lib/customer-state";
import { altUsageUsd } from "../../app/lib/llm-price";
import { turnOutcomeOf, type TurnOutcome } from "./turn-outcomes";

export const GRASP_REREAD_VERSION = "grasp-reread@1";
/** 読み直しの印（本物の読み grasp と混ぜない） */
export const GRASP_REREAD_SRC = `reread@${GRASP_REREAD_VERSION}`;
/** 呼び出しの名札（LLM_ALT_ROUTES=exam_grasp_reread=openai で OpenAI に回す） */
export const GRASP_REREAD_ACTION = "exam_grasp_reread";
/** 確かめの 60番の上限（統括役の条件） */
export const GRASP_REREAD_MAX_USD = 1;
export const GRASP_REREAD_MAX_TOKENS = 900;
export const GRASP_REREAD_CHECK_N = 60;
export const GRASP_REREAD_PER_CONV = 2;
/** 渡す会話の通の数（番の時刻より前の新しい方から）と1通の字数 */
export const GRASP_REREAD_MSGS = 12;
export const GRASP_REREAD_MSG_CHARS = 600;
/** 本番のブレインが OpenAI になった時刻（12/27 10:15 JST）。本物の読みの作り手で合う割合を分けて出す */
export const OPENAI_BRAIN_SINCE = "2026-12-27T01:15:00Z";
/** この版で作る組（埋める組はまだ無い＝線を通ってから） */
export const GRASP_REREAD_SETS = ["check"] as const;
export type RereadSet = typeof GRASP_REREAD_SETS[number];
export const isRereadSet = (s: unknown): s is RereadSet => (GRASP_REREAD_SETS as readonly unknown[]).includes(s);

export const REREAD_DIR = (root: string) => join(root, "grasp-reread");
export const rereadPlanFileOf = (root: string, set: RereadSet) => join(REREAD_DIR(root), `plan-${set}.json`);
export const rereadResultsFileOf = (root: string, set: RereadSet) => join(REREAD_DIR(root), `results-${set}.jsonl`);
export const rereadSummaryFileOf = (root: string, set: RereadSet) => join(REREAD_DIR(root), `summary-${set}.json`);

// ─── 1. brain-core の字の写し（そのまま写す・brain-core に同じ字が1回ずつあるかを試験で止める＝brain-core が変わったら落ちる）────────
/** 今回の層の出力の決まり（app/lib/brain-core.ts の出力の形の行・追加で出力する項目の行・thisTurnOnlyRule から写した） */
export const BRAIN_DEFS = {
  customer_intent: "お客様の今回の問い合わせ意図。次のいずれか1つ: question(疑問・確認質問―答えるだけでOK) / consultation(相談・アドバイス求め―選択肢提示) / desire(希望・条件・要望の表明―受け止め→提案) / decision(申込・内見・決定の意思表示―次ステップ案内) / positive(物件や提案への前向き反応―背中を押す) / negative(懸念・不安・否定的反応―解消してから次へ) / chat(雑談・一言―軽い返し)。当てはまるものがなければnull。※条件変更ルール（最重要）:最新メッセージにエリア・家賃・間取り・こだわり等の変更・追加・緩和が明示されている場合は、他のintent種別との競合に関係なく必ずdesireに設定すること（condition_change_typeと同一判定基準。フェイルクローズはnullではなくdesireに倒すこと）",
  customer_questions: "顧客の最新メッセージに含まれる質問・確認事項を全て列挙（最大5件・各40字以内・質問の意図が分かる形で）。過去メッセージの質問は含めない。質問がなければ空配列 []",
  hesitancy_pattern: "顧客が決断を保留するパターンを最新メッセージで示しているか。'thinking'（検討します）/ 'callback'（また連絡します）/ 'waiting'（少し待ってほしい）/ 'undecided'（複数物件で迷い）/ 'timeline'（○月に決めたい）のいずれか1つ。なければnull",
  checkpoint_stage: "会話の実態フェーズ。hearing(ヒアリング中)・proposing(物件提案中)・viewing(内覧の調整中〜内覧後の検討中)・applying(申込検討中〜申込書提出)・contract(契約済み)のいずれか。conversations.statusやconversation_checkpointsの内容、メッセージの文脈を総合して判断。判断できない場合はnull。",
  purchase_signal_level: "none/soft/strong/peak のいずれか。none=購買シグナルなし（挨拶・一般質問・雑談のみ、customer_intent=chat/null含む）/ soft=設備・費用・間取り・審査等の具体的な物件確認質問が1件=本気検討始まりシグナル（customer_questions が1件以上かつ具体的内容）/ strong=異カテゴリ2件以上の質問が重なっている（設備→入居日・費用→審査等）または複数物件の同時比較=申込前の高熱シグナル（customer_questions が2件以上かつ異カテゴリ、またはhesitancy_pattern=undecided）/ peak=申込直前最強シグナル。以下のいずれか1つでも該当したら質問件数に関係なく必ず peak にすること（成約データ分析で判明した盲点シグナル。1件しか質問がなくても soft/strong に落とさない）: ①申込許可伺い=「申し込んでもいいですか？」「一度お申し込みして内覧行きたいです」「抑えるだけ抑えててもいいんですか？」「申し込みするだけして通れば進みたい」「見学して決める形になりますが、それでも申し込みできますか？」等、申込の可否・許可を顧客側から伺ってきた ②物件名指し確定=「待ってください！！ここがいいです！」「○○に決めます」「○○で申請したいと思います」「やはり○○の物件にしようかな」等、特定物件を名指しで選んだ ③金額そのものの復唱=「153,200円ですか😭」「18万ですか😭」「4万台で、お願いします」等、見積・費用の金額をそのまま復唱してきた（落胆の絵文字を伴っても離脱ではなく最終障壁が価格のみのサイン） ④手続き・審査プロセスの具体質問=「保証会社はどこになりますか？」「クレジット払いは可能ですか？どのような流れになりますか」「必要書類は何ですか」等、買う前提の手続き質問 ⑤入居日逆算質問=「いつ入居なりそうですか？」「ここの入居はいつからいけるんですか？」「最長はいつまで伸ばせますか？」 ⑥入居日が具体的な日付・曜日・月で確定している ⑦他の申込者の有無を顧客側から自発的に確認している ⑧customer_questions が3件以上の連続具体質問。判断できない場合は none",
  purchase_signal_event: "\"purchase_signal_event\"（今回の発言だけで見た購買シグナル none/soft/strong/peak。基準は ai_summary_json.purchase_signal_level の説明と同じ。会話全体の蓄積はコード側で前回と合わせる）",
  this_turn_only: "今回の発言がお礼・了承・あいさつだけ（「お願いします」「承知致しました」「ありがとうございます」「こんにちは」等・質問も依頼も条件も無い）の時: customer_questions は []・hesitancy_pattern は null（前の発言の質問・迷いを書き写さない）。",
} as const;
export type BrainDefKey = keyof typeof BRAIN_DEFS;
/** brain-core の中で探す字（鍵ごと） */
export function brainDefNeedles(): Array<{ key: BrainDefKey; needle: string }> {
  return [
    { key: "customer_intent", needle: `"customer_intent": "${BRAIN_DEFS.customer_intent}"` },
    { key: "customer_questions", needle: `"customer_questions": ["${BRAIN_DEFS.customer_questions}"]` },
    { key: "hesitancy_pattern", needle: `"hesitancy_pattern": "${BRAIN_DEFS.hesitancy_pattern}"` },
    { key: "checkpoint_stage", needle: `"checkpoint_stage": "${BRAIN_DEFS.checkpoint_stage}"` },
    { key: "purchase_signal_level", needle: `"purchase_signal_level": "${BRAIN_DEFS.purchase_signal_level}"` },
    { key: "purchase_signal_event", needle: BRAIN_DEFS.purchase_signal_event },
    { key: "this_turn_only", needle: BRAIN_DEFS.this_turn_only },
  ];
}

/** 読み直しの指示（決まった字だけ・会話の中身は入らない）。気持ちの項目は brain-core と同じ mindsetFreshOutputItem（既定の段＝env なし） */
export function rereadSystemOf(): string {
  return [
    "あなたは賃貸仲介（スモラ）の LINE の会話を読む担当です。返信・提案・AIX は書きません。",
    "会話の ★ の行が、今回のお客様の発言です。今回の発言について、次の項目だけを JSON で出力してください（JSON のみ・説明文なし）。",
    "",
    "【出力（JSON のみ）】",
    `{"customer_intent": "${BRAIN_DEFS.customer_intent}", "customer_questions": ["${BRAIN_DEFS.customer_questions}"], "hesitancy_pattern": "${BRAIN_DEFS.hesitancy_pattern}", "checkpoint_stage": "${BRAIN_DEFS.checkpoint_stage}"}`,
    `- 追加で出力する項目: ${mindsetFreshOutputItem({})}、${BRAIN_DEFS.purchase_signal_event}。`,
    `- ai_summary_json は出力しない。ai_summary_json.purchase_signal_level の説明: ${BRAIN_DEFS.purchase_signal_level}`,
    `- ${BRAIN_DEFS.this_turn_only}`,
    "- 会話に書かれていない事は作らない。分からない項目は null。",
  ].join("\n");
}
/** 読み直しの指示の字の指紋（番の表を作った時と回す時で同じかを見る＝brain-core の写し・気持ちの項目の段が変われば違う） */
export const rereadSysFingerprint = (): string => createHash("sha1").update(rereadSystemOf()).digest("hex").slice(0, 12);

// ─── 2. 送る文（試験と同じ切りと伏せ・送らない番は理由と種類だけ）──────────────────────────────
export type RereadMsg = { sender: string; text: string | null; at: string };
export type RereadSkipWhy = "empty" | "no_customer_last" | "application" | "pii" | "screening";
export const REREAD_SKIP_JA: Record<RereadSkipWhy, string> = {
  empty: "会話が無い", no_customer_last: "最後の通がお客様でない", application: "申込の書類・個人の値の名残", pii: "伏せた後も個人の値", screening: "審査の事情",
};
export type RereadPrompt = { ok: true; system: string; user: string; chars: number } | { ok: false; why: RereadSkipWhy; kind: string | null };
/** messages の1行を送る文の材料に（画像・ファイルは決まった字だけ＝ファイルの名は渡さない）。どの順に読んだ行も古い順に並べ直す */
export type RereadMsgRow = { sender: string | null; text: string | null; image_url?: string | null; file_url?: string | null; created_at: string };
export function rereadMsgsOf(rows: ReadonlyArray<RereadMsgRow>): RereadMsg[] {
  return [...rows].filter((r) => !!r && typeof r.created_at === "string")
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .map((r) => ({ sender: String(r.sender ?? ""), at: r.created_at, text: String(r.text ?? "").trim() ? String(r.text) : r.image_url ? "［画像］" : r.file_url ? "［ファイル］" : "" }));
}
/** grasp の判断の id（無ければ null） */
export function graspIdOf(grasp: unknown): string | null {
  const g = grasp && typeof grasp === "object" && !Array.isArray(grasp) ? (grasp as Record<string, unknown>) : null;
  return g && typeof g.id === "string" && g.id ? g.id : null;
}

const jstStamp = (iso: string): string => {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "--/-- --:--";
  const s = new Date(ms + 9 * 3_600_000).toISOString();
  return `${s.slice(5, 7)}/${s.slice(8, 10)} ${s.slice(11, 16)}`;
};
/** 会話の行（古い順・時刻・お客様とこちらの札だけ・★ は最後のこちらの通より後のお客様の通） */
export function rereadUserOf(msgs: ReadonlyArray<RereadMsg>): string {
  let lastStaff = -1;
  msgs.forEach((m, k) => { if (m.sender !== "customer") lastStaff = k; });
  const lines = msgs.map((m, k) => `[${jstStamp(m.at)}] ${m.sender === "customer" && k > lastStaff ? "★" : ""}${m.sender === "customer" ? "お客様" : "こちら"}: ${String(m.text ?? "").replace(/\s+/g, " ").trim().slice(0, GRASP_REREAD_MSG_CHARS)}`);
  return ["【会話（古い順・★ が今回のお客様の発言）】", ...lines].join("\n");
}

/**
 * 送る文を作る。順は ①形（空・最後の通がお客様）②申込の書類・個人の値の名残（伏せる前の1通ずつ）③伏せる（maskExamText・名前は YUMA）
 *   ④伏せた後にもう一度② ⑤伏せた後の文全体の個人の値 ⑥本番の網（審査の事情・決まりの文を外してから・伏せる前の文にも当てる）。どれかに当たれば送らない。
 *   msgs は材料の切り目より前の通の全部（古い順）。② は全部の通で見る（試験と同じく、書類・個人の値の後の番は、渡す 12通の外に書類があっても送らない）。
 *   渡すのは新しい方から GRASP_REREAD_MSGS 通だけ（① と ③〜⑥ はその通で見る・伏せる名前は全部の通のこちらの文から拾う）。
 */
export function rereadPromptOf(i: { msgs: ReadonlyArray<RereadMsg>; customerName: string | null }): RereadPrompt {
  const all = i.msgs.filter((m) => !!m && typeof m.at === "string");
  const msgs = all.slice(-GRASP_REREAD_MSGS);
  if (!msgs.length || !msgs.some((m) => String(m.text ?? "").trim())) return { ok: false, why: "empty", kind: null };
  if (msgs[msgs.length - 1].sender !== "customer") return { ok: false, why: "no_customer_last", kind: null };
  const raw = cutBeforeApplicationMaterial(all);
  if (raw.cutAt !== null) return { ok: false, why: "application", kind: raw.reason };
  const names = addressNamesOf(all.filter((m) => m.sender !== "customer").map((m) => m.text ?? ""));
  const masked = msgs.map((m) => ({ sender: m.sender, at: m.at, text: maskExamText(m.text ?? "", i.customerName, names) }));
  const again = cutBeforeApplicationMaterial(masked);
  if (again.cutAt !== null) return { ok: false, why: "application", kind: again.reason };
  const user = rereadUserOf(masked);
  const pii = piiValueSignal(user);
  if (pii) return { ok: false, why: "pii", kind: pii };
  const sens = screeningSensitiveSignal(stripScreeningStaticTexts(user)) ?? screeningSensitiveSignal(stripScreeningStaticTexts(msgs.map((m) => m.text ?? "").join("\n")));
  if (sens) return { ok: false, why: "screening", kind: sens.category };
  const system = rereadSystemOf();
  return { ok: true, system, user, chars: system.length + user.length };
}
/** 送らなかった番の1行（数と種類だけ） */
export function rereadSkipLine(why: Partial<Record<string, number>>, kinds: Record<string, number> = {}): string {
  const total = Object.values(why).reduce((a: number, x) => a + (x ?? 0), 0);
  if (!total) return "送らない番 0";
  const kindPart = (w: string) => {
    const ks = Object.entries(kinds).filter(([k]) => k.startsWith(`${w}:`)).map(([k, n]) => `${k.slice(w.length + 1)} ${n}`);
    return ks.length ? `（種類 ${ks.join("・")}）` : "";
  };
  const ja = (w: string) => (REREAD_SKIP_JA as Record<string, string>)[w] ?? (REREAD_GATE_JA as Record<string, string>)[w] ?? w;
  return `送らない番 ${total}: ${Object.entries(why).filter(([, n]) => (n ?? 0) > 0).map(([w, n]) => `${ja(w)} ${n}${kindPart(w)}`).join("・")}`;
}
/** DB で見る門（送る文の前）: テストの会話・申込の記録が番の時刻より前・番の行が無い */
export type RereadGateWhy = "test_conv" | "applied" | "no_row";
export const REREAD_GATE_JA: Record<RereadGateWhy, string> = { test_conv: "テストの会話", applied: "申込の記録が番の時刻より前", no_row: "番の行が読めない" };

// ─── 3. 答えを札に直す（brain-core と同じ許可リスト・同じ気持ちの部品・同じ段の直し）──────────────────
export const INTENT_LABELS = ["question", "consultation", "desire", "decision", "positive", "negative", "chat"] as const;
export const HES_LABELS = ["thinking", "callback", "waiting", "undecided", "timeline"] as const;
export const SIG_LABELS = ["none", "soft", "strong", "peak"] as const;
export const CP_LABELS = ["hearing", "proposing", "viewing", "applying", "contract"] as const;
export type RereadFields = { intent: string | null; emo: string | null; hes: string | null; sig: string | null; cp_raw: string | null; cp: string | null; qn: number };
const pickOf = (v: unknown, set: readonly string[]): string | null => (typeof v === "string" && set.includes(v) ? v : null);

/** 答えの文（JSON）を札に直す。cp は LLM の値（cp_raw）と、その時の sg で correctBrainStage を当てた値（cp・since は無いので内覧後は直さない） */
export function parseRereadAnswer(text: string | null | undefined, ctx: { sg: string | null; atMs: number }): { ok: true; f: RereadFields } | { ok: false; why: string } {
  const t = String(text ?? "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return { ok: false, why: "JSON が無い" };
  let o: unknown;
  try { o = JSON.parse(t.slice(a, b + 1)); } catch { return { ok: false, why: "JSON が読めない" }; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, why: "JSON の形が違う" };
  const r = o as Record<string, unknown>;
  const cpRaw = pickOf(r.checkpoint_stage, CP_LABELS);
  const cp = correctBrainStage(cpRaw, ctx.sg ? { stage: ctx.sg as CustomerStage, since: null } : null, ctx.atMs).stage ?? null;
  const emo = mindsetEmotionLabel(normalizeMindset(r.mindset, { env: {} })) ?? (typeof r.emotion === "string" && r.emotion.trim() ? r.emotion.trim().slice(0, 10) : null);
  const qn = Array.isArray(r.customer_questions) ? r.customer_questions.filter((x) => typeof x === "string" && x.trim()).length : 0;
  return { ok: true, f: { intent: pickOf(r.customer_intent, INTENT_LABELS), emo, hes: pickOf(r.hesitancy_pattern, HES_LABELS), sig: pickOf(r.purchase_signal_event, SIG_LABELS), cp_raw: cpRaw, cp, qn } };
}

// ─── 4. 本物の読み（grasp の f の札）と確かめの番の選び ──────────────────────────────────────
export type RealFields = { intent: string | null; emo: string | null; hes: string | null; sig: string | null; cp: string | null; sg: string | null; ms: string | null };
/** grasp.f の札（辞書の name の鍵）。空の字は null */
export function realFieldsOf(f: unknown): RealFields {
  const o = f && typeof f === "object" && !Array.isArray(f) ? (f as Record<string, unknown>) : {};
  const s = (k: string) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim() : null);
  return { intent: s("customer_intent"), emo: s("emotion"), hes: s("hesitancy"), sig: s("purchase_signal"), cp: s("checkpoint_stage"), sg: s("stage_now"), ms: s("mindset") };
}
/**
 * 読み直しの材料の切り目（判断が読んだ会話の終わり・この時刻より前の通だけを渡す）。
 *   grasp.msg_at（判断が読んだ最後のお客様の通＝analyzed_msg_ts）があればその通まで（含む＝+1ms）・無ければ判断を作った時刻 grasp.at より前。どちらも読めなければ null（送らない）。
 *   2026-12-30 作業員W2: 表の turn_at は番の最初のお客様の通（conductor-turn-vectors-server の turnAt）で、送信の時刻でも判断の時刻でもない。
 *   turn_at で切ると今回のお客様の発言が材料から落ちる（★ の通が無い読み直しになる）＝本物の読みと同じ材料にならない
 */
export function rereadCutoffOf(grasp: unknown): { ms: number; from: "msg_at" | "at" } | null {
  const g = grasp && typeof grasp === "object" && !Array.isArray(grasp) ? (grasp as Record<string, unknown>) : null;
  if (!g) return null;
  const m = typeof g.msg_at === "string" ? Date.parse(g.msg_at) : NaN;
  if (Number.isFinite(m)) return { ms: m + 1, from: "msg_at" };
  const a = typeof g.at === "string" ? Date.parse(g.at) : NaN;
  return Number.isFinite(a) ? { ms: a, from: "at" } : null;
}
export type RereadCandIn = { key: string; conv: string; at: string; grasp: unknown; mode: string | null; node: string | null };
/** cut＝材料の切り目（ISO・この時刻より前の通） */
export type RereadCand = RereadCandIn & { real: RealFields; gid: string; cut: string };
export type RereadCandSkip = "no_grasp" | "fields" | "not_fresh" | "post_apply" | "no_time" | "per_conv";
export const REREAD_CAND_SKIP_JA: Record<RereadCandSkip, string> = {
  no_grasp: "読みが無い", fields: "5つの欄が揃っていない", not_fresh: "今回の層の判断でない（全項目・不明）", post_apply: "申込の後の駅",
  no_time: "判断が読んだ時刻が読めない（材料を切れない）", per_conv: "同じ会話の番が多い（会話ごとに2番まで）",
};
/** 申込の後の駅（読み直しの対象の外） */
export const REREAD_POST_APPLY_NODES: readonly string[] = ["applying", "won"];
/** 確かめの番の候補（新しい順・会話ごとに perConv まで）。門（DB）はこの後に1番ずつ当てて N 番まで取る */
export function rereadCandidatesOf(rows: ReadonlyArray<RereadCandIn>, opts: { perConv?: number } = {}): { cands: RereadCand[]; skipped: Record<RereadCandSkip, number> } {
  const per = opts.perConv ?? GRASP_REREAD_PER_CONV;
  const skipped: Record<RereadCandSkip, number> = { no_grasp: 0, fields: 0, not_fresh: 0, post_apply: 0, no_time: 0, per_conv: 0 };
  const byConv = new Map<string, number>();
  const cands: RereadCand[] = [];
  const sorted = [...rows].sort((x, y) => Date.parse(y.at) - Date.parse(x.at) || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  for (const r of sorted) {
    const g = r.grasp && typeof r.grasp === "object" && !Array.isArray(r.grasp) ? (r.grasp as Record<string, unknown>) : null;
    const gid = g && typeof g.id === "string" ? g.id : null;
    if (!g || !gid) { skipped.no_grasp++; continue; }
    const real = realFieldsOf(g.f);
    if (!real.intent || !real.emo || !real.sig || !real.cp || !real.ms) { skipped.fields++; continue; }
    if (r.mode !== "fresh") { skipped.not_fresh++; continue; }
    if (r.node && REREAD_POST_APPLY_NODES.includes(r.node)) { skipped.post_apply++; continue; }
    const cut = rereadCutoffOf(g);
    if (!cut) { skipped.no_time++; continue; }
    const k = byConv.get(r.conv) ?? 0;
    if (k >= per) { skipped.per_conv++; continue; }
    byConv.set(r.conv, k + 1);
    cands.push({ ...r, real, gid, cut: new Date(cut.ms).toISOString() });
  }
  return { cands, skipped };
}

// ─── 5. 結末の印（表の行から・#2081 の 12/29 夜の数えと同じ作り）と札の効き（Brier）──────────────────────
export type TableOutcomeIn = {
  conv: string; turn_at: string; next_at: string | null; backdata_at: string | null;
  outcome: { at?: string | null; viewing?: string | null; applied?: string | null; days?: { viewing?: number | null; applied?: number | null } | null } | null;
};
const H = 3_600_000;
/** 表の行の結末（申込30日・内覧14日・止まり7日）。窓は表を埋めた時刻（backdata_at）で閉じる・読めなければ nowMs */
export function tableRowOutcomeOf(r: TableOutcomeIn, nowMs: number): TurnOutcome {
  const sendMs = Date.parse(String(r.outcome?.at ?? r.turn_at));
  const snap = Date.parse(String(r.backdata_at ?? "")) || nowMs;
  const nextH = r.next_at && Number.isFinite(sendMs) ? (Date.parse(r.next_at) - sendMs) / H : null;
  const dv = r.outcome?.days?.viewing, da = r.outcome?.days?.applied;
  const nx = [typeof dv === "number" && dv >= 0 ? { kind: "内覧", h: dv * 24 } : null, typeof da === "number" && da >= 0 ? { kind: "申込", h: da * 24 } : null]
    .filter((x): x is { kind: string; h: number } => !!x).sort((a, b) => a.h - b.h)[0] ?? null;
  const at = Number.isFinite(sendMs) ? new Date(sendMs).toISOString() : String(r.turn_at);
  return turnOutcomeOf({ conv: r.conv.slice(0, 8), at, nextCustH: nextH !== null && Number.isFinite(nextH) ? nextH : null, next: nx }, { viewing: r.outcome?.viewing ?? null, applied: r.outcome?.applied ?? null }, snap);
}
export type LabelSample = { conv8: string; label: string; y: boolean | null };
/** 札ごとの割合（学ぶ側で n≥minN の札だけ・ほかは全体の割合）で当てた時の Brier と、全体の割合だけの Brier。窓が閉じていない番（y=null）は数えない */
export function labelBrierOf(train: ReadonlyArray<LabelSample>, test: ReadonlyArray<LabelSample>, minN = 5): { n: number; base: number | null; label: number | null } {
  const tr = train.filter((x) => x.y !== null), te = test.filter((x) => x.y !== null);
  if (!tr.length || !te.length) return { n: te.length, base: null, label: null };
  const p0 = tr.filter((x) => x.y).length / tr.length;
  const by = new Map<string, { n: number; y: number }>();
  for (const x of tr) { const b = by.get(x.label) ?? { n: 0, y: 0 }; b.n++; if (x.y) b.y++; by.set(x.label, b); }
  const pOf = (l: string) => { const b = by.get(l); return b && b.n >= minN ? b.y / b.n : p0; };
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  const br = (p: (x: LabelSample) => number) => r4(te.reduce((a, x) => a + (p(x) - (x.y ? 1 : 0)) ** 2, 0) / te.length);
  return { n: te.length, base: br(() => p0), label: br((x) => pOf(x.label)) };
}

// ─── 6. 番の表・読み直しの行・数え ──────────────────────────────────────────────────
/** 番の表の1番（本文・名前・会話の全部の id は持たない＝会話は頭8字・材料の切り目と番の時刻だけ。回す時に表の行を turn_at と会話の頭8字で読み直す） */
export type RereadPick = {
  key: string; conv8: string; at: string; gid8: string; cut: string; real: RealFields; period: "claude" | "openai";
  a30: boolean | null; v14: boolean | null; chars: number;
  /** 2026-12-30 統括役「地図の案（欄ごとの合う割合を駅ごとにも分ける）も、結果の出力に入れてください（追加の費用が無い範囲で）」: その番の駅（表の route_node・無い＝null・無い版の表＝undefined） */
  node?: string | null;
};
export type RereadTrain = { conv8: string; sig: string | null; hes: string; a30: boolean | null; v14: boolean | null };
export type RereadPlan = {
  v: string; src: string; set: RereadSet; at: string; model: string; sys: string; n: number; picks: RereadPick[];
  candSkipped: Record<string, number>; gateSkipped: Record<string, number>; gateKinds: Record<string, number>; reserveUsd: number; train: RereadTrain[];
};
export const periodOf = (atIso: string): "claude" | "openai" => (Date.parse(atIso) >= Date.parse(OPENAI_BRAIN_SINCE) ? "openai" : "claude");
export type RereadResultRow = {
  v: string; src: string; set: RereadSet; key: string; conv8: string; at: string; period: "claude" | "openai"; runAt: string; model: string | null;
  real: RealFields; reread: RereadFields | null; skip: string | null; skipKind: string | null; err: string | null; usd: number; chars: number;
};

/** 比べる物（欄と、その粗い見方） */
export const REREAD_COMPARE = ["intent", "emo", "emo12", "emo_state", "hes", "sig", "sig_near", "cp_raw", "cp"] as const;
export type RereadCompareKey = typeof REREAD_COMPARE[number];
export const REREAD_COMPARE_JA: Record<RereadCompareKey, string> = {
  intent: "意図", emo: "気持ち", emo12: "気持ち（本物が今の12種の番だけ）", emo_state: "気持ち（向きの印を除く）", hes: "迷い（空＝迷いなし）", sig: "買う合図", sig_near: "買う合図（1段違いまで）", cp_raw: "段の点検（LLM の値）", cp: "段の点検（段の直しの後）",
};
/** 欄ごとの線（作業員W2 の案・決めるのは統括役。書面 (d) の案: 意図・買う合図 80%・段 70%。気持ち 70%・迷い 80% は今夜の足し） */
export const REREAD_LINE_PCT: Readonly<Partial<Record<RereadCompareKey, number>>> = { intent: 80, emo: 70, emo12: 70, hes: 80, sig: 80, cp: 70 };
const SIG_RANK: Readonly<Record<string, number>> = { none: 0, soft: 1, strong: 2, peak: 3 };
const EMPTY = "（空）";
/** 向きの印「(前向き)」を除く（記録は10字で切れる＝「先に取られる不安(前」のような切れた印も除く） */
export const stateOf = (e: string | null) => (e ? e.replace(/\(前[向き]*\)?$/, "") : null);
const isState12 = (e: string | null) => { const s = stateOf(e); return !!s && (MINDSET_STATES as readonly string[]).includes(s); };
/** 1つの番の比べ（a＝本物・b＝読み直し・same＝合う）。null＝その見方の外の番（emo12 で本物が旧の字） */
export function compareOf(key: RereadCompareKey, real: RealFields, rr: RereadFields): { a: string; b: string; same: boolean } | null {
  const pair = (a: string | null, b: string | null, same?: boolean) => ({ a: a ?? EMPTY, b: b ?? EMPTY, same: same ?? (a ?? EMPTY) === (b ?? EMPTY) });
  switch (key) {
    case "intent": return pair(real.intent, rr.intent);
    case "emo": return pair(real.emo, rr.emo);
    case "emo12": return isState12(real.emo) ? pair(real.emo, rr.emo) : null;
    case "emo_state": return pair(stateOf(real.emo), stateOf(rr.emo));
    case "hes": return pair(real.hes ?? "迷いなし", rr.hes ?? "迷いなし");
    case "sig": return pair(real.sig, rr.sig);
    case "sig_near": {
      const x = real.sig ? SIG_RANK[real.sig] : undefined, y = rr.sig ? SIG_RANK[rr.sig] : undefined;
      return pair(real.sig, rr.sig, x !== undefined && y !== undefined && Math.abs(x - y) <= 1);
    }
    case "cp_raw": return pair(real.cp, rr.cp_raw);
    case "cp": return pair(real.cp, rr.cp);
  }
}
export type FieldAgree = { n: number; same: number; pct: number | null; pairs: Record<string, number> };
const pct1 = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
/** 欄ごとの合う割合（読み直しのある行だけ・同じ鍵は後ろの行） */
export function rereadAgreeOf(rows: ReadonlyArray<RereadResultRow>): Record<RereadCompareKey, FieldAgree> {
  const last = new Map<string, RereadResultRow>();
  for (const r of rows) if (r.reread && !r.err) last.set(r.key, r);
  const out = Object.fromEntries(REREAD_COMPARE.map((k) => [k, { n: 0, same: 0, pct: null, pairs: {} } as FieldAgree])) as Record<RereadCompareKey, FieldAgree>;
  for (const r of last.values()) {
    for (const k of REREAD_COMPARE) {
      const c = compareOf(k, r.real, r.reread!);
      if (!c) continue;
      const o = out[k];
      o.n++; if (c.same) o.same++;
      if (!c.same) { const pk = `${c.a}→${c.b}`; o.pairs[pk] = (o.pairs[pk] ?? 0) + 1; }
    }
  }
  for (const k of REREAD_COMPARE) out[k].pct = pct1(out[k].same, out[k].n);
  return out;
}
export type RereadEffect = { label: "sig" | "hes"; outcome: "a30" | "v14"; n: number; base: number | null; real: number | null; reread: number | null };
/** 札の効き: 確かめの会話の外の本物の読みで札ごとの割合を学び、確かめの番に本物の札と読み直しの札で当てた Brier を並べる */
export function rereadEffectOf(plan: Pick<RereadPlan, "picks" | "train">, rows: ReadonlyArray<RereadResultRow>): RereadEffect[] {
  const last = new Map<string, RereadResultRow>();
  for (const r of rows) if (r.reread && !r.err) last.set(r.key, r);
  const checkConvs = new Set(plan.picks.map((p) => p.conv8));
  const byKey = new Map(plan.picks.map((p) => [p.key, p] as const));
  const out: RereadEffect[] = [];
  for (const label of ["sig", "hes"] as const) {
    for (const outcome of ["a30", "v14"] as const) {
      // 学ぶ側は 12/29 夜の数え（買う合図は札のある番だけ・迷いは無い番を「迷いなし」）と同じ作り
      const train: LabelSample[] = plan.train.filter((t) => !checkConvs.has(t.conv8) && (label !== "sig" || !!t.sig))
        .map((t) => ({ conv8: t.conv8, label: label === "sig" ? (t.sig ?? EMPTY) : t.hes, y: t[outcome] }));
      const realS: LabelSample[] = [], rrS: LabelSample[] = [];
      for (const r of last.values()) {
        const p = byKey.get(r.key);
        if (!p) continue;
        const y = p[outcome];
        realS.push({ conv8: p.conv8, label: label === "sig" ? (r.real.sig ?? EMPTY) : (r.real.hes ?? "迷いなし"), y });
        rrS.push({ conv8: p.conv8, label: label === "sig" ? (r.reread!.sig ?? EMPTY) : (r.reread!.hes ?? "迷いなし"), y });
      }
      const a = labelBrierOf(train, realS), b = labelBrierOf(train, rrS);
      out.push({ label, outcome, n: a.n, base: a.base, real: a.label, reread: b.label });
    }
  }
  return out;
}
/** 効きの線（作業員W2 の案）: 読み直しの札の Brier が本物の札の Brier より 0.005 を越えて悪くない */
export const REREAD_EFFECT_SLACK = 0.005;
// ─── 駅ごと（地図の案・統括役 12/30 01時台 OK・LLM 0・追加の費用 0）─────────────────────────────
/** 駅の無い番（表の route_node が空・前の版の表）の名前 */
export const REREAD_NO_NODE = "（駅なし）";
/** 駅ごとに並べる欄（線のある欄・行を短くする）と短い名前 */
export const REREAD_NODE_KEYS = ["intent", "emo", "hes", "sig", "cp"] as const satisfies readonly RereadCompareKey[];
export const REREAD_NODE_JA: Record<typeof REREAD_NODE_KEYS[number], string> = { intent: "意図", emo: "気持ち", hes: "迷い", sig: "買う合図", cp: "段" };
/** 駅ごとの割合を読む最小の番（これ未満の駅は数だけ出して割合を出さない） */
export const REREAD_NODE_MIN_N = 10;
export type RereadNodeAgree = { node: string; n: number; agree: Record<RereadCompareKey, FieldAgree> };
/** 欄ごとの合う割合を駅ごとに（駅は番の表の node・番の多い順・同じ数は名前順）。n＝読み直しのある番（誤り・送らないは数えない） */
export function rereadByNodeOf(plan: Pick<RereadPlan, "picks">, rows: ReadonlyArray<RereadResultRow>): RereadNodeAgree[] {
  const nodeOf = new Map(plan.picks.map((p) => [p.key, p.node ? p.node : REREAD_NO_NODE] as const));
  const groups = new Map<string, RereadResultRow[]>();
  for (const r of rows) {
    const node = nodeOf.get(r.key) ?? REREAD_NO_NODE;
    const g = groups.get(node);
    if (g) g.push(r); else groups.set(node, [r]);
  }
  return [...groups.entries()]
    .map(([node, rs]) => ({ node, n: new Set(rs.filter((r) => r.reread && !r.err).map((r) => r.key)).size, agree: rereadAgreeOf(rs) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || (a.node < b.node ? -1 : a.node > b.node ? 1 : 0));
}
export type RereadScore = {
  rows: number; reread: number; skipped: number; errs: number; usd: number;
  agree: Record<RereadCompareKey, FieldAgree>; byPeriod: Record<"claude" | "openai", Record<RereadCompareKey, FieldAgree>>; effect: RereadEffect[];
  /** 駅ごと（無い＝前の版の数え） */
  byNode?: RereadNodeAgree[];
};
export function rereadScoreOf(plan: Pick<RereadPlan, "picks" | "train">, rows: ReadonlyArray<RereadResultRow>): RereadScore {
  const ok = rows.filter((r) => r.reread && !r.err);
  return {
    rows: rows.length, reread: new Set(ok.map((r) => r.key)).size, skipped: rows.filter((r) => !!r.skip).length, errs: rows.filter((r) => !!r.err).length,
    usd: Math.round(rows.reduce((a, r) => a + (Number.isFinite(r.usd) ? r.usd : 0), 0) * 1e4) / 1e4,
    agree: rereadAgreeOf(rows),
    byPeriod: { claude: rereadAgreeOf(rows.filter((r) => r.period === "claude")), openai: rereadAgreeOf(rows.filter((r) => r.period === "openai")) },
    effect: rereadEffectOf(plan, rows),
    byNode: rereadByNodeOf(plan, rows),
  };
}
/** 数えの行（札と数だけ・線は案と書く） */
export function rereadScoreLines(s: RereadScore): string[] {
  const lines: string[] = [];
  lines.push(`読み直し ${s.reread}番（行 ${s.rows}・送らない ${s.skipped}・誤り ${s.errs}・値段の表で $${s.usd.toFixed(4)}）・印 ${GRASP_REREAD_SRC}（本物の読みに混ぜない）`);
  for (const k of REREAD_COMPARE) {
    const a = s.agree[k], line = REREAD_LINE_PCT[k];
    const c = s.byPeriod.claude[k], o = s.byPeriod.openai[k];
    const top = Object.entries(a.pairs).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 3).map(([p, n]) => `${p} ${n}`).join("・");
    const verdict = line === undefined || a.pct === null ? "" : a.pct >= line ? `・線 ${line}%（案）を越えた` : `・線 ${line}%（案）に届かない`;
    lines.push(`  ${REREAD_COMPARE_JA[k]}: ${a.same}/${a.n}（${a.pct ?? "—"}%）${verdict}・本物の読みの作り手 Claude ${c.same}/${c.n}・OpenAI ${o.same}/${o.n}${top ? `・違いの多い組 ${top}` : ""}`);
  }
  for (const e of s.effect) {
    const bad = e.real !== null && e.reread !== null && e.reread > e.real + REREAD_EFFECT_SLACK;
    lines.push(`  効き ${e.label === "sig" ? "買う合図" : "迷い"}×${e.outcome === "a30" ? "申込30日" : "内覧14日"}: n ${e.n}・Brier 全体の割合 ${e.base ?? "—"}・本物の札 ${e.real ?? "—"}・読み直しの札 ${e.reread ?? "—"}${e.real === null || e.reread === null ? "" : bad ? `・本物より ${REREAD_EFFECT_SLACK} を越えて悪い（案の線に届かない）` : "・本物並み（案の線の内）"}`);
  }
  if (s.byNode?.length) {
    lines.push(`  駅ごと（地図の案・欄ごとの合う割合を駅ごとに・番の多い順・${REREAD_NODE_MIN_N}番未満の駅は数だけで割合を出さない）:`);
    for (const b of s.byNode) {
      const cells = REREAD_NODE_KEYS.map((k) => { const a = b.agree[k]; return `${REREAD_NODE_JA[k]} ${a.same}/${a.n}${b.n >= REREAD_NODE_MIN_N && a.pct !== null ? `（${a.pct}%）` : ""}`; }).join("・");
      lines.push(`    ${b.node}（${b.n}番）: ${cells}`);
    }
  }
  if (s.reread < 30) lines.push(`  読み直しが ${s.reread}番＝30番未満なので割合は読まない（線の判定は 30番以上から）`);
  return lines;
}

// ─── 7. 費用（値段の表 llm-price・上限の前で止める）─────────────────────────────────────
export function rereadCapOf(...raws: unknown[]): number {
  let cap = GRASP_REREAD_MAX_USD;
  for (const r of raws) { const x = Number(r); if (r != null && String(r).trim() !== "" && Number.isFinite(x) && x > 0) cap = Math.min(cap, x); }
  return cap;
}
/** 1回の高めの見込み（入力は字数×1.5 トークン・出力は上限いっぱい） */
export function rereadReserveUsd(model: string, chars: number): number {
  return altUsageUsd({ model, input_uncached: Math.ceil(Math.max(0, chars) * 1.5), cache_read: 0, output_tokens: GRASP_REREAD_MAX_TOKENS });
}
