// app/lib/property-facts-line.ts — AIX【物件オススメ】の材料に、この物件の資料から読めた事実を全部（話題ごと・決まった並び）1〜2行で渡す（純関数・LLM なし・DB なし）
//
// 2026-12-02 夜 作業員A（統括役の頼み・C の物差し audit-aix-pickup-text: 物件オススメの事実の載る率は全体 16%・appeal 15%）:
//   竹内さんの物件オススメの推し（appeal）は、物件の資料の事実を並べる（敷金礼金なし・築年・設備・帖数・駅徒歩・家賃と管理費）。
//   今の訴求の材料（recommend-appeal-points・RECOMMEND_APPEAL_POINTS）は「お客様の希望に合う強み」を1〜2点選ぶ形で、資料の事実の大半が材料に載らない。
//   ここは選ばずに「資料に有る事実」を話題ごとに並べるだけ（どれを書くかは文を書く側）。#479 の決まり（設備の言い換えは「あり」・「設置可」だけは付いている扱いにしない）は
//   話題の判定（recommendation-gaps.factTopics）にそのまま従う＝ここで新しく判定しない。
// ■ 決め
//   ・資料に値が無い話題は出さない（作らない）。数字は資料の値そのまま（factPhrase）。間取り図の画像で読んだ帖数は書かない（竹内さんの答え 12/02 午後）
//   ・1行に「・」を4つ以上並べない（入れない事＝詰め込んだ長い行）＝区切りは「、」、話題は「お金」「建物」「設備」の3行に分ける
//   ・スイッチ AIX_PROPERTY_FACTS_LINE（既定 off）
import { parseFactsFromText, type CandidateFacts } from "./candidate-facts";
import { factTopics, TOPIC_LABEL, type TopicKey } from "./recommendation-gaps";
import { factPhrase } from "./recommend-appeal-points";
import { stagedOn, STAGE_OFF, currentSwitchStage } from "./switch-stage";
import { counterKitchenValueWith } from "./counter-kitchen-image-judge";

type Env = Record<string, string | undefined>;
/**
 * 2026-12-02 夜 作業員A（統括役・竹内さん「画像の読みとも連携」・AIX_PROPERTY_FACTS_IMAGE 既定 off・AIX_PROPERTY_FACTS_LINE の上で）:
 *   売上サポの行の文字（summary_text・pdf_text）に無い設備を、AIX ツールが一度読んだ資料の画像の行（property_pickups.image_lines・カウンターキッチンの読み image_facts.counter_kitchen）から足す。
 *   新しい画像の読みは呼ばない（もう読んだ物だけ・費用0）。決め34〜38: 画像で読んだ帖数・㎡・金額は文の材料に出さない（参考だけ）＝画像から取るのは設備の言葉だけ
 *   （手元の照らし 12/02 夜: 画像の行の「ペット可…共益費3,000円増＋敷金1ヶ月要」を数字で読むと管理費・敷金を取り違える＝数字は取らない）。
 *   設備の判定は文字と同じ parseFactsFromText（#479: 言い換えは「あり」・「設置可」だけは付いている扱いにしない）。
 */
export const propertyFactsImageOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_PROPERTY_FACTS_IMAGE", env, STAGE_OFF);
/** 読んだ画像の行 → 設備の言葉だけ（数字は取らない） */
export function imageEquipmentOf(imageLines: unknown, imageFacts?: unknown, imageAnalysis?: unknown, env?: Env): string[] {
  const lines = Array.isArray(imageLines) ? imageLines.map((l) => String(l ?? "")).filter(Boolean) : [];
  const eq = lines.length ? (parseFactsFromText(lines.join("\n")).equipment ?? []) : [];
  // 2026-12-04 作業員A（COUNTER_KITCHEN_FROM_ANALYSIS 既定 off）: image_facts が決まっていない時は画像の分析の字（対面）も見る。有る時だけ言葉にする（壁付けは書かない）
  const ck = counterKitchenValueWith(imageFacts, imageAnalysis, env) === true ? ["カウンターキッチン"] : [];
  return [...new Set([...eq, ...ck].map((x) => String(x)).filter(Boolean))];
}
/** 行の事実に画像の設備を足した事実（行に有る物はそのまま・設備だけ和） */
export function withImageEquipment(c: CandidateFacts, imageEquip: ReadonlyArray<string>): CandidateFacts {
  if (!imageEquip.length) return c;
  const base = Array.isArray((c as { equipment?: unknown }).equipment) ? ((c as { equipment: string[] }).equipment) : [];
  return { ...c, equipment: [...new Set([...base, ...imageEquip])] } as CandidateFacts;
}
export const propertyFactsLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_PROPERTY_FACTS_LINE", env, STAGE_OFF);

