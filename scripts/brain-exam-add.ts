// scripts/brain-exam-add.ts — ブレインの試験の問題を作る・足す（読むだけ・LLM を呼ばない・本番の DB に書かない）
//
// 2026-10-08 竹内さん①「読み違えた実例を正解つきの試験問題にして、ブレインを直すたびに全部解かせ、前より悪くならないか確かめる」
//   正解（spec.json）は人が決める。竹内さんが実際に取った行動（返信／約束／AIX の種類×ピッカー）と返信の要点（何に答えた・何を約束した・何を言わなかった）。
//   正解が決まらない番は入れない（推測しない）。申込以降・社内・YUMA は入れない。会話は申込の書類の手前で切り、名前・番号を伏せる。
//
// 置き場所: scripts/brain-exam/spec.json（正解・人が書く）／scripts/brain-exam/problems.json（会話の写し・伏せた物・このスクリプトが作る）
//
// 使い方:
//   ① 全部を作り直す（spec.json → problems.json）
//      npx tsx --env-file=.env.local scripts/brain-exam-add.ts --rebuild
//   ② 本番の見張りで見つけた新しい読み違いの候補を並べる（竹内さんの番で、ブレインの判断と竹内さんの行動が違った番・足すコマンドの雛形つき）
//      npx tsx --env-file=.env.local scripts/brain-exam-add.ts --suggest [--days=14] [--limit=30]
//   ②' 10/09: 竹内さんの番でブレインと違った AIX の番（手打ちでもスタッフだけが知る中身の番）の候補
//      npx tsx --env-file=.env.local scripts/brain-exam-add.ts --suggest-sends [--days=45] [--limit=120] [--out=<json>]
//      試験に足りない場面（画像・内覧の後・閉じる・不安）の候補: --suggest-scenes [--days=45] [--per=15]
//      正解を書いた配列をまとめて足す: --add-batch=<json>（ExamSpec の配列・id なし）
//   ③ 1問足す（正解は自分で決めて書く。決まらない番は足さない）
//      npx tsx --env-file=.env.local scripts/brain-exam-add.ts --add --conv=<会話id> --at=<お客様の最後の通の ISO> --type=出し切り \
//        --accept=返信,AIX:zenryoku_support --must-not=2段:pickup,AIX:物件 --ask="もう少し探して|reply|新着を随時確認し出次第お送りする" \
//        [--ask=…] [--ng="…"] [--tags=謝罪] --why="竹内さんがそうした理由（会話から言える事だけ）" \
//        --decision="<決めの頭8字>|<一手>|allow|forbid|<決めの言葉>"（何本でも・2026-12-24 #1622: 試す決めの欄が無い・正解と食い違う問題は足さない・止める EXAM_ADD_DECISIONS=off）
//   ④ 2026-12-26 #1835・#1887: 問題に結んだ考えの id（thoughts 欄）と spec の問題の中身でない欄（試す決め decisions・作戦の欄）は ① の作り直しで写る。
//      欄だけ写し直す（会話は読まない・毎晩の費用0の仕事・欄ごとの数を problems.json の隣の problem-fields.json に）:
//      npx tsx --env-file=.env.local scripts/exam-problem-fields.ts [--dry]
//   accept / must-not の符号は scripts/lib/brain-exam-score.ts の先頭（返信・2段:<種類>・なし・AIX:<action>[/<ピッカー>]・AIX:物件）。
import { ledgerTableAllowed } from "./lib/exam-ledger-floor";
import { baseShrinkRefusal } from "./lib/exam-base-problems";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { cutBeforeApplicationMaterial, applicationMaterialReason } from "../app/lib/test-pii-guard";
import { dropApplicationMaterial, lateSceneCutReason } from "./lib/exam-scene-pii";
// 2026-11-12 作業員10（統括役）: 申込の記録で引く門も通す（文の網だけでは q036・q054・q100・q139 が残った）
// 2026-12-24 W2（統括役 12/24）: 門は試験と表の側の形（A 戻しは番より前の記録とだけ比べる・B スタッフの側の記録はお客様の記入・書類が続く時だけ・D 申込以降の番も戻しを見る）
import { gateCheckSpecs, writeGateExcluded, readGateExcluded, examTurnApplicationReason, openPostStart } from "./lib/exam-application-gate";
import { loadExamGateInput } from "./lib/exam-application-gate-server";
import { isTestConversation } from "../app/lib/test-conversations";
import { pickSipRowsAsOfDesc, sipAsOfLeaks } from "./lib/exam-ledger-sip";
import { examLedgerCheckTasksOn, pickCheckTaskRows } from "./lib/exam-ledger-check-tasks";
/** 2026-11-21 作業員H: 後から本番に足した送った資料の読みの行（G #448）。写しの上限の数えに入れない */
const SIP_ADDED_PREFIXES = ["aix_log"];
import { resolveReplyScene } from "../app/lib/reply-scene";
import { subSceneOf } from "../app/lib/reply-subscene";
import { APPLY_FORM_RE } from "../app/lib/customer-sim-shadow";
import { STAFF_FAIL_RE } from "../app/lib/post-apply-brain-gate";
import { addressNamesOf, maskExamText, maskLedgerDeep } from "./lib/brain-exam-mask";
import { rollbackPcToTurn, type PcAsOf, type PcHist } from "./lib/brain-exam-pc";
import { publishProblems, readSharedProblem, sharedProblemsEnabled, SHARED_PROBLEMS_DIR } from "./lib/exam-problems-store";
import { ensureLedger, nextIdNumber, withSpec, writeLedger } from "./lib/exam-id-ledger";
import { examCacheRoot } from "./lib/llm-cassette";
import { sceneSliceOf } from "./lib/exam-after-ours";
// 2026-12-24 W2（台帳 #1622・統括役の頼み）: 問題が試す竹内さんの決めの欄（形は decision-exam-align の linked と同じ {kb, move, polarity, quote}）
import { parseDecisionArg, DECISION_ARG_HELP, type ProblemDecision } from "./lib/exam-problem-decisions";
import { decisionGateRefusal } from "./lib/exam-problem-decisions-server";
// 2026-12-25 W2（台帳 #1708 段2 ①②・作戦の表 #1681）: 問題の作戦の欄（全部の記録の表から費用0）と足す入口の門
import { loadStrategyIndex, strategyGateRefusal, withStrategyFields, STRATEGY_TURNS_FILE, type ExamOutcome, type ExamStrategy } from "./lib/exam-strategy-fields";
// 2026-12-26 W2（台帳 #1835・統括役 12/26 18時台・KB 70417c22 の (3)）: 問題に結んだ第2の竹内の考えの id（表 takeuchi_thought_problems の写し）を thoughts 欄に・共有の置き場には置かない
import { carryThoughts, readThoughtLinks, thoughtsFillLine, withProblemThoughts, withoutThoughts } from "./lib/exam-problem-thoughts";
import { timeShiftBuildWhy, type ShiftMsg } from "./lib/exam-time-shift"; // 2027-01-02 W2（#2254）: 正解の時点のずれ（既定は弾かない）
import { mirrorSpecFields, problemFieldsOn } from "./lib/problem-field-reach"; // 2026-12-26 W2（#1887）: spec の問題の中身でない欄を作り直しでも写す

/** 2026-11-07 統括役: 番号は spec と使った id の控えの両方の最大＋1（外した id を別の番に使い回さない・exam-id-ledger） */
function nextNumber(spec: ExamSpec[]): number { try { return nextIdNumber(spec, ensureLedger(examCacheRoot(), process.cwd(), spec)); } catch { return nextIdNumber(spec, null); } }
function noteIds(spec: ExamSpec[]): void { try { writeLedger(examCacheRoot(), withSpec(ensureLedger(examCacheRoot(), process.cwd(), spec), spec)); } catch { /* 控えを書けなくても足す */ } }

export const EXAM_DIR = "scripts/brain-exam";
export const SPEC_FILE = `${EXAM_DIR}/spec.json`;
export const PROBLEMS_FILE = `${EXAM_DIR}/problems.json`;

