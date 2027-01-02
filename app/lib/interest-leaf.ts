// app/lib/interest-leaf.ts — 申込までの地図の「気に入った物件あり（interested）」の次の一手を葉に分ける（純関数・DB/LLM なし）
//
// 2026-12-10 竹内さんの決定（KB 944f1baa→34c4e0e6・a8af7479・統括役の頼み・作業員L2代目）:
//   「送っている物件をお客さん送り返してくれて気になっているといっているので、返信で内覧について誘導するようにする」
//   「内覧か見積かは状況によってちゃんとブレイン判断できるように 内覧にもっていった方が契約の確立もあがる」
//   「見積おくるときは基本的に会話の流れでわかる 見積作ってほしいのかどうか」
//   「１の部分や２の部分細分化して把握出来たらより質が上がる」
// 見つけた根（effba46a 12:14）: 地図（apply-route-map）の interested の次の一手が「最大限割引の御見積書」1本＝関心だけの番も見積書に寄った（根本③・決め打ち）。
//   成約データ（apply-route-map の注記・deal_outcomes 518件）: 内覧に入った件の申込到達は約2倍（内覧予定 61.5%・内覧後 65.2%／物件提案 31.1%・見積 35.9%）。
// 葉の軸（実データで要る軸だけ・F の過去 LINE の洗い出しで葉ごとのスタッフの一手と率を埋める）:
//   show（関心の示し方）: resend 送り返し／word 気になるの言葉／chose 複数から選んだ／compare 比べている／detail 設備・条件を確かめている／none
//   cost（費用の気配）: 費用・見積・初期費用の語あり／なし
//   apply（申込の意思）: 決めたい・押さえたい
//   view（内覧できるか）: vacant 空室／vacating 退去予定／far 遠方・入居が先／unknown
// 葉 → 次の一手:
//   apply                       → 地図の申込の道に任せる（ここでは選ばない）
//   cost ＋ 関心                 → AIX【見積書送る】→ 返信で内覧のご案内（両方の順）
//   cost だけ                    → AIX【見積書送る】
//   関心 ＋ vacant/unknown       → 返信で内覧のご案内（候補日）
//   関心 ＋ vacating/far         → AIX【見積書送る】（まだ内覧できない・来られない＝費用で比べて頂く）
//   関心なし                     → 選ばない（今の地図の一手のまま）
// どの葉の一手も地図の本線（estimate→viewing_arrange→…→apply_prep）へ合流する（試験 interest-leaf.test.ts が止める）。
// スイッチ APPLY_ROUTE_INTEREST_LEAF（段で読む・既定 off）。off は地図の一手を1バイトも変えない。
import type { RouteNodeId, RouteStep } from "./apply-route-map";
import { STATION_EXPECT_EVIDENCE, STATION_EXPECT_READ_EVIDENCE, stationExpectMarkOf, stationExpectReadOf } from "./station-expect";
import { MAP_TREE_EVIDENCE, MAP_TREE_READ_EVIDENCE, mapTreeMarkOf, mapTreeReadOf } from "./map-tree-read";
import { MAP_TREE_ROUTES_EVIDENCE, mapTreeRoutesCountOf } from "./map-tree-routes";
import { MAP_TREE_ROUTE_FIT_EVIDENCE, mapTreeRouteFitCountOf } from "./map-tree-route-fit";
import { brainRouteFitMarksOf } from "./brain-route-fit";
import { brainRouteFitViasOf } from "./brain-route-answer";

type Env = Record<string, string | undefined>;

export function interestLeafOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("APPLY_ROUTE_INTEREST_LEAF", env, { kind: "off" }) : (env.APPLY_ROUTE_INTEREST_LEAF ?? "").trim().toLowerCase() === "on";
}

export type InterestShow = "resend" | "word" | "chose" | "compare" | "detail" | "none";
export type InterestView = "vacant" | "vacating" | "far" | "unknown";
export type InterestLeaf = { show: InterestShow; cost: boolean; apply: boolean; view: InterestView };
export type InterestMove = "reply_viewing" | "estimate_then_viewing" | "estimate" | "leave";

