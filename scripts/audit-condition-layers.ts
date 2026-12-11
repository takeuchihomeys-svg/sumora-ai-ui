// scripts/audit-condition-layers.ts — 条件の各欄が層のどこで落ちる・ずれるかを目で読む／数える（読むだけ・DB に書かない・LLM なし）
//
// 2026-12-11 作業員F（統括役 12/11・竹内さん「他のも読みとりが弱い部分把握する ちゃんとブレインによる把握ができているのかもあわせて 徹底的に分析する」）
//   層: ①お客様の文 ②読みの要約（ai_summary_json.requirements）③検索の欄（property_customers の列・condition_tiers）
//       ④駅・エリアの展開（desired_area の駅の並び・other_requests の頭の元の言葉）⑤拡張に渡る条件（GET ?id= が返す列＝③と同じ列・batch の鍵に無い欄は落ちる）
//       ⑥ブレインの把握（conversations.last_brain_meta の要約・condition_change_type・reply_direction）
//   昼は --limit=25 の目読み（軽い）。夜（22時〜8時）に --days=45 --count で全件の数え。
//   伏せ: お客様の文は maskPII＋「〇〇さん/様」を伏せる。会話 id は頭8字だけ。
import { createClient } from "@supabase/supabase-js";
import { maskPII } from "../app/lib/pii-mask";
import { isTestConversation } from "../app/lib/test-conversations";
import { readAreaPhrases } from "../app/lib/area-phrases";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "14"));
const LIMIT = Number(arg("limit", "25"));
const ALL_IDS = arg("all-ids", "").split(",").filter(Boolean);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const mask = (s: string | null | undefined) => maskPII(String(s ?? "").replace(/[^\s、。！!？?]{1,8}(さん|様|くん|ちゃん)/g, "〇〇$1"));
// 条件の手がかりのある文だけ（目読みの量を絞る）
const HINT_RE = /駅|線|区|市|町|万|円|LDK|DK|[0-9]K|ワンルーム|㎡|平米|帖|畳|築|徒歩|分|階|ペット|犬|猫|初期|敷|礼|入居|引越|引っ越|月|自転車|車|通勤|乗り換|駐車|バス|トイレ|洗面|オートロック|宅配|ネット|日当|南向|角部屋|NG|嫌|避け/;

const COLS = "id, desired_area, area_mode, commute_station, commute_minutes, rent_min, rent_max, floor_plan, floor_area_min, floor_area_max, building_age, walk_minutes, floor_min, pet, initial_cost_limit, preferences, move_in_time, other_requests, ng_points, ai_summary_json, condition_tiers, updated_at, created_at";

