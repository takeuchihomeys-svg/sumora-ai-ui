// scripts/lib/asks-map.ts — お客様の頼み事の地図（作業員D・2026-12-01・統括役の頼み・竹内さん「細分化して細かくつくってちゃんと連携できていくように」・純関数・LLM/DB なし）
//   土台 n.asks の上に作る。問いの切り出しと「答えた／約束した」の照らしは作業員A の app/lib/unanswered-asks.ts（UNANSWERED_ASKS_LINE の元）をそのまま使う。
//   ここで足すのは「会話を通した葉の一生」: お客様の問い1つ＝葉。葉ごとに
//     答えた（answered）／取り消した（withdrawn）／約束にした→果たした（kept）／約束にした→まだ（waiting）／約束の抜け（期日 3日を過ぎて果たしていない・lapsed）／
//     まだ答えていない（open・今の番の問いは数えない）／古くなった（stale＝何通も前のまま答えていない＝答え漏れ）
//   と、同じ種類の問いをお客様がもう一度聞いた（聞き返し・re_asked）を数える。種類（費用・時期…）×状態で数え、穴にする。
import { customerAsksOf, askStateOf, ASK_TOPIC_JA, type AskTopic, type Ask } from "../../app/lib/unanswered-asks";
import { gapKeyOf, type Gap } from "./gap-types";
import { costLeafOf, sameCostLeaf } from "../../app/lib/cost-ask-leaf";

export type MapMsg = { sender: string; text: string | null; at: string; isAix?: boolean };
export type MapAix = { aix_type: string; at: string };
export type LeafState = "answered" | "withdrawn" | "kept" | "waiting" | "lapsed" | "open" | "stale";
export const LEAF_JA: Record<LeafState, string> = { answered: "答えた", withdrawn: "取り消し", kept: "約束を果たした", waiting: "約束の期日内", lapsed: "約束の抜け", open: "まだ（直近）", stale: "答え漏れ" };
export type AskLeaf = Ask & { state: LeafState; reAsked: boolean; sub?: string; /** 2026-12-09 作業員L2（ASKS_COST_LEAF・既定 off）: 費用の問いの葉（app/lib/cost-ask-leaf.ts） */ costLeaf?: string };
export const PROMISE_DUE_MS = 3 * 86_400_000;
const PROMISE_RE = /確認(?:して|させて|致し|いたし|します|しま)|お調べ|調べて|お問い?合わせ|問い合わせ|折り返し|改めて(?:ご連絡|お送り|お伝え)|分かり次第|わかり次第|判明次第|確認が取れ次第/;
const WITHDRAW_RE = /やっぱり(?:大丈夫|いい|なし|やめ)|^大丈夫です|結構です|キャンセル|取り消|取りやめ|見送|他社(?:で|に)?(?:決|契約)|決まりました|解決しました/;

