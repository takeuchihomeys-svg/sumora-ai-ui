// scripts/lib/asks-map.ts — お客様の頼み事の地図（作業員D・2026-12-01・統括役の頼み・竹内さん「細分化して細かくつくってちゃんと連携できていくように」・純関数・LLM/DB なし）
//   土台 n.asks の上に作る。問いの切り出しと「答えた／約束した」の照らしは作業員A の app/lib/unanswered-asks.ts（UNANSWERED_ASKS_LINE の元）をそのまま使う。
//   ここで足すのは「会話を通した葉の一生」: お客様の問い1つ＝葉。葉ごとに
//     答えた（answered）／取り消した（withdrawn）／約束にした→果たした（kept）／約束にした→まだ（waiting）／約束の抜け（期日 3日を過ぎて果たしていない・lapsed）／
//     まだ答えていない（open・今の番の問いは数えない）／古くなった（stale＝何通も前のまま答えていない＝答え漏れ）
//   と、同じ種類の問いをお客様がもう一度聞いた（聞き返し・re_asked）を数える。種類（費用・時期…）×状態で数え、穴にする。
import { customerAsksOf, askStateOf, ASK_TOPIC_JA, type AskTopic, type Ask } from "../../app/lib/unanswered-asks";
import { gapKeyOf, type Gap } from "./gap-types";

export type MapMsg = { sender: string; text: string | null; at: string; isAix?: boolean };
export type MapAix = { aix_type: string; at: string };
export type LeafState = "answered" | "withdrawn" | "kept" | "waiting" | "lapsed" | "open" | "stale";
export const LEAF_JA: Record<LeafState, string> = { answered: "答えた", withdrawn: "取り消し", kept: "約束を果たした", waiting: "約束の期日内", lapsed: "約束の抜け", open: "まだ（直近）", stale: "答え漏れ" };
export type AskLeaf = Ask & { state: LeafState; reAsked: boolean };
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
/** 会話1本の葉（純関数）。今の番（最後のこちらの通より後のお客様の問い）は葉にしない */
export function asksMapOf(o: { msgs: readonly MapMsg[]; aix: readonly MapAix[]; nowMs: number }): AskLeaf[] {
  const asc = [...o.msgs].filter((m) => Date.parse(m.at) <= o.nowMs).sort((a, b) => a.at.localeCompare(b.at));
  const lastOurAt = [...asc].reverse().find((m) => m.sender !== "customer")?.at ?? "";
  const leaves: AskLeaf[] = [];
  for (const m of asc) {
    if (m.sender !== "customer" || !lastOurAt || m.at >= lastOurAt) continue;
    for (const a of customerAsksOf(m.text, m.at)) {
      // 聞き返し（2026-12-01 夜 統括役の条件で直した・前は同じ種類の問いが2回あれば数えて本番 266＝数え過ぎ）:
      //   前の同じ種類の問いに こちらが答えた（answered・kept）後に、同じ物件か同じ言葉（種類の一般の語を除いた語が重なる）でまた聞いた
      const reAsked = a.topic !== "other" && leaves.some((p) => p.topic === a.topic && (p.state === "answered" || p.state === "kept")
        && asc.some((x) => x.sender !== "customer" && x.at > p.at && x.at < a.at) && sameThing(p.quote, a.quote));
      const laterOurs = asc.filter((x) => x.sender !== "customer" && x.at > a.at);
      const laterAix = o.aix.filter((x) => x.at > a.at && Date.parse(x.at) <= o.nowMs);
      const txt = (xs: readonly MapMsg[]) => xs.map((x) => ({ text: String(x.text ?? "") }));
      // 約束が答えより先に来たか: 最初の約束の通より前のこちらの通・AIX だけで答えになっていなければ「約束にした」葉（その後に答えたら果たした）
      const pm = laterOurs.find((x) => PROMISE_RE.test(String(x.text ?? "")));
      const promisedFirst = !!pm && askStateOf(a, txt(laterOurs.filter((x) => x.at < pm.at)), laterAix.filter((x) => x.at < pm.at)) !== "answered";
      const st0 = promisedFirst ? "promised" : askStateOf(a, txt(laterOurs), laterAix);
      let state: LeafState;
      if (st0 === "answered") state = "answered";
      else if (st0 === "promised" && pm) {
        const after = askStateOf(a, laterOurs.filter((x) => x.at > pm.at && !PROMISE_RE.test(String(x.text ?? ""))).map((x) => ({ text: String(x.text ?? "") })), laterAix.filter((x) => x.at > pm.at));
        state = after === "answered" ? "kept" : o.nowMs - Date.parse(pm.at) > PROMISE_DUE_MS ? "lapsed" : "waiting";
      } else {
        const firstOur = laterOurs[0]?.at ?? "";
        const withdrawn = !!firstOur && asc.some((x) => x.sender === "customer" && x.at > firstOur && WITHDRAW_RE.test(String(x.text ?? "").normalize("NFKC").trim()));
        const laterBlocks = asc.filter((x, i) => x.sender === "customer" && x.at > a.at && (i === 0 || asc[i - 1].sender !== "customer")).length;
        state = withdrawn ? "withdrawn" : laterBlocks >= 2 || laterOurs.length >= 4 ? "stale" : "open";
      }
      leaves.push({ ...a, state, reAsked });
    }
  }
  return leaves;
}
export type MapTally = { convs: number; leaves: number; byTopic: Record<string, Record<LeafState | "reAsked", number>> };
export function asksMapTally(maps: ReadonlyArray<readonly AskLeaf[]>): MapTally {
  const byTopic: MapTally["byTopic"] = {};
  let leaves = 0;
  for (const m of maps) for (const l of m) {
    leaves++;
    const t = (byTopic[l.topic] ??= { answered: 0, withdrawn: 0, kept: 0, waiting: 0, lapsed: 0, open: 0, stale: 0, reAsked: 0 });
    t[l.state]++; if (l.reAsked) t.reAsked++;
  }
  return { convs: maps.length, leaves, byTopic };
}
/** 穴: 種類ごとの 答え漏れ（stale）・約束の抜け（lapsed）・聞き返し（reAsked）。minCount 以上だけ */
export function asksMapGaps(t: MapTally, day: string, minCount = 2): Gap[] {
  const out: Gap[] = [];
  for (const [topic, c] of Object.entries(t.byTopic)) {
    const ja = ASK_TOPIC_JA[topic as AskTopic] ?? topic;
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
    L.push(`- ${ASK_TOPIC_JA[topic as AskTopic] ?? topic}（${n}）: ${(Object.keys(LEAF_JA) as LeafState[]).filter((s) => c[s]).map((s) => `${LEAF_JA[s]} ${c[s]}`).join("・")}${c.reAsked ? `／聞き返し ${c.reAsked}` : ""}`);
  }
  return L;
}
