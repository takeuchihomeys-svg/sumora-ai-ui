// app/lib/aix-field-prefill.ts — AIX の欄（退去予定日・入居可能日・待ち合わせの日時・貸主からの報酬の金額）を開いた時に先に入れる（純関数・DB/LLM なし）
//
// 2026-12-10 作業員D（竹内さん 12/10 P1「反映できるところは基本的に反映できるように 今AIXでも無駄に入力する部分が多くあるので その点もかいぜんする」）。
//   対象の物件（aix-target-property.ts）と同じ形: 欄ごとに出どころを上から見て、根拠が無ければ空（null）。こちらの送った文だけでは決めない。
//   守る前の決め（2026-10-01 竹内「確認した要件以外は全てセット」・AixModal 1620 行の注）: 可否・入居可能日などの「人だけが知る事実」は
//   資料か記録に有る時だけ入れる（会話の文から推し量らない）。ここで使う出どころは全部「記録・資料」（自由な文を読まない）。
//
// 欄と出どころ（コードで確かめた・2026-12-10）:
//   ① 退去予定日  moveInVacateDate（確認した→管理会社→入居可能日・必須）／checkPropVacancyDates[i]（物件確認した・退去予定）／
//                 appMoveOutDate（申込の押し・退去予定）／aboutVacateDate（物件について・資料から入れ済み 1cff5e4f）
//       1. 物件の資料（image_read_ledgers の書き写し → aix-check-about.propertyAboutFacts.vacateDate・/api/aix/property-about-facts）
//          ※ 資料の物件名が対象の物件と同じ時だけ（matchedName）。違う物件の資料の値は入れない
//       2. 前の AIX の送信（aix_usage_logs.picker_choices.vacate_date・同じ物件の property_names・新しい順）
//   ② 入居可能日  moveInMonth＋moveInPeriod（確認した→管理会社→入居可能日・必須）／aboutTiming（物件について・資料から入れ済み）
//       1. 物件の資料（propertyAboutFacts.moveInTiming 例「2026/12下旬」→ 12月・下旬）
//       2. 前の AIX の送信（picker_choices.move_in_month・move_in_period・同じ物件）
//   ③ 待ち合わせの日時  meetingDate（例 6/22（月））＋meetingTime（HH:MM）（待ち合わせ場所）
//       1. 内覧の記録（customer-state.upcomingViewing・viewing_history／meeting_place／お客様がこちらの日時を受けた staff_meeting_text）
//          ※ 今は LLM（/api/aix/action extract_datetime）がこちらの文も含む全部の発言から読む＝こちらの文だけで決まり得る。記録がある時はそちらを先に
//   ④ 金額  costFeeYen（初期費用の説明→貸主からの報酬の円）
//       1. 送った物件の台帳（property_candidate_pools.candidates の rent・対象の物件と同じ1件）× costFeeLabel の月数（家賃1ヶ月分／半月分／2ヶ月分）
//       ※ 交渉後の家賃（mgmt_rent_negotiation）は人だけが知る結果なので入れない
//   ブレインの読み（last_brain_meta の turn_contract・ask_ledger）はこの4つの値を持たない（お客様の希望の入居時期は持つが、欄は物件の事実）。
//   ＝ L2 の材料の入口（pickerMaterialFromMeta）に寄せる物は対象の物件（brainPick）だけ。この4つは資料・記録の読み（下の FieldMaterial）
//
// 繋ぎ方（明朝）: 今夜の欄の順位（scripts/audit-aix-target-property.ts --fields・空で開いて人が入れた数）で FIELD_PREFILL_PLAN を並べ替え（planByRanking）、
//   上から1つずつ AixModal の applyPrefill に繋ぐ。スイッチ NEXT_PUBLIC_AIX_FIELD_PREFILL（既定 off）・今はどこからも呼ばない
import { propertyBaseName, type Prefilled } from "./aix-prefill";

export function aixFieldPrefillOn(v: string | undefined = typeof process !== "undefined" ? process.env.NEXT_PUBLIC_AIX_FIELD_PREFILL : undefined): boolean {
  return (v ?? "").trim().toLowerCase() === "on";
}

export type FieldKey = "vacateDate" | "moveInAvailable" | "meetingDateTime" | "landlordFeeYen"
  | "vacateDateOther" | "roomNo" | "followupPropertyName" | "viewingArea" | "appRoomChoices" | "sendKeyword"
  | "lifeline" | "mgmtPetParking" | "checkEndedRoom";

