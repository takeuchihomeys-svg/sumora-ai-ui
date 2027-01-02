// app/lib/part-reach.ts — 部品ごとの連携の4つの数「持つ→届く→使う→反映」を1つの純関数で（台帳 #1770・#662・柱3・記録だけ・DB/LLM なし）
// 2026-12-26 作業員W1（統括役の頼み 12/26「partReachOf の1つの純関数・(a)(b)(c) の3つの型・目印が作れない部品は一覧に出す」
//   「#1770 の (a) は『一手の一致』と『off→on の対で見た動き』で測る・本番は lift（届いた番の一致率 − 届かなかった番の一致率）で数える」）
//   読む所は2つ: 毎朝の own:*（scripts/audit-conductor-ownership.ts）と試験の報告（scripts/audit-exam-part-reach.ts・brain-exam.ts は変えない）。どちらもこの
//   partReachOf・partReachTable を呼ぶ（数え方を2つ持たない）。今までの ownershipTable（own:<key>:hold|used|reflect）は数が変わらないよう残す。
//   ① 持つ … その番の記録に部品の印があった（digest.mtk＝material_marks の鍵／判断書・近い番の意見は digest の欄・OwnRow.has）
//   ② 届く … 判断するブレインの入力に入った。材料の印は1行をブレインの材料に足した時に付く＝持つと同じ。入口の統括・AIX の統括へ渡す部品と
//            記録だけの判断書は「ブレインへの届きの印が無い」（null・数えない＝理由を why に残す）
//            2026-12-30 統括役（#1770 (2)）: 印の後にブレインの入力から落ちる道を brain-core で全部読んだ（下の PART_DROP_BLOCK の注）。
//            仕組みの印（mech・1行を渡さない）は届くを数えない（null・旧は true で届くの分母を膨らませていた）・ブレインを呼んだ後に付く印は
//            via（exit＝出口で一手を決める／record）か mech を持つ（試験 part-reach-drop が brain-core の印の場所で止める）・
//            速い道の易しい番で塊ごと渡さなかった部品は届く false（戻り道で全部を読み直した番は true）
//   ③ 使う … (a) 一手を勧める＝最終の一手が勧めどおり（今の目印 USED_MARKERS・OwnRow.used があればそれ＝今の数と同じ・無ければ勧めの鍵と比べる）
//            (b) 事実を渡す・(c) 決まりを渡す＝1行の目印（【】・「」・太字・数と単位・日付）がブレインの文（考え＋出した文）に出た
//   ④ 反映 … (a) 勧めの一手が送られた（本番: 2時間の内の同じ会話の AIX・見張りの番は返信も）／(b) 事実の目印が出した文（本番は下書き）に出た／
//            (c) 番では決めない。全部の部品で lift（届いた番 − 届かなかった番の一致率・見張りの same/same_meaning ÷ 判定済み・どちらかが3番より少なければ「少ない」
//            ＝scripts/lib/brain-reach.ts と同じ線）。試験は off→on の対（on だけに届いた対）で 勧めへ動いた／目印が新しく出た／合否が良くなった を数える
//   型は PART_SPEC（表）が先・表に無い部品は1行の目印から決める（AIX の名前＝(a)・数や日付や「」や太字＝(b)・【】だけ＝(c)）。決まらない部品・目印が作れない部品は
//   partGapList が理由ごとに一覧に出す（0 にするのが目当て・直し＝表に1行足すか、その1行に短い印を足す）。
//   本文・目印の中身は数えるだけで出さない（呼ぶ側も出さない・お客様の言葉や物件名が入りうる）。画面からは import しない（材料の読みは台本の側）
import { OWN_ROWS, BPN_AIX, decisionSuggestOf, todoAixCount, type OwnRow } from "./conductor-ownership";
import { USED_MARKERS } from "./material-priority";
import { nearOpinionMovesOfDigest } from "./conductor-near-opinion";
import { FAST_DROP_MATERIALS } from "./brain-fast-slow";

export type PartKind = "move" | "fact" | "rule";
export const PART_KIND_JA: Readonly<Record<PartKind, string>> = { move: "(a) 一手を勧める", fact: "(b) 事実を渡す", rule: "(c) 決まりを渡す" };
export type Stage = boolean | null;
/** 2026-12-26 作業員W1（#1828）: writer＝書き手へ渡す（逆算の計画の meta.route_backplan・ブレインのプロンプトには入らない） */
/** 2026-12-30 統括役（#1770 (2)）: exit＝出口で一手を決める（ブレインを呼んだ後に一手を書き換える・勧めの一手は数える・ブレインの入力には入らない） */
export type PartVia = "intake" | "desk" | "record" | "writer" | "exit";
export const PART_VIA_JA: Readonly<Record<PartVia, string>> = { intake: "入口の統括へ渡す", desk: "AIX の統括へ渡す", record: "記録だけ（ブレインへ渡さない）", writer: "書き手へ渡す（ブレインへは入らない）", exit: "出口で一手を決める（ブレインへは入らない）" };