/** 送り返した物件の資料の書き起こし（image-label の見出し） */
const SHEET_RE = /\[画像\]\s*【物件の資料】/;
const WORD_RE = /気にな(?:る|って|り)|良さそう|よさそう|いいな|いいです|惹かれ|興味|好き|これがいい|ここがいい|こちらがいい|魅力/;
const CHOSE_RE = /(?:この|ここの|こちらの|その)?\s*[0-9０-９一二三四五六七八九]+\s*(?:つ|件|個|部屋)(?!目)|[0-9０-９一二三四五]\s*(?:枚目|番目|件目)|(?:1|一)番(?:上|下|目)/;
const COMPARE_RE = /どっち|どちら|比べ|迷って|迷う|悩んで|悩む/;
const DETAIL_RE = /設備|駐車場|ペット|日当たり|向き|オートロック|宅配|ネット|wi-?fi|エアコン|洗濯|バス|トイレ|独立洗面|収納|何階|階数|騒音|周り|周辺/i;
const COST_RE = /初期費用|見積|お見積|諸費用|費用|いくら|金額|お金|家賃.{0,6}(?:下が|交渉|安く)|敷金|礼金|仲介手数料|こんな感じ.{0,6}(?:行け|いけ)/;
const APPLY_RE = /申し?込(?:み|む|みたい|みます|めます)|押さえ(?:たい|て)|抑え(?:たい|て)|決め(?:たい|ます|ました)|契約したい|ここにします/;
const VACATING_RE = /退去予定|居住中|退去日|入居中/;
const VACANT_RE = /空室|即入/;

/**
 * 今の番の連投を「画像の書き起こし（資料の字）」と「お客様の言葉」に分ける。連投は "\n" でつながっていて、書き起こしは複数行なので、
 * 画像の通の後ろに付いた言葉は「最後の『：』『【』の行より後の行」として取り出す（資料の行は「項目：値」か見出し）
 */
export function splitSheetSpoken(turnText: string | null | undefined): { sheet: string; spoken: string } {
  const parts = String(turnText ?? "").split(/\n(?=\s*\[(?:画像|ファイル)\])/);
  const sheet: string[] = [], spoken: string[] = [];
  for (const p of parts) {
    if (!/^\s*\[(?:画像|ファイル)\]/.test(p)) { spoken.push(p); continue; }
    const lines = p.split("\n");
    let last = 0;
    lines.forEach((l, i) => { if (/[：:]|【|^\s*\[(?:画像|ファイル)\]/.test(l)) last = i; });
    sheet.push(lines.slice(0, last + 1).join("\n"));
    const tail = lines.slice(last + 1).join("\n").trim();
    if (tail) spoken.push(tail);
  }
  return { sheet: sheet.join("\n"), spoken: spoken.join("\n") };
}

/** 葉を読む（今の番のお客様の連投＝画像の書き起こしを含む） */
export function interestLeafOf(i: { turnText: string | null | undefined; routeType?: string | null; farMoveIn?: boolean | null; holdReason?: string | null }): InterestLeaf {
  const t = String(i.turnText ?? "");
  const spoken = splitSheetSpoken(t).spoken;
  const rt = i.routeType ?? null;
  const show: InterestShow = SHEET_RE.test(t) ? "resend"
    : WORD_RE.test(spoken) ? "word"
    : CHOSE_RE.test(spoken) ? "chose"
    : COMPARE_RE.test(spoken) ? "compare"
    : rt === "equipment_question" || rt === "vacancy_question" || DETAIL_RE.test(spoken) && /[？?]|ますか|ですか/.test(spoken) ? "detail"
    : "none";
  const cost = rt === "cost_question" || rt === "estimate_request" || COST_RE.test(spoken);
  const apply = rt === "apply_intent" || APPLY_RE.test(spoken);
  const view: InterestView = i.farMoveIn || (i.holdReason ?? "").trim() ? "far"
    : SHEET_RE.test(t) && VACATING_RE.test(t) && !VACANT_RE.test(t) ? "vacating"
    : VACATING_RE.test(spoken) ? "vacating"
    : SHEET_RE.test(t) && VACANT_RE.test(t) ? "vacant"
    : "unknown";
  return { show, cost, apply, view };
}

