// app/lib/aix-map.ts — AIX の地図（ボタン×ピッカーの段×生成される物×おすすめの決め方×ブレインの知り方）（純関数・DB/LLM なし）
//
// 2026-12-10 作業員D（竹内さん 12/10 P1【決定・優先】「AIXのボタンとそれぞれのピッカーの内容の把握 生成されることの把握と ブレインの連携の部分の強化
//   それと文の生成の強化を行えばかなりAIXの判断やAIXの文の質が上がる可能性が高い ここ細かく徹底的に行う 優先度も上げる」・統括役の割り振り①「把握」の土台）。
//   きっかけ: AIX【管理会社に確認した】のピッカーで入居日を聞かれたのに「初期費用」がおすすめ（page.tsx の両側20通に正規表現を上から当てる決め打ち・
//   「初期費用|礼金|敷金|仲介|費用」が「入居日」より先に並ぶ）。ブレインの読み（suggested_check_pattern）はブレインのカードから開いた時しか届かない。
//
// 二重に持たない（正本は今のまま）:
//   ・ボタン・ピッカーの段・値・文言・文の型（textType） … aix-pickers.ts の AIX_PICKERS（画面の実物）
//   ・ブレインに見せるボタン×主のピッカーの知識 … aix-catalog.ts の AIX_CATALOG／MAIN_PICKER_FIELD／catalogBlockForBrain
//   ・送った後の台帳の種類 … action-ledger.ts の AIX_KIND（ここの ledger は写し。試験 aix-map.test.ts が食い違いを止める）
//   ここで新しく持つのは2つだけ: ①おすすめ・初期値の決め方（PICKER_RECOMMEND・画面のコードの場所と見ている物）
//                               ②送った時に残る物（AIX_RECORDS・記録・台帳・カレンダー・ブレインの材料にどう届くか）
// 使う人: L2（おすすめの直し＝regex の行を brain に置き換える）・C（文の生成の試験＝生成の行と材料の行）・ブレイン（BRAIN_AIX_PICKER_MAP・既定 off・案）
// 表を見る: npx tsx scripts/aix-map.ts（exam-cache/aix-map.md に書く）
import { AIX_PICKERS, type PickerDef } from "./aix-pickers";
import { AIX_CATALOG, MAIN_PICKER_FIELD } from "./aix-catalog";
import { AIX_BUTTON_LABELS } from "./aix-taxonomy";
import { stagedOnGlobal } from "./staged-global";
import { ABOUT_MAIN_CHOICES, ABOUT_OTHER_CHOICES, ABOUT_MOVE_IN_STATUSES } from "./aix-check-about"; // 2026-12-11 作業員G: 物件について の選び肢を地図に
import { MOVEIN_ABOUT_CHECK_PATTERN } from "./aix-movein-about";
import { AIX_PICKER_MAP_HEAD } from "./aix-picker-map-mark";

/** おすすめ・初期値の決め方。brain＝ブレインの判断を使う／brain_card_only＝ブレインのカードから開いた時だけブレイン・メニューからは regex／regex＝会話の文に正規表現／deterministic＝記録・資料から決定論（会話の読みではない）／none＝おすすめ無し */
export type RecommendSource = "brain" | "brain_card_only" | "regex" | "deterministic" | "none";
export type PickerRecommend = { source: RecommendSource; where: string; reads: string; note?: string };

const PAGE_HOOK = "app/page.tsx「各picker開く時の推奨サブモード自動検知」の useEffect";
const REGEX20 = "画面に読み込んだ直近20通（お客様とスタッフの両方）を1本につないだ文に正規表現を上から当て、最初に当たった物";

/**
 * ①おすすめ・初期値の決め方（鍵は "aixType.pickerKey"）。2026-12-10 に page.tsx・AixModal.tsx を読んで書いた（行番号は動くのでコメントの見出しで指す）。
 *   無い鍵は「おすすめ無し」（none）。画面だけにあって AIX_PICKERS に無いピッカーは `ui:` で始める
 */