/**
 * 2026-12-30 統括役（#1770 (2)）: 印の後にブレインの入力から落ちる塊に入る部品（部品の鍵 → 塊の名＝brain-core の buildCustomerSpecific の d("…") の名）。
 *   brain-core で読んだ落ちる道（12/30 の本番 7日 206番で rag_examples・route_type_material の印は 0＝今は届く＝持つ・この表は道が動いた日に届くを false にする）:
 *   ① 速い道の易しい番（BRAIN_FAST_SLOW=on かつ BRAIN_FAST_SLOW_FAST=on・本番 off）: brain-fast-slow の FAST_DROP_MATERIALS の塊を渡さない
 *      → 記録は meta.fast_slow（lv・drop＝渡さなかった字数・up＝戻り道で全部を読み直した理由）。up があれば最後の判断は全部を読んでいる＝届く
 *   ② 場面の材料（BRAIN_SCENE_MATERIALS 既定 on）: brain-scene の BRAIN_SCENE_DROP が場面で winning・contractExamples・ragKnowledge を渡さない。
 *      ブレインの場面は判断の記録に残らない（brain:blocks のログだけ）＝数え側では読めない → 印の側で直した: rag_examples（RAG のお手本は
 *      契約の手本の塊に入る）は塊が空でない番だけ付く（brain-core・12/30 まで場面で塊を落とした番にも付いていた）
 *   ③ 今回の層（BRAIN_LAYER_MODE 既定 on・戦略がある番）: 契約の手本（contractExamples）と勝ちの型（winning）を渡さない・前回の判断は戦略の塊に替わる。
 *      RAG のお手本は全体の層でだけ引く（brain-core の !isFreshLayer）＝今回の層では印が付かない・ほかの部品の印はこの2つの塊に無い
 *      （顧客プロファイル・会話ストーリー・セーブデータは今回の層でも別の塊で渡る）
 *   ④ D 案（BRAIN_D_PLAN=on・本番 off）: AIX の一覧（aixCatalog）だけを場面で縮める（ほかは NEVER_TRIM）＝aix_catalog_learned は場面の外の行が落ちうるが
 *      判断の記録に縮めたかが残らない（brain:dplan のログだけ）＝数えられない。D 案を入れる時は digest に縮めた塊の名を残してからここに足す
 *   材料の並べ替え（MATERIAL_PRIORITY）は前へ動かすだけ・名前の伏せは字を消さない・お客様の状態の塊（customerState）は両方の層に全部入る＝落ちない
 */
export const PART_DROP_BLOCK: Readonly<Record<string, string>> = { route_type_material: "routeType", rag_examples: "contractExamples" };
/** この番に速い道で渡さなかった塊（digest.fs が速い道の記録の物の形・渡さなかった字数がある・戻り道なし）。流れの合図の文字列（同じ fs の欄・grasp-dictionary の clash）は数えない */
export function fastDroppedBlocksOf(d: Record<string, unknown>): ReadonlySet<string> {
  const fs = d.fs;
  if (!fs || typeof fs !== "object" || Array.isArray(fs)) return new Set<string>();
  const r = fs as { lv?: unknown; drop?: unknown; up?: unknown };
  return r.lv === "easy" && typeof r.drop === "number" && r.drop > 0 && !r.up ? new Set<string>(FAST_DROP_MATERIALS) : new Set<string>();
}

/** 部品の型と勧め（表に書いた物が先・無い所は1行の目印から決める） */
export type PartSpec = {
  kind?: PartKind;
  /** (a) 勧める一手（AIX の鍵を + でつなぐ・"" は返信・"aix:*" はどれかの AIX・null はこの番は勧めが無い） */
  rec?: (d: Record<string, unknown>) => string | null;
  /** (b)(c) どの番でも1行に入る固定の目印（会社の事実の語など） */
  fixed?: readonly string[];
  /** ブレインの外へ渡す（届くは数えない） */
  via?: PartVia;
  /** 仕組みの印（1行を渡さず材料の並べ方・読み方を変える・出口の決め打ち）＝使うは目印で数えない・lift だけ */
  mech?: string;
};

const s0 = (v: unknown): string => String(v ?? "").trim();
const keysOf = (s: unknown): string[] => (typeof s === "string" && s ? s.split(",") : []);
/** 最終の一手（digest.aix・返信は ""） */
export const finalMoveOf = (d: Record<string, unknown>): string => s0(d.aix);

/** 近い番の意見の上位1つの一手（digest.nop・一手の種類は conductor-near-opinion の nearOpinionMovesOfDigest・AIX の鍵は旧の形 "AIX:<鍵>:" と上位2つの形 "T2/A:<鍵>/" から） */
export function nearOpinionRecOf(d: Record<string, unknown>): string | null {
  const nop = typeof d.nop === "string" ? d.nop : "";
  const top = nearOpinionMovesOfDigest(nop)[0];
  if (!top) return null;
  if (top.move === "返信") return "";
  const m = /^(?:T2\/A:|AIX:)([a-z_]+)/.exec(nop.split("|")[0].trim());
  return m && m[1] !== "aix_unknown" ? m[1] : "aix:*";
}

const cdvRec = (k: "d" | "m" | "f" | "p") => (d: Record<string, unknown>): string | null => decisionSuggestOf(d, k);
const MECH_MAT = "材料の並べ方・読み方を変える（1行を渡さない）";
const MECH_EXIT = "出口の決め打ち・書き換え（1行を渡さない・勧めの一手が記録に無い）";
/**
 * 部品の型の表。(a) の勧めは今の目印（material-priority の USED_MARKERS・conductor-ownership の判断書）と同じ digest の欄から読む。
 *   表に無い部品は1行の目印から型を決める（本番は1行の文が記録に無い＝決まらず一覧に出る・試験はプロンプトの差の1行から決まる）
 */
