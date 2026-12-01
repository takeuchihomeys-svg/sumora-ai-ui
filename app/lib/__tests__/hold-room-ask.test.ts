// 実行: npx tsx app/lib/__tests__/hold-room-ask.test.ts（決定論・LLM/DB なし・文は作った物）
// 2026-12-02 作業員A（竹内さんの決め 12/02 1時）: 「この部屋押さえられますか？」は返信で手続きを答える（お申込みいただければ押さえられます）・空きの確かめはしない。
//   12/01 夜の直し（ACK_PICKUP_SEARCH_NOW・ESTIMATE_MULTI_PROPS・COMPANY_FACT_VIEWING_AREA・COMPANY_FACT_WHERE_AGENCY）が、この番を AIX に寄せる材料を出さない事を確かめる
import { isAckOnlyTurn } from "../ack-topic-scope";
import { analyzeSubstance } from "../reply-context";
import { ackPickupSearchNow } from "../ack-pickup-search-now";
import { estimateMultiPropsOf } from "../estimate-multi-props";
import { matchCompanyFacts, isOutOfAreaViewingAsk, isWhereAgencyAsk } from "../company-facts";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ASKS = ["この部屋押さえられますか？", "このお部屋押さえることってできるんですか", "こちら抑えてもらうことできますか？", "2部屋とも押さえられますか？"];
const T = Date.parse("2026-11-05T12:00:00+09:00");
const sent = [{ property_name: "テスト北タワー", room_no: "704", sent_at: new Date(T - 10 * 60_000).toISOString() }, { property_name: "テスト南ハイツ", room_no: "1006", sent_at: new Date(T - 5 * 60_000).toISOString() }];
const ALL_ON = new Set(["COMPANY_FACT_VIEWING_AREA", "COMPANY_FACT_WHERE_AGENCY", "COMPANY_FACT_RESIDENTIAL_ONLY"]);
for (const a of ASKS) {
  // ACK_PICKUP_SEARCH_NOW: お礼・了承だけの番でない＝ackAfterPickupTurn の①②に入らない
  const ackOnly = isAckOnlyTurn(a) || analyzeSubstance(a, [a]).isAckOnly;
  t(`ACK_PICKUP: 了承だけの番でない「${a}」`, !ackOnly && !ackPickupSearchNow({ ackAfterPickup: ackOnly, condReady: true }));
  // ESTIMATE_MULTI_PROPS: 見積の問いでない＝まとまりを出さない（約束の物件が無い時）
  t(`ESTIMATE_MULTI: 見積の問いでない「${a}」`, estimateMultiPropsOf({ turnText: a, turnAtMs: T, sent }) === null);
  // 会社の事実の2つ（内覧エリア・どこの不動産）は当たらない（段階を全部 on・前の通に府外の所在地があっても）
  t(`会社の事実: 内覧エリア・どこの不動産に当たらない「${a}」`, !isOutOfAreaViewingAsk(a) && !isWhereAgencyAsk(a) && !matchCompanyFacts(a, { enabledStaged: ALL_ON, viewingOutOfAreaContext: true }).some((f) => f.id === "viewing_area" || f.id === "other_company_viewing"));
}
console.log(`hold-room-ask: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