const MONEY: TopicKey[] = ["rent", "zero_deposit", "free_rent", "low_initial"];
const BUILDING: TopicKey[] = ["layout", "spacious", "new_build", "floor2", "corner", "station_near", "pet"];
const EQUIP: TopicKey[] = ["bath_toilet", "washbasin", "laundry_in", "kitchen", "autolock", "delivery_box", "security", "bath_dryer", "reheating", "internet", "storage", "parking", "furnished", "sunny"];

/** この物件の事実（資料にある物だけ）を3行まで。何も無ければ "" */
export function propertyFactsLines(c: CandidateFacts | null | undefined): string {
  if (!c) return "";
  const yes = new Set(factTopics(c).yes);
  const phrase = (k: TopicKey): string | null => {
    // 2026-12-03 作業員A（C の指摘「建物: 2DK、40㎡の2DK」）: 広さの言い方（㎡の後ろに間取り）が出る時は、間取りだけの項目を重ねない
    if (k === "layout") return c.floor_plan && !(c.area_sqm != null) ? String(c.floor_plan) : null;
    if (k === "rent") return factPhrase("rent", c);
    if (k === "spacious" || k === "station_near" || k === "new_build" || k === "floor2") return factPhrase(k, c);
    return yes.has(k) ? (factPhrase(k, c) ?? TOPIC_LABEL[k]) : null;
  };
  const row = (label: string, keys: TopicKey[]) => {
    const bits = [...new Set(keys.map(phrase).filter((x): x is string => !!x))];
    return bits.length ? `${label}: ${bits.join("、")}` : "";
  };
  const lines = [row("お金", MONEY), row("建物", BUILDING), row("設備", EQUIP)].filter(Boolean);
  return lines.length ? `\n【この物件の資料の事実（資料に有る物だけ・どれを書くかは文の側）】\n${lines.join("\n")}` : "";
}

/**
 * 2026-12-03 作業員A（#476・統括役の決め・AIX_PROPERTY_FACTS_LEDGER 既定 off）:
 *   直近10日の物件オススメ 12件は全部「売上サポの行が無い送信」（画像を AIX の画面で付けた）で、資料の事実の行・訴求の材料が空だった。
 *   一方で、同じ押下の中で読む台帳（route の recLedgerPromise・費用はもう払っている）には設備の行が豊富にある。
 *   決め: ①取るのは設備の言葉だけ（帖数・㎡・金額は取らない＝決め34〜38・12/03「帖数は書かない」／名前・住所・号室も入れない）
 *         ②台帳の読みは今の1回だけ使う＝押下の時に読み終わっている時だけ（待たない・増える待ち0）
 *         ③売上サポの行がある時は今のまま（台帳で上書きしない） ④言い回しの指示は書かない（事実の行だけ）
 */
export const propertyFactsLedgerOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_PROPERTY_FACTS_LEDGER", env, STAGE_OFF);

const SETTLED = new WeakMap<object, { v: unknown }>();
/** 約束が済んだら値を覚える（待たずに「今もう済んでいるか」を見るため）。約束そのものを返す */
export function trackSettled<T>(p: Promise<T>): Promise<T> {
  p.then((v) => { SETTLED.set(p, { v }); }, () => { SETTLED.set(p, { v: null }); });
  return p;
}
/** 済んでいれば値、まだなら null（待たない） */
export function settledNow<T>(p: Promise<T> | null | undefined): T | null {
  if (!p) return null;
  const e = SETTLED.get(p);
  return e ? (e.v as T) : null;
}