/** 種類の一般の語（問いの種類を決める語・問いの言い回し）。これだけが重なっても「同じ事」とは見ない */
const GENERIC = /^(?:初期費用|初期|費用|家賃|賃料|金額|見積|見積書|お見積|総額|内覧|内見|見学|審査|保証|保証会社|契約|手続|書類|入居|入居日|時期|日程|何日|何時|空室|空き|募集|場所|集合|住所|物件|お部屋|部屋|教え|教えて|ください|下さい|いただ|頂け|でしょう|ですか|ますか|可能|大丈夫|確認|こちら|そちら|どれ|どこ|いつ|くらい|ぐらい|無料|最新|状況|空室状況|最近|色々|入居可能時期|入居可能|可能時期|万円|日見)$/;
// 英字は数えない（「TikTok」等の話の出どころが重なっても同じ問いではない・12/01 目で読んだ q156）。数字は号室・金額として3桁から
//   ポータルの問い合わせの定型（「無料 最新の空室状況を知りたい」が物件ごとに来る・q161・q179）は一般の語だけ＝重ならない
const words = (t: string) => new Set((t.normalize("NFKC").match(/[一-龠々ァ-ヶー]{2,}|[0-9]{3,}/g) ?? []).filter((w) => !GENERIC.test(w)));
/** 同じ物件か同じ言葉か（純関数）: 号室・物件名の片仮名・数字や、一般の語を除いた語が1つでも重なる */
export function sameThing(a: string, b: string): boolean {
  const A = words(a), B = words(b);
  for (const w of A) if (B.has(w)) return true;
  return false;
}
// 2026-12-12 作業員R1（統括役・今日いちばん弱い所「費用」の聞き返し3を目読み）: 3つとも物差しの読み違い（ブレインの外れではない）。
//   ① 漢字の続きで一般の語と動詞が1語になる（「初期費用教えて」→「初期費用教」・「初期費用知りたい」→「初期費用知」）＝別の物件の「ここの初期費用は」がどれも同じ事に見えた（110b3053・ad97cd40）。
//   ② 何か月も前の問いと重なった（110b3053 は 05〜07月・6b7d6536 は 10/14 と 11/06）＝答えに満足しなかった聞き返しではなく、新しい頼み。
//   → sameThingStrict（一般の語を先に除いてから語を切る）＋聞き返しは前の問いから REASK_WINDOW_MS 以内だけ（asksMapOf の reaskStrict・env ASKS_REASK_STRICT・既定 off）。
const GENERIC_STEM_RE = /初期費用|費用|御?見積書?|お見積|金額|総額|家賃|賃料|管理費|共益費|内覧|内見|見学|空室|空き|募集|物件|お部屋|部屋|入居日|入居|審査|保証会社|保証|契約|手続/g;
export const REASK_WINDOW_MS = 14 * 86_400_000;
/** 同じ物件か同じ言葉か（厳しい版・純関数）: 一般の語を先に空白にしてから語を切る（「初期費用教えて」の「教」1字は語にならない）。
 *  asksMapOf では今までの sameThing と両方当たる時だけ聞き返し（厳しい版だけで増える組＝「物件更新日」→「更新日」の f6e1d308 型の取り違えを足さない・30日で減るだけ） */
export function sameThingStrict(a: string, b: string): boolean {
  const cut = (t: string) => t.normalize("NFKC").replace(GENERIC_STEM_RE, " ");
  return sameThing(cut(a), cut(b));
}
/** 聞き返しの照らしを厳しくするか（2026-12-12 作業員R1・既定 off） */
export const asksReaskStrictOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.ASKS_REASK_STRICT ?? "").trim().toLowerCase() === "on";
/** 2026-12-01 夜（統括役の頼み・数え方の 37 を減らす）: 「その他」の問いを細かい種類に分ける。種類ごとに答えになる AIX・こちらの文の印を持つ
 *  （A の unanswered-asks の種類はそのまま・その他だけここで分ける＝葉の sub に入れる） */
export type OtherSub = "探す" | "物件の見立て" | "押さえ・申込" | "意味・言葉" | "更新・契約の中身";
const OTHER_SUBS: ReadonlyArray<{ sub: OtherSub; re: RegExp; aix: RegExp; text: RegExp }> = [
  { sub: "押さえ・申込", re: /仮押さえ|押さえ|抑え/, aix: /application|apply/, text: /申込|押さえ|抑え/ },
  { sub: "意味・言葉", re: /意味|とは(?:なん|何)/, aix: /$^/, text: /とは|という(?:事|こと)|意味/ },
  { sub: "更新・契約の中身", re: /更新|解約|違約/, aix: /$^/, text: /更新|解約|違約|[0-9,]+円|ヶ月/ },
  { sub: "探す", re: /探して|(?:ところ|物件|お部屋)(?:とか|って)?(?:は)?あり|あれば|ならあり|だと(?:いかが|どう)|も知りたい|出してもら|他に(?:も)?/, aix: /property_send|property_recommendation|pickup/, text: /ピックアップ|お送り|お探し|ございま/ },
  { sub: "物件の見立て", re: /(?:ここ|こちら|これ)(?:って|は|も)?(?:どう|いかが|厳し|行け|いけ|大丈夫|見て)/, aix: /property_check_result|check_result|estimate|viewing/, text: /オススメ|おすすめ|良い|いい|厳し|大丈夫|可能/ },
];
export function otherSubOf(quote: string): OtherSub | null { const q = quote.normalize("NFKC"); return OTHER_SUBS.find((s) => s.re.test(q))?.sub ?? null; }
/** 確認の約束を果たす AIX（物件確認した・管理会社に確認した＝確認の結果を送る AIX）。約束の後にこれが出たら、種類に関わらず果たした */
const CHECK_RESULT_AIX = /property_check_result|check_result/;
/** 2026-12-02 未明（統括役の頼み・12/01 の21件を読んだ結果の直し）: 答えの照らしの足し（決まった計算）
 *  ①はい・いいえの問い＝すぐ後のこちらの通が はい／いいえ／可能／難しい 等で始まる ②担当の名前を聞く問い＝「と申します」「担当」 ③「◯月末入居ですか」の時期の語＝月・旬・以降 */