export const PART_SPEC: Readonly<Record<string, PartSpec>> = {
  // (a) 一手を勧める（digest の欄に勧めが残る）
  check_promise_flow: { kind: "move", rec: (d) => { const s = s0(d.cpf); return s ? (s === "a" ? "property_check_result" : "") : null; } },
  pickup_promise_flow: { kind: "move", rec: (d) => (s0(d.ppf) ? "property_send+property_recommendation" : null) }, // 2027-01-02 統括役（#2307）: n（候補の記録がまだ無い）も 12/31 の決め 4caa9324 で物件の AIX
  route_backplan: { kind: "move", rec: (d) => BPN_AIX[s0(d.bpn)] ?? null },
  aix_dictionary: { kind: "move", rec: (d) => s0(d.dct) || null },
  mindset_station: { kind: "move", rec: (d) => { const m = s0(d.msm); return m ? (m.startsWith("a:") ? m.slice(2) || "aix:*" : "") : null; } },
  now_fulfillable: { kind: "move", rec: () => "aix:*" },
  deal_flow_pre_apply: { kind: "move", rec: () => "" },
  // 2026-12-30 統括役（#1770 (2)）: やる事の一覧はブレインを呼んだ後に答えの asks から作る記録（conductor-todos「ブレインの入力には入らない」）＝record
  conductor_todos: { kind: "move", rec: (d) => { const n = todoAixCount(d); return n == null ? null : n > 0 ? "aix:*" : ""; }, via: "record" },
  near_opinion: { kind: "move", rec: nearOpinionRecOf },
  decision_desk: { kind: "move", rec: cdvRec("d"), via: "record" },
  decision_map: { kind: "move", rec: cdvRec("m"), via: "record" },
  decision_feel: { kind: "move", rec: cdvRec("f"), via: "record" },
  decision_pri: { kind: "move", rec: cdvRec("p"), via: "record" },
  // (a) 印が出た番は一手が決まっている（名前のとおり: 【物件ピックアップした】と読んだ・返信にした・聞き直しにした）
  ack_pickup_search_now: { kind: "move", rec: () => "property_send" },
  first_contact_self_send: { kind: "move", rec: () => "", via: "exit" }, // 2026-12-30 統括役（#1770 (2)）: ブレインを呼んだ後に初回の一手を返信にする出口＝届くは数えない・勧め（返信）は数える
  first_contact_area_ask: { kind: "move", rec: () => "", via: "exit" }, // 2026-12-30 統括役（#1770 (2)）: ブレインを呼んだ後にピックアップの道を聞き直しに替える出口（first-contact-area-wire）
  first_contact_area_ask_two_stage: { mech: MECH_EXIT }, // 2026-12-30 統括役（#1770 (2)）: ブレインを呼んだ後に2段（ピックアップの約束）を外す出口（first_contact_two_stage と同じ型）
  // (b) 事実を渡す（会社の事実の文は台本が company-facts から1行として渡す＝本番でも目印が作れる）
  brokerage_fee_sumora: { kind: "fact" }, brokerage_fee_ieyasu_giga: { kind: "fact" }, switch_from_other_agency: { kind: "fact" },
  company_fact_check_direct: { kind: "fact" }, where_agency: { kind: "fact" }, viewing_area: { kind: "fact" },
  payment_transfer_first: { kind: "fact", fixed: ["お振込での一括が基本"] }, residential_only: { kind: "fact" }, company_fact_proactive: { kind: "fact" },
  // (c) 決まりを渡す
  overdue_nudge_rule: { kind: "rule" }, d1103_n20: { kind: "rule" }, owner_book_cards: { kind: "rule" }, kb_situation: { kind: "rule" },
  // ブレインの外へ渡す（届くは数えない）
  intake_estimate: { via: "intake" }, deal_flow_intake: { via: "intake" }, intake_staff_refresh: { via: "intake" }, focus_guard: { via: "intake" },
  aix_link_intake: { via: "intake" }, exchange_intake: { via: "intake" },
  uptake_desk: { via: "desk" }, aix_desk_recheck: { via: "desk" }, aix_desk_review: { via: "desk" },
  // 仕組みの印（使うは目印で数えない・lift だけ）
  fresh_volatile_last: { mech: MECH_MAT }, fresh_stable_order: { mech: MECH_MAT }, material_parallel: { mech: MECH_MAT }, timeline_wide: { mech: MECH_MAT },
  msg_window_units: { mech: MECH_MAT }, screenshot_speaker: { mech: MECH_MAT }, brief_read_extra: { mech: MECH_MAT }, material_fetch_got: { mech: MECH_MAT },
  rag_examples: { mech: MECH_MAT }, estimate_decl_wide: { mech: MECH_MAT }, pass_wide: { mech: MECH_MAT }, overdue_business_days: { mech: MECH_MAT },
  overdue_week_words: { mech: MECH_MAT }, current_property_name_repair: { mech: MECH_MAT }, estimate_multi_props: { mech: MECH_MAT }, mindset_fresh: { mech: MECH_MAT },
  fast_slow: { mech: MECH_MAT }, seven_fields: { mech: MECH_MAT }, opener_schema: { mech: MECH_MAT }, message_plan: { mech: MECH_MAT }, send_combo: { mech: MECH_MAT },
  answerable_direct_fired: { mech: MECH_EXIT }, demote_answerable_direct: { mech: MECH_EXIT }, date_wish_s3_fired: { mech: MECH_EXIT }, demote_date_wish_s3: { mech: MECH_EXIT },
  screening_no_rewrite_turn: { mech: MECH_EXIT }, screening_signal_brain_first: { mech: MECH_EXIT }, search_choice_two_mode: { mech: MECH_EXIT }, first_contact_two_stage: { mech: MECH_EXIT },
  // 2026-12-26 作業員W1（台帳 #1786 の後の柱3 の子・統括役 12/26「(ii) を先に。PART_SPEC に1行ずつ足す（本番で持つの多い部品から・持ち主がいない分は統括役の持ち物として W1 が書いてよい）」）:
  //   本番の持つ（quality_daily own:*:hold・12/25・296番）が 1 以上で型が表に無かった 21部品＋同じ関係の数の1つ。型は材料の作り（brain-core の materialBlocks と各部品の lib の文）を読んで決めた
  // (a) 1行の中に竹内さん本人の一手が入る（連鎖の見立て・駅の中の分け・分かれ道の中の分け）＝勧めは1行の AIX の語から（本番は1行の文が記録に無い）
  chain_insight: { kind: "move" }, station_ours_split: { kind: "move" }, branch_split: { kind: "move" },
  // 2026-12-28 作業員W1（#1964）: 駅の想定の1行にも竹内さん本人の一手（その駅で多い一手と、その一手の後の次の駅）が入る＝上の3つと同じ型（勧めは1行の AIX の語から）
  station_expect: { kind: "move" },
  // 2026-12-28 作業員W1（#2004 ④）: 木の節の1行にも竹内さん本人の一手（その節で多い一手と、一手の後のお客様の返事・次の駅）が入る＝上と同じ型（勧めは1行の AIX の語から）
  map_tree: { kind: "move" },
  // (b) 事実の1行（条件の段・入居の時期・答えていない問い・今確かめられるか・話題の古さ・内覧後の状態）
  condition_tiers: { kind: "fact" }, move_in_line: { kind: "fact" }, unanswered: { kind: "fact" }, check_now_possible: { kind: "fact" }, topic_state: { kind: "fact" }, viewed_state: { kind: "fact" },
  // 2026-12-28 作業員W1（#2003）: 逆算の道の1行は駅の名と数だけ（一手の語は入らない・どの道で進めるかはブレインが会話を読んで決める）＝事実の1行
  map_tree_routes: { kind: "fact" },
  // 2026-12-29 作業員W1（#2003 手5）: 道の当てはめの1行も駅の名と数だけ（当てはまるかはブレインが会話と把握を読んで決める）＝事実の1行
  map_tree_routes_fit: { kind: "fact" },
  // 2026-12-30 作業員W1（#2003 L2 の2段目）: ブレインが道ごとに判断する道の名前（駅の名前だけ・どれが当てはまるかはブレインが決める）＝事実の1行
  brain_route_fit: { kind: "fact" },
  // (c) 決まりの1行（確かめの順の案内・了承の形 ack_form の選び方）
  check_order_guide: { kind: "rule" }, ack_confirm: { kind: "rule" },
  // 外へ渡す（関係の数は入口の統括の材料＝relation-wire の conductor.focus／our_side・ブレインへは直に入らない）
  relation_effect: { via: "intake" }, relation_reply_speed: { via: "intake" }, relation_promise: { via: "intake" }, relation_deep: { via: "intake" },
  // 仕組みの印（線・約束・駅の読み方を変える／出口で物件の AIX を守る）
  application_line_docs_only: { mech: MECH_MAT }, estimate_keep_alt: { mech: MECH_MAT }, substate_also_at: { mech: MECH_MAT }, overdue_pickup_strict: { mech: MECH_MAT },
  overdue_check_strict: { mech: MECH_MAT }, our_parts_wide: { mech: MECH_MAT }, tiers_keep_pickup_aix: { mech: MECH_EXIT },
  aix_set_ack: { mech: MECH_EXIT }, // 2027-01-02 統括役（#2307・AIX_SET_ACK_TURN）: AIX をセットした後のお礼だけの番の、約束を果たす AIX を2段・見積の書き換え・all_reply から守る（印は off でも立つ）
  search_now_keep_aix: { mech: MECH_EXIT }, // 2026-12-30 作業員W1（#598 ③・ALL_REPLY_KEEP_SEARCH_NOW）: 探す今の番のブレインの物件の AIX を出口の all_reply から守る（tiers_keep_pickup_aix と同じ出口の型）
  // 2026-12-26 作業員W1（台帳 #1828・統括役 12/26「型が表に無い部品は柱3 の子 #1828 へ束ねて」）: 試験では持つのに本番の持つが 0 で型が表に無かった 21部品
  //   （exam-part-reach/latest.json の coverage.untyped のうち試験の持つ 1 以上）。型は brain-core の材料の作り（materialBlocks・applyRouteText・meta）と各部品の lib の注を読んで決めた
  // (a) 1行の中に次の一手の候補が入る（柔らかい次の一手・逆算の次の石・番で選び直した次の一手・持ち込みの確認の分かれ道）。見積の駅は次の一手を返信に替える＝勧めは返信
  ack_soft_next: { kind: "move" }, backplan_next_stone: { kind: "move" }, route_next_by_turn: { kind: "move" }, brought_check_pending: { kind: "move" },
  route_estimate_next: { kind: "move", rec: () => "" },
  // (b) 事実の1行・1塊（駅の今の状態・選んだ理由・カルテ・見積の後の反応・果たせる約束・足りない情報・入居の時期の2つ・採点に無い希望・今の条件に合うか・隣の駅の状態・駅の中の状態・エリア）
  station_state: { kind: "fact" }, pickup_why: { kind: "fact" }, customer_karte: { kind: "fact" }, estimate_reaction: { kind: "fact" }, fulfil_turn: { kind: "fact" }, info_fill: { kind: "fact" },
  move_in_past_line: { kind: "fact" }, move_in_later_state: { kind: "fact" }, unscored_wish_line: { kind: "fact" }, pickup_fit_now: { kind: "fact" }, substate_multi_station: { kind: "fact" },
  substate_fact: { kind: "fact" }, area_plan_line: { kind: "fact" },
  // 外へ渡す（逆算の計画は書き手へ meta.route_backplan・AIX の番の状態の狙いは記録 meta.turn_aims_after＝どちらもブレインのプロンプトには入らない）
  backplan_to_writer: { via: "writer" }, aims_after_aix: { via: "record" },
  // 仕組みの印（細かい状態を前提つき＝見積を送った・物件を送ったで読み分ける・1行を渡さない）
  substate_context: { mech: MECH_MAT },
  // 2027-01-02 作業員W2（#2253 の4歩目・統括役の決めで部品の表に足した2本）: どちらもブレインを呼んだ後に付く印
  //   follows_promise_only＝AIX の依頼が約束だけの番を返信に揃える出口（aix-follows-contract.alignAixToContract・first_contact_self_send と同じ型＝届くは数えない・勧め（返信）は数える）
  //   mindset_gap_leaf＝ブレインの気持ちの読みを整える時に決めきれない所の葉を作る（customer-mindset.normalizeMindset・記録だけ）
  follows_promise_only: { kind: "move", rec: () => "", via: "exit" }, mindset_gap_leaf: { via: "record" },
};