export const PICKER_RECOMMEND: Readonly<Record<string, PickerRecommend>> = {
  "property_check_result.check_pattern": {
    source: "brain_card_only",
    where: `ブレインのカード: app/page.tsx「段1: ブレインが決めた check_pattern…をそのままモーダルに渡す」（BRAIN_CP_OK の値だけ setAixInitCheckPattern）／メニューから: ${PAGE_HOOK}（管理会社に確認した picker）`,
    reads: `カード＝ブレインの check_pattern。メニュー＝${REGEX20}。順: 初期費用|礼金|敷金|仲介|費用 → 入居日|入居可能|いつから|入居時期 → 駐車場 → ペット → 退去`,
    note: "12/10 の外れの元（入居日を聞かれても20通のどこかに「費用」があれば初期費用）。物件確認した（募集状況）の結果ピッカーはおすすめ無し",
  },
  "property_check_result.check_who": {
    source: "regex", where: `${PAGE_HOOK}（確認した（条件・交渉）親picker）`,
    reads: `${REGEX20}。オーナー|大家 → owner／代表 → daihyo／他 → mgmt`,
    note: "スタッフの文の「代表に確認」もお客様の言葉と同じに数える",
  },
  "ui:daihyo_cost_mode": {
    source: "regex", where: `${PAGE_HOOK}（代表に確認した picker）`, reads: `${REGEX20}。初期費用|礼金|敷金|仲介|費用 → initial_cost／他 → other`,
    note: "AIX_PICKERS に鍵が無い（画面だけのピッカー・記録は check_pattern 側）",
  },
  "ui:owner_cost_mode": {
    source: "regex", where: `${PAGE_HOOK}（オーナーに確認した picker）`, reads: `${REGEX20}。初期費用|礼金|敷金|仲介|費用 → initial_cost／他 → other`,
    note: "AIX_PICKERS に鍵が無い（画面だけのピッカー）",
  },
  "property_send.send_mode": {
    source: "regex", where: `${PAGE_HOOK}（物件ピックアップした picker）`,
    reads: `${REGEX20}。代替|別の物件|空室なし|募集終了 → alternative → 条件広げ|家賃.*上げ… → widen → 新着… → new_arrival → normal`,
  },
  "estimate_sheet.estimate_count": {
    source: "regex", where: `${PAGE_HOOK}（見積書 picker）`, reads: `${REGEX20}。複数|2件|3件|両方|①.*② → multi／他 → single`,
  },
  "application_push.app_sub_mode": {
    source: "regex", where: `${PAGE_HOOK}（申込へ！ picker）`,
    reads: "直近20通のお客様の文だけ。申込します|決めます|お願いします 等 → confirm／他 → push",
    note: "「お願いします」だけでも confirm（申込以外のお願いも当たる）",
  },
  "viewing_invite.viewing_mode": {
    source: "regex", where: `${PAGE_HOOK}（viewing picker）`,
    reads: "お客様の最新の番（latestCustomerTurnText）で 変更|ずら → 日程変更／希望日の読み（requestedViewingDatesFromMessages）→ 内覧日指定あり／キャンセル等 → 日程変更／20通に退去 → 退去予定物件／他 → 通常",
    note: "最新の番を見る分だけ他より新しいが、ブレインの viewing の読みは使わない",
  },
  "greeting_viewing.app_sub_mode": {
    source: "brain_card_only",
    where: `ブレインのカード: GREETING_BEFORE_PRESELECT（check_pattern=before）／${PAGE_HOOK}（挨拶（内覧前後）picker）`,
    reads: `decision_source=rule:viewing_day_ack なら after／他は ${REGEX20}（ありがとうございました|いかがでしたか|お申込… → after／他 → before）`,
  },
  "viewing_invite.include_calendar": { source: "deterministic", where: "app/components/AixModal.tsx「内覧日指定モードの『日程・時間』の初期値をカレンダー空き枠から解決する」", reads: "カレンダーの空き枠（calendar_events・daily_tasks）" },
  "property_recommendation.focus_points": { source: "deterministic", where: "app/components/AixModal.tsx（initialFocusPoints）", reads: "画面が渡す初期の強調ポイント（会話の条件の読み）", note: "ブレインの appeal の読みは使っていない（未確認）" },
  "cost_breakdown.image_count": { source: "deterministic", where: "app/components/AixModal.tsx「初期費用について: 会話で最後に送った御見積書…を初期値に入れる」", reads: "会話で最後に送った御見積書の画像（最大3枚）" },
  "cost_explain.fee_label": { source: "deterministic", where: "app/components/AixModal.tsx「初期費用を説明: 直近の AIX【見積書送る】の…を還元額・節約額の初期値にする」", reads: "直近の見積書送るの本文の割引額・節約額" },
};

