// app/lib/estimate-report-read.ts — こちらの塊の「見積を送った報告」を、見積作成宣言の繰り返しの門が「直前のこちらの見積の約束」と読まないようにする（純関数・DB/LLM なし）
//
// 2026-12-23 W2（統括役の頼み・台帳 #744「AIX と返信の分けの誤り」の9番・KB 246945a7）
//   本番 DB で 20732（12/07・従業員の番）を id で読んだ:
//     行動台帳は「物件送付11件／見積未／約束なし」。ブレインの方向「絞った2件の最大限割引した初期費用の御見積書をお送りし…」で、書き手の生の文にも2件の見積の約束があった。
//     出口（validate-reply の「見積作成宣言の繰り返し」）がその文を消した＝下書きは内覧の扉の1文だけ（スタッフは2件の見積の約束 → 約2時間後に見積書の AIX）。
//     門の旗の元: route の staffPromisedEstimate（STAFF_ESTIMATE_PROMISE_RE・line-reply-prompts）が、塊の中の物件オススメのカード（AIX）の締め
//       「🌟最大限割引しました初期費用の御見積書同封させて頂きました！」（aix/action の has_estimate の締め＝カードの物件に見積を送った報告）に当たった。
//       → redeclare-gate.estimateRedeclareArmed が reason staff_promised（同じ物件への二重の約束＝ブレインの免除なしの厳しい線）で立ち、
//         別の2件への初めての約束を消した。台帳（action-ledger）は同じ文を STAFF_ESTIMATE_DECL_RE＋staffEstimateDelivered で「送った」と読んでいる＝語の網だけが違う読み。
//   手元と共有の問題 667 問（伏せた写し・DB なし）: 直前のこちらの塊に旧の語 137・そのうち当たる文が全部「送った報告」84（本当の約束・確かめられない言い方が無い）。
//   直し（出口の消しを狭めるだけ・消す文は増えない）: 塊の中で旧の語に当たる文が全部「送った報告」の時だけ、
//     ・門の staffPromisedEstimate（二重の約束の旗）を立てない
//     ・代わりに「その報告の物件に見積書を送った」記録（門の7日の窓の見積の記録と同じ形）を門に渡す
//       → 同じ物件（か物件が読めない）時は今まで通り門が立つ（sent_same_property・ブレインの免除あり）・別の物件の初めての約束は消さない
//   本当の約束（作成し・お送りさせて頂きます・出来次第）や確かめられない言い方（〜とあわせてご連絡させて頂きます・作成しております 等）が1つでもあれば今のまま。
//   門が立つ組（旧）⊇ 立つ組（新）・立った時の線は旧（厳しい）→新（同じ物件の送付と同じ）＝消す文が増える番は無い（試験で確かめる）。
//   書き手の入口（見積の場面 estimate-context の echo_only）は変えない（20732 はブレインの方向で書き手が約束を書き、出口が消した）。
// スイッチ ESTIMATE_REPORT_NOT_PROMISE（段で読む・既定 off）。off は今と1文字も変わらない。
// 印: 書き手 writer mark estimate_report_not_promise（門の入力を変えた番）・ログ [estimate-report-not-promise]
// テスト: npx tsx app/lib/__tests__/estimate-report-read.test.ts
import { stagedOnGlobal } from "./staged-global";
import { STAFF_ESTIMATE_PROMISE_RE } from "./line-reply-prompts";
import { STAFF_ESTIMATE_DECL_RE, staffEstimateDelivered } from "./reply-context";
import { extractPropertyLabels } from "./action-ledger";
import { parseLoose } from "./property-name-loose";
import type { RedeclareAixLog } from "./redeclare-gate";

type Env = Record<string, string | undefined>;

export const estimateReportNotPromiseOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("ESTIMATE_REPORT_NOT_PROMISE", env);

/** 1行を文に分ける（「！！」等の連続記号は前の文に付けたまま・validate-reply の分け方と同じ） */
const sentencesOf = (line: string): string[] => line.split(/(?<=[。！!？?])(?![。！!？?])/).map((s) => s.trim()).filter(Boolean);

/** 物件オススメのカードの見出し（aix/action の物件オススメ: 1行目「🌟〇〇 1203号室」・締め「🌟最大限割引しました初期費用の御見積書同封させて頂きました！」） */
const CARD_HEADER_RE = /^🌟\s*([^\n🌟]{2,60})$/;
/** 見出しではない🌟の行（締め・値段・案内の文） */
const NOT_HEADER_RE = /見積|円|割引|募集|オススメ|おすすめ|ポイント|ピックアップ|ご案内|ござい|となります|させて|致し|いたし|ます[！!。]*$/;
/** カードの見出しを探す行の数（カードの本文は 10〜13 行・物件オススメの1通の中） */
const HEADER_LOOKBACK_LINES = 30;

export type EstimateReportRead = {
  /** 旧の読み（STAFF_ESTIMATE_PROMISE_RE が塊のどこかに当たる） */
  legacy: boolean;
  /** 旧の語に当たる文が1つ以上あり、全部が「送った報告」 */
  reportOnly: boolean;
  /** 送った報告の文 */
  reports: string[];
  /** 旧の語に当たるが報告ではない文（本当の約束・確かめられない言い方） */
  others: string[];
  /** 報告の物件（文の中の「〇〇 302号室」か、カードの見出し）。読めない時は空＝門は同じ物件として立つ */
  names: string[];
};