// ---- --count（夜だけ）: 欄×層の切れ目を全件で数える ----
const POST_APPLY = new Set(["applying", "application", "screening", "contract", "closed_won", "closed_lost", "moved_in"]);
const LAYOUT_OK_RE = /^[\s0-9０-９LDKSRＬＤＫＳワンルーム、・,，/／〜~\-以上下程度]+$/i;
const AREA_PHRASE_RE = /\d+\s*分|km|ｋｍ|圏内|出やすい|行きやすい|通いやすい|方面|まで|あたり|付近|周辺|エリア|沿い/;
const EQUIP_WORDS = ["バストイレ別", "風呂トイレ別", "独立洗面", "オートロック", "2口", "二口", "宅配", "室内洗濯", "エアコン", "駐車場", "駐輪", "インターネット", "ネット無料", "浴室乾燥", "追い焚き", "WIC", "ウォークイン", "対面キッチン"];
const nrm = (s: unknown) => String(s ?? "").normalize("NFKC");
// 2026-12-11 作業員F（直す順5の目読みで誤検知を割った後）: 設備は言い換えをそろえて比べる（バス・トイレ別＝バストイレ別・浴乾＝浴室乾燥・二口ガスコンロ＝2口 ほか）
const eqn = (s: unknown) => nrm(s).replace(/[\s・、,()（）]/g, "").replace(/お?風呂/g, "バス").replace(/バスと/g, "バス").replace(/浴乾/g, "浴室乾燥").replace(/二口/g, "2口").replace(/ガスコンロ|IHコンロ|コンロ/g, "").replace(/洗面所|洗面台/g, "洗面").replace(/追焚き?|追い炊き|追炊き/g, "追い焚き").replace(/ウォークインクローゼット|ウォークイン/g, "WIC");
// ---- 別の角度で照らす（純関数・2026-12-11 作業員F）: (a) 列 (b) お客様の生の言葉 (c) スタッフが条件として受けた言い方 ----
const RENT_UP_RE = /([0-9]+(?:\.[0-9]+)?)\s*万\s*円?\s*(?:以内|まで|以下)/;
const NOT_RENT_CTX_RE = /初期費用|敷金|礼金|保証金|仲介|見積|年収|月収|貯金|駐車場代|共益費のみ/;
const LAYOUT_SYM_G = /[1-5]\s*(?:SLDK|SDK|LDK|DK|K|R)|ワンルーム/gi;
const STAFF_COND_CTX_RE = /条件|お探し|探して|探させ|承知|かしこまり|了解|でお探し/;
const TRAIN_KINDS = new Set(["ride_minutes", "one_ride", "transfer1", "stops", "line", "loop", "between"]);
const symsOf = (s: string) => [...new Set((nrm(s).match(LAYOUT_SYM_G) ?? []).map((x) => x.replace(/\s+/g, "").toUpperCase()))];
type Msg = { text: string | null; created_at: string };
/** 割れた所の型（同じ人に複数あり得る）。(b) は最後に言った値・(c) は条件の文脈の最後の値 */
export function angleSplits(p: Record<string, unknown>, cust: ReadonlyArray<Msg>, staff: ReadonlyArray<Msg>): string[] {
  const out: string[] = [];
  const newest = (ms: ReadonlyArray<Msg>, ok: (t: string) => boolean) => [...ms].filter((m) => ok(nrm(m.text))).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  const condMsg = (t: string) => !NOT_COND_MSG_RE.test(t) && !/https?:\/\//.test(t);
  // 通勤の手段: (b) は自転車・車・徒歩の分なのに (a) の読みは電車（電車の型の読みがあり、自転車・車の読みが無い）か commute_minutes
  const custText = cust.map((m) => nrm(m.text)).filter(condMsg).join("\n");
  const means = /(自転車|チャリ|バイク|原付|車で|徒歩で|歩いて)[^\n]{0,15}\d+\s*分|\d+\s*分[^\n]{0,10}(自転車|チャリ|バイク|原付|車|歩いて)/.test(custText);
  if (means) {
    const other = String(p.other_requests ?? "").split(/\r?\n/).find((l) => l.startsWith("エリアの元の言い方: "))?.slice("エリアの元の言い方: ".length) ?? String(p.desired_area ?? "");
    const hits = readAreaPhrases(other);
    if ((hits.some((h) => TRAIN_KINDS.has(h.kind)) || p.commute_minutes) && !hits.some((h) => h.kind === "bike" || h.kind === "car")) out.push("通勤の手段: (b)は自転車・車・徒歩の分／(a)は電車の読み・通勤の分");
  }
  // 家賃の上限
  const rentOf = (t: string) => { const m = RENT_UP_RE.exec(t); return m && !NOT_RENT_CTX_RE.test(t) ? Math.round(Number(m[1]) * 10000) : null; };
  const rentMax = Number(p.rent_max ?? 0) || null;
  const bRent = newest(cust, (t) => condMsg(t) && rentOf(t) != null);
  if (bRent && rentMax && Math.abs((rentOf(nrm(bRent.text)) ?? 0) - rentMax) >= 5000) out.push("家賃の上限: (b)の最後の言い方≠(a)rent_max");
  const cRent = newest(staff, (t) => STAFF_COND_CTX_RE.test(t) && rentOf(t) != null);
  if (cRent && rentMax && Math.abs((rentOf(nrm(cRent.text)) ?? 0) - rentMax) >= 5000) out.push("家賃の上限: (c)スタッフが受けた言い方≠(a)rent_max");
  // 間取りの記号: (b)/(c) に出た記号が (a) floor_plan に無い（(a) が空の時は ②→③ の型で数えるので見ない）
  const fp = symsOf(String(p.floor_plan ?? ""));
  if (fp.length) {
    const bLay = newest(cust, (t) => condMsg(t) && /間取り|希望|がいい|が良い|以上|探して/.test(t) && symsOf(t).length > 0);
    if (bLay && symsOf(nrm(bLay.text)).some((s) => !fp.includes(s))) out.push("間取り: (b)の記号が(a)floor_plan に無い");
    const cLay = newest(staff, (t) => STAFF_COND_CTX_RE.test(t) && symsOf(t).length > 0);
    if (cLay && symsOf(nrm(cLay.text)).some((s) => !fp.includes(s))) out.push("間取り: (c)スタッフが受けた記号が(a)floor_plan に無い");
  }
  return out;
}
// 古い恐れの数えから外す発言: 画像の読み・申込の書類・特定の物件への質問（号室・この部屋・？・ですか）
const NOT_COND_MSG_RE = /^\[(画像|スタンプ|動画|ファイル)\]|記入欄|緊急連絡|生年月日|号室|この(お)?部屋|その(お)?部屋|[?？]|ですか|ますか|でしょうか/;
type Cnt = { n: number; ex: string[] };
const STEP = Number(arg("step", "25")); const PAUSE_MS = Number(arg("pause", "3000"));
async function countMode(since: string, until: string, histSince: string) {
  const pageAll = async <T,>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
    const out: T[] = []; for (let a = 0; ; a += 1000) { const { data, error } = await q(a, a + 999); if (error) throw new Error(error.message); out.push(...(data ?? [])); if (!data || data.length < 1000) break; } return out;
  };
  const convs = (await pageAll<{ id: string; property_customer_id: string; status: string | null }>((a, b) => sb.from("conversations").select("id, property_customer_id, status").not("property_customer_id", "is", null).gte("updated_at", since).lt("updated_at", until).order("id").range(a, b)))
    .filter((c) => !isTestConversation(c.id));
  const C: Record<string, Cnt> = {};
  const hit = (k: string, conv: string) => { const c = (C[k] ??= { n: 0, ex: [] }); c.n++; c.ex.push(conv.slice(0, 8)); };
  let people = 0, pre = 0;
  for (let i = 0; i < convs.length; i += STEP) {
    const chunk = convs.slice(i, i + STEP);
    if (i) await new Promise((r) => setTimeout(r, PAUSE_MS)); const t0q = Date.now();
    const { data: pcs } = await sb.from("property_customers").select(COLS + ", town_names, exclusion_areas, desired_area_note").in("id", chunk.map((c) => c.property_customer_id));
    const byId = new Map((pcs ?? []).map((p) => [String((p as unknown as { id: string }).id), p as unknown as Record<string, unknown>]));
    const { data: hist } = await sb.from("property_condition_history").select("property_customer_id, created_at").in("property_customer_id", chunk.map((c) => c.property_customer_id)).gte("created_at", histSince).limit(3000);
    const lastWrite = new Map<string, number>(); for (const h0 of hist ?? []) { const t = Date.parse(h0.created_at); if (t > (lastWrite.get(h0.property_customer_id) ?? 0)) lastWrite.set(h0.property_customer_id, t); }
    const { data: msgs } = await sb.from("messages").select("conversation_id, text, created_at").in("conversation_id", chunk.map((c) => c.id)).eq("sender", "customer").gte("created_at", histSince).order("created_at", { ascending: false }).limit(800);
    const msgBy = new Map<string, Array<{ text: string | null; created_at: string }>>(); for (const m of msgs ?? []) msgBy.set(m.conversation_id, [...(msgBy.get(m.conversation_id) ?? []), m]);
    // (c) スタッフが条件として受けた言い方（2026-12-11 作業員F・別の角度で照らす）
    const { data: smsgs } = await sb.from("messages").select("conversation_id, text, created_at").in("conversation_id", chunk.map((c) => c.id)).eq("sender", "staff").gte("created_at", histSince).order("created_at", { ascending: false }).limit(800);
    const staffBy = new Map<string, Array<{ text: string | null; created_at: string }>>(); for (const m of smsgs ?? []) staffBy.set(m.conversation_id, [...(staffBy.get(m.conversation_id) ?? []), m]);
    for (const c of chunk) {
      const p = byId.get(c.property_customer_id); if (!p) continue;
      people++; const isPre = !POST_APPLY.has(String(c.status ?? "")); if (isPre) pre++;
      const tag = (k: string) => hit(`${isPre ? "前" : "後"}|${k}`, c.id);
      const req = nrm(((p.ai_summary_json as { requirements?: string[] } | null)?.requirements ?? []).join(" / "));
      const prefs = nrm(p.preferences) + " " + nrm(p.other_requests);
      const cust = (msgBy.get(c.id) ?? []).filter((m) => !/記入欄|緊急連絡|生年月日/.test(m.text ?? ""));
      const custText = nrm(cust.map((m) => m.text).join("\n"));
      // ②に値があるのに③が空
      if (/\d+(\.\d+)?万/.test(req) && p.rent_max == null) tag("家賃:②あり③空");
      if (/[1-4]\s*(LDK|DK|K)|ワンルーム/i.test(req) && !p.floor_plan) tag("間取り:②あり③空");
      if (/築(浅|\d+年)|新築/.test(req) && p.building_age == null) tag("築年:②あり③空");
      if (/徒歩\s*\d+\s*分/.test(req) && p.walk_minutes == null) tag("駅徒歩:②あり③空");
      if (/\d+\s*階以上/.test(req) && p.floor_min == null) tag("階:②あり③空(floor_min)");
      if (/ペット|犬|猫/.test(req) && !/不可|なし|無し/.test(req) && p.pet !== true) tag("ペット:②あり③pet列が true でない（一括の検索に効かない）");
      if (/初期費用.{0,8}\d+万/.test(req) && p.initial_cost_limit == null) tag("初期費用:②あり③空");
      if (/(\d+月|年内|すぐ|即|来月|今月)/.test(req) && /入居|引越|引っ越/.test(req) && !p.move_in_time) tag("入居時期:②あり③空");
      for (const w of EQUIP_WORDS) if (eqn(w) && eqn(req).includes(eqn(w)) && !eqn(prefs + " " + nrm(p.ng_points)).includes(eqn(w))) { tag("設備:②あり③（希望・その他）に無い"); break; }
      if (/(駅|区|市|町)/.test(req) && !p.desired_area) tag("地域:②あり③空");
      // ③の値の形
      if (p.floor_plan && !LAYOUT_OK_RE.test(nrm(p.floor_plan))) tag("間取り:③に文（検索の値にならない恐れ）");
      if (p.desired_area && AREA_PHRASE_RE.test(nrm(p.desired_area))) tag("地域:③に駅に展開していない言い方");
      if (p.desired_area && /\d+\s*階|階の(お)?部屋|号室/.test(nrm(p.desired_area))) tag("地域:③に階・部屋の情報が混ざる"); // 2026-12-11 8590144d「4階のお部屋・11階のお部屋」
      // 通勤の手段（列なし）
      const means = custText.match(/(自転車|チャリ|バイク|原付|車で|徒歩で|歩いて)[^\n]{0,15}\d+\s*分|\d+\s*分[^\n]{0,10}(自転車|チャリ|バイク|原付|車|歩いて)/);
      if (means) { tag("通勤:①に電車以外の手段の分（手段を持つ列が無い）"); if (p.commute_station && p.commute_minutes) tag("通勤:①が電車以外なのに③ commute_* に分（電車の分として広げる恐れ）"); }
      // ---- 別の角度で照らす（2026-12-11 作業員F・竹内さん 12/11 昼「いろんな角度でりかいできていないのか」）----
      //   (a) 決定論の読み（列）／(b) お客様の生の言葉／(c) スタッフが条件として受けた言い方 を並べ、割れた所を型にする
      {
        const angles = angleSplits(p, cust, staffBy.get(c.id) ?? []);
        for (const k of angles) tag(`角度:${k}`);
      }
      // ⑤一括の鍵に無い欄（③に値がある人数）
      for (const [k, v] of [["広さ", p.floor_area_min ?? p.floor_area_max], ["階(floor_min)", p.floor_min], ["初期費用", p.initial_cost_limit], ["入居時期", p.move_in_time], ["希望(preferences)", p.preferences], ["NG", p.ng_points]] as const)
        if (v != null && String(v).trim()) tag(`⑤一括の鍵に無い:${k}`);
      if (/共益費込|管理費込/.test(req + prefs)) tag("⑤管理費込み:列が無く文だけ");
      // ⑥ブレインの顧客条件に無い欄
      for (const [k, v] of [["floor_min", p.floor_min], ["town_names", (p.town_names as unknown[] | null)?.length ? 1 : null], ["exclusion_areas", p.exclusion_areas], ["desired_area_note", p.desired_area_note]] as const)
        if (v != null && String(v).trim() && String(v) !== "[]") tag(`⑥ブレインの材料に無い:${k}`);
      if (p.ng_points && String(p.ng_points).trim()) tag("⑥ブレインの検索条件の欄に NG が無い");
      // ペット false: ブレインの材料は「ペット: 不可」（brain-core 2678・2959）・画面は「なし」・一括の検索は false を条件なし
      if (p.pet === false) {
        if (!/ペット|犬|猫|飼/.test(custText + req)) tag("ペット:③ false だがお客様は言っていない→⑥ブレインに『ペット: 不可』");
        else if (/ペット可|ペット飼|犬|猫|飼って|飼い/.test(custText + req) && !/ペット(は)?(不可|なし|無し|いない|飼ってない|飼っていない)/.test(custText + req)) tag("ペット:③ false だがお客様はペットを言った（誤りの恐れ）");
      }
      // 古い: 最後の条件の書き込みより後（1時間超）に条件の言葉の発言がある
      const lw = Math.max(lastWrite.get(c.property_customer_id) ?? 0, Date.parse(String(p.created_at ?? "")) || 0); // 作った時の書式の書き込みは履歴に残らない＝行の作成を下限に
      const late = cust.find((m) => Date.parse(m.created_at) > lw + 3600_000 && /\d+(\.\d+)?万|[1-4]\s*(LDK|DK|K)|ワンルーム|築|\d+階|ペット|駅|区で|エリア|徒歩\d+分/.test(nrm(m.text)) && !/https?:\/\//.test(m.text ?? "") && !NOT_COND_MSG_RE.test(nrm(m.text)));
      if (late) tag("古い恐れ:最後の条件の書き込みの後に条件の言葉の発言");
    }
    if (Date.now() - t0q > 20000) { console.error(`DB が重い（1塊 ${Date.now() - t0q}ms）→ 止めて夜に回す（${i + STEP}/${convs.length}）`); break; }
  }
  console.log(`条件の層の数え（窓 ${since.slice(5, 10)}〜${until.slice(5, 10)}（会話の更新）・物件の客に紐付く会話 ${people}・うち申込の前 ${pre}）`);
  const keys = Object.keys(C).sort((a, b) => a.slice(2).localeCompare(b.slice(2)) || a.localeCompare(b));
  for (const k of keys) console.log(`  ${k.padEnd(48)} ${String(C[k].n).padStart(4)}  例 ${(ALL_IDS.some((s) => k.includes(s)) ? C[k].ex : C[k].ex.slice(0, 3)).join(" ")}`); // --all-ids=古い恐れ,設備 で型の全員の id（目読みの対象を1人ずつ選ぶ）
}

