// app/lib/sent-props-text.ts
// ブレインに注入する【すでに送付済みの物件】の組み立て（純関数・brain-core.ts から切り出し）。
//
// 2026-09-24 竹内「これで送ったのとかも判断できる。どれ物件ピックアップで送ったか物件オススメで送ったかもわかる」:
//   ・お客様に送った行 → 画像の行 → グループに共有のみの行 の順に並べる（物件名＋号室の重複除けがこの順で効くので、送った事実が勝つ）
//   ・見出しの件数はお客様に送った件数。共有のみは同じブロックの下に「▼グループに共有のみ（お客様には未送付）」で並べる
//   ・「絶対に再提案しない」は両方に効く文のまま（抑止の範囲は変えない）
//   ・🌟オススメ・📤ピックアップの印は channel から（sent_properties の channel と sent_image_properties の source の両方）
import { jstMD } from "@/app/lib/jst-date";
import { rowChannel } from "@/app/lib/sent-delivery";
import { stagedOnGlobal } from "@/app/lib/staged-global";

export type SentProp = {
  property_name: string; room_no: string; sent_at: string; rent: number | null;
  recruitment_status: string | null; applicant_rank: number | null; customer_reaction: string | null;
  /** 画像から読み取って記録した物の経路（sent_image_properties.source） */
  sent_via?: string | null;
  /** 送った経路（pickup / recommendation …） */
  channel?: string | null;
  source?: string | null;
  /** グループに共有しただけ（お客様には未送付） */
  shared_only?: boolean;
  /** 2026-10-24: この物件で送った画像の URL（同じ物件の行をまとめる・資料の読み取り image_details を引く鍵） */
  image_urls?: string[];
  /** 2026-10-24: 送った資料の読み取りの現況・退去予定・入居可能日・内覧可能日（BRAIN_SENT_SHEET_VACANCY=on の時だけ brain-core が入れる） */
  sheet_vacancy?: string | null;
  /** 2026-11-19 作業員L: 送った資料の画像の読み（sent_image_properties.facts）の短い1行（SENT_IMAGE_FACTS_TO_BRAIN=on の時だけ） */
  sheet_facts?: string | null;
  /** 2026-11-13 作業員16（ref_resolve の材料・REF_RESOLVE=on の時だけ brain-core が入れる）: 何回目の送信の束か（1始まり）と、その束の何件目か */
  bundle_no?: number | null;
  bundle_pos?: number | null;
  /** 送ったのはどちらか（ours＝こちらが送った・この一覧は全部 ours。持ち込みは ref-resolve の RefBrought で別に持つ） */
  sent_by?: "ours" | null;
  /** その物件で送った御見積書の初期費用（aix_usage_logs の estimate_sheet の本文から）と、見積の号室（作業員1 と決めた形） */
  estimate_initial_cost?: number | null;
  estimate_room_no?: string | null;
};