/** 欄の一覧（AixModal の状態の名前・記録の鍵・出どころの順）。ranking の鍵は audit の欄の名前 */
/** wired＝AixModal につないだ（スイッチの下）／plan＝材料はあるがまだつながない */
export const FIELD_PREFILL_PLAN: ReadonlyArray<{ key: FieldKey; aix: string; fields: string[]; rankKeys: string[]; sources: string[]; wire: string; status: "wired" | "plan" }> = [
  { key: "vacateDate", aix: "物件確認した→管理会社→入居可能日", status: "wired", fields: ["moveInVacateDate"], rankKeys: ["property_check_result.vacate_date"],
    sources: ["物件の資料（property-about-facts・物件名が同じ時だけ）", "前の AIX の送信（picker_choices.vacate_date）"], wire: "AixModal の about の useEffect と同じ所で mgmt_move_in にも property-about-facts を読み、applyPrefill(\"moveInVacateDate\")" },
  { key: "moveInAvailable", aix: "物件確認した→管理会社→入居可能日", status: "wired", fields: ["moveInMonth", "moveInPeriod"], rankKeys: ["property_check_result.move_in_month", "property_check_result.move_in_period"],
    sources: ["物件の資料（moveInTiming）", "前の AIX の送信（picker_choices.move_in_month・move_in_period）"], wire: "同上・applyPrefill(\"moveInMonth\")＋旬は空の時だけ setMoveInPeriod" },
  { key: "meetingDateTime", aix: "待ち合わせ場所", status: "wired", fields: ["meetingDate", "meetingTime"], rankKeys: ["meeting_place.meeting_date"],
    sources: ["内覧の記録（upcomingViewing）"], wire: "extract_datetime の fetch の前に記録を見る（入ったら LLM を呼ばない）" },
  { key: "landlordFeeYen", aix: "初期費用を説明", status: "plan", fields: ["costFeeYen"], rankKeys: ["cost_explain.fee_label"] /* 円は記録に無い（landlord_fee_yen は本文の側）＝報酬の形で送った数で代える */,
    sources: ["送った物件の台帳の家賃 × 月数"], wire: "costFeeLabel が決まった時に applyPrefill(\"costFeeYen\")（月数を変えたら空の時だけ入れ直す）" },
  // 2026-12-10 作業員D（統括役の頼み・ほかの AIX へ広げる）: 材料がコードの中にある欄（まだつながない）
  { key: "vacateDateOther", aix: "物件確認した（退去予定）／申込へ（退去予定）", status: "plan", fields: ["checkPropVacancyDates[i]", "appMoveOutDate"], rankKeys: [] /* 記録に無い */,
    sources: ["物件の資料（property-about-facts・その欄の物件名で・名前が同じ時だけ）", "前の AIX の送信（同じ1物件の vacate_date）"],
    wire: "checkPropNames[i]／appPropertyName が入った時にその名前で property-about-facts を読み prefillVacateDate（target をその欄の物件名に）。物件確認した は今『送信時に画像から自動読み取り』＝空で開く" },
  { key: "roomNo", aix: "物件について／物件確認した（他社独占・入居可能日）", status: "plan", fields: ["aboutRoomNo", "exclusiveRoomNo", "moveInRoomNo"], rankKeys: [],
    sources: ["対象の物件の号室（aix-target-property の値の「〇号室」・ブレインの今の物件の roomNo）"],
    wire: "物件名の欄に入れた時に、同じ値の号室を号室の欄へ（prefillRoomNo）。今は物件名の欄に号室ごと入る／資料の画像の読みでだけ号室が入る" },
  { key: "followupPropertyName", aix: "見積書送る（物件探し継続確認）", status: "plan", fields: ["followupPropertyName"], rankKeys: [],
    sources: ["対象の物件（aix-target-property）"], wire: "namePrefill の applyPrefill の並びに estimate_sheet を足す" },
  { key: "viewingArea", aix: "内覧調整", status: "plan", fields: ["viewingInviteArea"], rankKeys: [],
    sources: ["送った物件の台帳の最寄り駅・区（candidate-facts の station／ward・対象の物件と同じ1件）"],
    wire: "viewingPropertyName が入った時に prefillViewingArea（移動時間の枠の計算にも効く）" },
  { key: "appRoomChoices", aix: "申込へ（候補の号室）", status: "plan", fields: ["appRoomChoices"], rankKeys: [],
    sources: ["送った物件の台帳（同じ建物で送った号室・2部屋以上の時だけ）"],
    wire: "appPropertyName に号室が無い時だけ prefillRoomChoices" },
  { key: "sendKeyword", aix: "物件ピックアップした（キーワード）", status: "plan", fields: ["sendKeyword"], rankKeys: [] /* send_keyword は別の列 */,
    sources: ["お客様の条件の行（property_customers.preferences・こだわり）"],
    wire: "開いた時に prefillSendKeyword（条件の行の言葉をそのまま3つまで・こちらで作らない）" },
  // 2026-12-10 作業員D（統括役の頼み・材料の側から作る）: 資料の読み（aix-check-about.propertyAboutFacts）に欄を足した物
  { key: "lifeline", aix: "物件確認した→管理会社→ライフライン", status: "plan", fields: ["lifelineDesignation", "lifelineContacts"], rankKeys: ["property_check_result.lifeline_designation"],
    sources: ["物件の資料（propertyAboutFacts.lifeline・「指定業者」「電気・ガスは指定」「プロパン＋会社名」の行だけ・物件名が同じ時だけ）"],
    wire: "property-about-facts の読む条件に mgmt_lifeline を足し（スイッチの下）、prefillLifeline で 指定あり と会社名（資料の字のまま）を入れる。指定なしは資料に書いてある時だけ" },
  { key: "mgmtPetParking", aix: "物件確認した→管理会社→ペット飼育／駐車場", status: "plan", fields: ["mgmtPetPolicy", "mgmtPetCondition", "mgmtParkingAvailability", "mgmtParkingVacancy", "mgmtParkingFee"],
    rankKeys: ["property_check_result.pet_policy", "property_check_result.parking"],
    sources: ["物件の資料（物件について と同じ propertyAboutFacts.pet・parking・物件名が同じ時だけ）"],
    wire: "property-about-facts の読む条件に mgmt_pet・mgmt_parking を足し（スイッチの下）、prefillPetParking の値を about と同じ applyPrefill へ" },
  // 2026-12-10 作業員D（竹内さん 12/10 19:15・提案 07f16c38）: 別の部屋が募集してた の募集終了だったお部屋（NEXT_PUBLIC_CHECK_ALT_ASSIST 既定 off）
  { key: "checkEndedRoom", aix: "物件確認した→別の部屋が募集してた", status: "wired", fields: ["checkEndedFloor", "checkEndedUnit"], rankKeys: ["property_check_result.ended_floor"],
    sources: ["会話（直近12通・お客様が送った物件の号室／スタッフの確認の約束の文・結果を送った後は読まない）"], wire: "AixModal の useEffect で欄が空の時だけ endedRoomFromConversation（check-alt-room.ts）。生成の側も欄が空なら同じ読みを使う" },
];