/** 部品の表に無い分（近い番の意見・#1765 の材料。名前にスイッチ名を入れない＝brain-reach の名前の読みは OWN_ROWS だけ） */
export const PART_EXTRA_ROWS: readonly OwnRow[] = [
  { key: "near_opinion", name: "近い番の意見（竹内さんの近い番の最初の一手・#1765）", owner: "作業員W1", mark: null, has: (d) => nearOpinionMovesOfDigest(typeof d.nop === "string" ? d.nop : "").length > 0 },
];
export const PART_ROWS: readonly OwnRow[] = [...OWN_ROWS, ...PART_EXTRA_ROWS];

// ---- 1行の目印 ----
export type AnchorType = "aix" | "head" | "quote" | "bold" | "num" | "date";
export type Anchor = { t: AnchorType; s: string };
/** AIX の名前（鍵と画面の名前）。台本が aix-taxonomy の AIX_BUTTON_LABELS から作って渡す（この部品は軽く保つ） */
export type AixVocab = ReadonlyArray<{ key: string; labels: readonly string[] }>;
const HEAD_RE = /【([^【】\n]{2,30})】/g;
const QUOTE_RE = /「([^「」\n]{2,24})」/g;
const BOLD_RE = /\*\*([^*\n]{2,20})\*\*/g;
const NUM_RE = /\d[\d,]*(?:\.\d+)?\s*(?:万円|円|万|帖|畳|分|日|ヶ月|か月|カ月|年|件|室|階|㎡|%|％)/g;
const DATE_RE = /\d{1,2}月\d{1,2}日|(?<![\d/])\d{1,2}\/\d{1,2}(?![\d/])/g;
/** 数だけの小さな数（1件・2日 等）はどの文にも出るので目印にしない */
const COUNT_ONLY_RE = /^\d(?:件|日|年|回|室|階)$/;
/** 照らし合わせの形（全角半角・空白・句読点・括弧・太字の印を落とす） */
export const normAnchor = (s: string): string => s.normalize("NFKC").replace(/[\s,，、。・*「」【】（）()［］[\]]/g, "").toLowerCase();
/** 1行の文から目印を作る（決定論・同じ目印は1つ）。伏せ字（<md> 等）を含む物は作らない */
export function anchorsOf(text: string | null | undefined, vocab: AixVocab = []): Anchor[] {
  const t = String(text ?? "");
  if (!t.trim()) return [];
  const out: Anchor[] = [];
  const seen = new Set<string>();
  const add = (a: Anchor) => {
    const n = normAnchor(a.s);
    const k = `${a.t}:${n}`;
    if (n.length < 2 || a.s.includes("<") || seen.has(k)) return;
    seen.add(k); out.push(a);
  };
  for (const v of vocab) if ([v.key, ...v.labels].some((l) => l.length >= 2 && t.includes(l))) add({ t: "aix", s: v.key });
  for (const m of t.matchAll(HEAD_RE)) add({ t: "head", s: m[1] });
  for (const m of t.matchAll(QUOTE_RE)) add({ t: "quote", s: m[1] });
  for (const m of t.matchAll(BOLD_RE)) add({ t: "bold", s: m[1] });
  for (const m of t.matchAll(NUM_RE)) { const s = m[0].replace(/\s/g, ""); if (!COUNT_ONLY_RE.test(s)) add({ t: "num", s }); }
  for (const m of t.matchAll(DATE_RE)) add({ t: "date", s: m[0] });
  return out;
}
/** 表に型が無い部品の型を目印から決める（AIX の名前＝(a)・数/日付/「」/太字＝(b)・【】だけ＝(c)・どれも無い＝null） */
export function kindOfAnchors(as: readonly Anchor[]): PartKind | null {
  if (as.some((a) => a.t === "aix")) return "move";
  if (as.some((a) => a.t === "num" || a.t === "date" || a.t === "quote" || a.t === "bold")) return "fact";
  if (as.some((a) => a.t === "head")) return "rule";
  return null;
}
/** 目印（AIX の名前を除く）のどれかが文に出たか（文が無い＝null・目印が無い＝null） */
export function anchorHit(as: readonly Anchor[], text: string | null | undefined): Stage {
  if (text == null) return null;
  const xs = as.filter((a) => a.t !== "aix");
  if (!xs.length) return null;
  const n = normAnchor(text);
  return xs.some((a) => n.includes(normAnchor(a.s)));
}
/** 一手が勧めどおりか（"" は返信・"aix:*" はどれかの AIX・ほかは + でつないだ鍵のどれかで始まる） */
export function moveMatches(move: string, rec: string): boolean {
  if (rec === "") return move === "";
  if (rec === "aix:*") return move !== "";
  const xs = rec.split("+").filter(Boolean);
  return move !== "" && xs.some((x) => move.startsWith(x));
}