export type ExamAsk = { q: string; route: "reply" | "promise" | "aix" | "none"; point: string; /** 10/09: 他にも正解の答え方（例 q038 物件オススメの AIX が第一・探す約束も可） */ routes?: Array<"reply" | "promise" | "aix" | "none">; /** 2026-11-11 答え方が2つ以上の時「どれで扱っても正解」と判定役に書く（書き方だけ・brain-exam.routeText） */ anyRoute?: boolean; /** 2026-10-23 お客様の一番の問い（無ければ1つ目を主な依頼とみなす・重みの点で他の依頼の2倍） */ main?: boolean };
export type ExamSpec = {
  id: string; type: string; tags?: string[]; source: string; conv: string; at: string;
  /** 2026-11-28 作業員L（台帳 #861）: 「こちらの通の後」の番（最後のお客様の通の後にこちらの通があり、お客様の返事が無いまま at になった番）。true の時だけ後ろのこちらの通も場面に残す */
  afterOurs?: boolean;
  /** 2026-12-10 作業員C（L2 の TIERS_READY_INITIAL_COST_NO_RENT・竹内さんの決め 12/10）: その番の時点で行が無かったが、入口を直せば行がある番の条件（PC_FIELDS の一部・伏せる）。有れば巻き戻しの代わりに使う（pcAsOf.note=assumed） */
  pcAssume?: Record<string, unknown>;
  accept: string[]; mustNot?: string[]; asks?: ExamAsk[]; ng?: string[]; why: string; addedAt?: string; addedBy?: string;
  /** 決まりが入ったら正解が変わる番（10/08: 出し切り＝search-exhausted が入ったら全力サポートだけ。brain-exam.ts の acceptOf） */
  acceptWhen?: { searchExhausted?: string[]; /** 10/09: 全力サポートが正解の時の依頼（答え方は aix＝AIX の文で応える） */ searchExhaustedAsks?: ExamAsk[]; note?: string };
  /** 10/13 レビュー（重要3）: 厳しい採点の正解（物件の AIX の種類まで分ける。無ければ accept）。brain-exam-score.judgePath の strict で当てる */
  acceptStrict?: string[];
  /** 2026-12-20 作業員W1（統括役の決め）: 初回の一手（first_contact_pickup）の正解（「初回:check」等）。2段とは別の欄で照らす・表示だけ（合否に入れない・brain-exam-score.judgeFirstPick） */
  firstPick?: string;
  /** 2026-11-21 作業員H（#450）: 正解が従業員の番（竹内さんの番が見つからない）＝合否の数えに入れない（brain-exam の --include-employee の時だけ回す） */
  writer?: "employee";
  /** 10/09: 日付をずらさない（月の家賃の計算など、ずらすと月の言い方と食い違う問題） */
  noDateShift?: boolean;
  /** 2026-10-09 主語の抜け: 今の番の物件の正解（竹内さんの返事が指した建物）。ブレインの current_property と照らす（brain-exam-score.judgeCurrentProperty） */
  property?: string;
  /** 2026-10-15 回す所（brain-exam.ts --stage=auto の時）: brain＝ブレインまで／draft＝下書きまで。無ければ scripts/brain-exam/stage-by-type.json の型 → brain */
  stage?: "brain" | "draft";
  /**
   * 2026-12-24 W2（台帳 #1622・統括役の頼み・竹内さん 12/24 KB 4d192a1b「試験の土台をちゃんと整備して」）: この問題が試す竹内さんの決め。
   *   形は decision-exam-align の linked の1行と同じ（kb＝決めの頭8字・move＝試験の符号・polarity＝allow（正解の accept に入る）／forbid（mustNot に入る）・quote＝決めの言葉）。
   *   足す入口（--add・--add-batch・realmiss-add-watch）は欄が無い・正解と食い違う物を断る。今ある問題は scripts/exam-problem-decisions.ts が費用0で付ける。
   *   問題の中身の hash（problemHash）・正解の hash（specHashOf）には入れない＝付けても前の取り置き・共有の置き場を作り直さない
   */
  decisions?: ProblemDecision[];
  /**
   * 2026-12-25 W2（台帳 #1708 段2 ①・作戦の表 #1681 と組）: この番の竹内さんの作戦（全部の記録の表 <exam-cache>/full-record/turns.jsonl から費用0・scripts/lib/exam-strategy-fields.ts）。
   *   strategy＝作戦の表の葉（葉 id・作戦・考え方・進める／待つ・葉に入らない訳）・station＝番の駅・aimStation＝竹内さんの一手がめがけた所（全部の記録の aim の言葉）・
   *   nextMoves＝竹内さんのこの番と次の番の一手・outcome＝会話の結末と番の後の最初の節目（deal_outcomes は表が会話ごとに合わせ済み）。
   *   足す入口（--add・--add-batch・realmiss-add-watch）は付けられない問題を断る（止める EXAM_ADD_STRATEGY_GATE=off・writer:"employee" は通す）。
   *   今ある問題は scripts/exam-problem-strategy.ts --apply が付ける。problemHash・specHashOf に入れない（decisions と同じ＝付けても前の取り置き・共有の置き場を作り直さない）
   */
  strategy?: ExamStrategy; station?: string | null; aimStation?: string | null; nextMoves?: string[]; outcome?: ExamOutcome;
};
export type ExamMsg = {
  s: "customer" | "staff"; t: string; aix: boolean; ago: number;
  /**
   * 2026-10-16 引用返信（竹内さん 10/16 の事例 c・d「どの物件の話か読めていない」）: 試験の写しに引用が無く、ブレインは「2件のどちらか未特定」と読んでいた。
   *   引用した通（q＝引用先の LINE の id）と引用された通（lm＝自分の LINE の id・img＝こちらが送った画像の URL）だけに付ける（他の問題の中身は変えない）。
   *   img はこちらの送った画像だけ（お客様の画像は書類の恐れがあるので写さない）。brain-exam.ts が YUMA に写す時に id を新しく振り直す
   */
  lm?: string; q?: string; img?: string;
  /**
   * 2026-12-20 作業員W1（統括役の頼み・FIRST_CONTACT_PAIR が試験で効かない理由②）: お客様の画像の通の種類（messages.image_type・Vision の分類 floor_plan／property_photo 等）。
   *   分類の名前だけ（画像そのもの・URL は写さない）。brain-exam.ts は EXAM_IMAGE_TYPE=on の時だけ YUMA の通に載せる（既定 off＝今までの入力のまま）
   */
  it?: string;
};
export type ExamProblem = ExamSpec & {
  sub: string; hourJst: number; customer: string; context: ExamMsg[]; pc: Record<string, unknown> | null;
  /** 2026-11-05 元の番のお客様の通から竹内さんの最初の送信までの分（再生の時計を進めて経過を見せる・EXAM_REPLAY_ELAPSED）。送信が無ければ null */
  staffDelayMin?: number | null;
  staffText: string; prodBrain: { action: string | null; mode: string | null; cp: string | null; src: string | null; dir: string } | null;
  builtAt: string;
  /** その番の時点の台帳の行（10/09: 本番のブレインが読む送付・見積・内覧・ピックアップ・AIX の記録。brain-exam.ts が YUMA に写す） */
  ledger?: Record<string, LedgerRow[]>;
  /** 10/09: 条件の行をその番の時点に巻き戻した中身（brain-exam-pc.rollbackPcToTurn） */
  pcAsOf?: PcAsOf | null;
};
export type LedgerRow = { ago: number; row: Record<string, unknown> };

/** YUMA の条件の行に写す列（yuma-r10-brain-replay と同じ・要約と人物像は空にする） */
export const PC_FIELDS = ["desired_area", "floor_plan", "rent_min", "rent_max", "move_in_time", "preferences", "ng_points", "walk_minutes", "pet", "floor_area_min", "floor_area_max", "commute_station", "commute_minutes", "area_mode", "initial_cost_limit", "building_age", "other_requests", "occupants", "property_send_count", "last_property_sent_at", "ai_summary", "ai_summary_json", "ai_summary_at", "personality_profile"] as const;
/**
 * 10/09 試験の穴①: REPLAY_FLOOR は YUMA の過去の記録を隠すので、messages だけ写すと本番のブレインが読む台帳（送付件数・見積送付済・内覧・
 *   ピックアップの準備・全力サポートの送付・未履行の宣言）が空になる。その番の時点（at 以前）の行を写しておき、試験の時に YUMA へ入れる。
 *   time＝線（floor）で見られる列・times＝写す時に場面の時刻へずらす列（at より後の値は null＝その時点では未来）・drop＝写さない列（大きい・外部キー）
 *   ⚠ 写さない: scheduled_messages（実際に送られる）・line_tasks／calendar_events（通知・画面に出る）・completions（グループへ告知）
 */