/** 文の中の部屋（「〇〇 406号室最大限割引しました…御見積書となります」「【〇〇 701号室】」）。前に付いたお客様の呼びかけ（〇〇さん）は外す。
 *  報告の文の部屋は全部入れる（多めに入れると門は立つ側＝旧に近い側に寄る・少なすぎる方が危ない） */
const ROOM_IN_SENTENCE_RE = /([^\s、。！!？?「」『』（）()【】🌟]{2,30}?)\s*([0-9０-９]{2,4})\s*号室/g;
function ownRoomNames(sentence: string): string[] {
  const out = [...extractPropertyLabels(sentence)];
  for (const m of sentence.matchAll(ROOM_IN_SENTENCE_RE)) {
    const name = m[1].replace(/^.*?さん/, "").replace(/^(?:こちら|その|この|また|なお)/, "").trim();
    const ref = parseLoose(name);
    if (!name || !ref || ref.key.length < 3) continue;
    const label = `${name} ${m[2]}号室`;
    if (!out.some((x) => x.replace(/\s+/g, "") === label.replace(/\s+/g, ""))) out.push(label);
  }
  return out;
}

/** 送った報告の文か（旧の語に当たり・送った印があり・未来の約束の形ではない） */
const isReportSentence = (s: string): boolean => STAFF_ESTIMATE_PROMISE_RE.test(s) && staffEstimateDelivered(s) && !STAFF_ESTIMATE_DECL_RE.test(s);

/**
 * 報告の文の物件: 文の中の「〇〇 302号室」→ 無ければ、その行より前で一番近いカードの見出し（🌟〇〇 1203号室）。どちらも無ければ空。
 *   見出しを探す途中で別の報告の行に当たったら止める（その見出しは前のカードの物）
 */
function reportNames(lines: ReadonlyArray<string>, lineIdx: number, sentence: string): string[] {
  const own = ownRoomNames(sentence);
  if (own.length) return own;
  for (let k = lineIdx - 1; k >= Math.max(0, lineIdx - HEADER_LOOKBACK_LINES); k--) {
    const line = String(lines[k] ?? "").trim();
    if (sentencesOf(line).some(isReportSentence)) break;
    const m = CARD_HEADER_RE.exec(line);
    if (!m || NOT_HEADER_RE.test(m[1])) continue;
    const name = m[1].replace(/[（(【].*$/, "").trim();
    const ref = parseLoose(name);
    if (ref && ref.key.length >= 3) return [name];
  }
  return [];
}

/** 直前のこちらの塊（route の lastStaffMsgForSearch・通は改行でつないだ物）の見積の語の読み */
export function readStaffEstimateReport(staffBlock: string | null | undefined): EstimateReportRead {
  const text = String(staffBlock ?? "");
  const legacy = STAFF_ESTIMATE_PROMISE_RE.test(text);
  const out: EstimateReportRead = { legacy, reportOnly: false, reports: [], others: [], names: [] };
  if (!legacy) return out;
  const lines = text.split("\n");
  lines.forEach((line, li) => {
    for (const s of sentencesOf(line)) {
      if (!STAFF_ESTIMATE_PROMISE_RE.test(s)) continue;
      if (isReportSentence(s)) {
        out.reports.push(s);
        for (const n of reportNames(lines, li, s)) if (!out.names.includes(n)) out.names.push(n);
      } else {
        out.others.push(s);
      }
    }
  });
  // 旧の語が文をまたいでしか当たらない時（報告も約束も0）は確かめられない＝報告だけと読まない
  out.reportOnly = out.reports.length > 0 && out.others.length === 0;
  return out;
}

/**
 * 門（redeclare-gate.estimateRedeclareArmed）に渡す2つ（二重の約束の旗・7日の見積の記録）を、送った報告だけの塊の時だけ直す。
 *   off・旧の旗が立っていない・報告だけではない → そのまま（applied=false）
 *   報告だけ → 旗を下ろし、報告の物件の「見積書を送った」記録を1行足す（applied=true）
 */
export function estimateReportGateInputs(i: {
  staffBlock: string | null | undefined;
  staffPromisedEstimate: boolean;
  logs: ReadonlyArray<RedeclareAixLog>;
  now: number;
  env?: Env;
}): { staffPromisedEstimate: boolean; logs: RedeclareAixLog[]; applied: boolean; read: EstimateReportRead | null } {
  const logs = [...i.logs];
  if (!estimateReportNotPromiseOn(i.env) || !i.staffPromisedEstimate) return { staffPromisedEstimate: i.staffPromisedEstimate, logs, applied: false, read: null };
  const read = readStaffEstimateReport(i.staffBlock);
  if (!read.reportOnly) return { staffPromisedEstimate: i.staffPromisedEstimate, logs, applied: false, read };
  logs.push({ aix_type: "estimate_sheet", created_at: new Date(i.now).toISOString(), property_names: read.names, estimate_sent: true, check_pattern: null });
  return { staffPromisedEstimate: false, logs, applied: true, read };
}
