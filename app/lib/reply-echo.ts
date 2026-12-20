// 2026-12-10 作業員C（竹内さんの決め 8f2f88aa・2d0f33cf・統括役の頼み）: 返信の下書きがオウム返し／こちらが前に伝えた事の繰り返しかを測る（純関数・LLM なし）
//   KAWASAKI（516631e4）12/10: こちら「…ピックアップ出来次第ご連絡させて頂きますので…」→ お客様「かしこまりました。宜しくお願い致します！」
//   → 下書き「はい！！ピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します！！」＝前の文の繰り返し。正解は AIX【物件ピックアップした】
//   測り方: 決まり文句（挨拶・お礼・よろしく・ご査収・はい）を除いた中身の文字の2つ組で、下書きの中身のうち
//   こちらの直前の送信／お客様の今の文に既にある割合（含まれ率）。新しい中身が無い下書きほど 1 に近い。
//   線（echo の真偽）は本番 30日の下書きで誤り 0 になる所を夜に決める（ECHO_LINE_DEFAULT は仮）。

/** 中身でない決まり文句（どの返信にも付く・繰り返しの判定から外す） */
const BOILER_RE = new RegExp([
  "はい", "承知(?:致|いた)しました", "かしこまりました", "(?:何卒|引き続き)?(?:よろしく|宜しく)お願い(?:致|いた)?します", "お願い(?:致|いた)?します",
  "ありがとうございます", "有難うございます", "ご連絡(?:頂き|いただき)", "お手隙の際に", "ご査収(?:ください|下さい)", "ので", "させて(?:頂|いただ)きます",
].join("|"), "gu");

export function echoCore(text: string): string {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\p{Extended_Pictographic}|️/gu, "")
    .replace(BOILER_RE, "")
    .replace(/[\s、。，．,.!！?？・「」『』（）()【】〜~ー\-]/g, "")
    .toLowerCase();
}

function bigrams(s: string): string[] {
  const c = [...s];
  const r: string[] = [];
  for (let i = 0; i + 1 < c.length; i++) r.push(c[i] + c[i + 1]);
  return r;
}

/** a の中身の2つ組のうち b にある割合（a が空なら 0） */
export function containRate(a: string, b: string): number {
  const x = bigrams(echoCore(a));
  if (!x.length) return 0;
  const y = new Set(bigrams(echoCore(b)));
  return x.filter((g) => y.has(g)).length / x.length;
}

export type ReplyEcho = {
  /** 下書きの中身の字数（決まり文句を除いた後） */
  coreLen: number;
  /** こちらの直前の送信に既にある割合 */
  vsStaff: number;
  /** お客様の今の文に既にある割合 */
  vsCustomer: number;
  /** どちらかに既にある割合（新しい中身が無いほど 1） */
  vsEither: number;
  echo: boolean;
};

export const ECHO_LINE_DEFAULT = 0.8;
export const ECHO_MIN_CORE = 6;

/** 返信の下書きの繰り返しの度合い。線は line（既定 ECHO_LINE_DEFAULT）。中身が短すぎる（6字未満）下書きは echo にしない */
export function replyEchoOf(i: { draft: string; prevStaff: string; customerNow: string }, line = ECHO_LINE_DEFAULT): ReplyEcho {
  const core = echoCore(i.draft);
  const x = bigrams(core);
  const staff = new Set(bigrams(echoCore(i.prevStaff)));
  const cust = new Set(bigrams(echoCore(i.customerNow)));
  const n = x.length || 1;
  const vsStaff = x.filter((g) => staff.has(g)).length / n;
  const vsCustomer = x.filter((g) => cust.has(g)).length / n;
  const vsEither = x.filter((g) => staff.has(g) || cust.has(g)).length / n;
  const r = (v: number) => Math.round(v * 100) / 100;
  return { coreLen: [...core].length, vsStaff: r(vsStaff), vsCustomer: r(vsCustomer), vsEither: r(vsEither), echo: x.length > 0 && [...core].length >= ECHO_MIN_CORE && vsEither >= line };
}