// ---- 番ごとの4つ ----
/** 送った一手（本番: 判断の後2時間の内に同じ会話で出た AIX・見張りの番はスタッフの AIX と返信だったか） */
export type ReachSent = { aix: readonly string[]; reply: boolean | null };
export type ReachTurn = {
  /** 判断の記録の短い形（本番 digest・試験は答案から同じ形を作る: mtk・aix・cdv・cpf…） */
  d: Record<string, unknown>;
  sent?: ReachSent | null;
  /** 一致の判定（same・same_meaning・partial・different・na・null）。試験は合否を same/different に */
  verdict?: string | null;
  /** ブレインの考えの文（試験: 理由・避ける話題・番の約束／本番: 方向の頭60字） */
  think?: string | null;
  /** 出した文（試験: 方向・話題・次の一手／本番: 見張りの番の下書き） */
  out?: string | null;
  /** 部品の1行（鍵 → 文の並び。本番は会社の事実の固定の文・試験はプロンプトの差で見つけた1行） */
  lines?: Readonly<Record<string, readonly string[]>> | null;
};
export type PartReach = { key: string; kind: PartKind | null; has: boolean; delivered: Stage; used: Stage; reflected: Stage; rec: string | null; anchors: readonly Anchor[]; why: string[] };
export type PartReachOpts = { rows?: readonly OwnRow[]; spec?: Readonly<Record<string, PartSpec>>; vocab?: AixVocab };