export const LEDGER_TABLES: Record<string, { time: string; times: string[]; dates?: string[]; limit: number; drop: string[]; byPc?: boolean }> = {
  aix_usage_logs: { time: "created_at", times: ["created_at", "sent_at"], limit: 40, drop: ["property_example_backfilled_at", "adapt_example_backfilled_at"] },
  sent_properties: { time: "sent_at", times: ["sent_at", "recruitment_checked_at"], limit: 40, drop: ["pickup_id"], byPc: true },
  property_pickups: { time: "created_at", times: ["created_at", "sent_at", "seen_at", "expired_at"], limit: 40, drop: ["pdf_text", "pdf_url", "pdf_blob_url", "page_image_url", "agent_image_url", "trim_image_url", "image_lines", "image_analysis", "complete_group_id"], byPc: true },
  estimate_records: { time: "created_at", times: ["created_at", "estimated_at"], limit: 30, drop: [], byPc: true },
  viewings: { time: "created_at", times: ["created_at"], dates: ["viewing_date"], limit: 10, drop: [] },
  viewing_history: { time: "created_at", times: ["created_at", "updated_at"], dates: ["scheduled_date", "actual_date"], limit: 10, drop: ["viewing_report", "viewing_report_at"] },
  sent_facts: { time: "created_at", times: ["created_at", "sent_at"], limit: 40, drop: [] },
  // 2026-11-21 作業員K2（#132・q439）: 送った資料の読み（sent_image_properties.facts）。設備の答え（equipment-answer-server）・送った資料の事実は
  //   この表を会話で引くのに、試験の会話へ写していなかった＝EQUIPMENT_WISH_LOOKUP の on/off が試験で1度も効かなかった（k1119-eqwish に brain:equipment-answer の行が0）。
  //   id の列が無い表＝写しと片付けは会話ごと（借りたテスト用の会話だけ）。写す（作る）のも入れるのも EXAM_LEDGER_SIP=on の時だけ（既定 off＝今までと同じ）
  sent_image_properties: { time: "created_at", times: ["created_at", "facts_read_at"], limit: 40, drop: [] },
};
/** 2026-11-21 送った資料の読み（sent_image_properties）を台帳に写す・入れるか（既定 off） */
export function examLedgerSipOn(env: Record<string, string | undefined> = process.env): boolean { return String(env.EXAM_LEDGER_SIP ?? "").trim().toLowerCase() === "on"; }
/** id の列が無い表（片付けは会話ごと） */
export const LEDGER_NO_ID = new Set(["sent_image_properties"]);
/** 11/05 弱い所 301: id・*_id の欄と ISO 時刻・uuid の値は伏せない（scripts/lib/brain-exam-mask.ts maskLedgerDeep） */
const maskDeep = (v: unknown, mask: (s: string) => string, key: string | null = null): unknown => maskLedgerDeep(v, mask, key);
// 2027-01-02 作業員W1（#2256 の子）: goldAt＝正解の時刻（最初のこちらの送信）。送った資料の読みはこの時刻までに読めた物だけ写す（無ければ番の時刻）。試験のため export
export async function ledgerSnapshot(conv: string, pcId: string | null, at: string, mask: (s: string) => string, goldAt: string | null = null): Promise<Record<string, LedgerRow[]>> {
  const out: Record<string, LedgerRow[]> = {};
  for (const [t, c] of Object.entries(LEDGER_TABLES)) {
    if (t === "sent_image_properties" && !examLedgerSipOn()) continue; // 既定 off（今までの問題の写しを変えない）
    // 2026-11-29 作業員L（統括役の決め）: 行動台帳 sent_facts は 9/14 より前の番に写さない（前の行は後から埋めた物・scripts/lib/exam-ledger-floor.ts・EXAM_SENT_FACTS_FLOOR=off で戻す）
    if (!ledgerTableAllowed(t, at)) { console.log(`  台帳 ${t}: 9/14 より前の番なので写さない（後から埋めた行）`); continue; }
    // 2026-11-21 作業員H: 送った資料の読みは、後から足した行（source=aix_log:*）で他の行が上限から押し出されないよう多めに読んで選ぶ（scripts/lib/exam-ledger-sip.ts）
    // 2027-01-02 作業員W1（#2256 の子）: 選び方は pickSipRowsAsOfDesc の1つ（aix_log は入れない・後で埋めた行は正解の時刻以前に読めた時だけ・正解より後の読みは facts を空に）。
    //   除く行が増えたので多めに読む（上限の10倍）。自己点検 sipAsOfLeaks が1行でも漏れを見つけたら写しを作らない（止める）
    const sipPick = t === "sent_image_properties";
    let q = sb.from(t).select("*").lte(c.time, at).order(c.time, { ascending: false }).limit(sipPick ? c.limit * 10 : c.limit);
    q = c.byPc && pcId ? q.or(`conversation_id.eq.${conv},property_customer_id.eq.${pcId}`) : q.eq("conversation_id", conv);
    const { data, error } = await q;
    if (error) { console.warn(`  台帳 ${t}: ${error.message}`); continue; }
    const picked = sipPick ? pickSipRowsAsOfDesc((data ?? []) as Array<Record<string, unknown>>, { at, goldAt, limit: c.limit, exclude: SIP_ADDED_PREFIXES, timeCol: c.time }).rows : ((data ?? []) as Array<Record<string, unknown>>);
    if (sipPick) { const leak = sipAsOfLeaks((data ?? []) as Array<Record<string, unknown>>, picked, at, goldAt); if (leak.length) throw new Error(`台帳 ${t}: 正解の時刻より後の読みが写しに残る（${leak.length}行）＝写しを作らない`); }
    out[t] = picked.slice().reverse().filter((r) => !applicationMaterialReason(JSON.stringify(r))).map((r) => {
      const row: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        if (c.drop.includes(k)) continue;
        if (c.times.includes(k) && k !== c.time && typeof v === "string" && ms(v) > ms(at)) { row[k] = null; continue; } // その時点では未来
        row[k] = k === "customer_name" ? "YUMA" : maskDeep(v, mask, k);
      }
      return { ago: Math.round((ms(at) - ms(String(r[c.time]))) / 60_000), row };
    });
  }
  // 2026-11-23 作業員A: 空室確認のタスク（line_tasks の property_check だけ・番の時点に巻き戻す・自由文と本名は写さない）。EXAM_LEDGER_CHECK_TASKS=on の時だけ（既定 off＝今までの写しと同じ）
  if (examLedgerCheckTasksOn()) {
    const { data, error } = await sb.from("line_tasks").select("id, task_type, status, created_at, resolved_at, completed_at, result").eq("conversation_id", conv).eq("task_type", "property_check").lte("created_at", at).order("created_at", { ascending: false }).limit(30);
    if (error) console.warn(`  台帳 line_tasks: ${error.message}`);
    else out.line_tasks = pickCheckTaskRows((data ?? []) as Array<Record<string, unknown>>, at, (s) => !!applicationMaterialReason(s));
  }
  return out;
}

const PC_BLANK = new Set(["ai_summary", "ai_summary_json", "ai_summary_at", "personality_profile"]);

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ?? "");
const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const argAll = (k: string) => args.filter((a) => a.startsWith(`--${k}=`)).map((a) => a.slice(k.length + 3));
const flag = (k: string) => args.includes(`--${k}`);
const ms = (s: string) => Date.parse(s);
const jstHour = (iso: string) => new Date(ms(iso) + 9 * 3600_000).getUTCHours();
const oneLine = (s: string) => String(s ?? "").replace(/\n/g, "⏎");

type Msg = { id: number | string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; staff_writer?: string | null; line_message_id?: string | null; quoted_message_id?: string | null; image_url?: string | null; image_type?: string | null };

/** 1問の会話を作る。作れない時は理由（文字列）を返す */
/**
 * 2027-01-02 W2（#2254）: opts.goldAt＝正解の最初の送信の時刻（呼ぶ側が知っている時だけ・全部の記録の解き直し／取っておいた組＝竹内さんの番の送信）。
 *   無ければ切れの後の最初のこちらの通を正解の時点として、正解の時点のずれ（scripts/lib/exam-time-shift.ts）を見る。既定は弾かない（EXAM_TIME_SHIFT_DROP=on の時だけ作らない）
 */