const YESNO_Q = /(?:いいですか|よいですか|良いですか|できますか|出来ますか|可能ですか|大丈夫ですか|ありますか|ますか|ですか|でしょうか)[?？!！]*$/;
const YESNO_A = /^(?:[^\n！!。]{0,14}(?:さん|様)[、,]?\s*)?(?:お世話になっております[！!。]*\s*)?(?:はい|いいえ|可能|大丈夫|出来|できま|難し|申し訳|残念|かしこまりました)/;
const NAME_Q = /お名前|名前|どなた|担当(?:の方|者)?(?:は|って)/;
const NAME_A = /と申します|担当させて|担当の/;
const MONTH_Q = /[0-9]+月(?:末|中旬|上旬|下旬|頃|中|初め)?(?:の|に|から|まで)?(?:ご)?入居|入居(?:は|が|日は)?[0-9]+月/;
const MONTH_A = /[0-9]+月|中旬|下旬|上旬|以降|即入居|入居可能/;
export function extraAnswered(quote: string, ours: ReadonlyArray<{ text: string | null }>): boolean {
  const q = quote.normalize("NFKC").trim(), f = String(ours[0]?.text ?? "").normalize("NFKC").trim();
  if (!f || PROMISE_RE.test(f)) return false;
  if (NAME_Q.test(q) && ours.slice(0, 2).some((m) => NAME_A.test(String(m.text ?? "")))) return true;
  if (MONTH_Q.test(q) && MONTH_A.test(f)) return true;
  if (YESNO_Q.test(q) && YESNO_A.test(f)) return true;
  // 「教えて」の問い（2026-12-02）: すぐ後のこちらの通が中身のある説明（30字以上で、数字か、問いと同じ語がある）なら答えた（8809fb90「月ごとに教えて」→月ごとの支払いの説明）
  if (/教えて|知りたい/.test(q) && f.length >= 30 && (/[0-9]/.test(f) || sameThing(q, f))) return true;
  return false;
}
/** 問いでない条件・お願いの文（2026-12-02・9faff2ec「1DK が第1希望…1K が第2希望でお願いします。」）: 疑問の印が無く「お願いします」で終わる・「希望です」で言い切る */
export function isConditionStatement(quote: string): boolean {
  const q = quote.normalize("NFKC").trim();
  if (/[?？]|か[。!！]*$|でしょうか|ますか|ですか/.test(q)) return false;
  return /(?:お願い(?:します|致します|いたします)|希望(?:です|します))[。!！\s]*$/.test(q);
}
/** 問いの種類に合う AIX（2026-12-02 未明・統括役の頼み・一か所の表）: 問いの後に「この種類の答えになる AIX」が出た時だけ答えた／数え方に分ける。
 *  その他は細かい種類（OTHER_SUBS）の aix を使う。試験 asks-map.test.ts で守る */
