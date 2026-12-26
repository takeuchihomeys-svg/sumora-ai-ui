// scripts/lib/aix-greeting-as-reply.ts — 返信の記録（ai_reply_examples の line_reply など）に混ざった AIX【内覧挨拶】の送信を見分ける（純関数・DB も LLM も使わない）
//
// 2026-12-27 作業員W2（台帳 #1665・統括役 12/27 0時台「記録の付け方の穴として数を付けて・読み違いと分けて数えるのは良い」）:
//   画面（app/page.tsx）の内覧挨拶のピッカーは、AIX の決まった文を入力欄に入れて aiDraftRef に置き、送った時に AIX の押下（aix_usage_logs・greeting_viewing）を記録する。
//   ところが返信の手本の保存（/api/save-reply-example）には entry_source を付けないので、返信の番（line_reply）として残る
//   （10/07〜12/26 に AIX の記録と文が一致する行 72・決まった文の形で数えると 7月から 138行・全部に埋め込みあり）。
//   根本の差分（scripts/root-cause-diff.ts）はこの行を「下書き＝AIX の決まった文」と「送った文＝スタッフが直した内覧後の文」で比べ、読み違い（read:missing_next ほか）に数えていた
//   （12/26 の 30日: 167番のうち 12番・read:missing_next 15番のうち 5番）。ブレインも返信の書き手もこの番には居ない＝読み違いではない。
//
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 分かれ道（番を層に分ける前の、番の選び）。返信の番か、返信の記録に入った AIX の送信か。AIX の送信は層に入れず、別の数（root_turns_excluded:aix_greeting）にだけ合流する
//   ② 前提: 入口＝根本の差分が読む行（直して送った・entry_source が aix で始まらない）。例外: AIX の記録は 10/07 から（それより前は決まった文の形だけで見る）・
//      手本の行は AIX の送信の 3.5〜7.2秒後に作られる（実測 12番）・AI が書く内覧後の道（確認事項の自由記述・条件を広げる・変える）は決まった文が無い＝記録でだけ見る
//   ③ 入れ物: 根本の差分の番の一覧と quality_daily。番を外した数を別の名前で書き、層の数の detail にも外した数を残す（数が落ちたのは物差しの直しで、質が上がったのではない）
//   ④ 統括役の言葉の言い直し: 「AIX【内覧挨拶】の送信が line_reply として残った番」は記録の付け方の穴。読み違いの数から外し、別に数える（記録そのものの直しは別の行）
//
// 見分け方（どちらか）:
//   log      … 同じ会話の AIX【内覧挨拶】の送信（sent_at）が手本の行の時刻の 15秒前〜5秒後にあり、送った文が同じ（空白を除いて比べる・AIX の記録の文は送った文）
//   template … 下書きが AIX【内覧挨拶】の決まった文と同じ形（10/07〜: この形が当たった 75行のうち 72行に AIX の記録あり・残り 3行は記録の落ち）
//   決まった文の正本: app/lib/viewing-greeting-text.ts（内覧前の3行・内覧後の1行目）・app/api/aix/action/route.ts（内覧後の after_type の文）。形が変わったら試験が止まる
// 試験: npx tsx scripts/lib/__tests__/aix-greeting-as-reply.test.ts

/** 手本の行の時刻の何ミリ秒前〜後までの AIX の送信を同じ送信とみなすか（実測は 3.5〜7.2秒前） */
export const AIX_GREETING_BEFORE_MS = 15_000;
export const AIX_GREETING_AFTER_MS = 5_000;
/** 外した番を書く quality_daily の名前（層の名 root_layer:<層> と混ぜない） */
export const AIX_GREETING_EXCLUDED_METRIC = "root_turns_excluded:aix_greeting";

export type GreetingSend = { at: string; text: string | null | undefined; sub?: string | null };
export type GreetingRow = { created_at: string; sent_reply: string | null | undefined; ai_draft: string | null | undefined };
export type GreetingAsReply = { by: "log" | "template"; sub: string };

const squash = (s: unknown) => String(s ?? "").replace(/\s+/g, "");

