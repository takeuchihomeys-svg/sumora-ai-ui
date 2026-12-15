// app/lib/adapt-promise.ts — 物件確認した の文に「（引き続き）お部屋をピックアップ／探してお送りする」約束の行があるか（純関数・LLM なし）
//
// 2026-12-16 作業員W1（統括役の頼み・根本の③）: 10/01 に物件なかった の定型から外した約束（スタッフが68%消す）を、
//   会話を合わせる言い直し（adaptMessageToConversation）が足したり外したりしていた。監査（scripts/audit-adapt-promise.ts）と試験で同じ物差しを使う。
import { stagedOn, STAGE_OFF } from "./switch-stage";
/** 物件なかった の定型（aix/action の buildUnavailableMessage・cmBuild の固定の1文） */
export const UNAVAILABLE_TEMPLATE_RE = /募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております/;
/** 探す・ピックアップする動き と 送る・紹介する動き が同じ行にある＝これからお部屋を探して送る約束 */
const SEARCH_RE = /ピックアップ|探させ|お探し|探して|探し次第|お部屋探し/;
const SEND_RE = /お送り|ご連絡|ご紹介|ご提案/;
export function pickupPromiseLines(text: string): string[] {
  return String(text ?? "").split(/\n+/).map((l) => l.trim()).filter((l) => l && SEARCH_RE.test(l) && SEND_RE.test(l));
}
export const hasPickupPromise = (text: string): boolean => pickupPromiseLines(text).length > 0;

// ─── 入口の直し（ADAPT_NO_PICKUP_PROMISE・段で読む・既定 off） ───────────────────────────
// 2026-12-16 作業員W1: 会話を合わせる言い直しの指示に「満室のご報告の後に『引き続き条件に合うお部屋をピックアップさせて頂きます！！』を追加するなど」の例があり、
//   10/01 の決め（物件なかった の定型から約束を外した・スタッフが消す）を後から上書きしていた（根本の③）。
//   90日の監査（scripts/audit-adapt-promise.ts）: 物件なかった の定型の下書き 73通のうち約束入り 18（25%）・実送信の組で約束入りの下書き 16 → スタッフが消した 11（69%）・
//   約束の無い下書きにスタッフが足した 2/45（4%）。直近30日の本番（Sonnet）は 0/16 だが、DeepSeek の試験では3問中3回の揺れで足し・外しが出た。
//   on の時は 物件確認した の言い直しに限り、この例を外し「ベースメッセージに無い探す約束は足さない（お客様が直近で他も探してと頼んだ時だけ1文）」に置き換える。出口では消さない（誤削除の監査をしていない）。
export const adaptNoPickupPromiseOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("ADAPT_NO_PICKUP_PROMISE", env, STAGE_OFF);
/** 言い直しの指示の中の、約束を足させる例の行（aix/action の adaptStaticSystem と同じ文字） */
export const ADAPT_PICKUP_EXAMPLE_LINE = "  例: 満室のご報告の後に「引き続き条件に合うお部屋をピックアップさせて頂きます！！」を追加するなど";
export const ADAPT_NO_PROMISE_LINE = "  ※ ベースメッセージに無い「引き続き〜お部屋をピックアップ／お探ししてお送りさせて頂きます」等の探す約束は足さない（物件確認した の結果の文はスタッフが約束を消す・10/01 の決め）。お客様が直近の発言で他のお部屋も探してほしいと頼んでいる時だけ、末尾に1文足してよい";
// 2026-12-16 作業員W1（統括役の決め・同じスイッチの中の形）: 形は2つ。
//   "replace"＝例の行を ADAPT_NO_PROMISE_LINE に置き換える（b067bebd5）。DeepSeek 3問×5組で約束 27%→7% だが定型の重い崩れ off 0→on 3＝使わない
//   "drop"＝例の行を消すだけ（新しい指示を足さない）。今の形。崩れたら off のまま閉じる（統括役）
export type AdaptNoPromiseForm = "drop" | "replace";
export const ADAPT_NO_PROMISE_FORM: AdaptNoPromiseForm = "drop";
/** 物件確認した の言い直しの時だけ、例の行を外す（形は ADAPT_NO_PROMISE_FORM・無ければそのまま） */
export function adaptStaticWithoutPromise(staticText: string, actionLabel: string, env?: Record<string, string | undefined>, form: AdaptNoPromiseForm = ADAPT_NO_PROMISE_FORM): { text: string; applied: boolean } {
  if (actionLabel !== "property_check_result" || !adaptNoPickupPromiseOn(env) || !staticText.includes(ADAPT_PICKUP_EXAMPLE_LINE)) return { text: staticText, applied: false };
  if (form === "replace") return { text: staticText.replace(ADAPT_PICKUP_EXAMPLE_LINE, ADAPT_NO_PROMISE_LINE), applied: true };
  return { text: staticText.replace(`${ADAPT_PICKUP_EXAMPLE_LINE}\n`, "").replace(ADAPT_PICKUP_EXAMPLE_LINE, ""), applied: true };
}