/** 台帳（lines・写した文字）→ 設備の言葉だけの事実の行（数字・名前・住所は取らない） */
export function ledgerFactsNote(ledger: { lines?: unknown; transcript?: unknown } | null | undefined, hasPickupRow: boolean, env?: Env): string {
  if (!propertyFactsLedgerOn(env) || hasPickupRow || !ledger) return "";
  const lines = Array.isArray(ledger.lines) ? ledger.lines.map((l) => String(l ?? "")) : [];
  // 設備の行だけを読む（所在地・号室・金額の行は渡さない）
  const eqLines = lines.filter((l) => /^\s*(?:設備|室内設備|共用設備|その他設備|特徴|条件)\s*[:：]/.test(l));
  if (!eqLines.length) return "";
  // 資料の設備の言葉そのもの（竹内さんの推しは資料の言葉で並べる）。帖数・㎡・金額・年の付いた語、インフラの語は落とす
  const words: string[] = [];
  for (const l of eqLines) {
    // 「バス・トイレ別」は1つの言葉（中黒で割らない）
    for (const raw0 of l.replace(/^\s*[^:：]+[:：]/, "").replace(/バス・トイレ別/g, "バス〓トイレ別").split(/[、・,，/／|｜\s]+/)) {
      const raw = raw0.replace(/〓/g, "・");
      // 2026-12-03 作業員A（C の測り）: 括弧の中が修飾（独立・室内・追い焚き・カメラ付き 等）の時は前に付けて残す（「洗面台（独立）」→「独立洗面台」）。
      //   数・単位の付いた括弧（「（2口）」以外の帖・㎡・円）や長い説明は落とす。「洗髪洗面化粧台」は #479 の決め（独立洗面台はトイレと分かれている事も資料で確かめる）があるので読み替えない
      const w = raw.replace(/^(.+?)[（(]([^）)]{1,6})[）)]$/, (_m, head: string, mod: string) =>
        /^(?:独立|室内|室外|追い?焚き?|カメラ付き?|モニター付き?|TVモニター付き?|2口|3口|ガス|電気|IH|温水|シャワー|浴室|水洗|冷暖房)$/.test(mod.trim()) ? `${mod.trim()}${head}` : head)
        .replace(/[（(][^）)]*[）)]/g, "").trim();
      if (w.length < 2 || w.length > 15) continue;
      if (/\d+(?:\.\d+)?\s*(?:帖|畳|㎡|m2|円|万|年|ヶ月|か月)/.test(w)) continue;
      if (/^(?:水道|上水道|下水道|排水|水道公営|排水下水|都市ガス|プロパンガス|ガス無し|給湯|電気|放送|通信)$/.test(w)) continue;
      words.push(w);
    }
  }
  const parsed = parseFactsFromText(eqLines.join("\n")).equipment ?? [];
  const all = [...new Set([...parsed.map(String), ...words])].slice(0, 20);
  return all.length ? `\n【この物件の資料の事実（資料に有る物だけ・どれを書くかは文の側）】\n設備: ${all.join("、")}` : "";
}

/**
 * 2026-12-03 統括役「on の後の本番で ledger_facts が入った率を見る」: 生成の時に台帳の事実が載ったかの印（aix_generate_log.conditions_snapshot.ledger_facts）。
 *   言葉そのものは残さない（数だけ）。scripts/audit-ledger-facts-rate.ts が読む。
 *   state: off＝スイッチ off／pickup_row＝売上サポの行がある（台帳は使わない）／not_ready＝生成の時に台帳が読み終わっていない／no_equipment＝台帳に設備の言葉が無い／in＝載った
 */
/**
 * 2026-12-04 作業員A（統括役の夜の見回り・表で all なのに本番の押下で state=off の元を見分ける）: off の時は、その番の段階の入れ物の様子を一緒に残す。
 *   stage: null＝入れ物の外（enterSwitchStage を通っていない）／fellBack: true＝表の読みが時間切れ・失敗で env だけ（ROLLOUT_STALE_OK の件）／rows＝読めた表の行の数（会話 id・言葉は残さない）
 */
export type LedgerFactsMark = { state: "off" | "pickup_row" | "not_ready" | "no_equipment" | "in"; words: number; stage?: { fellBack: boolean; rows: number } | null };
export function stageMarkNow(): { fellBack: boolean; rows: number } | null {
  const c = currentSwitchStage();
  return c ? { fellBack: !!c.fellBack, rows: Array.isArray(c.overrides) ? c.overrides.length : 0 } : null;
}
export function ledgerFactsMark(ledger: { lines?: unknown; transcript?: unknown } | null | undefined, hasPickupRow: boolean, env?: Env): LedgerFactsMark {
  if (!propertyFactsLedgerOn(env)) return { state: "off", words: 0, stage: stageMarkNow() };
  if (hasPickupRow) return { state: "pickup_row", words: 0 };
  if (!ledger) return { state: "not_ready", words: 0 };
  const note = ledgerFactsNote(ledger, false, env);
  const m = note.match(/設備: (.+)$/);
  return m ? { state: "in", words: m[1].split("、").length } : { state: "no_equipment", words: 0 };
}