/** ②送った時に残る物（生成の後）。ledger は action-ledger の AIX_KIND の写し（試験で照らす）・material はブレインの材料にどう届くか */
export type AixRecords = { ledger: string | null; records: string[]; material: string };
const COMMON = ["aix_usage_logs（check_pattern・send_mode・app_sub_mode の列＋picker_choices）", "aix_generate_log（生成の入力・出力）", "sent_facts（送信時の記録・log-aix-usage）"];
export const AIX_RECORDS: Readonly<Record<string, AixRecords>> = {
  property_check_result: { ledger: "confirmation_reported", records: [...COMMON, "sent_properties（物件名・prop_statuses）"], material: "行動台帳の要約（結果: 物件名=募集中／終了…）・送った物件の帳面。子のピッカー（代理・二人入居・駐車場の有無 等の結果の値）は picker_choices だけで、台帳の要約には check_pattern の結果だけ" },
  property_send: { ledger: "properties_sent", records: [...COMMON, "sent_properties（資料の読み取り・物件名）"], material: "行動台帳の要約（N件: 物件名）・送った物件の帳面。send_mode（新着・広げ・代替）は台帳の要約に出ない" },
  property_recommendation: { ledger: "properties_sent", records: [...COMMON, "sent_properties（1件・無ければ足す）", "🌟カードの記録（log-aix-usage）"], material: "行動台帳の要約（物件名）。pickup_type・focus_points は材料に無い" },
  estimate_sheet: { ledger: "estimate_sent", records: [...COMMON, "見積の記録（ESTIMATE_RECORDS・金額）", "image_details（見積書の画像の役目）"], material: "行動台帳の要約（見積の物件）・見積の金額の記録。estimate_count・申込誘導の有無は材料に無い" },
  viewing_invite: { ledger: "viewing_invited", records: COMMON, material: "行動台帳の要約（内覧打診）。viewing_mode（日程変更・指定あり）は材料に無い" },
  meeting_place: { ledger: "meeting_place_sent", records: [...COMMON, "sent_facts.meeting（日付・時刻・物件・住所）"], material: "台帳の viewingAppointment（待ち合わせの日時・場所）＝当日の連絡の読みに使う" },
  application_push: { ledger: "application_guided", records: COMMON, material: "行動台帳の要約（申込誘導）・applyForm（フォーマットを送った・LEDGER_APPLY_FORM_LABEL）" },
  followup_revive: { ledger: "followup_sent", records: COMMON, material: "行動台帳の要約（追客）" },
  acknowledge_check: { ledger: "confirmation_promised", records: [...COMMON, "カレンダー【必ず】の follow_up（promise-calendar・確認→ご連絡）"], material: "開いている確認の約束（台帳＋カレンダー）・ack_preset（代表確認 等）の値は台帳の object に入る時だけ" },
  condition_hearing: { ledger: "condition_asked", records: COMMON, material: "行動台帳の要約（条件ヒアリング）" },
  cost_explain: { ledger: "cost_explained", records: COMMON, material: "行動台帳の要約（初期費用の説明）" },
  cost_breakdown: { ledger: "cost_breakdown_explained", records: COMMON, material: "行動台帳の要約（初期費用の内訳）" },
  guarantor_info: { ledger: "guarantor_explained", records: [...COMMON, "sent_facts.guarantors（物件×保証会社×種類・並行審査）"], material: "台帳の要約（物件: 保証会社（種類）・並行審査）" },
  phone_call: { ledger: "call_requested", records: COMMON, material: "行動台帳の要約（電話の依頼）" },
  phone_followup: { ledger: "call_followup_sent", records: COMMON, material: "行動台帳の要約（電話の後）・電話の内容は AIX【電話終了後】の入力（kind=call の1行）" },
  zenryoku_support: { ledger: "followup_sent", records: COMMON, material: "行動台帳の要約（追客と同じ種類＝全力サポートと見分けられない）" },
  greeting_viewing: { ledger: null, records: ["返信の入力欄に文を入れて普通の送信（AIX の記録は残らない・ピッカーの記録は未確認）"], material: "AIX としての記録が無い（返信の文として台帳の本文の網に当たる時だけ）" },
};