export function sentMatches(sent: ReachSent | null | undefined, rec: string): Stage {
  if (!sent) return null;
  if (rec === "") return sent.reply;
  if (rec === "aix:*") return sent.aix.length > 0;
  const xs = rec.split("+").filter(Boolean);
  return sent.aix.some((a) => xs.some((x) => a.startsWith(x)));
}

/** 1番の部品ごとの4つ（純関数・rows の順で返す） */
export function partReachOf(turn: ReachTurn, o: PartReachOpts = {}): PartReach[] {
  const rows = o.rows ?? PART_ROWS, spec = o.spec ?? PART_SPEC, vocab = o.vocab ?? [];
  const d = turn.d ?? {};
  const mtk = keysOf(d.mtk);
  const move = finalMoveOf(d);
  const brainText = turn.think == null && turn.out == null ? null : `${turn.think ?? ""}\n${turn.out ?? ""}`;
  const dropped = fastDroppedBlocksOf(d);
  return rows.map((r): PartReach => {
    const sp = spec[r.key];
    const has = r.mark ? mtk.includes(r.mark) : r.has ? r.has(d) : false;
    if (!has) return { key: r.key, kind: sp?.kind ?? null, has: false, delivered: null, used: null, reflected: null, rec: null, anchors: [], why: [] };
    const why: string[] = [];
    const lineText = (turn.lines?.[r.key] ?? []).join("\n");
    const anchors: Anchor[] = [...anchorsOf(lineText, vocab), ...(sp?.fixed ?? []).map((s): Anchor => ({ t: "bold", s }))];
    const kind: PartKind | null = sp?.mech ? null : sp?.kind ?? kindOfAnchors(anchors);
    let delivered: Stage = null;
    const dropBlock = PART_DROP_BLOCK[r.key];
    if (sp?.via) why.push(`届く: ${PART_VIA_JA[sp.via]}`);
    // 落ちる塊に入る部品は、仕組みの印（RAG のお手本＝契約の手本の塊を差し替える）でも塊ごと渡さなかった番は届く false（lift の届かなかった側）
    else if (r.mark && dropBlock && dropped.has(dropBlock)) { delivered = false; why.push(`届く: 速い道の易しい番で塊 ${dropBlock} を渡さなかった（戻り道なし）`); }
    else if (sp?.mech) { /* 2026-12-30 統括役（#1770 (2)）: 仕組みの印は1行を渡さない＝届くは数えない（理由は下の「型: 仕組みの印」の1つ・届くの欠けにしない） */ }
    else if (r.mark) delivered = true;
    else why.push("届く: ブレインへの届きの印が無い");
    let used: Stage = null, reflected: Stage = null, rec: string | null = null;
    if (sp?.mech) {
      why.push(`型: 仕組みの印（${sp.mech}）＝届く・使うは数えない・反映は lift`);
    } else if (kind === "move") {
      const recLine = anchors.filter((a) => a.t === "aix").map((a) => a.s).join("+");
      rec = sp?.rec ? sp.rec(d) : recLine || null;
      const um = USED_MARKERS[r.key] ?? r.used;
      if (um) { used = um(d); if (used == null) why.push("使う: この番は目印で決められない"); }
      else if (rec != null) used = moveMatches(move, rec);
      else why.push("使う: 勧めの一手の印が無い");
      if (rec == null) why.push("反映: 勧めの一手が無い番");
      else { reflected = sentMatches(turn.sent, rec); if (reflected == null) why.push(turn.sent ? "反映: 返信を送ったかが分からない（見張りの無い番）" : "反映: 送った一手が記録に無い（試験は off→on の対で見る・on だけに届いた対が要る）"); }
    } else if (kind === "fact" || kind === "rule") {
      const hasAnchor = anchors.some((a) => a.t !== "aix");
      used = anchorHit(anchors, brainText);
      if (used == null) why.push(hasAnchor ? "使う: ブレインの文が記録に無い" : "使う: 1行の目印が作れない（1行の文が記録に無い）");
      if (kind === "fact") { reflected = anchorHit(anchors, turn.out ?? null); if (reflected == null) why.push(hasAnchor ? "反映: 出した文が記録に無い" : "反映: 1行の目印が作れない"); }
      else why.push("反映: 決まりは番でなく lift で見る");
    } else {
      // 表にあって型の無い部品＝外へ渡す部品（via だけ）。「表に無く」と書くと型の表を足す仕事に見える（12/26 W1）
      why.push(sp ? "型: (a)(b)(c) が決まらない（表は外へ渡すだけ・1行の目印も作れない）" : "型: (a)(b)(c) が決まらない（表に無く・1行の目印も作れない）");
    }
    return { key: r.key, kind, has: true, delivered, used, reflected, rec, anchors, why };
  });
}

// ---- 表 ----
export type Frac = { ok: number; of: number };
export type LiftVerdict = "近づいた" | "遠のいた" | "同じ" | "少ない" | "—";
export type PartLift = { closeOn: number; judgedOn: number; closeOff: number; judgedOff: number; pts: number | null; verdict: LiftVerdict };
/** 試験の対（off→on・on だけに届いた対）: 勧めへ動いた／離れた（(b)(c) は目印が新しく出た／消えた）・合否が良くなった／悪くなった */
export type PartPair = { of: number; toward: number; away: number; judged: number; better: number; worse: number };
export type PartReachCount = {
  key: string; name: string; owner: string; kind: PartKind | null; via: PartVia | null; mech: boolean;
  hold: number; delivered: Frac; used: Frac; reflected: Frac; lift: PartLift; pair: PartPair | null; gaps: string[];
};
export const REACH_CLOSE: ReadonlySet<string> = new Set(["same", "same_meaning"]);
export const REACH_JUDGED: ReadonlySet<string> = new Set(["same", "same_meaning", "partial", "different"]);
/** lift を言うのに要る判定済みの番（届いた側・届かなかった側のどちらも）＝brain-reach と同じ 3 */
export const LIFT_MIN = 3;
export type ReachPair = { off: ReachTurn; on: ReachTurn };