export async function buildProblem(spec: ExamSpec, opts: { goldAt?: string | null } = {}): Promise<ExamProblem | string> {
  if (isTestConversation(spec.conv)) return "テスト・社内の会話";
  const gateIn = await loadExamGateInput(sb, spec.conv);
  { const why = examTurnApplicationReason(gateIn, spec.at, { allowAfterReject: true }); if (why) return `申込の門: ${why}`; /* 2026-12-02 作業員C: 審査の否決の後の切り替えの番は通す（竹内さんの決め・狭い通し道） */ }
  const { data: conv } = await sb.from("conversations").select("customer_name, property_customer_id").eq("id", spec.conv).maybeSingle();
  const { data } = await sb.from("messages").select("id, sender, text, created_at, is_aix_generated, staff_writer, line_message_id, quoted_message_id, image_url, image_type").eq("conversation_id", spec.conv).lte("created_at", spec.at).order("created_at", { ascending: false }).limit(60);
  const msgs = ((data ?? []) as Msg[]).reverse();
  // 2026-11-28 作業員L（台帳 #861）: 切り出しは scripts/lib/exam-after-ours.ts の sceneSliceOf（印 afterOurs の無い問題は今までと同じ・tail は空）
  const sl = sceneSliceOf(msgs, !!spec.afterOurs);
  if (typeof sl === "string") return sl;
  let ctx = sl.ctx;
  const cust = sl.cust, tail = sl.tail;
  if (tail.length && cutBeforeApplicationMaterial(tail).cutAt !== null) return "申込の書類・個人の値がこちらの後の通に入っている";
  const cut = cutBeforeApplicationMaterial([...ctx, ...cust, ...tail]);
  if (cut.cutAt !== null) {
    // 審査落ちで切り替えた後の番（対象）だけは、切り替え（否決の連絡）より後の通だけで場面を作る（test_protocol 6・設計知見 cd3f3974 の追記）
    const all = [...ctx, ...cust];
    let lastPii = -1; all.forEach((m, i) => { if (cutBeforeApplicationMaterial([m]).cutAt !== null) lastPii = i; });
    const failIdx = all.findIndex((m, i) => i > lastPii && m.sender !== "customer" && STAFF_FAIL_RE.test(m.text ?? ""));
    if (failIdx < 0 || failIdx >= ctx.length || lastPii >= ctx.length) return `申込の書類・個人の値（${cut.reason}）が場面に入っている`;
    ctx = ctx.slice(failIdx);
  }
  // 申込以降（申込へ（push 以外）を押した・申込フォームを送った後。否決の後は戻す）
  const { data: presses } = await sb.from("aix_usage_logs").select("aix_type, app_sub_mode, created_at").eq("conversation_id", spec.conv).lte("created_at", spec.at);
  const postStarts = [
    ...((presses ?? []) as Array<{ aix_type: string | null; app_sub_mode: string | null; created_at: string }>).filter((p) => p.aix_type === "application_push" && (p.app_sub_mode ?? "") !== "push").map((p) => ms(p.created_at)),
    ...msgs.filter((m) => m.sender !== "customer" && APPLY_FORM_RE.test(m.text ?? "")).map((m) => ms(m.created_at)),
  ].sort((a, b) => a - b);
  // 2026-12-24 W2（D）: 始まりの後・番より前に戻した（status_manual_back_at・deepseek_cutoff_at）会話は申込以降の番にしない（門の戻しと同じ線）
  const last = openPostStart(postStarts, gateIn.rec.backAt, ms(spec.at));
  if (last !== null) {
    if (!msgs.some((m) => STAFF_FAIL_RE.test(m.text ?? "") && ms(m.created_at) > last)) {
      // 2026-12-02 作業員C（969f0162）: 読んだ通は番の前の 60通だけ＝否決の知らせがそれより前（申込から1か月以上の切り替え）だと見つからず外していた。
      //   押下・申込のフォームの後・番までのこちらの通を DB で引き直す（否決・審査 の語で絞る軽い読み）
      const { data: fr } = await sb.from("messages").select("text, created_at").eq("conversation_id", spec.conv).neq("sender", "customer").gt("created_at", new Date(last).toISOString()).lte("created_at", spec.at).or("text.ilike.%否決%,text.ilike.%審査%").limit(50);
      if (!((fr ?? []) as Array<{ text: string | null }>).some((m) => STAFF_FAIL_RE.test(m.text ?? ""))) return "申込以降の番";
    }
  }
  const name = (conv?.customer_name as string | null) ?? null;
  // こちらの文の呼び名は番の後の竹内さんの文も含めて集める（正解の文の伏せにも使う）
  const { data: after } = await sb.from("messages").select("id, sender, text, created_at, is_aix_generated, staff_writer").eq("conversation_id", spec.conv).gt("created_at", spec.at).order("created_at").limit(12);
  const afterMsgs = (after ?? []) as Msg[];
  // 2027-01-02 W2（#2254・統括役 01/02）: 正解の時点のずれ＝切れ（お客様の通）の後にお客様の通・こちらの別の通・24時間以上の空きがあり、正解が切れの直後の一手でない問題。
  //   既定は数えるだけ（scripts/exam-time-shift.ts が組ごとに数える）＝ここは何もしない。EXAM_TIME_SHIFT_DROP=on の時だけ作らない（訳は「正解の時点のずれ: 〜」）
  { const why = await timeShiftBuildWhy({ cutAt: spec.at, goldAt: opts.goldAt ?? null, after: afterMsgs, limit: 12, readBetween: async (a, b, n) => ((await sb.from("messages").select("sender, created_at, staff_writer").eq("conversation_id", spec.conv).gt("created_at", a).lt("created_at", b).order("created_at").limit(n)).data ?? []) as ShiftMsg[] }); if (why) return why; }
  const names = addressNamesOf([...msgs, ...afterMsgs].filter((m) => m.sender !== "customer").map((m) => m.text ?? ""));
  const mask = (s: string | null) => maskExamText(s, name, names);
  const at = ms(spec.at);
  // 2026-10-16 引用返信を写す（引用した通・引用された通だけ・ExamMsg の lm/q/img の説明）
  // 2026-11-05 作業員1（弱い所 id 300・番 9758）: 場面より古い引用返信の先（こちらが送った物件の資料の画像）も写す。
  //   旧は引用した通と引用された通が両方とも場面の中にある時だけ写し、3週間前の資料を引用した「こちらの初期費用は」でどの物件か分からなかった（本番のブレインは読めていた）。
  //   こちらの画像の通だけ（お客様の画像は書類の恐れ）・最大3通・場面の頭に時刻の順で足す。戻す EXAM_OLD_QUOTE_COPY=off
  if ((process.env.EXAM_OLD_QUOTE_COPY ?? "").trim().toLowerCase() !== "off") {
    const inScene = new Set([...ctx, ...cust, ...tail].map((m) => m.line_message_id).filter(Boolean));
    const want = [...new Set([...ctx, ...cust, ...tail].map((m) => m.quoted_message_id).filter((x): x is string => !!x && !inScene.has(x)))].slice(0, 3);
    if (want.length) {
      const { data: qd } = await sb.from("messages").select("id, sender, text, created_at, is_aix_generated, staff_writer, line_message_id, quoted_message_id, image_url").eq("conversation_id", spec.conv).in("line_message_id", want);
      // 2026-12-01 作業員C（q083 の取り違えの元）: 引用の先がこちらの文字の通（2週前の🌟オススメの文）の時も写す。旧は画像の通だけで、q083「ここまだありますか？」の
      //   引用先（LOCHAS豊中稲津町の🌟の文）が写しに無く、ブレインは直前に送ったルッソ豊中蛍池を指していた（答案 15行とも）。こちらの通だけ（お客様の通は書類の恐れ）。戻す EXAM_OLD_QUOTE_TEXT=off
      const quoteText = (process.env.EXAM_OLD_QUOTE_TEXT ?? "").trim().toLowerCase() !== "off";
      const olds = ((qd ?? []) as Msg[]).filter((m) => m.sender !== "customer" && (!!m.image_url || (quoteText && !!(m.text ?? "").trim())) && ms(m.created_at) < ms(ctx[0]?.created_at ?? cust[0].created_at)).sort((a, b) => ms(a.created_at) - ms(b.created_at));
      // 2026-12-24 W2（q729・統括役 12/24）: 古い引用の写しは申込の書類の切り（上の cutBeforeApplicationMaterial）の後に足すので、切りを通っていなかった。
      //   q729 は約49日前のこちらの通（申込フォームの欄）が場面の頭に入った＝足す通にも1通ずつ同じ切りを当て、当たる通は写さない（scripts/lib/exam-scene-pii.ts）
      const safeOlds = dropApplicationMaterial(olds).kept;
      if (safeOlds.length) ctx = [...safeOlds, ...ctx];
    }
  }
  const sceneMsgs = [...ctx, ...cust, ...tail];
  // 2026-12-24 W2（q729）: 組み終えた場面にもう一度切りを当てる（後から足す通が増えても、申込の書類・個人の値の通を場面に入れない）
  { const late = lateSceneCutReason(sceneMsgs); if (late) return late; }
  const quotedIds = new Set(sceneMsgs.map((m) => m.quoted_message_id).filter((x): x is string => !!x && sceneMsgs.some((o) => o.line_message_id === x)));
  const context: ExamMsg[] = sceneMsgs.map((m) => ({
    s: m.sender === "customer" ? "customer" : "staff", t: mask(m.text) || "[画像]", aix: !!m.is_aix_generated, ago: Math.round((at - ms(m.created_at)) / 60_000),
    ...(m.quoted_message_id && quotedIds.has(m.quoted_message_id) ? { q: m.quoted_message_id } : {}),
    ...(m.line_message_id && quotedIds.has(m.line_message_id) ? { lm: m.line_message_id, ...(m.sender !== "customer" && m.image_url ? { img: m.image_url } : {}) } : {}),
    ...(m.sender === "customer" && m.image_type ? { it: String(m.image_type) } : {}), // 2026-12-20 W1: 画像の種類の名前だけ（ExamMsg.it）
  }));
  // 竹内さんの実送信（次のお客様の通まで・最初の通から30分）
  const nextCust = afterMsgs.find((m) => m.sender === "customer");
  const staffAfter = afterMsgs.filter((m) => m.sender !== "customer" && (!nextCust || ms(m.created_at) < ms(nextCust.created_at)));
  const s0 = staffAfter[0] ? ms(staffAfter[0].created_at) : 0;
  const staffText = staffAfter.filter((m) => ms(m.created_at) - s0 <= 30 * 60_000).map((m) => `${m.is_aix_generated ? "【AIX】" : ""}${mask(m.text)}`).join("\n―\n");
  // 本番のブレイン（竹内さんが見た判断）
  const { data: bl } = await sb.from("brain_decision_logs").select("created_at, suggested_action, suggested_reply_mode, suggested_check_pattern, decision_source, digest")
    .eq("conversation_id", spec.conv).gte("created_at", new Date(ms(cust[0].created_at) - 60_000).toISOString()).lte("created_at", new Date(s0 || at + 3600_000).toISOString()).order("created_at", { ascending: false }).limit(1);
  const b = (bl ?? [])[0] as { suggested_action: string | null; suggested_reply_mode: string | null; suggested_check_pattern: string | null; decision_source: string | null; digest: Record<string, unknown> | null } | undefined;
  // 条件の行（伏せる）。10/09: 今の値でなく、その番の時点に巻き戻す（rollbackPcToTurn・未来の値を見せない）
  let pc: Record<string, unknown> | null = null;
  let pcAsOf: PcAsOf | null = null;
  const pcId = (conv?.property_customer_id as string | null) ?? null;
  const ledger = await ledgerSnapshot(spec.conv, pcId, spec.at, (x) => mask(x), s0 ? new Date(s0).toISOString() : null);
  if (pcId) {
    const { data: row } = await sb.from("property_customers").select([...PC_FIELDS, "created_at"].join(", ")).eq("id", pcId).maybeSingle();
    if (row) {
      const { data: hist } = await sb.from("property_condition_history").select("changed_field, old_value, created_at").eq("property_customer_id", pcId).gt("created_at", spec.at).order("created_at", { ascending: true });
      const custTimes = [...ctx, ...cust].filter((m) => m.sender === "customer").map((m) => m.created_at);
      const r = rollbackPcToTurn(row as unknown as Record<string, unknown>, (hist ?? []) as PcHist[], spec.at, ledger, custTimes.length > cust.length ? custTimes[custTimes.length - cust.length - 1] : null);
      pcAsOf = r.asOf;
      if (r.pc) pc = Object.fromEntries(PC_FIELDS.map((k) => { const v = r.pc![k]; return [k, PC_BLANK.has(k) ? null : typeof v === "string" ? mask(v) : v ?? null]; }));
    }
  }
  if (spec.pcAssume) { // 仮の条件の行（入口の直しの後の形）。巻き戻しの結果より優先
    pc = Object.fromEntries(PC_FIELDS.map((k) => { const v = spec.pcAssume![k]; return [k, typeof v === "string" ? mask(v) : v ?? null]; }));
    pcAsOf = { createdAfter: false, rolledBack: [], sentAt: "none", sendCount: "kept", note: "assumed" };
  }
  const custText = cust.map((m) => m.text ?? "").join("\n");
  const prevStaff = [...ctx].reverse().find((m) => m.sender !== "customer");
  const scene = resolveReplyScene({ customerText: custText }).scene;
  return {
    ...spec,
    sub: subSceneOf({ customerText: custText, prevStaffText: prevStaff?.text ?? null, scene }),
    hourJst: jstHour(spec.at),
    customer: mask(custText).slice(0, 600),
    context, pc, staffText, staffDelayMin: s0 ? Math.max(0, Math.round((s0 - at) / 60_000)) : null,
    prodBrain: b ? { action: b.suggested_action, mode: b.suggested_reply_mode, cp: b.suggested_check_pattern, src: b.decision_source, dir: String(b.digest?.dir ?? "").slice(0, 160) } : null,
    builtAt: new Date().toISOString(),
    ledger,
    pcAsOf,
  };
}