// ── 2026-11-13 束の番号と見積の初期費用（ref_resolve の材料・既定 off） ─────────────────────────────
/** 送った時刻の並びで束に分ける（前の行から gapMin 分以内は同じ束）。付けた束の数を返す。共有のみは付けない */
export function attachBundles(props: SentProp[], gapMin = 10): number {
  const own = props.filter((p) => !p.shared_only && Number.isFinite(Date.parse(p.sent_at))).sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at));
  let no = 0, pos = 0, prev = -Infinity;
  for (const p of own) {
    const t = Date.parse(p.sent_at);
    if (t - prev > gapMin * 60_000) { no++; pos = 0; }
    pos++; prev = t;
    p.bundle_no = no; p.bundle_pos = pos; p.sent_by = "ours";
  }
  return no;
}
export type EstimateRec = { property_name: string; room_no: string | null; initial_cost: number; at: string };
/** 見積の記録（estimate_records の property_name・room_no・initial_cost_yen・created_at・統括役の決め 11/13: AIX の本文から拾うのはやめた）→ EstimateRec。初期費用の無い行は拾わない */
export function estimatesFromRecords(rows: ReadonlyArray<{ property_name?: string | null; room_no?: string | null; initial_cost_yen?: number | string | null; created_at?: string | null }>): EstimateRec[] {
  return rows.flatMap((r) => {
    const name = String(r.property_name ?? "").trim();
    const cost = typeof r.initial_cost_yen === "number" ? r.initial_cost_yen : Number(String(r.initial_cost_yen ?? "").replace(/[,，円]/g, ""));
    if (!name || !Number.isFinite(cost) || cost <= 0) return [];
    const room = String(r.room_no ?? "").normalize("NFKC").replace(/号室?$/, "").trim();
    return [{ property_name: name, room_no: room || null, initial_cost: cost, at: r.created_at ?? "" }];
  });
}
const roomKey = (r: string | null | undefined) => String(r ?? "").normalize("NFKC").replace(/号室?$/, "").trim();
/** 送った物件の行に、同じ物件（名前が同じ・号室が同じか見積に号室が無い）の一番新しい見積の初期費用を付ける。付けた数を返す */
export function attachEstimates(props: SentProp[], ests: ReadonlyArray<EstimateRec>): number {
  let n = 0;
  for (const p of props) {
    if (p.shared_only) continue;
    const hit = ests.filter((e) => e.property_name === p.property_name && (!e.room_no || !p.room_no || roomKey(e.room_no) === roomKey(p.room_no))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    if (hit) { p.estimate_initial_cost = hit.initial_cost; p.estimate_room_no = hit.room_no; n++; }
  }
  return n;
}

type CustomerRow = { property_name: string | null; room_no: string | null; sent_at: string | null; rent?: number | null; recruitment_status?: string | null; applicant_rank?: number | null; customer_reaction?: string | null; source?: string | null; channel?: string | null; image_url?: string | null };
type ImageRow = { property_name: string | null; room_no: string | null; created_at: string | null; source: string | null; channel?: string | null; facts?: Record<string, unknown> | null; image_url?: string | null };
// ── 2026-11-19 作業員L（毎朝の穴の割り当て 11/19「901号室の礼金（SUUMO との違い）」等）: 送った資料の画像の読み（sent_image_properties.facts）の中身 ──
//   facts には家賃・管理費・敷金・礼金・間取り・面積・築年・駅・徒歩・現況が入っているのに、ブレインの【すでに送付済みの物件】には名前と号室しか渡っていなかった
//   （材料はあるのに受け取っていない）。SENT_IMAGE_FACTS_TO_BRAIN=on（既定 off）の時だけ、送った物件の行に「送った資料の読み取り」として足す。
// 2026-11-21 作業員L: 試験 L1120-sipfacts-a/b で確かな悪化0（4/4問×2・合格1→2）→ 統括役の判断で既定 on（SENT_IMAGE_FACTS_TO_BRAIN=off で止まる）
export const sentImageFactsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.SENT_IMAGE_FACTS_TO_BRAIN ?? "").trim().toLowerCase() !== "off";
const yen = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? `${n.toLocaleString()}円` : null; };
const mon = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? (n === 0 ? "0" : `${n}ヶ月`) : null; };
/** facts → 短い1行（無い物は書かない・推測しない） */
export function sentImageFactsLine(f: Record<string, unknown> | null | undefined): string | null {
  if (!f || typeof f !== "object") return null;
  const parts = [
    yen(f.rent) ? `家賃${yen(f.rent)}` : "",
    yen(f.admin_fee_yen) ? `管理費${yen(f.admin_fee_yen)}` : "",
    f.deposit_months != null ? `敷金${mon(f.deposit_months)}` : yen(f.deposit_yen) ? `敷金${yen(f.deposit_yen)}` : "",
    f.key_money_months != null ? `礼金${mon(f.key_money_months)}` : f.key_money_yen != null ? `礼金${Number(f.key_money_yen) === 0 ? "0" : yen(f.key_money_yen) ?? ""}` : "",
    typeof f.floor_plan === "string" && f.floor_plan ? f.floor_plan : "",
    // 2026-12-10 作業員D（統括役の決め・竹内さんの決め bbab5041／bdf42e9d「画像で読んだ帖数は文に書かない・判定にだけ使う」）:
    //   画像で読んだ部屋ごとの帖数（facts.rooms・rooms_facts）はこの1行に入れない。この1行はブレインと書き手の材料（sheet_facts）で、
    //   読んだ帖数を文から外す出口の守りが無い（rec-jo-ledger は物件オススメの1通目だけ・既定 off）＝文に漏れる道になる。守りができてから渡す。
    //   旧: rooms_facts.label か rooms を「洋室6帖・LDK10帖」で入れていた（IMAGE_READ_ROOMS が off の間は rooms が無く、今の答えは同じ）
    Number(f.area_sqm) > 0 ? `${f.area_sqm}㎡` : "",
    typeof f.building_age === "number" || typeof f.built_ym === "string" ? `築${f.built_ym ?? `${f.building_age}年`}` : "",
    typeof f.station === "string" && f.station ? `${f.station}${Number(f.walk_minutes) > 0 ? `徒歩${f.walk_minutes}分` : ""}` : "",
    typeof f.status === "string" && f.status ? `現況:${f.status}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join("・").slice(0, 160) : null;
}
type SharedRow = { property_name: string | null; room_no: string | null; sent_at: string | null; rent?: number | null };

const RECRUIT_LABEL: Record<string, string> = { open: "募集中", move_out_planned: "退去予定", occupied: "入居中", closed: "募集終了" };
const REACTION_LABEL: Record<string, string> = { interested: "興味あり", rejected: "見送り", no_response: "反応なし" };

// ── 2026-10-24 送った資料の現況（q053 型・P0「材料が届いていない」） ─────────────────────────────
// 送った資料の画像の読み取り（image_details.lines）には「現況: 退去予定」「退去予定: 9/30」「入居可能日: 相談」が入っているのに
//   （直近60日・お客様に送った画像 1,933枚のうち現況の行 1,206枚）、ブレインに渡る送った物件の行は sent_properties.recruitment_status だけで
//   状態が入っていたのは 512枚（退去予定 106枚 対 読み取りでは 241枚）。読み取りに現況が有るのに台帳が空の行 857・送った後3日以内に
//   お客様が内覧・入居の時期に触れた番 149（42会話）。→ 読み取りの行（sheet-vacancy.alignVacancyLines で欄どおりに整えた物）をそのまま載せる。
//   字は変えない（決めつけない）。資料は送った時点の物＝日付を付ける。戻す: BRAIN_SENT_SHEET_VACANCY（既定 off）
//   2026-10-27 竹内さん「オススメで」から既定 on（Claude q053・q156×2 悪化0・DeepSeek で q053/q054/q184 が良くなった）。止める: BRAIN_SENT_SHEET_VACANCY=off
// ── 2026-12-21 W2（統括役の頼み・①材料が届いていない 12/09〜19 の 54f412ce@12-10）: 画像だけで記録された送った資料の現況の読み ──
//   送った物件の現況・入居可能日（sheet_vacancy）は sent_properties.image_url の読み（image_details）からだけ引いていた。
//   物件確認した・見積書の AIX では、sent_properties の行の image_url が見積書の画像か空で、資料の画像は sent_image_properties にだけ結ばれる
//   （30日: 物件確認した の AIX の行 121 のうち資料の画像が結ばれていない 95・資料の現況の読みがその物件で1枚も届かない画像 45・64会話）。
//   実物: 資料に「入居可能日: 2026/12下旬」があるのに、お客様の「1月入居で間に合うか」にブレインは move_in_date が無いと書き、管理会社に確かめる約束をした（竹内さんは「間に合います」）。
//   SENT_IMAGE_SHEET_URLS（既定 off・段の表）: sent_image_properties の image_url も読み、同じ物件の資料の URL に足す（読む表・行は増やさない・現況の1行は今と同じ形）。
export const sentImageSheetUrlsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("SENT_IMAGE_SHEET_URLS", env);
/** brain-core の sent_image_properties の select（facts は SENT_IMAGE_FACTS_TO_BRAIN・image_url は SENT_IMAGE_SHEET_URLS かつ BRAIN_SENT_SHEET_VACANCY の時だけ） */
export function sentImagePropsSelect(factsOn: boolean, env?: Record<string, string | undefined>): string {
  return "property_name, room_no, created_at, source, channel" + (factsOn ? ", facts" : "") + (sentImageSheetUrlsOn(env) && sentSheetVacancyOn(env ?? process.env) ? ", image_url" : "");
}
export function sentSheetVacancyOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.BRAIN_SENT_SHEET_VACANCY ?? "").trim().toLowerCase() !== "off";
}
const SHEET_VAC_LABELS = ["現況", "退去予定", "入居可能日", "内覧可能日"] as const;
/** 読み取りの行から現況・退去予定・入居可能日・内覧可能日を拾って1行に（見出しごとに最初の1つ・各30字まで）。無ければ null */
export function sheetVacancyNote(lines: unknown): string | null {
  if (!Array.isArray(lines)) return null;
  const got = new Map<string, string>();
  for (const raw of lines) {
    const l = String(raw ?? "").replace(/\s+/g, " ").trim();
    const m = l.match(/^(現況|退去予定|入居可能日|内覧可能日)\s*[:：]\s*(.+)$/);
    if (!m || got.has(m[1])) continue;
    const v = m[2].trim().slice(0, 30);
    if (v) got.set(m[1], v);
  }
  if (!got.size) return null;
  return SHEET_VAC_LABELS.filter((k) => got.has(k)).map((k) => `${k} ${got.get(k)}`).join("・");
}
/** 送った物件ごとに、その物件で送った画像の読み取りから現況の1行を付ける（同じ物件の画像が複数なら、現況の行がある方）。付けた数を返す */
export function attachSheetVacancy(props: SentProp[], linesByUrl: ReadonlyMap<string, unknown>): number {
  let n = 0;
  for (const p of props) {
    if (p.shared_only) continue;
    for (const u of p.image_urls ?? []) {
      const note = sheetVacancyNote(linesByUrl.get(u));
      if (note) { p.sheet_vacancy = note; n++; break; }
    }
  }
  return n;
}

export function buildSentProps(input: { customerRows: CustomerRow[]; imageRows: ImageRow[]; sharedRows: SharedRow[]; imageFacts?: boolean }): SentProp[] {
  const seen = new Set<string>();
  const out: SentProp[] = [];
  const add = (p: SentProp) => {
    const name = (p.property_name ?? "").trim();
    if (!name) return;
    const key = `${name}|${(p.room_no ?? "").trim()}`;
    if (seen.has(key)) {
      // 2026-10-24: 同じ物件の別の画像（資料と見積書など）の URL はまとめておく（資料の読み取りを引く鍵）
      const ex = out.find((o) => `${o.property_name}|${o.room_no}` === key);
      for (const u of p.image_urls ?? []) if (ex && !(ex.image_urls ?? []).includes(u)) ex.image_urls = [...(ex.image_urls ?? []), u];
      // 2026-11-19 作業員L: 同じ物件の資料の読み取りは、無ければ足す（項目の多い方を残す）
      if (ex && p.sheet_facts && (!ex.sheet_facts || p.sheet_facts.length > ex.sheet_facts.length)) ex.sheet_facts = p.sheet_facts;
      return;
    }
    seen.add(key);
    out.push({ ...p, property_name: name, room_no: (p.room_no ?? "").trim() });
  };
  // 2026-09-20: property_customer_id と conversation_id の両方で引くので、同じ物件が2行来ることがある（先頭＝新しい方を残す）
  for (const p of input.customerRows) {
    add({
      property_name: p.property_name ?? "", room_no: p.room_no ?? "", sent_at: p.sent_at ?? "", rent: p.rent ?? null,
      recruitment_status: p.recruitment_status ?? null, applicant_rank: p.applicant_rank ?? null, customer_reaction: p.customer_reaction ?? null,
      source: p.source ?? null, channel: rowChannel({ channel: p.channel ?? null, source: p.source ?? null }),
      ...(p.image_url ? { image_urls: [p.image_url] } : {}),
    });
  }
  // 2026-09-20 竹内（物件把握の監査）: 画像だけで送った物件（送信時の読み取り）を足す。既に sent_properties にある物件は重複させない
  for (const p of input.imageRows) {
    add({
      property_name: p.property_name ?? "", room_no: p.room_no ?? "", sent_at: p.created_at ?? "", rent: null,
      recruitment_status: null, applicant_rank: null, customer_reaction: null,
      sent_via: p.source ?? null, channel: rowChannel({ channel: p.channel ?? null, source: p.source }),
      ...(input.imageFacts ? { sheet_facts: sentImageFactsLine(p.facts) } : {}),
      ...(p.image_url ? { image_urls: [p.image_url] } : {}), // 2026-12-21 W2（SENT_IMAGE_SHEET_URLS）: 画像だけの記録の資料も現況の読みを引く鍵に（image_url は sentImagePropsSelect が on の時だけ読む＝off は今と同じ）
    });
  }
  // 共有のみ（グループに出しただけ）。再提案の抑止は効かせたまま、見出しを分けて出す
  //   共有の行は号室が殆ど無い（0.1%）ので、号室なしの共有の行は同じ建物をお客様に送っていれば出さない
  //   （「YUMAテスト荘 101 を送付」と「YUMAテスト荘 共有のみ・未送付」が並んで食い違わないように）
  const sentNames = new Set(out.map((p) => p.property_name));
  for (const p of input.sharedRows) {
    if (!(p.room_no ?? "").trim() && sentNames.has((p.property_name ?? "").trim())) continue;
    add({
      property_name: p.property_name ?? "", room_no: p.room_no ?? "", sent_at: p.sent_at ?? "", rent: p.rent ?? null,
      recruitment_status: null, applicant_rank: null, customer_reaction: null, channel: "extension_group", shared_only: true,
    });
  }
  return out;
}

// ── 2026-11-15 作業員L（現状把握の物差し・統括役の頼み1）: 送った物件の件数の切れ ─────────────────────────────
//   試験の答案 258番（竹内さん本人の番）で、材料の【すでに送付済みの物件（N件）】が DB の件数と食い違う番が 26（例 DB 30件 → 18件）。
//   元は brain-core の取得の上限 20件（新しい順）→ 号室の重複除けで 18〜19件に減る所。食い違いの番は本質の道の外れが 65%（持っていた番 29%）。
//   SENT_PROPS_FULL=on: 取得を SENT_PROPS_FULL_LIMIT 件まで広げ、見出しの件数は全部の件数、詳しい行は新しい順に SENT_PROPS_DETAIL_N 件・
//   それより前は「名前 号室（送った日）」だけの短い1行にまとめる（再提案しないの範囲は全部に効く）。既定 off。
// 2026-11-15 統括役の決め（①）: count＝取得を広げて見出しの件数だけ全部の件数にする（詳しい行は新しい順に20件のまま・それより前の行は出さない）。
//   on＝count＋「それより前に送った物件」の1行（16問×3回で q057・q112 が悪化＝試験の版）。既定 off。
export type SentPropsFullMode = "off" | "count" | "on";
export const sentPropsFullMode = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): SentPropsFullMode => { const v = (env.SENT_PROPS_FULL ?? "count").trim().toLowerCase(); return v === "on" || v === "count" ? v : "off"; };
// 2026-11-18 作業員L: count を既定に（戻す SENT_PROPS_FULL=off）。試験 L1115-sitm-off → L1115-sitm-spcount（16問・3回の過半数・DeepSeek）で悪くなった問題 0・
//   q057・q092 を5回ずつ（L1118-r5-count）: q057 道 3/5→4/5・本質 3→4・依頼 0/5→3/5、q092 道 0/5→1/5。on（それより前の行も出す）は q057・q112 が悪化＝試験の版のまま
/** 取得を広げるか（count と on） */
export const sentPropsFullOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => sentPropsFullMode(env) !== "off";
export const SENT_PROPS_FULL_LIMIT = 80;
export const SENT_PROPS_DETAIL_N = 20;

export function buildSentPropsText(sentProps: SentProp[], opts: { detailN?: number; olderLine?: boolean } = {}): string {
  if (sentProps.length === 0) return "";
  // 2026-09-20 竹内「どの物件をお客さんにたいしてオススメしたのか分かるように」→ 内覧・見積の相手を取り違えない
  const recommendedProps = sentProps.filter((p) => !p.shared_only && p.channel === "recommendation");
  const deliveredProps = sentProps.filter((p) => !p.shared_only);
  const sharedOnlyProps = sentProps.filter((p) => p.shared_only);
  const line = (p: SentProp) => {
    const facts = [
      p.rent != null ? `家賃${p.rent.toLocaleString()}円` : "",
      p.recruitment_status ? `募集状況:${RECRUIT_LABEL[p.recruitment_status] ?? p.recruitment_status}` : "",
      p.applicant_rank != null ? `${p.applicant_rank}番手` : "",
      p.customer_reaction ? `顧客反応:${REACTION_LABEL[p.customer_reaction] ?? p.customer_reaction}` : "",
      p.sheet_vacancy ? `送った資料（${jstMD(p.sent_at)}時点）の${p.sheet_vacancy}` : "",
      p.sheet_facts ? `送った資料の読み取り（${p.sheet_facts}）` : "",
      p.bundle_no != null && p.bundle_pos != null ? `${p.bundle_no}回目の送信の${p.bundle_pos}件目` : "",
      p.estimate_initial_cost != null ? `御見積書の初期費用${p.estimate_initial_cost.toLocaleString()}円${p.estimate_room_no && roomKey(p.estimate_room_no) !== roomKey(p.room_no) ? `（見積は${p.estimate_room_no}号室）` : ""}` : "",
    ].filter(Boolean).join("・");
    if (p.shared_only) return `- ${p.property_name} ${p.room_no}（${jstMD(p.sent_at)} グループに共有のみ・お客様には未送付${facts ? `・${facts}` : ""}）`;
    const via = p.channel === "recommendation" ? "・🌟オススメで送付" : p.channel === "pickup" ? "・📤ピックアップで送付" : "";
    return `- ${p.property_name} ${p.room_no}（${jstMD(p.sent_at)}送付${facts ? `・${facts}` : ""}${via}）`;
  };
  const sharedBlock = sharedOnlyProps.length > 0
    ? `${deliveredProps.length > 0 ? "\n" : ""}▼グループに共有のみ（お客様には未送付・再提案は避ける）\n${sharedOnlyProps.map(line).join("\n")}`
    : "";
  // 2026-09-26 段3（切り替え）: 旧「内覧・見積・申込の話はこのお部屋が相手になる（別の物件にすり替えない）」は、
  //   お客様が自分で見つけた物件（SUUMO の URL・画像）や、後から名前を出した別のお部屋の内覧・見積の話まで、推した物件に寄せる入口になり得た
  //   （設計知見「1つの物件へのとらわれは…」の (c)・害は小）。お客様がどのお部屋か言っていない時だけの既定にする
  const recNote = recommendedProps.length > 0
    ? `\n※このうち **${recommendedProps.map((p) => `${p.property_name} ${p.room_no}`.trim()).join("・")}** は AIX【物件オススメ】で推した物件。内覧・見積・申込の話でお客様がどのお部屋か言っていない時は、このお部屋が相手の第一候補（お客様が名前・URL・画像で別のお部屋を指している時は、そのお部屋が相手）。`
    : "";
  // 2026-10-24: 資料の現況を載せた時だけ読み方を1行（字は送った時点の資料・今の空きはスタッフの確認が正）
  const sheetNote = deliveredProps.some((p) => p.sheet_vacancy)
    ? `\n※「送った資料の現況」は送った時点の資料の字（今の空きはスタッフの確認が正）。空室＝内覧の日程をすぐ組める／退去予定＝退去予定日・入居可能日が書いてあればその日以降、日付が無い・相談ならいつから見られるかはスタッフが確かめる事。`
    : "";
  // SENT_PROPS_FULL: 新しい順に detailN 件は詳しい行・それより前は短い1行（件数は全部）
  const byNew = opts.detailN ? [...deliveredProps].sort((a, b) => (Date.parse(b.sent_at) || 0) - (Date.parse(a.sent_at) || 0)) : deliveredProps;
  const detail = opts.detailN ? byNew.slice(0, opts.detailN) : byNew;
  const older = opts.detailN ? byNew.slice(opts.detailN) : [];
  // 2026-11-15 試験 q057（本質の道 3→1）の後: 前は「名前と号室と送った日だけ・再提案しない」を足していた。下の「※上記の物件は絶対に再提案しない」と重なるので名前だけの形に
  const olderLine = older.length && opts.olderLine !== false ? `\n▼それより前に送った物件（${older.length}件）: ${older.map((p) => `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}（${jstMD(p.sent_at)}）`).join("、")}` : "";
  return `\n【すでに送付済みの物件（${deliveredProps.length}件）】\n${detail.map(line).join("\n")}${olderLine}${sharedBlock}${recNote}${sheetNote}\n※上記の物件は絶対に再提案しないこと（顧客が明示的に再リクエストした場合を除く。例外: 顧客が申込→落選した物件と同一マンションの別号室が新規募集された場合は、最優先で提案し申込訴求すること。申込経験のある建物は建物の印象・共用部・立地を把握済みのため内覧スキップ可能）。property_send・property_recommendation の候補から必ず除外すること。`;
}