export function liftOf(l: Omit<PartLift, "pts" | "verdict">, hold: number): PartLift {
  if (!hold) return { ...l, pts: null, verdict: "—" };
  if (l.judgedOn < LIFT_MIN || l.judgedOff < LIFT_MIN) return { ...l, pts: null, verdict: "少ない" };
  const a = l.closeOn / l.judgedOn, b = l.closeOff / l.judgedOff;
  const pts = Math.round((a - b) * 1000) / 10;
  return { ...l, pts, verdict: pts > 0 ? "近づいた" : pts < 0 ? "遠のいた" : "同じ" };
}
const textOfTurn = (t: ReachTurn): string | null => (t.think == null && t.out == null ? null : `${t.think ?? ""}\n${t.out ?? ""}`);

/** 部品ごとの4つの数・lift・試験の対（純関数・毎朝の own:* と試験の報告が呼ぶ） */
export function partReachTable(turns: readonly ReachTurn[], o: PartReachOpts & { pairs?: readonly ReachPair[] } = {}): PartReachCount[] {
  const rows = o.rows ?? PART_ROWS, spec = o.spec ?? PART_SPEC;
  const per = turns.map((t) => ({ t, rs: partReachOf(t, o) }));
  const pairRs = (o.pairs ?? []).map((p) => ({ p, off: partReachOf(p.off, o), on: partReachOf(p.on, o) }));
  return rows.map((r, i): PartReachCount => {
    const sp = spec[r.key];
    let hold = 0;
    const delivered: Frac = { ok: 0, of: 0 }, used: Frac = { ok: 0, of: 0 }, reflected: Frac = { ok: 0, of: 0 };
    const l = { closeOn: 0, judgedOn: 0, closeOff: 0, judgedOff: 0 };
    const kinds = new Map<PartKind, number>();
    const usedWhy = new Set<string>(), reflWhy = new Set<string>(), otherWhy = new Set<string>();
    for (const { t, rs } of per) {
      const x = rs[i];
      const v = t.verdict ?? null;
      const reached = x.has && x.delivered !== false;
      if (v && REACH_JUDGED.has(v)) {
        if (reached) { l.judgedOn++; if (REACH_CLOSE.has(v)) l.closeOn++; } else { l.judgedOff++; if (REACH_CLOSE.has(v)) l.closeOff++; }
      }
      if (!x.has) continue;
      hold++;
      if (x.kind) kinds.set(x.kind, (kinds.get(x.kind) ?? 0) + 1);
      if (x.delivered != null) { delivered.of++; if (x.delivered) delivered.ok++; }
      if (x.used != null) { used.of++; if (x.used) used.ok++; }
      if (x.reflected != null) { reflected.of++; if (x.reflected) reflected.ok++; }
      for (const w of x.why) (w.startsWith("使う") ? usedWhy : w.startsWith("反映") ? reflWhy : otherWhy).add(w);
    }
    let pair: PartPair | null = null;
    if (pairRs.length) {
      pair = { of: 0, toward: 0, away: 0, judged: 0, better: 0, worse: 0 };
      for (const { p, off, on } of pairRs) {
        const a = off[i], b = on[i];
        if (!b.has || a.has) continue;
        pair.of++;
        const vOff = p.off.verdict ?? null, vOn = p.on.verdict ?? null;
        if (vOff && vOn && REACH_JUDGED.has(vOff) && REACH_JUDGED.has(vOn)) {
          pair.judged++;
          const cOff = REACH_CLOSE.has(vOff), cOn = REACH_CLOSE.has(vOn);
          if (cOn && !cOff) pair.better++; else if (cOff && !cOn) pair.worse++;
        }
        let offHit: Stage = null, onHit: Stage = null;
        if (b.kind === "move" && b.rec != null) { offHit = moveMatches(finalMoveOf(p.off.d), b.rec); onHit = moveMatches(finalMoveOf(p.on.d), b.rec); }
        else if (b.kind === "fact" || b.kind === "rule") { offHit = anchorHit(b.anchors, textOfTurn(p.off)); onHit = anchorHit(b.anchors, textOfTurn(p.on)); }
        if (offHit == null || onHit == null) continue;
        if (onHit && !offHit) pair.toward++; else if (offHit && !onHit) pair.away++;
      }
    }
    const kind: PartKind | null = sp?.mech ? null : sp?.kind ?? ([...kinds.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null);
    // 欠け: どの番でも数えられなかった段の理由（使う→反映→届く の順）。決まりの反映（lift で見る）と仕組みの印（lift だけ）は欠けにしない
    const gaps: string[] = [];
    if (hold) {
      if (!used.of) gaps.push(...(usedWhy.size ? [...usedWhy] : [...otherWhy].filter((w) => w.startsWith("型"))));
      if (!reflected.of && !(pair && pair.of)) gaps.push(...[...reflWhy].filter((w) => !w.includes("lift")));
      if (!delivered.of) gaps.push(...[...otherWhy].filter((w) => w.startsWith("届く")));
    }
    return { key: r.key, name: r.name, owner: r.owner, kind, via: sp?.via ?? null, mech: !!sp?.mech, hold, delivered, used, reflected, lift: liftOf(l, hold), pair, gaps: [...new Set(gaps)] };
  });
}

/** 目印が作れない・数えられない部品の一覧（理由ごと・持つのある部品だけ・大きい順）。0 にするのが目当て */
export type PartGapGroup = { reason: string; n: number; keys: string[]; owners: Record<string, number> };
export function partGapList(cs: readonly PartReachCount[]): PartGapGroup[] {
  const m = new Map<string, PartGapGroup>();
  for (const c of cs) {
    if (!c.hold) continue;
    for (const g of c.gaps) {
      const x = m.get(g) ?? { reason: g, n: 0, keys: [], owners: {} };
      x.n++; x.keys.push(c.key); x.owners[c.owner] = (x.owners[c.owner] ?? 0) + 1;
      m.set(g, x);
    }
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason));
}

