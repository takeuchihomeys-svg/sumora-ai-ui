// scripts/lib/writer-field-metrics.ts — 統括が決めた欄が書き手に届き、下書きに入ったかの数え方（純関数・LLM なし・DB なし）
//
// 2026-11-23 作業員L（台帳 #466・統括役の頼み: 欄ごとの数の名前を決めて quality_daily に書ける形に・作業員P の地図 #610 の葉にする）
//   ① 数の名前（quality_daily.metric）: writer_link:field:<欄>:delivered（書き手の注記に届いた割合）／writer_link:field:<欄>:in_draft（下書きに入った割合）
//      ／writer_link:brief:<指示書の欄>:in_draft。value は %（小数1桁）、n は値のあった番の数。scope は "reply"
//   ② 下書きに入ったかの見方（audit-writer-linkage の初版は全部の欄を値の語の一致で見ていた）。直近72時間を目で読むと数え方の誤りが3つあった:
//      ・focus … 値は「relation＝短い了承。受けて関係を続ける番」のような方向の指示で、語は下書きに出ない（下書きは指示どおり短い受けだった）
//               → 方向の種類で見る（relation＝短い受け・promise_make＝約束の言い方・ほかは数えない）
//      ・our_side … 「・開いている約束: なし」まで値に数え、「（23時間前・…）」の時間の語（23時）を探していた → 「なし」は値なし・括弧の中の時間は外し、引用「」の中身で見る
//      ・asks … 値はお客様の言葉そのもので、「かしこまりました」「宜しくお願い致します」のような挨拶まで要件に数え、お客様の言い方の語を探していた
//               → 挨拶だけの値は要件にしない・英数字の語（1DK・30日）と漢字カタカナの語で見る
//   ③ 2026-12-31 統括役（台帳 #907 の続き・事実の出所 29ce81bb5 と同じ型「欄の値が下書きの語でない」）: 本番の96時間で下書きに入った率が4日続けて 0% の欄が2つ。
//      ・focus_sub … 値は英語の符号（check_estimate 3・fulfill_now 3・fact 2・check 1・search 1＝10番）で、日本語の下書きの語に出ない＝前の見方では必ず 0%
//               → 正本 conductor-focus.focusSubOfTakeuchiText（竹内さんの送信の文から下の種類を決まった札で読む・試験の物差しと同じ札）で下書きを読み、
//                 同じ下の種類なら入った。promise_keep（fulfill_now・report）は AIX で果たす番＝返信の下書きで見ない（札も AIX の有無が要る）
//      ・near … 値は「近い竹内さんの番 N件のうち M件（P%）で、竹内さんの最初の一手は X」の指示の1行（14番・平均123字）で、語は下書きに出ない
//               → 下書きに入ったかは数えない（届いたかは delivered で見る・一手が竹内さんと合ったかの物差しは別に作る）
//      理解の書面（決まり8）: ①形＝欄ごとの見方の場合分け（分かれ道）に2つ足す・順と合流は変えない ②前提＝入口は72時間の会話の行・数えない物は 0 でなく null
//      （inDraftN に入れない＝数の行が出ない）③入れ物＝skipReason と inDraftOf で表せる・新しい札は作らず正本を読む ④言い直し＝語でなく欄の意味で数え、
//      数えられない物を 0% と出さない（見せかけの0 を出さない・check-linkage の「使われていない」に誤って出さない）
import { tokensOfValue } from "../../app/lib/compose-brief-uptake";
import { FOCUS_SUBS, focusSubOfTakeuchiText, type Focus } from "../../app/lib/conductor-focus";

const PROMISE_KIND_RE: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/確認の約束/, /確認(?:させて|致し|いたし|出来次第|でき次第)/],
  [/探すの約束|物件を送るの約束/, /ピックアップ|お送り(?:させて|致し|いたし)|出来次第お送り/],
  [/見積の約束/, /御?見積/],
];
export const squash = (s: string) => s.normalize("NFKC").replace(/[\s、。・「」（）()／/：:→＝！!？?]/g, "");
const GREETING_ONLY = /^(?:はい|了解|承知|かしこまりました|わかりました|分かりました|ありがとうございます|宜しくお願い|よろしくお願い|申し訳ござい|すみません|お願い致します|お願いします)[^。！!？?]{0,16}[。！!]?$/;