export const TOPIC_AIX: Readonly<Record<AskTopic, RegExp>> = {
  cost: /estimate|cost/,
  viewing: /viewing|meeting/,
  availability: /property_check_result|check_result/,
  when: /viewing|meeting|property_check_result|check_result/,
  place: /meeting|viewing/,
  procedure: /application|guarantor|property_check_result|check_result/,
  property: /property_check_result|check_result|property_recommendation|property_send/,
  other: /$^/,
};
/** 問い（種類・その他の細かい種類）に合う AIX か（純関数） */
export function aixFitsAsk(topic: AskTopic, sub: string | null | undefined, aixType: string): boolean {
  if (topic === "other") { const d = OTHER_SUBS.find((s) => s.sub === sub); return !!d && d.aix.test(aixType); }
  return TOPIC_AIX[topic].test(aixType);
}
/** 申込の後の区間の始まり（純関数・2026-12-02 未明）:
 *  12/02 未明の足し: 入居の手続きの言い切り（保証のカードの作成・口座登録・入居日の確定）。親の LINE グループ等、申込が別の会話で済んだ会話（5760594f の型）に効く。
 *  「ご契約のお手続き」は申込の前の説明にも出る（本番 30日で申込の印より前に5会話）＝切れ目にしない
 *  申込へ の AIX か、申込の書類（記入欄）がこちらから出た時刻。status が申込以降になっていない会話にも効く。無ければ null */