/** 2026-10-15 ③ 作った問題を全部の作業ツリーで共有する置き場に置く（.claude/exam-cache/brain-exam-problems・.gitignore）。EXAM_SHARED_PROBLEMS=off で止める */
function sharePublish(ps: ExamProblem[]) {
  if (!sharedProblemsEnabled()) return;
  // 2026-12-26 W2（#1835）: 考えの欄（thoughts）は置き場に置かない（古い版の作業ツリーが置き場から読むと中身の印が変わる・欄は各作業ツリーの problems.json の写しだけ）
  try { const n = publishProblems(ps.map((p) => withoutThoughts(p as unknown as Record<string, unknown>))); if (n) console.log(`共有の置き場に ${n}問を置いた（${SHARED_PROBLEMS_DIR}）`); }
  catch (e) { console.warn("共有の置き場に置けない:", String(e)); }
}
export function readSpec(): ExamSpec[] { return existsSync(SPEC_FILE) ? JSON.parse(readFileSync(SPEC_FILE, "utf8")) as ExamSpec[] : []; }
export function readProblems(): ExamProblem[] { return existsSync(PROBLEMS_FILE) ? JSON.parse(readFileSync(PROBLEMS_FILE, "utf8")) as ExamProblem[] : []; }

async function rebuild(only: string[] = []) {
  const spec = readSpec();
  const prev = new Map(readProblems().map((p) => [p.id, p]));
  const out: ExamProblem[] = [];
  const skipped: string[] = [];
  // 2026-10-15 ③ 共有の置き場（全部の作業ツリー）に同じ正解の問題があれば DB から作り直さずに使う。--fresh で必ず作り直す・EXAM_SHARED_PROBLEMS=off で止める
  const useShared = sharedProblemsEnabled() && !flag("fresh");
  const gateOut: Array<{ id: string; reason: string }> = [];
  let fromShared = 0;
  for (const s of spec) {
    if (only.length && !only.includes(s.id)) { const p = prev.get(s.id); if (p) out.push(p); continue; }
    const sp = useShared ? readSharedProblem<ExamProblem>(s as unknown as Record<string, unknown>) : null;
    // 共有の置き場の問題も門に通す（前に作った問題は門を通っていない）
    if (sp) { const why = examTurnApplicationReason(await loadExamGateInput(sb, s.conv), s.at, { allowAfterReject: true }); if (why) { skipped.push(`${s.id}（${s.type}）: 申込の門: ${why}`); gateOut.push({ id: s.id, reason: why }); continue; } out.push(sp); fromShared++; continue; }
    const r = await buildProblem(s);
    if (typeof r === "string") { skipped.push(`${s.id}（${s.type}）: ${r}`); if (r.startsWith("申込の門: ")) gateOut.push({ id: s.id, reason: r.slice(6) }); continue; }
    out.push(r);
    console.log(`${r.id} [${r.type}] ${r.sub} 客「${oneLine(r.customer).slice(0, 60)}」 正解=${r.accept.join("|")}`);
  }
  // 2026-12-26 W2（台帳 #1835・統括役 12/26 18時台「作り直す時に、問題に結んだ考えの id を thoughts に入れてください」）: 表 takeuchi_thought_problems（status=in_exam）を1回軽く読んで欄に写す。
  //   表が読めない・EXAM_PROBLEM_THOUGHTS=off の時は前の problems.json の欄を持ち越す（作り直しで欄が消えない）。欄だけ直す時は scripts/exam-problem-fields.ts。数は変えない（下の断りは今まで通り書く直前）
  // 2026-12-26 W2（台帳 #1887）: 共有の置き場の問題と --only の外の前の問題は正解の欄（SPEC_KEYS）の hash で選ぶ＝後から spec に足した試す決め・作戦の欄が届かない。
  //   問題の中身の印が外す欄だけを spec から写す（前の取り置き・書き手の札は作り直さない・builtAt の無い古い形は写さない）。止める EXAM_PROBLEM_FIELDS=off
  if (problemFieldsOn()) {
    const m = mirrorSpecFields(out, spec);
    out.splice(0, out.length, ...m.problems);
    if (m.changed) console.log(`spec の欄（#1887）: ${m.changed}問に写した（${Object.entries(m.set).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join("・") || "消しただけ"}${Object.values(m.cleared).some(Boolean) ? `・消した ${Object.entries(m.cleared).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join("・")}` : ""}）`);
  }
  {
    const th = await readThoughtLinks(sb);
    if (th.links) { const f = withProblemThoughts(out, th.links.links); out.splice(0, out.length, ...f.problems); console.log(thoughtsFillLine(th.links, f, out.length, true)); }
    else { const c = carryThoughts(out, prev as unknown as Map<string, Record<string, unknown>>); out.splice(0, out.length, ...c.problems); console.warn(`考えの欄（#1835）: 表を読まない（${th.why}）＝前の欄を ${c.carried}問に持ち越した`); }
  }
  { const refuse = baseShrinkRefusal(process.cwd(), prev.size, out.length); if (refuse) throw new Error(refuse); } // 2026-12-16 作業員W4: 共有の基準（brain-exam-main）の問題を減らす書き換えは断る（12/15 夜 465→6問）
  writeFileSync(PROBLEMS_FILE, JSON.stringify(out, null, 1));
  // 門で外れた id（本文は書かない）を一覧に（--only の時は前の一覧に足す）
  if (only.length) { const prevGate = readGateExcluded(); writeGateExcluded([...[...prevGate].filter(([id]) => !only.includes(id)).map(([id, reason]) => ({ id, reason })), ...gateOut]); } else writeGateExcluded(gateOut);
  console.log(`\n問題 ${out.length} 問（spec ${spec.length}${fromShared ? `・共有の置き場から ${fromShared}問` : ""}）→ ${PROBLEMS_FILE}`);
  sharePublish(out);
  if (skipped.length) console.log(`作れなかった ${skipped.length}:\n  ${skipped.join("\n  ")}`);
  const c = new Map<string, number>(); for (const p of out) c.set(p.type, (c.get(p.type) ?? 0) + 1);
  console.log(`型ごと: ${[...c].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
}

/** 10/28: --at の秒の下が切れていると（DB はマイクロ秒まで持つ）、その秒の中のお客様の最後の通が場面から落ちる（q197〜q199）。
 *  at より後・1秒以内のお客様の通があれば、その一番後の通の時刻そのものに合わせる（全問の点検は scripts/audit-exam-at-second.ts） */
async function exactCustomerAt(conv: string, at: string): Promise<string> {
  const { data } = await sb.from("messages").select("created_at").eq("conversation_id", conv).eq("sender", "customer")
    .gt("created_at", at).lt("created_at", new Date(ms(at) + 1000).toISOString()).order("created_at", { ascending: false }).limit(1);
  const exact = (data as Array<{ created_at: string }> | null)?.[0]?.created_at;
  if (!exact) return at;
  console.log(`--at を同じ秒の中のお客様の最後の通に合わせた: ${at} → ${exact}`);
  return exact;
}

async function add() {
  const conv = arg("conv"), type = arg("type"), why = arg("why");
  const at = conv && arg("at") ? await exactCustomerAt(conv, arg("at")) : arg("at");
  const accept = arg("accept").split(",").map((x) => x.trim()).filter(Boolean);
  if (!conv || !at || !type || !accept.length || !why) throw new Error("--conv --at --type --accept --why は必須（正解が決まらない番は足さない）");
  const asks: ExamAsk[] = argAll("ask").map((a) => { const [q, route, point] = a.split("|"); if (!/^(reply|promise|aix|none)$/.test(route ?? "")) throw new Error(`--ask の答え方は reply|promise|aix|none: ${a}`); return { q, route: route as ExamAsk["route"], point: point ?? "" }; });
  // 2026-12-24 W2（#1622）: --decision="<決めの頭8字>|<一手>|allow|forbid|<決めの言葉>"（何本でも）
  const parsed = argAll("decision").map((d) => ({ raw: d, r: parseDecisionArg(d) }));
  const badDec = parsed.filter((x) => typeof x.r === "string");
  if (badDec.length) throw new Error(`--decision の形が違う: ${badDec.map((x) => `${x.raw}（${String(x.r)}）`).join("／")}。${DECISION_ARG_HELP}`);
  const decisions = parsed.map((x) => x.r as ProblemDecision);
  const spec = readSpec();
  if (spec.some((s) => s.conv === conv && Math.abs(ms(s.at) - ms(at)) < 60_000)) throw new Error("同じ番はもう入っています");
  const n = nextNumber(spec);
  const s: ExamSpec = {
    id: `q${String(n).padStart(3, "0")}`, type, tags: arg("tags").split(",").filter(Boolean), source: arg("source", "本番の見張り（brain-exam-add --add）"),
    conv, at, accept, mustNot: arg("must-not").split(",").map((x) => x.trim()).filter(Boolean), asks, ng: argAll("ng"), why,
    addedAt: new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10), addedBy: arg("by", "brain-exam-add"),
    ...(arg("property") ? { property: arg("property") } : {}),
    ...(decisions.length ? { decisions } : {}),
  };
  // 2026-12-24 W2（#1622）: 試す決めの欄の門（欄が無い・形が違う・退役した決め・正解と食い違う・その一手を試していない → 足さない）
  const refusal = await decisionGateRefusal(sb, s);
  if (refusal) throw new Error(refusal);
  // 2026-12-25 W2（#1708 ②）: 作戦の欄の門（全部の記録の表にこの番の竹内さんの一手が無い問題は足さない）。付けられる時は欄を付ける
  { const st = loadStrategyIndex(STRATEGY_TURNS_FILE(examCacheRoot())); const r = strategyGateRefusal(s, st); if (r) throw new Error(r); if (st.idx) Object.assign(s, withStrategyFields(s as unknown as Record<string, unknown>, st.idx).p); }
  const built = await buildProblem(s);
  if (typeof built === "string") throw new Error(`この番は問題にできません: ${built}`);
  writeFileSync(SPEC_FILE, JSON.stringify([...spec, s], null, 1)); noteIds([...spec, s]);
  writeFileSync(PROBLEMS_FILE, JSON.stringify([...readProblems(), built], null, 1));
  sharePublish([built]);
  console.log(`足した: ${s.id} [${type}] ${built.sub}\n  客「${oneLine(built.customer).slice(0, 120)}」\n  竹内さん「${oneLine(built.staffText).slice(0, 160)}」\n  当時のブレイン: ${JSON.stringify(built.prodBrain)}`);
}

/** 本番の見張りから候補を並べる（竹内さんの番・ブレインの判断の道と竹内さんの道が違う番）。正解は人が読んで決める */
async function suggest() {
  const days = Number(arg("days", "14")), limit = Number(arg("limit", "30"));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, verdict, verdict_detail, brain_action, brain_reply_mode, scene_key, draft_last")
    .gte("customer_turn_at", since).order("customer_turn_at", { ascending: false }).limit(2000);
  if (error) throw new Error(error.message);
  const have = readSpec();
  type W = { conversation_id: string; customer_turn_at: string; verdict: string | null; verdict_detail: Record<string, unknown> | null; brain_action: string | null; brain_reply_mode: string | null; scene_key: string | null; draft_last: string | null };
  const rows = ((data ?? []) as W[]).filter((w) => {
    const d = w.verdict_detail ?? {};
    if (d.staff_writer !== "takeuchi") return false;
    if (have.some((s) => s.conv === w.conversation_id && Math.abs(ms(s.at) - ms(w.customer_turn_at)) < 6 * 3600_000)) return false;
    // 道が違う（AIX の番を返信にした／返信の番を AIX にした）か、返信の中身が違う（different・acts の食い違い）
    return w.verdict === "different" || (d.path === "AIX" && w.brain_reply_mode !== "aix") || (d.path === "返信" && w.brain_reply_mode === "aix") || (Array.isArray(d.missing_acts) && (d.missing_acts as unknown[]).length > 0);
  }).slice(0, limit);
  console.log(`候補 ${rows.length}（${days}日・竹内さんの番・まだ入っていない番）。読んで正解が決まる番だけ --add で足す\n`);
  for (const w of rows) {
    const { data: nx } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", w.conversation_id).gte("created_at", w.customer_turn_at).order("created_at").limit(10);
    const seq = (nx ?? []) as Msg[];
    let k = 0; while (k < seq.length && seq[k].sender === "customer") k++;
    const cust = seq.slice(0, k);
    let e = k; while (e < seq.length && seq[e].sender !== "customer" && e - k < 3) e++;
    const staff = seq[k] ? { ...seq[k], text: seq.slice(k, e).map((x) => x.text ?? "").join("⏎―⏎") } : undefined;
    const d = w.verdict_detail ?? {};
    console.log(`■ ${w.conversation_id} ${w.customer_turn_at.slice(0, 16)} ${w.scene_key ?? ""} verdict=${w.verdict} 道=${d.path ?? "-"} ブレイン=${w.brain_reply_mode === "aix" ? `AIX:${w.brain_action}` : "返信"} 抜け=${JSON.stringify(d.missing_acts ?? [])}`);
    console.log(`  客「${oneLine(maskExamText(cust.map((x) => x.text ?? "").join("\n"), null)).slice(0, 160)}」`);
    console.log(`  竹内さん「${oneLine(maskExamText(staff?.text ?? "", null)).slice(0, 160)}」`);
    console.log(`  下書き「${oneLine(maskExamText(w.draft_last ?? "", null)).slice(0, 100)}」`);
    console.log(`  → 足すなら: --add --conv=${w.conversation_id} --at=${cust[cust.length - 1]?.created_at ?? w.customer_turn_at} --type=… --accept=… --must-not=… --ask="…|reply|…" --why="…"\n`);
  }
}


// ─── 10/09 --suggest-sends: 竹内さんの番で、ブレインと違った AIX の番（＋手打ちでもスタッフだけが知る中身の番）の候補 ─────────────
//   源: brain_decision_logs（actual_aix_type・matched）× aix_usage_logs（押した AIX・ピッカー）× messages（書き手 staff_writer）。
//   竹内さん（10/09）: スタッフだけが知る事は AIX の番。手打ちで送った物でも中身（募集中・募集終了・退去予定・候補日時・待ち合わせ・見積の金額）を見て AIX の番にする。
//   正解は人が読んで決める（--add-batch で足す）。申込以降・テスト会話・もう入っている番は外す。伏せて出す。
//   出力: 画面に読む用・--out=<json> に候補（conv・at・押した AIX・竹内さんの文・ブレイン・場面の印）
const STAFF_ONLY_RE = /募集中|募集終了|申込(?:が)?入って|退去予定|空室|確認(?:させて頂きましたところ|しましたところ|した所)|管理会社に確認|ご案内可能です|\d{1,2}[:：]\d{2}|現地(?:エントランス)?(?:お)?待ち合わせ|初期費用[：:]\s*[\d,]+円|割引させて頂き/;
async function suggestSends() {
  const days = Number(arg("days", "45")), limit = Number(arg("limit", "120"));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const page = async <T,>(t: string, cols: string, f: (q: any) => any = (q) => q): Promise<T[]> => {
    let all: T[] = [];
    for (let o = 0; o < 40000; o += 1000) { const { data, error } = await f(sb.from(t).select(cols).gte("created_at", since)).order("created_at").range(o, o + 999); if (error) throw new Error(`${t}: ${error.message}`); all = all.concat((data ?? []) as T[]); if ((data ?? []).length < 1000) break; }
    return all;
  };
  type BL = { conversation_id: string; created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; suggested_check_pattern: string | null; decision_source: string | null; actual_aix_type: string | null; actual_check_pattern: string | null; actual_at: string | null; matched: boolean | null; scene_key: string | null };
  type AX = { conversation_id: string; created_at: string; aix_type: string; check_pattern: string | null; picker_choices: unknown };
  const bl = await page<BL>("brain_decision_logs", "conversation_id, created_at, suggested_action, suggested_reply_mode, suggested_check_pattern, decision_source, actual_aix_type, actual_check_pattern, actual_at, matched, scene_key");
  const ax = await page<AX>("aix_usage_logs", "conversation_id, created_at, aix_type, check_pattern, picker_choices");
  const axBy = new Map<string, AX[]>(); for (const a of ax) axBy.set(a.conversation_id, [...(axBy.get(a.conversation_id) ?? []), a]);
  const have = readSpec();
  const seen = new Set<string>();
  const out: Array<Record<string, unknown>> = [];
  // 判断の記録は同じ番に何行もある → 番（会話×最後のお客様の通）ごとに最後の1行
  for (const b of [...bl].reverse()) {
    if (out.length >= limit * 3) break;
    if (isTestConversation(b.conversation_id)) continue;
    const t = ms(b.created_at);
    const { data: before } = await sb.from("messages").select("id, sender, text, created_at, is_aix_generated, staff_writer").eq("conversation_id", b.conversation_id).lte("created_at", b.created_at).order("created_at", { ascending: false }).limit(8);
    const lastCust = ((before ?? []) as Msg[]).find((m) => m.sender === "customer");
    if (!lastCust) continue;
    const key = `${b.conversation_id}|${lastCust.created_at}`;
    if (seen.has(key)) continue; seen.add(key);
    if (have.some((s) => s.conv === b.conversation_id && Math.abs(ms(s.at) - ms(lastCust.created_at)) < 6 * 3600_000)) continue;
    // 番の後のこちらの送信（次のお客様の通まで・2時間以内）
    const { data: nx } = await sb.from("messages").select("id, sender, text, created_at, is_aix_generated, staff_writer").eq("conversation_id", b.conversation_id).gt("created_at", lastCust.created_at).order("created_at").limit(12);
    const seq = (nx ?? []) as Msg[];
    let e = 0; while (e < seq.length && seq[e].sender !== "customer" && ms(seq[e].created_at) - ms(lastCust.created_at) < 2 * 3600_000) e++;
    const staff = seq.slice(0, e).filter((m) => m.sender !== "customer");
    if (!staff.length) continue;
    const writers = new Set(staff.map((m) => m.staff_writer).filter(Boolean));
    if (!writers.has("takeuchi") || writers.has("employee")) continue; // 竹内さんの番だけ
    const pressed = (axBy.get(b.conversation_id) ?? []).filter((a) => ms(a.created_at) >= ms(lastCust.created_at) && ms(a.created_at) - ms(lastCust.created_at) < 2 * 3600_000 && (!seq[e] || ms(a.created_at) < ms(seq[e].created_at)));
    const manual = staff.filter((m) => !m.is_aix_generated).map((m) => m.text ?? "").join("\n");
    const manualStaffOnly = !pressed.length && STAFF_ONLY_RE.test(manual);
    if (!pressed.length && !manualStaffOnly) continue;
    const brainAix = b.suggested_reply_mode === "aix" ? b.suggested_action : null;
    const actual = pressed[0]?.aix_type ?? "(手打ち)";
    if (pressed.length && brainAix === actual && !flag("include-matched")) continue; // ブレインと同じ（--include-matched で回帰の物差し用に残す）
    if (flag("include-matched") && !pressed.length) continue;
    const ctx = ((before ?? []) as Msg[]).slice(0, 6).reverse();
    out.push({
      conv: b.conversation_id, at: lastCust.created_at, actual, actualCp: pressed[0]?.check_pattern ?? null, pressedAll: pressed.map((a) => `${a.aix_type}${a.check_pattern ? `/${a.check_pattern}` : ""}`),
      manualStaffOnly, brain: brainAix ? `AIX:${brainAix}${b.suggested_check_pattern ? `/${b.suggested_check_pattern}` : ""}` : "返信", src: b.decision_source, scene: b.scene_key,
      customer: maskExamText(ctx.filter((m) => m.sender === "customer" && ms(m.created_at) >= ms(lastCust.created_at) - 10 * 60_000).map((m) => m.text ?? "").join("\n"), null).slice(0, 300),
      before: ctx.map((m) => `${m.sender === "customer" ? "C" : m.is_aix_generated ? "S[AIX]" : "S"}: ${oneLine(maskExamText(m.text ?? "", null)).slice(0, 140)}`),
      staff: oneLine(maskExamText(staff.map((m) => `${m.is_aix_generated ? "【AIX】" : ""}${m.text ?? ""}`).join("\n―\n"), null)).slice(0, 500),
    });
  }
  const pick = out.slice(0, limit);
  const c = new Map<string, number>(); for (const o of pick) c.set(String(o.actual), (c.get(String(o.actual)) ?? 0) + 1);
  console.log(`候補 ${pick.length}（${days}日・竹内さんの番・ブレインと違った AIX の番＋手打ちでスタッフだけが知る中身の番）: ${[...c].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}\n`);
  for (const o of pick) {
    console.log(`■ ${o.conv} ${String(o.at).slice(0, 16)} 押した=${(o.pressedAll as string[]).join(",") || "(手打ち・スタッフだけが知る中身)"} ブレイン=${o.brain}（${o.src ?? "-"}）`);
    for (const l of o.before as string[]) console.log(`   ${l}`);
    console.log(`  竹内さん「${String(o.staff).slice(0, 220)}」\n`);
  }
  if (arg("out")) writeFileSync(arg("out"), JSON.stringify(pick, null, 1));
}

/** 10/09 --add-batch=<json>: 人が正解を書いた ExamSpec の配列（id なし）をまとめて足す。作れない番は飛ばして理由を出す */
async function addBatch() {
  const items = JSON.parse(readFileSync(arg("add-batch"), "utf8")) as Array<Omit<ExamSpec, "id">>;
  const spec = readSpec(), probs = readProblems();
  let n = nextNumber(spec) - 1;
  const skipped: string[] = [];
  const strategyLoaded = loadStrategyIndex(STRATEGY_TURNS_FILE(examCacheRoot()));
  for (const it of items) {
    if (!it.conv || !it.at || !it.type || !it.accept?.length || !it.why) { skipped.push(`${it.conv}: 必須が無い`); continue; }
    // 2026-12-24 W2（#1622）: 試す決めの欄（decisions）の門＝欄が無い・正解と食い違う番は足さない
    { const refusal = await decisionGateRefusal(sb, it as never); if (refusal) { skipped.push(`${it.conv} ${it.at}: ${refusal}`); continue; } }
    // 2026-12-25 W2（#1708 ②）: 作戦の欄の門（全部の記録の表は1回だけ読む）。付けられる時は欄を付ける
    { const r = strategyGateRefusal(it, strategyLoaded); if (r) { skipped.push(`${it.conv} ${it.at}: ${r}`); continue; } if (strategyLoaded.idx) Object.assign(it, withStrategyFields(it as unknown as Record<string, unknown>, strategyLoaded.idx).p); }
    if (spec.some((s) => s.conv === it.conv && Math.abs(ms(s.at) - ms(it.at)) < 60_000 && !!s.pcAssume === !!it.pcAssume)) { skipped.push(`${it.conv} ${it.at}: もう入っている`); continue; }
    const s: ExamSpec = { ...it, id: `q${String(n + 1).padStart(3, "0")}`, addedAt: new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10), addedBy: it.addedBy ?? "brain-exam-add --add-batch" } as ExamSpec;
    const built = await buildProblem(s);
    if (typeof built === "string") { skipped.push(`${it.conv} ${it.at}（${it.type}）: ${built}`); continue; }
    n++; spec.push(s); probs.push(built);
    console.log(`足した: ${s.id} [${s.type}] 客「${oneLine(built.customer).slice(0, 60)}」 正解=${s.accept.join("|")}`);
  }
  writeFileSync(SPEC_FILE, JSON.stringify(spec, null, 1)); noteIds(spec);
  writeFileSync(PROBLEMS_FILE, JSON.stringify(probs, null, 1));
  sharePublish(probs);
  console.log(`\n足した ${items.length - skipped.length}・飛ばした ${skipped.length}${skipped.length ? `\n  ${skipped.join("\n  ")}` : ""}`);
}


// ─── 10/09 --suggest-scenes: 試験に足りない場面（画像・内覧の後・閉じる・不安）の竹内さんの番の候補（正解は人が読んで決める） ─────────
const SCENE_RES: Array<[string, RegExp]> = [
  ["画像", /^\s*\[画像\]/],
  ["内覧の後", /(?:本日|今日)は?(?:ありがとう|有難う)|内覧(?:ありがとう|させて頂き)|見に行けて|実際に見て|見てきました/],
  ["不安", /不安|心配|大丈夫(?:です)?か|通ります?か|通らない|厳しい(?:です)?か|ブラック|滞納|夜職|無職|審査/],
  ["閉じる", /^(?:はい|了解|わかりました|分かりました|承知)?[！!。、\s]*(?:ありがとうございます|ありがとう|よろしくお願いします|お願いします)[！!。😊🙇‍♀️🙇‍♂️🙏\s]*$/],
];
async function suggestScenes() {
  const days = Number(arg("days", "45")), per = Number(arg("per", "15"));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  let data: Array<Msg & { conversation_id: string }> = [];
  for (let o = 0; o < 20000; o += 1000) { const r = await sb.from("messages").select("id, conversation_id, sender, text, created_at, is_aix_generated, staff_writer").eq("sender", "customer").gte("created_at", since).order("created_at", { ascending: false }).range(o, o + 999); if (r.error) throw new Error(r.error.message); data = data.concat((r.data ?? []) as typeof data); if ((r.data ?? []).length < 1000) break; }
  const have = readSpec();
  const got = new Map<string, number>();
  const seenConv = new Set<string>();
  for (const m of data) {
    if (isTestConversation(m.conversation_id) || seenConv.has(m.conversation_id)) continue;
    const scene = SCENE_RES.find(([, re]) => re.test(m.text ?? ""))?.[0];
    if (!scene || (got.get(scene) ?? 0) >= per) continue;
    if (have.some((s) => s.conv === m.conversation_id && Math.abs(ms(s.at) - ms(m.created_at)) < 6 * 3600_000)) continue;
    const { data: nx } = await sb.from("messages").select("id, sender, text, created_at, is_aix_generated, staff_writer").eq("conversation_id", m.conversation_id).gt("created_at", m.created_at).order("created_at").limit(8);
    const seq = (nx ?? []) as Msg[];
    if (seq[0]?.sender === "customer") continue; // 連投の途中（最後の通で作る）
    let e = 0; while (e < seq.length && seq[e].sender !== "customer" && ms(seq[e].created_at) - ms(m.created_at) < 2 * 3600_000) e++;
    const staff = seq.slice(0, e);
    const w = new Set(staff.map((x) => x.staff_writer).filter(Boolean));
    if (!staff.length || !w.has("takeuchi") || w.has("employee")) continue;
    const { data: bf } = await sb.from("messages").select("sender, text, is_aix_generated, created_at").eq("conversation_id", m.conversation_id).lt("created_at", m.created_at).order("created_at", { ascending: false }).limit(4);
    seenConv.add(m.conversation_id); got.set(scene, (got.get(scene) ?? 0) + 1);
    console.log(`■ [${scene}] ${m.conversation_id} ${m.created_at}`);
    for (const x of ((bf ?? []) as Msg[]).reverse()) console.log(`   ${x.sender === "customer" ? "C" : x.is_aix_generated ? "S[AIX]" : "S"}: ${oneLine(maskExamText(x.text ?? "", null)).slice(0, 140)}`);
    console.log(`   C(今): ${oneLine(maskExamText(m.text ?? "", null)).slice(0, 200)}`);
    console.log(`  竹内さん「${oneLine(maskExamText(staff.map((x) => `${x.is_aix_generated ? "【AIX】" : ""}${x.text ?? ""}`).join("\n―\n"), null)).slice(0, 300)}」\n`);
  }
  console.log(`場面ごと: ${[...got].map(([k, v]) => `${k} ${v}`).join("・")}`);
}

if (require.main === module) {
  (async () => {
    if (flag("rebuild")) await rebuild(arg("only").split(",").filter(Boolean));
    // 2026-11-12 作業員10: spec の全部の問題を門に通して一覧だけ書く（DB を会話ごとに少し読む・営業時間の外に）。--remove-from-problems で problems.json からも外す
    else if (flag("gate-check")) {
      const spec = readSpec();
      const out = await gateCheckSpecs(spec, (conv) => loadExamGateInput(sb, conv));
      writeGateExcluded(out);
      if (flag("remove-from-problems")) { const ids = new Set(out.map((x) => x.id)); const ps = readProblems(); writeFileSync(PROBLEMS_FILE, JSON.stringify(ps.filter((p) => !ids.has(p.id)), null, 1)); }
      console.log(`申込の門で外れた問題 ${out.length}/${spec.length}（scripts/brain-exam/gate-excluded.json）:\n  ${out.map((x) => `${x.id}: ${x.reason}`).join("\n  ")}`);
    }
    // 2026-10-15 ③ 手元の problems.json の今の正解の問題を共有の置き場に置くだけ（DB を読まない）
    else if (flag("share")) { const ids = new Map(readSpec().map((s) => [s.id, s])); const { specHashOf } = await import("./lib/exam-problems-store"); sharePublish(readProblems().filter((p) => ids.has(p.id) && specHashOf(p as unknown as Record<string, unknown>) === specHashOf(ids.get(p.id) as unknown as Record<string, unknown>))); }
    else if (flag("add")) await add();
    else if (flag("suggest")) await suggest();
    else if (flag("suggest-sends")) await suggestSends();
    else if (flag("suggest-scenes")) await suggestScenes();
    else if (arg("add-batch")) await addBatch();
    else console.log("使い方: --rebuild [--only=q001,q002] ／ --gate-check [--remove-from-problems] ／ --suggest [--days=14] ／ --add --conv= --at= --type= --accept= --why= --decision=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉> [--must-not=] [--ask=] [--ng=] [--tags=]");
  })().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