/** 挨拶の言い回しを外した残り（「引き続き宜しくお願いします」「こちらこそありがとうございました」は残りが空＝要件でない） */
export function greetingRest(v: string): string {
  return v.normalize("NFKC").replace(/こちらこそ|引き続き|何卒|どうぞ|今後とも|本当に|色々と?|(?:宜し|よろし)く(?:お願い(?:します|致します|いたします|しま)?)?|ありがとう(?:ございます|ございました)?|お願い(?:します|致します|いたします)|すみません|申し訳ござい(?:ません)?(?:が)?|了解(?:です|しました)?|承知(?:しました|致しました)?|かしこまりました|わかりました|分かりました|はい|[\s、。！!？?〜ー😊🙇🙏✨]/gu, "");
}
/** 下の種類（focus_sub）が属する重点（正本 FOCUS_SUBS から・無ければ null） */
export function focusOfSub(sub: string): Focus | null {
  const s = String(sub ?? "").trim();
  for (const k of Object.keys(FOCUS_SUBS) as Array<keyof typeof FOCUS_SUBS>) if ((FOCUS_SUBS[k] as readonly string[]).includes(s)) return k;
  return null;
}
export const NEAR_SKIP = "一手の向きの1行（下書きの語で見ない・届いたかで見る）";
export const FOCUS_SUB_AIX_SKIP = "AIX で果たす番（返信の下書きで見ない）";
/** 値が数える対象か（数えない時は null の理由） */
export function skipReason(key: string, value: string): string | null {
  const v = String(value ?? "").trim();
  if (!v) return "値なし";
  if (key === "our_side" && /開いている約束[:：]\s*なし\s*$/.test(v)) return "値なし";
  if (key === "asks" && (GREETING_ONLY.test(v.normalize("NFKC")) || greetingRest(v).length < 4)) return "挨拶だけ";
  if (key === "focus" && !/^(?:relation|promise_make)\s*[＝=]/.test(v)) return "方向の種類が数えない物";
  if (key === "near") return NEAR_SKIP;
  if (key === "focus_sub") { const fs = focusOfSub(v); if (!fs) return "下の種類の名前でない"; if (fs === "promise_keep") return FOCUS_SUB_AIX_SKIP; }
  return null;
}

/** 値の語（欄ごとの見方） */
export function tokensFor(key: string, value: string): string[] {
  let v = String(value ?? "");
  if (key === "our_side") {
    const q = [...v.matchAll(/「([^」]+)」/g)].map((m) => m[1]).join(" ");
    v = (q || v).replace(/（[^）]*(?:前|後)[^）]*）/g, "");
  }
  const base = tokensOfValue(v);
  const ascii = (v.normalize("NFKC").match(/[A-Za-z0-9][A-Za-z0-9.,]*(?:LDK|DK|K|R|万円|円|帖|㎡|分|日|月|階)?/g) ?? []).filter((x) => x.length >= 2);
  return [...new Set([...base, ...ascii].map(squash).filter((x) => x.length >= 2))];
}

/** 下書きに入ったか。null は数えない */
export function inDraftOf(key: string, value: string, draft: string): boolean | null {
  if (skipReason(key, value)) return null;
  const d = String(draft ?? "");
  if (key === "focus") {
    if (/^relation/.test(value)) return d.replace(/\s/g, "").length <= 90; // 短い受け（竹内さんの短い了承の返しの長さ）
    if (/^promise_make/.test(value)) return /させて(?:頂|いただ)き|出来次第|でき次第|お送り(?:させて|致し)/.test(d);
  }
  // 2026-12-31 統括役（#907）: focus_sub は正本の札で下書きを読み、同じ下の種類なら入った（promise_keep と名前でない物は skipReason が外した）
  if (key === "focus_sub") { const v = String(value).trim(); return focusSubOfTakeuchiText(focusOfSub(v) as Focus, d) === v; }
  // 2026-11-23: our_side の開いている約束は、書き手は約束の種類を言い直す（「確認出来次第ご連絡」「ピックアップ出来次第お送り」）＝種類の言い方で見る
  if (key === "our_side") { const k = PROMISE_KIND_RE.find(([re]) => re.test(value)); if (k && k[1].test(d)) return true; }
  const toks = tokensFor(key, value);
  if (!toks.length) return null;
  const dr = squash(d);
  return toks.some((x) => dr.includes(x));
}

export type MetricRow = { metric: string; scope: string; value: number | null; n: number; detail: Record<string, unknown> };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** audit-writer-linkage の表 → quality_daily の行（作業員N2・P が書く） */
export function metricRowsOf(o: {
  fields: ReadonlyArray<{ key: string; val: number; writerOk: number; inDraftN: number; inDraft: number }>;
  brief: Readonly<Record<string, { n: number; used: number }>>;
  hours: number;
}): MetricRow[] {
  const out: MetricRow[] = [];
  for (const f of o.fields) {
    if (!f.val) continue;
    out.push({ metric: `writer_link:field:${f.key}:delivered`, scope: "reply", value: pct(f.writerOk, f.val), n: f.val, detail: { hours: o.hours } });
    if (f.inDraftN) out.push({ metric: `writer_link:field:${f.key}:in_draft`, scope: "reply", value: pct(f.inDraft, f.inDraftN), n: f.inDraftN, detail: { hours: o.hours, counted: f.inDraftN, of: f.val } });
  }
  for (const [k, c] of Object.entries(o.brief)) if (c.n) out.push({ metric: `writer_link:brief:${k}:in_draft`, scope: "reply", value: pct(c.used, c.n), n: c.n, detail: { hours: o.hours } });
  return out;
}