(async () => {
  if (process.argv.includes("--count")) {
    const h0 = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
    // 昼（統括役 12/11 竹内さん「最優先」）: 7日の窓・小分け（STEP 件ずつ・間を空ける）。窓は --from-days（今から何日前まで）〜--days
    const FROM = Number(arg("from-days", "0")); await countMode(new Date(Date.now() - DAYS * 86400_000).toISOString(), new Date(Date.now() - FROM * 86400_000).toISOString(), new Date(Date.now() - (DAYS + 7) * 86400_000).toISOString());
    return;
  }
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date()));
  if (LIMIT > 40 && h >= 9 && h < 22) { console.error("昼（9〜22時）は40件まで"); process.exit(1); }
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
  const { data: convs, error: cerr } = await sb.from("conversations").select("id, property_customer_id, last_brain_meta, status")
    .not("property_customer_id", "is", null).gte("updated_at", since).order("updated_at", { ascending: false }).limit(LIMIT * 3);
  if (cerr) console.error(cerr.message);
  let n = 0;
  for (const c of convs ?? []) {
    if (n >= LIMIT || isTestConversation(c.id)) continue;
    const { data: pc } = await sb.from("property_customers").select(COLS).eq("id", c.property_customer_id).maybeSingle();
    if (!pc) continue;
    const { data: ms } = await sb.from("messages").select("text, created_at").eq("conversation_id", c.id).eq("sender", "customer").order("created_at", { ascending: false }).limit(60);
    const hints = (ms ?? []).filter((m) => HINT_RE.test(m.text ?? "") && !/^\[(画像|スタンプ|動画|ファイル)\]/.test(m.text ?? "") && !/記入欄|緊急連絡|生年月日|現住所|フリガナ|携帯番号|勤務先/.test(m.text ?? "")).slice(0, 6).reverse();
    if (!hints.length) continue;
    n++;
    const p = pc as Record<string, unknown>;
    const req = ((p.ai_summary_json as { requirements?: string[] } | null)?.requirements ?? []).join(" / ");
    const tiers = (p.condition_tiers as { tiers?: Array<Record<string, unknown>> } | null)?.tiers ?? [];
    const meta = (c.last_brain_meta ?? {}) as Record<string, unknown>;
    const mreq = ((meta.ai_summary_json as { requirements?: string[] } | null)?.requirements ?? []).join(" / ");
    console.log(`\n=== ${c.id.slice(0, 8)}（${c.status ?? "-"}・列の更新 ${String(p.updated_at).slice(5, 16)}）`);
    console.log(`①お客様: ${hints.map((m) => `[${m.created_at.slice(5, 10)}]${mask(m.text).replace(/\s+/g, " ").slice(0, 110)}`).join("\n          ")}`);
    console.log(`②要約: ${mask(req).slice(0, 200) || "-"}`);
    console.log(`③列: 地=${mask(String(p.desired_area ?? "")).slice(0, 80)}（${p.area_mode ?? "-"}）通勤=${p.commute_station ?? "-"}/${p.commute_minutes ?? "-"}分 家賃=${p.rent_min ?? ""}〜${p.rent_max ?? ""} 間=${p.floor_plan ?? "-"} 広=${p.floor_area_min ?? "-"}〜${p.floor_area_max ?? ""} 築=${p.building_age ?? "-"} 徒=${p.walk_minutes ?? "-"} 階=${p.floor_min ?? "-"} ペ=${p.pet ?? "-"} 初=${p.initial_cost_limit ?? "-"} 入=${mask(String(p.move_in_time ?? "-")).slice(0, 20)}`);
    console.log(`   好=${mask(String(p.preferences ?? "")).slice(0, 80)}｜他=${mask(String(p.other_requests ?? "")).replace(/\s+/g, " ").slice(0, 100)}｜NG=${mask(String(p.ng_points ?? "")).slice(0, 60)}`);
    console.log(`   段=${tiers.map((t) => `${t.rank}:${t.floor_plans ?? ""}/${t.rent_max ?? ""}/${t.floor_area_min ?? ""}${t.line ? "/" + String(t.line).slice(0, 30) : ""}`).join(" ｜ ").slice(0, 200) || "-"}`);
    console.log(`⑥ブレイン: 変更=${meta.condition_change_type ?? "-"} 要約=${mask(mreq).slice(0, 160) || "-"}｜方向=${mask(String(meta.reply_direction ?? "")).slice(0, 80)}`);
  }
  console.log(`\n目読み ${n}件（${DAYS}日・条件の手がかりのある文がある会話）`);
})().catch((e) => { console.error(e); process.exit(1); });