export const INTEREST_VIEWING_WEIGHT = "内覧に入った件は申込が約2倍（成約データ: 内覧予定 61.5%・内覧後 65.2%／物件提案 31.1%・見積 35.9%）";

/** 葉 → 次の一手（選ばない葉は null） */
export function interestMoveOf(l: InterestLeaf): { move: InterestMove; next: RouteStep; nextNode: RouteNodeId } | null {
  const shown = l.show !== "none";
  if (l.apply) return null;
  if (l.cost && shown && (l.view === "vacant" || l.view === "unknown")) {
    return { move: "estimate_then_viewing", nextNode: "estimate", next: { label: `費用の気配と関心: AIX【見積書送る】で最大限割引の御見積書→その後の返信で内覧のご案内（候補日）。${INTEREST_VIEWING_WEIGHT}`, aix: ["estimate_sheet"] } };
  }
  if (l.cost) return { move: "estimate", nextNode: "estimate", next: { label: "費用を聞かれた・見積の依頼: AIX【見積書送る】で最大限割引の御見積書（見積から内覧・申込へ）", aix: ["estimate_sheet"] } };
  if (!shown) return null;
  if (l.view === "vacating" || l.view === "far") {
    return { move: "estimate", nextNode: "estimate", next: { label: `関心はあるがまだ内覧できない（${l.view === "vacating" ? "退去予定" : "来られない・入居が先"}）: AIX【見積書送る】で費用で比べて頂く`, aix: ["estimate_sheet"] } };
  }
  return { move: "reply_viewing", nextNode: "viewing_arrange", next: { label: `関心だけ（費用・見積・申込の言葉なし）: 返信で内覧のご案内（候補日）。見積書・申込の扱いにしない。${INTEREST_VIEWING_WEIGHT}`, aix: [] } };
}

/** 印の1語（meta.flow_marks.il）: show.cost.apply.view>move */
export function interestLeafCode(l: InterestLeaf, move: InterestMove | null): string {
  return `${l.show}.${l.cost ? "c" : "-"}${l.apply ? "a" : "-"}.${l.view}>${move ?? "leave"}`;
}

/** 葉で次の一手を選ぶ駅（関心の番が来る所） */
export const INTEREST_LEAF_NODES: ReadonlySet<RouteNodeId> = new Set<RouteNodeId>(["proposing", "interested"]);

/** 位置の次の一手を葉で選び直す（off・駅が違う・分かれ道がある時はそのまま返す）。葉は根拠（evidence）に「葉:…」で残す＝brain-core の印 flow_marks.il */
export function withInterestLeaf<L extends { node: RouteNodeId | null; branch: string | null; next: RouteStep | null; evidence: string[] }>(
  loc: L, s: { turnText: string | null | undefined; routeType?: string | null; farMoveIn?: boolean | null; holdReason?: string | null }, env?: Env,
): L {
  if (!interestLeafOn(env) || loc.branch || !loc.node || !INTEREST_LEAF_NODES.has(loc.node)) return loc;
  const leaf = interestLeafOf(s);
  if (leaf.show === "none" && !leaf.cost) return loc;
  const m = interestMoveOf(leaf);
  const ev = [...loc.evidence, `葉:${interestLeafCode(leaf, m?.move ?? null)}`];
  return m ? { ...loc, next: m.next, evidence: ev } : { ...loc, evidence: ev };
}

/** 2026-12-28 作業員W1（#1994）: 包み route-map-extras が上限（APPLY_ROUTE_EXTRA_MAX）で丸ごと落とした行の根拠の頭。後ろはその行の根拠のまま（例「足した行を落とした:物件の段:3」） */
export const ROUTE_EXTRA_DROPPED = "足した行を落とした:";
/** 落とした行の印に写す包みの行の印（<印>_dropped＝scripts/lib/conductor-duty の脇の印の読み「_dropped」と同じ形・#1964 で駅の想定・#2004 ④ で木の節・#2003 で逆算の道を足して7つ・12/29 #2003 手5 で道の当てはめを足して8つ） */
const ROUTE_EXTRA_MARKS = ["route_strategy", "route_arm", "scene_tree", "property_stage", "station_expect", "map_tree", "map_tree_routes", "map_tree_routes_fit"] as const;