export type AixMapRow = {
  aixType: string; button: string;
  /** ピッカーの段（親→子・入力）。"check_pattern=mgmt_initial_cost › mgmt_cost_type" の形 */
  tier: string; pickerKey: string | null; kind: PickerDef["kind"] | null; options: string[];
  generates: string; records: string[]; ledger: string | null; material: string;
  recommend: PickerRecommend;
  /** ブレインがこのピッカー（の値）を知っているか: catalog＝catalogBlockForBrain に値まで出る／button＝ボタンだけ／no＝知らない */
  brainKnows: "catalog" | "button" | "no";
};

const NONE: PickerRecommend = { source: "none", where: "-", reads: "おすすめ・初期値なし（スタッフが選ぶ）" };

/** 全ボタン×全ピッカーの地図の行（コードから作る・画面だけのピッカー ui: も1行ずつ） */
export function aixMapRows(): AixMapRow[] {
  const out: AixMapRow[] = [];
  const types = [...new Set([...Object.keys(AIX_PICKERS), ...Object.keys(AIX_BUTTON_LABELS)])];
  const catalogKeys = new Set(AIX_CATALOG.filter((e) => e.brainSelectable).map((e) => e.key));
  const catalogButtons = new Set(AIX_CATALOG.filter((e) => e.brainSelectable).map((e) => e.aixType));
  for (const t of types) {
    const spec = AIX_PICKERS[t];
    const rec = AIX_RECORDS[t] ?? { ledger: null, records: [], material: "（未調べ）" };
    const button = spec?.button ?? AIX_BUTTON_LABELS[t] ?? t;
    const base = { aixType: t, button, generates: spec?.textType ?? "（AIX_PICKERS に無い）", records: rec.records, ledger: rec.ledger, material: rec.material };
    const pickers = spec?.pickers ?? [];
    if (!pickers.length) {
      out.push({ ...base, tier: "（ピッカーなし）", pickerKey: null, kind: null, options: [], recommend: NONE, brainKnows: catalogButtons.has(t) ? "button" : "no" });
      continue;
    }
    for (const p of pickers) {
      const parent = p.onlyWhen ? `${p.onlyWhen.key}=${p.onlyWhen.values.join("|")} › ` : "";
      const main = MAIN_PICKER_FIELD[t] === p.key || (t === "property_check_result" && p.key === "check_who");
      const valuesKnown = main && (p.options ?? []).some((o) => catalogKeys.has(`${t}/${o.value}`) || p.key === "check_who");
      out.push({
        ...base, tier: `${parent}${p.key}（${p.label}）`, pickerKey: p.key, kind: p.kind, options: (p.options ?? []).map((o) => o.value),
        recommend: PICKER_RECOMMEND[`${t}.${p.key}`] ?? NONE,
        brainKnows: valuesKnown ? "catalog" : catalogButtons.has(t) ? "button" : "no",
      });
    }
    // 2026-12-11 作業員G: 【物件確認した→物件について】の中の選び肢（aix-check-about・画面 AixModal の実物・12/10 竹内さん）は AIX_PICKERS に無く地図に出なかった
    //   （入居日について about_move_in も）。check_pattern の値として選ぶ物と、入居日について の現況を行にする（ブレインは場面の証拠か on の時だけ値を知る＝button）
    if (t === "property_check_result") {
      out.push({ ...base, tier: "物件について › about_choice（物件について の中の選び肢＝check_pattern の値・画面）", pickerKey: "about_choice", kind: "choice",
        options: [...ABOUT_MAIN_CHOICES, ...ABOUT_OTHER_CHOICES].map((c) => c.key), recommend: NONE, brainKnows: "button" });
      out.push({ ...base, tier: `check_pattern=${MOVEIN_ABOUT_CHECK_PATTERN} › about_move_in_status（入居日について の現況）`, pickerKey: "about_move_in_status", kind: "choice",
        options: [...ABOUT_MOVE_IN_STATUSES], recommend: NONE, brainKnows: "button" });
    }
  }
  for (const [k, r] of Object.entries(PICKER_RECOMMEND)) {
    if (!k.startsWith("ui:")) continue;
    const t = "property_check_result", rec = AIX_RECORDS[t];
    out.push({ aixType: t, button: AIX_PICKERS[t].button, tier: `check_who=${k.includes("daihyo") ? "daihyo" : "owner"} › ${k.slice(3)}（画面だけ）`, pickerKey: k, kind: "choice", options: ["initial_cost", "other"],
      generates: AIX_PICKERS[t].textType, records: rec.records, ledger: rec.ledger, material: rec.material, recommend: r, brainKnows: "no" });
  }
  return out;
}