/** 材料が無い欄（2026-12-10 作業員D・コードで確かめた）。staff_only＝人だけが知る情報（AIX で入れるのが正しい・先入れしない）／needs_material＝材料を足せば入る */
export const AIX_FIELDS_WITHOUT_MATERIAL: ReadonlyArray<{ aix: string; field: string; kind: "staff_only" | "needs_material"; why: string }> = [
  { aix: "物件確認した（家賃の交渉）", field: "rentAfter", kind: "staff_only", why: "交渉の結果は管理会社に聞いた人だけが知る" },
  { aix: "物件確認した（お部屋止め）", field: "roomHoldReason", kind: "staff_only", why: "管理会社の答え" },
  { aix: "物件確認した（床の色）", field: "floorColor・floorColorNote", kind: "staff_only", why: "管理会社・現地で確かめた結果（資料に書かれない事が多い）" },
  { aix: "物件確認した（入居者の条件）", field: "occupantCondition", kind: "staff_only", why: "管理会社の答え" },
  // 2026-12-10 作業員D（竹内さん 12/10 19:15）: 募集終了だったお部屋は会話（お客様が送った物件・確認の約束）から読める → FIELD_PREFILL_PLAN の checkEndedRoom へ移した。
  //   代わりの部屋は欄が空なら生成の側が資料の画像から階を読む（CHECK_ALT_TAKEUCHI_FORM）。欄は読めない時の為に残す
  { aix: "物件確認した（別の部屋が募集してた）", field: "checkAltUnit", kind: "needs_material", why: "代わりの部屋は今確かめた結果。資料の画像に階・号室があれば生成の側で読む（check-alt-room.ts・読めない時は入力）" },
  { aix: "物件確認した（募集号室について）", field: "vacancyRows", kind: "staff_only", why: "今の募集一覧を見た結果（画面の注にも『見たとおりに入力・AI は使わない』）。資料の部屋一覧は古い事がある" },
  { aix: "物件確認した（近隣の月極駐車場）", field: "nearbyParkingName・Distance・Fee", kind: "staff_only", why: "スタッフが調べた近くの駐車場" },
  { aix: "物件確認した（室内の写真）", field: "interiorPhotoUrl", kind: "staff_only", why: "撮影した・もらった写真" },
  { aix: "物件確認した（共通）", field: "checkStaffNote・inputText", kind: "staff_only", why: "確かめた内容そのもの" },
  { aix: "見積書送る", field: "estimateCampaign", kind: "needs_material", why: "資料の書き写しにフリーレント・キャンペーンの行があれば読める。ただし 9/18 の決め『中身はスタッフの言葉をそのまま』＝入れるなら資料の字のままで竹内さんに確かめる" },
  { aix: "物件ピックアップした", field: "editableCalendarSlots", kind: "staff_only", why: "スタッフの空き予定（カレンダーから入れ済み）" },
  { aix: "物件オススメ", field: "situationNote", kind: "staff_only", why: "スタッフの一言" },
];