/** brain-core の印（文を増やさないため外に置く）: 次の一手を番で選び直した＝materialMarks.route_next_by_turn・関心の葉＝flowMarks.il・駅の想定の読みの時間＝flowMarks.sxt・木の節の読みの時間＝flowMarks.mtt */
export function routeEvidenceMarks(evidence: ReadonlyArray<string> | null | undefined, materialMarks: Record<string, number>, flowMarks: { il?: string; sxt?: string; mtt?: string; rfc?: string }): void {
  const ev = evidence ?? [];
  if (ev.some((e) => e.startsWith("次の一手を番で選び直し:"))) materialMarks.route_next_by_turn = 1;
  // 2027-01-02 作業員W2（#2253 Q4・統括役の決め イ＝今ある根拠から取る印）: on の時だけ付く根拠（apply-route-map）から。off では根拠が付かない＝印も立たない
  //   apply_check_first＝APPLY_INTENT_CHECK_FIRST が「申込の前の確かめ」の分かれ道を開いた番／lapsed_from_history＝VIEWING_LAPSED_FROM_HISTORY が内覧の記録で実施の未確認を変えた番
  if (ev.some((e) => e.startsWith("申込の前の確かめ:"))) materialMarks.apply_check_first = 1;
  if (ev.some((e) => e.startsWith("内覧の記録で実施を確かめた:"))) materialMarks.lapsed_from_history = 1;
  // 2026-12-15 作業員W3（#617・APPLY_ROUTE_NEXT_SHADOW_MARK 既定 off）: off の番で選び直しが当たる番の影の印（記録だけ・材料は変えない）
  if (ev.some((e) => e.startsWith("次の一手を番で選び直す候補（影）:"))) materialMarks.route_next_by_turn_shadow = 1;
  const il = ev.find((e) => e.startsWith("葉:"));
  if (il) flowMarks.il = il.slice(2, 40);
  // 2026-12-11 作業員C（統括役・switch-mark-coverage）: 葉で選び直した番に材料の印 interest_leaf（APPLY_ROUTE_INTEREST_LEAF=on の時だけ「葉:」の根拠が付く・記録だけ・答えは変えない）
  if (il) materialMarks.interest_leaf = 1;
  // 2026-12-27 作業員W1（#1759 柱4・STRATEGY_TABLE_LINE／ROUTE_ARMS_LINE／SCENE_TREE_LINE 既定 off）: 包み route-map-extras が地図の文に行を足した番の印（on の時だけ根拠が付く）
  //   route_strategy＝作戦の表の候補の数・route_arm＝駅の中の腕の1行・scene_tree＝大きな地図の木の読んだ節の深さ
  const sg = ev.find((e) => e.startsWith("作戦の候補:"));
  if (sg) materialMarks.route_strategy = sg.slice("作戦の候補:".length).split(",").filter(Boolean).length;
  if (ev.some((e) => e.startsWith("腕:"))) materialMarks.route_arm = 1;
  const tr = ev.find((e) => e.startsWith("地図の木:"));
  if (tr) materialMarks.scene_tree = Number(tr.slice("地図の木:".length)) || 1;
  // 2026-12-28 作業員W1（#1971 ③・PROPERTY_STAGE_LINE 既定 off）: 物件ごとの段の1行を足した番の印（property_stage＝生きている物件の一番上の段 2〜5）
  const ps = ev.find((e) => e.startsWith("物件の段:"));
  if (ps) materialMarks.property_stage = Number(ps.slice("物件の段:".length)) || 1;
  // 2026-12-28 作業員W1（#1964・STATION_EXPECT_LINE 既定 off）: 駅の想定の1行を足した番の印（station_expect＝元 1 竹内さん本人・2 磨いた従業員・3 上の段へ戻した）。
  //   読みの時間は行が無くても根拠に残る → digest の欄 sxt（"<ms か c>|<1|0>"・brain-layers が写す）と、時間切れの番の材料の印 station_expect_timeout
  //   （期日の約束の overdue_timeout と同じ形・朝の数 brain:material_timeout:station_expect は scripts/lib/ext-speed-daily.ts）
  const sx = ev.find((e) => e.startsWith(STATION_EXPECT_EVIDENCE));
  if (sx) materialMarks.station_expect = stationExpectMarkOf(sx);
  const sr = ev.find((e) => e.startsWith(STATION_EXPECT_READ_EVIDENCE));
  const rr = sr ? stationExpectReadOf(sr) : null;
  if (rr) { flowMarks.sxt = rr.sxt; if (rr.timeout) materialMarks.station_expect_timeout = 1; }
  // 2026-12-28 作業員W1（#2004 ④・MAP_TREE_LINE 既定 off）: 木の節の1行を足した番の印（map_tree＝読んだ段 1 駅・2 駅:場面・3 お客様の通）。駅の想定と同じ形で、
  //   読みの時間は行が無くても根拠に残る → digest の欄 mtt（"<ms か c>|<1|0>"・brain-layers が写す）と、時間切れの番の材料の印 map_tree_timeout
  //   （届いたかを番ごとに数える・朝の数 brain:material_timeout:map_tree は scripts/lib/ext-speed-daily.ts）
  const mtl = ev.find((e) => e.startsWith(MAP_TREE_EVIDENCE));
  if (mtl) materialMarks.map_tree = mapTreeMarkOf(mtl);
  const mr = ev.find((e) => e.startsWith(MAP_TREE_READ_EVIDENCE));
  const mrr = mr ? mapTreeReadOf(mr) : null;
  if (mrr) { flowMarks.mtt = mrr.mtt; if (mrr.timeout) materialMarks.map_tree_timeout = 1; }
  // 2026-12-28 作業員W1（#2003・MAP_TREE_ROUTES_LINE 既定 off）: 逆算の道の1行を足した番の印（map_tree_routes＝出した道の数 1〜6・12/28 17時台から k の外の申込の1手も数える）。読みの時間は木の1行と同じ根拠（mtt）
  const rtl = ev.find((e) => e.startsWith(MAP_TREE_ROUTES_EVIDENCE));
  if (rtl && mapTreeRoutesCountOf(rtl)) materialMarks.map_tree_routes = mapTreeRoutesCountOf(rtl);
  // 2026-12-29 作業員W1（#2003 手5・MAP_TREE_ROUTES_FIT 既定 off）: 道の当てはめの1行を足した番の印（map_tree_routes_fit＝並べた道の数＝当てはまりそう・少ない・数で外せる の計 1〜）
  const ftl = ev.find((e) => e.startsWith(MAP_TREE_ROUTE_FIT_EVIDENCE));
  if (ftl && mapTreeRouteFitCountOf(ftl)) materialMarks.map_tree_routes_fit = mapTreeRouteFitCountOf(ftl);
  // 2026-12-30 作業員W1（#2003 L2・BRAIN_ROUTE_FIT 既定 off）: 判断する道の段の印（brain_route_fit＝見せた道の数 1〜5・段か1行を落とした番は brain_route_fit_dropped だけ）
  brainRouteFitMarksOf(ev, materialMarks, ROUTE_EXTRA_DROPPED);
  // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目）: 段を地図の文に残した番の判断する道の駅（段の丸数字の順）→ flow_marks.rfc（ブレインの答えの番号を駅に戻す元・brain-route-answer）
  const rfc = brainRouteFitViasOf(ev);
  if (rfc) flowMarks.rfc = rfc;
  // 2026-12-28 作業員W1（#1994）: 上限で丸ごと落とした行は、残した時と同じ読み方の値を <印>_dropped に（記録だけ）。落とした行の材料の印は付けない＝ブレインが見ていない行を見た事にしない
  const dr = ev.filter((e) => e.startsWith(ROUTE_EXTRA_DROPPED)).map((e) => e.slice(ROUTE_EXTRA_DROPPED.length));
  if (dr.length) { const dm: Record<string, number> = {}; routeEvidenceMarks(dr, dm, {}); for (const k of ROUTE_EXTRA_MARKS) if (k in dm) materialMarks[`${k}_dropped`] = dm[k]; }
}