// 内覧前（buildViewingBeforeGreeting）: [〇〇さん][お世話になっております！！]⏎本日{時刻}お部屋ご案内させて頂きます！⏎[本日ご案内のお部屋は…となります！⏎]本日は何卒よろしくお願い致します！！
//   頭の行（名前か挨拶）が無い2行の形は返信の下書きと見分けにくいので形では見ない（記録でだけ見る）
const BEFORE_RE = /^(?:[^\n]{0,30}?(?:さん|様)(?:お世話になっております！！)?|お世話になっております！！)\n本日[^\n]{0,12}お部屋ご案内させて頂きます！\n(?:[^\n]{1,200}となります！\n)?本日は何卒よろしくお願い致します！！$/;
// 内覧後の1行目（viewingAfterThankLine）: [〇〇さん]本日お時間頂きありがとうございました！！
const THANK = "[^\\n]{0,30}?本日お時間頂きありがとうございました！！";
/** 物件名の欄（「お気に召されましたら」を含まない＝申込誘導の文と分ける） */
const PROP = "(?:(?!お気に召されましたら)[^\\n]){0,60}";
const AFTER_RES: ReadonlyArray<readonly [string, RegExp]> = [
  ["after:apply", new RegExp(`^${THANK}\\n${PROP}お申込しお部屋抑えさせて頂きます！$`)],
  ["after:apply_guide", new RegExp(`^${THANK}\\n${PROP}お気に召されましたらお申込しお部屋抑えさせて頂きます！気になる点出てきましたらお気軽にご連絡ください！$`)],
  ["after:confirm_estimate", /^本日ご内覧頂きありがとうございました！！\n[^\n]{0,80}?御見積書となります。[^\n]{0,30}?お気に召されましたらお申込しお部屋抑えさせて頂きます！！お手隙の際にご査収ください！！$/],
  ["after:search_new", new RegExp(`^${THANK}\\n引き続き新着でおすすめできる物件が出次第ご連絡させて頂きます！$`)],
];

/** 下書きが AIX【内覧挨拶】の決まった文の形か（形の名・無ければ null）。改行は \n にそろえ、前後の空白は外して見る */
export function greetingTemplateOf(aiDraft: string | null | undefined): string | null {
  const t = String(aiDraft ?? "").replace(/\r\n?/g, "\n").trim();
  if (!t) return null;
  if (BEFORE_RE.test(t)) return "before";
  for (const [sub, re] of AFTER_RES) if (re.test(t)) return sub;
  return null;
}

/** 返信の記録の1行が AIX【内覧挨拶】の送信か。sends は同じ会話の AIX【内覧挨拶】の送信だけを渡す（会話の取り違えは呼ぶ側で止める） */
export function aixGreetingAsReplyOf(row: GreetingRow, sends: ReadonlyArray<GreetingSend> | null | undefined): GreetingAsReply | null {
  const t = Date.parse(row.created_at);
  const sent = squash(row.sent_reply);
  if (Number.isFinite(t) && sent) {
    for (const s of sends ?? []) {
      const a = Date.parse(s.at);
      if (!Number.isFinite(a) || a < t - AIX_GREETING_BEFORE_MS || a > t + AIX_GREETING_AFTER_MS) continue;
      if (squash(s.text) === sent) return { by: "log", sub: String(s.sub ?? "").trim() || "unknown" };
    }
  }
  const sub = greetingTemplateOf(row.ai_draft);
  return sub ? { by: "template", sub } : null;
}

export type GreetingTally = { n: number; tk: number; by: { log: number; template: number }; bySub: Record<string, number>; ex: string[] };
/** 外した番の数え（例は会話の頭8字/行の頭8字を 5つまで・文は持たない） */
export function tallyAixGreeting(list: ReadonlyArray<{ hit: GreetingAsReply; takeuchi: boolean; ex: string }>): GreetingTally {
  const out: GreetingTally = { n: 0, tk: 0, by: { log: 0, template: 0 }, bySub: {}, ex: [] };
  for (const x of list) {
    out.n++;
    if (x.takeuchi) out.tk++;
    out.by[x.hit.by]++;
    out.bySub[x.hit.sub] = (out.bySub[x.hit.sub] ?? 0) + 1;
    if (out.ex.length < 5) out.ex.push(x.ex);
  }
  return out;
}

/** 朝や画面に出す1行（数だけ・文なし） */
export function aixGreetingLine(t: GreetingTally, total: number): string {
  if (!t.n) return `AIX【内覧挨拶】の送信が返信の記録に入った番: 0（${total}番のうち）`;
  const subs = Object.entries(t.bySub).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・");
  return `AIX【内覧挨拶】の送信が返信の記録に入った番: ${t.n}（${total}番のうち・竹内さん ${t.tk}・見分け 記録 ${t.by.log}／形 ${t.by.template}・${subs}）＝層に数えない（記録の付け方の穴・読み違いではない）`;
}