/** 抜けの一覧（2）: ブレインが知らない選び肢・おすすめが決め打ち（regex か、メニューからは regex）・生成の中身が材料に無い選び肢 */
export function aixMapGaps(rows: ReadonlyArray<AixMapRow> = aixMapRows()): { brainUnknown: string[]; regexRecommend: string[]; notInMaterial: string[] } {
  const id = (r: AixMapRow) => `${r.aixType}.${r.pickerKey ?? "-"}`;
  const choiceLike = (r: AixMapRow) => r.kind === "choice" || r.kind === "multi" || r.kind === "bool";
  return {
    brainUnknown: rows.filter((r) => r.pickerKey && choiceLike(r) && r.brainKnows !== "catalog").map(id),
    regexRecommend: rows.filter((r) => r.recommend.source === "regex" || r.recommend.source === "brain_card_only").map((r) => `${id(r)}（${r.recommend.source}）`),
    notInMaterial: rows.filter((r) => r.pickerKey && choiceLike(r) && /材料に無い|picker_choices だけ|出ない|記録が無い/.test(r.material) && r.brainKnows !== "catalog").map(id),
  };
}

// ─── 3. 地図をブレインの材料に1行で渡す形の案（BRAIN_AIX_PICKER_MAP・既定 off・brain-core に行は足さない）───
//   2026-12-11 作業員G: 呼ぶ所を配線した＝aix-picker-map-brain.catalogBlockWithPickerMap（brain-core の一覧の呼び出しの差し替え・一覧の場面のボタンごとに1行・印 aix_picker_map）
//   案: 統括の指示書か catalogBlockForBrain の後ろに、そのボタンについて「子のピッカー（選ぶ値）と、おすすめが今どう決まっているか」を1行。
//   ブレインが check_pattern を出す時に子のピッカー（mgmt_cost_type 等）まで決められるようにし、画面の regex のおすすめを置き換える材料にする（L2 の直しの受け口）。
export function aixPickerMapOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("BRAIN_AIX_PICKER_MAP", env);
}
/** 1つのボタンの1行（子のピッカーの値の並び・おすすめの元）。off・行が無い時は "" */
export function aixPickerMapLine(aixType: string, env?: Record<string, string | undefined>): string {
  if (!aixPickerMapOn(env)) return "";
  const rows0 = aixMapRows().filter((r) => r.aixType === aixType && r.pickerKey && !r.pickerKey.startsWith("ui:") && r.options.length && r.brainKnows !== "catalog");
  // 2026-12-11 作業員G: 物件について の選び肢（入居日について 等）を先頭に（8行で切れても届くように・12/10 の外れ＝入居日を聞かれて初期費用）
  const rows = [...rows0.filter((r) => r.pickerKey!.startsWith("about_")), ...rows0.filter((r) => !r.pickerKey!.startsWith("about_"))];
  if (!rows.length) return "";
  const subs = rows.slice(0, 8).map((r) => `${r.tier.replace(/（[^）]*）$/, "")}=${r.options.slice(0, r.pickerKey === "about_choice" ? 13 : 6).join("/")}`);
  return `${AIX_PICKER_MAP_HEAD}${aixType}】${subs.join("｜")}（画面のおすすめは会話の正規表現＝あなたの読みを優先させるため、分かる時は値まで書く）`.slice(0, 600);
}