export function applyCutOf(msgs: readonly MapMsg[], aix: readonly MapAix[]): string | null {
  const a = aix.filter((x) => /application/.test(x.aix_type)).map((x) => x.at);
  // こちらの通の申込の後の印（記入欄・審査の結果・契約の手続き・鍵の受け渡し）。申込へ の AIX の記録が無い会話（手続きを文で進めた）にも効く
  const m = msgs.filter((x) => x.sender !== "customer" && /お申込者様記入欄|お申し込み者様記入欄|審査(?:に|が)?(?:通過|承認|可決)(?:しま|致しま|いたしま|となりま|の(?:ご)?連絡)|ご契約(?:日|金)(?:は|が|の)|鍵(?:の)?(?:お)?(?:渡し|受け渡し|引き渡し)(?:日|の日程|完了|させて)|お申込み?(?:頂き|いただき)(?:まして)?ありがとう|(?:カード|クレジット)(?:の)?(?:作成|発行)|口座(?:の)?登録|入居日(?:が|は)?(?:確定|決定)/.test(String(x.text ?? "").normalize("NFKC"))).map((x) => x.at);
  const all = [...a, ...m].sort();
  return all[0] ?? null;
}
/** 会話1本の葉（純関数）。今の番（最後のこちらの通より後のお客様の問い）は葉にしない。申込の後の区間（applyCutOf）の問いも葉にしない */
/** o.costLeaf（2026-12-09 作業員L2・ASKS_COST_LEAF・既定 off）: 費用の問いを葉（金額・交渉・条件で探す…）に分け、聞き返しは同じ葉の時だけ数える・数えも費用・<葉> で分ける */
export function asksMapOf(o: { msgs: readonly MapMsg[]; aix: readonly MapAix[]; nowMs: number; appliedAt?: string | null; costLeaf?: boolean; /** 2026-12-12 作業員R1（ASKS_REASK_STRICT・既定 off）: 聞き返しは一般の語を除いて重なり・前の問いから14日以内だけ・費用の葉は無料の条件を「条件で探す」に */ reaskStrict?: boolean }): AskLeaf[] {
  const asc = [...o.msgs].filter((m) => Date.parse(m.at) <= o.nowMs).sort((a, b) => a.at.localeCompare(b.at));
  const lastOurAt = [...asc].reverse().find((m) => m.sender !== "customer")?.at ?? "";
  // 成約の記録（deal_outcomes.applied_at）があればそれも切れ目に（申込へ の AIX も記入欄も無い会話＝手続きを文で進めた会話に効く）
  const cutAt = [applyCutOf(asc, o.aix.filter((x) => Date.parse(x.at) <= o.nowMs)), o.appliedAt ?? null].filter((x): x is string => !!x).sort()[0] ?? null;
  const leaves: AskLeaf[] = [];
  for (const m of asc) {
    if (m.sender !== "customer" || !lastOurAt || m.at >= lastOurAt) continue;
    if (cutAt && m.at >= cutAt) continue; // 申込の後（対象の外・project_post_apply_out_of_scope）
    for (const a of customerAsksOf(m.text, m.at).filter((x) => !isConditionStatement(x.quote))) {
      // 聞き返し（2026-12-01 夜 統括役の条件で直した・前は同じ種類の問いが2回あれば数えて本番 266＝数え過ぎ）:
      //   前の同じ種類の問いに こちらが答えた（answered・kept）後に、同じ物件か同じ言葉（種類の一般の語を除いた語が重なる）でまた聞いた
      const reAsked = a.topic !== "other" && leaves.some((p) => p.topic === a.topic && (p.state === "answered" || p.state === "kept")
        && asc.some((x) => x.sender !== "customer" && x.at > p.at && x.at < a.at) && sameThing(p.quote, a.quote) && (!o.reaskStrict || sameThingStrict(p.quote, a.quote))
        && (!o.reaskStrict || Date.parse(a.at) - Date.parse(p.at) <= REASK_WINDOW_MS)
        && (!o.costLeaf || a.topic !== "cost" || sameCostLeaf(p.quote, a.quote, { strict: o.reaskStrict })));
      const laterOurs = asc.filter((x) => x.sender !== "customer" && x.at > a.at);
      const laterAix = o.aix.filter((x) => x.at > a.at && Date.parse(x.at) <= o.nowMs);
      const txt = (xs: readonly MapMsg[]) => xs.map((x) => ({ text: String(x.text ?? "") }));
      // 約束が答えより先に来たか: 最初の約束の通より前のこちらの通・AIX だけで答えになっていなければ「約束にした」葉（その後に答えたら果たした）
      const pm = laterOurs.find((x) => PROMISE_RE.test(String(x.text ?? "")));
      const promisedFirst = !!pm && askStateOf(a, txt(laterOurs.filter((x) => x.at < pm.at)), laterAix.filter((x) => x.at < pm.at)) !== "answered";
      // その他の細かい種類の答えの印（AIX の種類・こちらの文）。A の照らしで答えになっていない時だけ足して見る
      const sub = a.topic === "other" ? otherSubOf(a.quote) : null;
      const subDef = sub ? OTHER_SUBS.find((s) => s.sub === sub)! : null;
      const subAnswered = (ours: readonly MapMsg[], ax: readonly MapAix[]) => !!subDef && (ax.some((x) => subDef.aix.test(x.aix_type)) || ours.slice(0, 2).some((x) => !PROMISE_RE.test(String(x.text ?? "")) && subDef.text.test(String(x.text ?? "").normalize("NFKC"))));
      let st0 = promisedFirst ? "promised" : askStateOf(a, txt(laterOurs), laterAix);
      if (st0 !== "answered" && st0 !== "promised" && (subAnswered(laterOurs, laterAix) || extraAnswered(a.quote, laterOurs))) st0 = "answered";
      // 取り消し（2026-12-02 未明）: 問いの後にお客様が取り消した（こちらの返す前でも）＝答え・約束の続きは要らない
      const withdrawnAny = asc.some((x) => x.sender === "customer" && x.at > a.at && WITHDRAW_RE.test(String(x.text ?? "").normalize("NFKC").trim()));
      let state: LeafState;
      if (st0 === "answered") state = "answered";
      else if (withdrawnAny) state = "withdrawn";
      else if (st0 === "promised" && pm) {
        const oursAfter = laterOurs.filter((x) => x.at > pm.at && !PROMISE_RE.test(String(x.text ?? ""))), aixAfter = laterAix.filter((x) => x.at > pm.at);
        const after = askStateOf(a, txt(oursAfter), aixAfter);
        // 2026-12-01 夜: 確認の約束の後に確認の結果の AIX（物件確認した・管理会社に確認した）が出たら果たした（種類の照らしに当たらなくても）
        const kept = after === "answered" || aixAfter.some((x) => CHECK_RESULT_AIX.test(x.aix_type)) || subAnswered(oursAfter, aixAfter);
        state = kept ? "kept" : o.nowMs - Date.parse(pm.at) > PROMISE_DUE_MS ? "lapsed" : "waiting";
      } else {
        const firstOur = laterOurs[0]?.at ?? "";
        const withdrawn = !!firstOur && asc.some((x) => x.sender === "customer" && x.at > firstOur && WITHDRAW_RE.test(String(x.text ?? "").normalize("NFKC").trim()));
        const laterBlocks = asc.filter((x, i) => x.sender === "customer" && x.at > a.at && (i === 0 || asc[i - 1].sender !== "customer")).length;
        state = withdrawn ? "withdrawn" : laterBlocks >= 2 || laterOurs.length >= 4 ? "stale" : "open";
      }
      leaves.push({ ...a, state, reAsked, ...(sub ? { sub } : {}), ...(o.costLeaf && a.topic === "cost" ? { costLeaf: costLeafOf(a.quote, { strict: o.reaskStrict }) } : {}) });
    }
  }
  return leaves;
}
/** 種類の名前（その他の細かい種類は「その他・探す」の形） */
export const topicJa = (k: string) => (k.startsWith("other:") ? `その他・${k.slice(6)}` : k.startsWith("cost:") ? `${ASK_TOPIC_JA.cost}・${k.slice(5)}` : ASK_TOPIC_JA[k as AskTopic] ?? k);
export type MapTally = { convs: number; leaves: number; byTopic: Record<string, Record<LeafState | "reAsked", number>> };
export function asksMapTally(maps: ReadonlyArray<readonly AskLeaf[]>): MapTally {
  const byTopic: MapTally["byTopic"] = {};
  let leaves = 0;
  for (const m of maps) for (const l of m) {
    leaves++;
    const t = (byTopic[l.sub ? `other:${l.sub}` : l.costLeaf ? `cost:${l.costLeaf}` : l.topic] ??= { answered: 0, withdrawn: 0, kept: 0, waiting: 0, lapsed: 0, open: 0, stale: 0, reAsked: 0 });
    t[l.state]++; if (l.reAsked) t.reAsked++;
  }
  return { convs: maps.length, leaves, byTopic };
}
/** 穴: 種類ごとの 答え漏れ（stale）・約束の抜け（lapsed）・聞き返し（reAsked）。minCount 以上だけ */
export function asksMapGaps(t: MapTally, day: string, minCount = 2): Gap[] {
  const out: Gap[] = [];
  for (const [topic, c] of Object.entries(t.byTopic)) {
    const ja = topicJa(topic);
    for (const [k, what, cause] of [["stale", `頼み事の答え漏れ: ${ja}`, "material"], ["lapsed", `頼み事の約束の抜け: ${ja}`, "material"], ["reAsked", `頼み事の聞き返し: ${ja}`, "misread"]] as const) {
      if ((c[k] ?? 0) < minCount) continue;
      const g = { source: "found_gap" as const, foundation: "n.asks", scene: null, station: null, cause, what, count: c[k], convs: [], examIds: [], firstSeen: day, lastSeen: day };
      out.push({ ...g, key: gapKeyOf(g) });
    }
  }
  return out;
}
export function asksMapLines(t: MapTally): string[] {
  const L = [`お客様の頼み事の地図（会話 ${t.convs}・葉 ${t.leaves}）`];
  for (const [topic, c] of Object.entries(t.byTopic).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0))) {
    const n = c.answered + c.withdrawn + c.kept + c.waiting + c.lapsed + c.open + c.stale;
    L.push(`- ${topicJa(topic)}（${n}）: ${(Object.keys(LEAF_JA) as LeafState[]).filter((s) => c[s]).map((s) => `${LEAF_JA[s]} ${c[s]}`).join("・")}${c.reAsked ? `／聞き返し ${c.reAsked}` : ""}`);
  }
  return L;
}