/** 今夜の欄の順位（鍵→空で開いて人が入れた数）で並べ替える。順位に無い欄は後ろ（元の順） */
export function planByRanking(ranking: Readonly<Record<string, number>>): FieldKey[] {
  const score = (p: (typeof FIELD_PREFILL_PLAN)[number]) => p.rankKeys.reduce((s, k) => s + (ranking[k] ?? 0), 0);
  return [...FIELD_PREFILL_PLAN].map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.p.key);
}

const squash = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/[　\s]+/g, "").toLowerCase();
/** 同じ建物か（名前の基の片方がもう片方を含む・3字以上） */
export function sameBuilding(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = squash(propertyBaseName(a)); const y = squash(propertyBaseName(b));
  return x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x));
}
const roomOf = (s: string | null | undefined): string | null => String(s ?? "").normalize("NFKC").match(/([0-9A-Za-z\-]{1,6})\s*号室?\s*$/)?.[1]?.replace(/^0+/, "") ?? null;
/** 同じ物件か（建物が同じで、両方に号室があれば号室も同じ） */
export function sameProperty(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!sameBuilding(a, b)) return false;
  const ra = roomOf(a); const rb = roomOf(b);
  return !ra || !rb || ra === rb;
}

export type PrevAixSend = { at: string; aixType: string; propertyNames: ReadonlyArray<string>; choices: Readonly<Record<string, unknown>> | null };
export type DocFacts = { vacateDate: string | null; moveInTiming: string | null; /** 資料の物件名が対象の物件と同じだった（property-about-facts の source.matchedName） */ matchedName: boolean };
export type ViewingRecord = { ymd: string | null; time: string | null; name: string | null; source: "viewing_history" | "meeting_place" | "customer_accepted" | "staff_meeting_text" };
export type FieldMaterial = {
  /** 対象の物件（aix-target-property の値・欄に入っている物件名） */
  target: string | null;
  doc?: DocFacts | null;
  prevSends?: ReadonlyArray<PrevAixSend>;
  viewing?: ViewingRecord | null;
  sentLedger?: ReadonlyArray<{ name: string; rent: number | null }>;
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** 同じ物件の前の AIX の送信で、その鍵に値がある一番新しい物 */
function prevChoice(m: FieldMaterial, key: string): { value: string; at: string } | null {
  if (!m.target) return null;
  const sends = [...(m.prevSends ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const s of sends) {
    const v = str(s.choices?.[key]);
    if (!v) continue;
    // 1件だけ送った時だけ（複数の物件をまとめた送信の値はどの物件の物か決まらない）
    if (s.propertyNames.length === 1 && sameProperty(s.propertyNames[0], m.target)) return { value: v, at: s.at };
  }
  return null;
}

/** ① 退去予定日 */
export function prefillVacateDate(m: FieldMaterial): Prefilled<string> | null {
  if (!m.target) return null;
  const d = m.doc;
  if (d?.matchedName && str(d.vacateDate)) return { value: str(d.vacateDate), source: "material", reason: "物件の資料の退去予定" };
  const p = prevChoice(m, "vacate_date");
  return p ? { value: p.value, source: "aix_history", reason: "前に送った AIX の退去予定日（同じ物件）" } : null;
}

const PERIODS = ["上旬", "中旬", "下旬"] as const;
export type MoveInAvailable = { month: string; period: (typeof PERIODS)[number] | null };
/** 「2026/12下旬」「12月中旬」「2027年1月上旬予定」→ 12月・下旬。即入居・相談などは読まない（null） */
export function parseMoveInTiming(t: string | null | undefined): MoveInAvailable | null {
  const s = String(t ?? "").normalize("NFKC");
  const m = s.match(/(?:\d{4}\s*[\/年.-]\s*)?(\d{1,2})\s*月?\s*(上旬|中旬|下旬|初旬|末)?/);
  if (!m || !/[\/年月]/.test(s)) return null;
  const mo = Number(m[1]);
  if (!(mo >= 1 && mo <= 12)) return null;
  const pr = m[2] === "初旬" ? "上旬" : m[2] === "末" ? "下旬" : (m[2] as MoveInAvailable["period"] | undefined) ?? null;
  return { month: `${mo}月`, period: pr };
}
/** ② 入居可能日（月＋旬） */
export function prefillMoveInAvailable(m: FieldMaterial): Prefilled<MoveInAvailable> | null {
  if (!m.target) return null;
  const d = m.doc;
  const fromDoc = d?.matchedName ? parseMoveInTiming(d.moveInTiming) : null;
  if (fromDoc) return { value: fromDoc, source: "material", reason: "物件の資料の入居可能時期" };
  const mo = prevChoice(m, "move_in_month");
  if (!mo) return null;
  const pr = prevChoice(m, "move_in_period");
  const period = (PERIODS as readonly string[]).includes(pr?.value ?? "") && pr!.at === mo.at ? (pr!.value as MoveInAvailable["period"]) : null;
  const month = /月$/.test(mo.value) ? mo.value : `${mo.value}月`;
  return { value: { month, period }, source: "aix_history", reason: "前に送った AIX の入居可能日（同じ物件）" };
}

const WD = ["日", "月", "火", "水", "木", "金", "土"];
/** ③ 待ち合わせの日時（meetingDate「6/22（月）」・meetingTime「14:00」） */
export function prefillMeetingDateTime(m: FieldMaterial): Prefilled<{ date: string; time: string | null }> | null {
  const v = m.viewing;
  if (!v?.ymd || !/^\d{4}-\d{2}-\d{2}$/.test(v.ymd)) return null;
  // 物件が分かっていて、対象の物件と違う内覧の記録は入れない
  if (m.target && v.name && !sameBuilding(v.name, m.target)) return null;
  const [y, mo, d] = v.ymd.split("-").map(Number);
  const wd = WD[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  const time = v.time && /^\d{1,2}:\d{2}$/.test(v.time.trim()) ? v.time.trim().padStart(5, "0") : null;
  return { value: { date: `${mo}/${d}（${wd}）`, time }, source: "viewing_record", reason: v.source === "staff_meeting_text" ? "内覧の記録（お客様がこちらの日時を受けた）" : "内覧の記録" };
}

/** 「家賃1ヶ月分」→1・「家賃半月分」→0.5・「家賃2ヶ月分」→2。読めない時 null */
export function feeMonthsOf(label: string | null | undefined): number | null {
  const s = String(label ?? "").normalize("NFKC");
  if (/半月/.test(s)) return 0.5;
  const m = s.match(/(\d+(?:\.\d+)?)\s*[ヶヵケか箇カ]?月/);
  return m ? Number(m[1]) : null;
}
/** ④ 貸主からの報酬の円（送った物件の台帳の家賃 × 月数） */
export function prefillLandlordFeeYen(m: FieldMaterial, feeLabel: string | null | undefined): Prefilled<string> | null {
  if (!m.target) return null;
  const months = feeMonthsOf(feeLabel);
  if (!months) return null;
  const hits = (m.sentLedger ?? []).filter((r) => sameProperty(r.name, m.target) && typeof r.rent === "number" && r.rent > 10000);
  const rents = [...new Set(hits.map((r) => r.rent as number))];
  if (rents.length !== 1) return null; // 無い・割れる時は入れない
  const yen = Math.round(rents[0] * months);
  return { value: yen.toLocaleString("ja-JP"), source: "sent_ledger", reason: `送った物件の家賃 ${rents[0].toLocaleString("ja-JP")}円 × ${months}ヶ月` };
}

/** 物件名の「〇号室」から号室（無ければ null） */
/** 号室の欄（物件名の欄に入れた対象の物件の「〇号室」・出どころは物件名と同じ） */
export function prefillRoomNo(target: Prefilled<string> | null | undefined): Prefilled<string> | null {
  const r = roomOf(target?.value);
  return target && r ? { value: r, source: target.source, reason: `${target.reason}の号室` } : null;
}

export type LedgerPlace = { name: string; station?: string | null; ward?: string | null };
/** 内覧のエリア（送った物件の台帳の最寄り駅→区・対象の物件と同じ1件だけ） */
export function prefillViewingArea(target: string | null | undefined, ledger: ReadonlyArray<LedgerPlace>): Prefilled<string> | null {
  if (!target) return null;
  const hits = ledger.filter((r) => sameBuilding(r.name, target));
  const vals = [...new Set(hits.map((r) => (r.station ?? "").trim() || (r.ward ?? "").trim()).filter(Boolean))];
  return vals.length === 1 ? { value: vals[0], source: "sent_ledger", reason: "送った物件の最寄り駅・区" } : null;
}

/** 申込の候補の号室（同じ建物で送った号室・2部屋以上の時だけ「・」で） */
export function prefillRoomChoices(target: string | null | undefined, sentNames: ReadonlyArray<string>): Prefilled<string> | null {
  if (!target || roomOf(target)) return null;
  const rooms = [...new Set(sentNames.filter((n) => sameBuilding(n, target)).map(roomOf).filter((x): x is string => !!x))];
  return rooms.length >= 2 ? { value: rooms.slice(0, 6).join("・"), source: "sent_ledger", reason: "同じ建物で送った号室" } : null;
}

/** 物件ピックアップした のキーワード（お客様の条件の行のこだわりをそのまま3つまで） */
export function prefillSendKeyword(preferences: ReadonlyArray<string> | string | null | undefined): Prefilled<string> | null {
  const list = (Array.isArray(preferences) ? preferences : String(preferences ?? "").split(/[、,・\n]/)).map((x) => String(x).trim()).filter((x) => x && x.length <= 20);
  const uniq = [...new Set(list)].slice(0, 3);
  return uniq.length ? { value: uniq.join("・"), source: "conditions", reason: "お客様の登録の条件（こだわり）" } : null;
}

/** 資料の読みのうちライフライン・ペット・駐車場（aix-check-about.PropertyAboutFacts の一部・画面の束に関数を持ち込まない形） */
export type DocLifePetParking = {
  lifeline?: { designation: "指定あり" | "指定なし"; contacts: string[] } | null;
  pet?: { policy: "可" | "不可" | "相談可"; condition: string | null } | null;
  parking?: { availability: "あり" | "なし"; vacancy: "空きあり" | "空きなし" | null; fee: string | null } | null;
  /** 資料の物件名が対象の物件と同じだった */
  matchedName: boolean;
};

/** ライフライン（指定の有無・会社名は資料の字のまま）。資料の物件名が違う・読めない時は空 */
export function prefillLifeline(doc: DocLifePetParking | null | undefined): Prefilled<{ designation: "指定あり" | "指定なし"; contacts: string }> | null {
  const ll = doc?.matchedName ? doc.lifeline : null;
  if (!ll) return null;
  return { value: { designation: ll.designation, contacts: ll.contacts.join("\n") }, source: "material", reason: "物件の資料のライフライン" };
}

/** 管理会社の確認の側のペット・駐車場（物件について と同じ資料の読み）。資料の物件名が違う時は空 */
export function prefillPetParking(doc: DocLifePetParking | null | undefined): { pet: Prefilled<{ policy: "可" | "不可" | "相談可"; condition: string | null }> | null; parking: Prefilled<{ availability: "あり" | "なし"; vacancy: "空きあり" | "空きなし" | null; fee: string | null }> | null } {
  if (!doc?.matchedName) return { pet: null, parking: null };
  return {
    pet: doc.pet ? { value: doc.pet, source: "material", reason: "物件の資料のペットの条件" } : null,
    parking: doc.parking ? { value: doc.parking, source: "material", reason: "物件の資料の駐車場" } : null,
  };
}