/** 全体の数（毎朝の1行・試験の報告の頭）: 持つのある部品のうち 使う・反映（番で＝勧めの一手か事実の目印／試験の対）を数えた部品と lift だけの部品 */
export type PartReachSummary = { parts: number; held: number; usedCounted: number; gapUsed: number; reflectCounted: number; reflectLiftOnly: number; liftJudged: number; liftUp: number; liftDown: number };
export function partReachSummary(cs: readonly PartReachCount[]): PartReachSummary {
  const held = cs.filter((c) => c.hold > 0);
  const refl = (c: PartReachCount) => c.reflected.of > 0 || (c.pair?.of ?? 0) > 0;
  const judged = held.filter((c) => c.lift.verdict === "近づいた" || c.lift.verdict === "遠のいた" || c.lift.verdict === "同じ");
  return {
    parts: cs.length, held: held.length,
    usedCounted: held.filter((c) => c.used.of > 0).length,
    gapUsed: held.filter((c) => c.used.of === 0).length,
    reflectCounted: held.filter(refl).length,
    reflectLiftOnly: held.filter((c) => !refl(c)).length,
    liftJudged: judged.length, liftUp: judged.filter((c) => c.lift.verdict === "近づいた").length, liftDown: judged.filter((c) => c.lift.verdict === "遠のいた").length,
  };
}

/**
 * 表の上の目印の数（番によらない・全部の部品）。今までの受け持ち表は「USED_MARKERS か used がある部品」だけが使うを、「want がある部品」だけが反映を数えた
 *   （12/26 0時の台帳: 使うの目印が無い 144・反映の目当てが無い 146）。ここでは (a) の勧め・(b)(c) の1行の目印（固定の語か、台本が渡す固定の1行 lineKeys）も目印に数え、
 *   反映は勧めの一手か事実の目印がある部品を「番で数える」・残りは lift だけ（全部の部品が lift を持つ）。型が表に無い部品は untyped（試験はプロンプトの1行から決まる）
 */
export type PartCoverage = { parts: number; usedMarker: number; reflectTarget: number; liftOnly: number; mech: number; via: number; untyped: string[] };
export function partMarkerCoverage(rows: readonly OwnRow[] = PART_ROWS, spec: Readonly<Record<string, PartSpec>> = PART_SPEC, lineKeys: ReadonlySet<string> = new Set<string>()): PartCoverage {
  let usedMarker = 0, reflectTarget = 0, mech = 0, via = 0;
  const untyped: string[] = [];
  for (const r of rows) {
    const sp = spec[r.key];
    const textOk = !!sp?.fixed?.length || lineKeys.has(r.key);
    if (!!(USED_MARKERS[r.key] ?? r.used) || !!sp?.rec || ((sp?.kind === "fact" || sp?.kind === "rule") && textOk)) usedMarker++;
    if (!!r.want || !!sp?.rec || (sp?.kind === "fact" && textOk)) reflectTarget++;
    if (sp?.mech) mech++;
    if (sp?.via) via++;
    if (!sp) untyped.push(r.key);
  }
  return { parts: rows.length, usedMarker, reflectTarget, liftOnly: rows.length - reflectTarget, mech, via, untyped };
}

const frac = (f: Frac) => (f.of ? `${f.ok}/${f.of}` : "—");
/** 表の1行（数だけ・本文や目印の中身は出さない） */
export function partReachLine(c: PartReachCount): string {
  const k = c.mech ? "仕組み" : c.kind ? PART_KIND_JA[c.kind].slice(0, 3) : "型?";
  const lift = c.lift.pts != null ? `${c.lift.pts > 0 ? "+" : ""}${c.lift.pts}pt（${c.lift.closeOn}/${c.lift.judgedOn} 対 ${c.lift.closeOff}/${c.lift.judgedOff}）` : c.lift.verdict === "少ない" ? `少ない（${c.lift.judgedOn}/${c.lift.judgedOff}番）` : "—";
  const pair = c.pair && c.pair.of ? `・対 ${c.pair.of}（勧めへ ${c.pair.toward}・離れ ${c.pair.away}・合否 良 ${c.pair.better}／悪 ${c.pair.worse}）` : "";
  return `- ${c.name}［${k}］: 持つ ${c.hold}・届く ${frac(c.delivered)}・使う ${frac(c.used)}・反映 ${frac(c.reflected)}・lift ${lift}${pair}`;
}
/** 毎朝の1枚・試験の報告の行（頭の1行＋持つのある部品＋目印が作れない部品の一覧） */
export function partReachLines(cs: readonly PartReachCount[], label: string): string[] {
  const s = partReachSummary(cs);
  const gl = partGapList(cs);
  return [
    `### 連携の4つ（持つ→届く→使う→反映・${label}）: 部品 ${s.parts}・持つ ${s.held}｜使う 数えた ${s.usedCounted}・目印が無い ${s.gapUsed}｜反映 番で数えた ${s.reflectCounted}・lift だけ ${s.reflectLiftOnly}（lift を言えた ${s.liftJudged}: 近づいた ${s.liftUp}・遠のいた ${s.liftDown}）`,
    ...cs.filter((c) => c.hold > 0).map(partReachLine),
    ...(gl.length ? ["#### 目印が作れない・数えられない部品（理由ごと・0 にするのが目当て）", ...gl.map((g) => `- ${g.reason}: ${g.n}部品（${Object.entries(g.owners).map(([o, n]) => `${o} ${n}`).join("・")}）`)] : []),
  ];
}
