// app/lib/company-fact-proactive.ts — お客様が聞いていなくても、口にした不安から先回りで使える会社の事実を、ブレインの材料に渡す（純関数・DB/LLM なし）
//
// 作業員21・2026-11-12（統括役「土台の穴」・竹内さん 11/12 の実例）:
//   会社の事実（company-facts.ts）は ask の正規表現で「お客様が聞いた時だけ」渡る。竹内さんは聞かれていなくても、読んだ不安から先回りで事実を使う。
//   例: 「この部屋かなり気に入っている・他にもあるかも・でも取られるのが不安」→ 保証会社の審査通過まではキャンセル料がかからない事実で、先にお申込みで抑えて内覧・比較できる事を伝える。
// 作り方: MINDSET_FRESH_READ の readAnxietyFine（対象×細目）→ 先回りで渡す会社の事実の id の対応表（PROACTIVE_MAP）。事実の文は company-facts.ts の COMPANY_FACTS から id で引く（二重に持たない）。
// 置き方（道を引っぱらない）: 渡すのは事実だけ。「押す」「申込へ進む」「迷ったら AIX」は書かない。使うかどうか・どう言うかはブレインと返信の判断。
//   お客様が既に聞いている事実（matchCompanyFacts が当たる物）は重ねて渡さない。ブランド別の事実（brand）はアカウントで分ける。1番につき最大3事実。
// スイッチ: COMPANY_FACT_PROACTIVE（既定 off＝brain-core の会社の事実の注記は1文字も変わらない・on の時だけ末尾に1ブロック足す）。
import { COMPANY_FACTS, matchCompanyFacts, type CompanyFact } from "./company-facts";
import { readAnxietyFine, type FineAnxiety } from "./mindset-fresh-read";

type Env = Record<string, string | undefined>;
export function companyFactProactiveEnabled(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-01 作業員A（棚卸しで作り直し）: 段階の名簿で読む。画面からも読まれ得るので switch-stage を import せず globalThis.__switchStagedOn の口（口が無い所は env の =on だけ）
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("COMPANY_FACT_PROACTIVE", env, { kind: "off" }) : String(env.COMPANY_FACT_PROACTIVE ?? "").trim().toLowerCase() === "on";
}

export type ProactiveRow = {
  /** 不安の対象（ANXIETY_TARGETS）と細目（無ければ全部の細目に当たる） */
  target: string;
  detail?: string | null;
  /** 主題（brain-vocab の key・FineAnxiety.topic）。無ければ全部の主題に当たる */
  topic?: string;
  /** 不安の引用にこの語が有る時だけ当てる（治安の事実は「治安・防犯」を口にした時だけ。虫・騒音には当てない） */
  needQuote?: RegExp;
  /** 先回りで渡す company-facts の id（先頭ほど優先） */
  facts: string[];
  /** なぜ（竹内さんの実送信・決定。根拠の通数は company-facts の n＝その事実の実送信の通数。「聞かれずに書いた」通数は scripts/count-company-fact-proactive.ts で数える） */
  why: string;
};

export const PROACTIVE_MAP: ReadonlyArray<ProactiveRow> = [
  // 先に取られる不安（前向きな不安）→ 申込で抑えられる・キャンセル料の線
  { target: "先に取られる", detail: "人気の物件", facts: ["cancel", "hold_room"], why: "竹内さん 11/12「かなり気に入っている・他にもあるかも・取られるのが不安」→ 保証会社の審査通過まではキャンセル料がかからない事実で、先にお申込みで抑えて内覧・比較ができる（cancel n=19・hold_room n=20）" },
  { target: "先に取られる", detail: "迷っている間", facts: ["cancel", "hold_room"], why: "迷っている間に埋まる不安には、抑えてから内覧・比較できる事実（cancel・hold_room）" },
  { target: "先に取られる", detail: "入居日が先", facts: ["apply_window", "hold_period", "second_place_apply"], why: "入居日が先の不安には、お申込みで抑えられる時期（基本 入居日の30日前から・基本1ヶ月 apply_window n=4・hold_period n=16）と2番手のお申込（n=14）" },
  { target: "先に取られる", facts: ["cancel", "hold_room"], why: "先に取られる不安の既定（cancel・hold_room）" },
  // 審査の不安（前向きな不安）→ 審査の流れ・2段・期間
  { target: "審査", detail: "保証人・保証会社", facts: ["joint_guarantor", "screening_flow"], why: "保証人がいない不安には、連帯保証人のルール（n=4）と審査の流れ（n=22）。保証会社の名前・種類は物件ごとに変わるので言い切らない" },
  { target: "審査", detail: "過去の滞納・信用", facts: ["screening_flow", "screening_two_stage"], why: "滞納歴・信用の不安には審査の段階（保証会社→オーナー 9割方通過・screening_two_stage n=4）と流れ（n=22）。独立系の保証会社の知識は guarantor-companies の注記（延滞歴の語で既定 on）が別に渡す" },
  { target: "審査", facts: ["screening_flow", "screening_two_stage"], why: "審査の不安の既定。『通る』と言い切らず、審査の段階と日数を具体的に（n=22・n=4）" },
  // 費用の不安 → 最大限割引の見積・全費用込み・支払い方法
  { target: "費用", facts: ["max_discount_sumora", "max_discount_ieyasu_giga", "estimate_all_inclusive", "credit_card"], why: "総額・初期費用の不安には、最大限割引の見積（ブランドで分ける・n=51）と全費用込みの御見積書（n=3）、分割はカード払いのみ（n=25）" },
  // 入居時期の不安
  { target: "日程", topic: "timing", facts: ["apply_window", "vacating_move_in", "immediate_move_in", "new_listing_timing"], why: "入居時期の不安には、お申込みの時期（n=4）・退去予定のお部屋の入居目安（n=3）・即入居（n=1）" },
  // 立地・治安
  { target: "立地・治安", topic: "noise", needQuote: /治安|防犯/, facts: ["area_safety"], why: "治安は、お客様がどうしても気にしている時だけ触れる事実（西成区・浪速区だけ・n=1）" },
];

/** 物件の資料・管理会社の確認で答える不安（会社の事実につながらない）。表のつながらない欄 */
export const PROACTIVE_UNCONNECTED_TOPICS: readonly string[] = ["floor", "age", "walk", "size", "sun", "equip", "pet_parking", "household"];

function rowFor(a: FineAnxiety): ProactiveRow | null {
  const rows = PROACTIVE_MAP;
  return rows.find((r) => r.target === a.target && (r.detail ? r.detail === a.detail : true) && (r.topic ? r.topic === a.topic : true) && (r.needQuote ? r.needQuote.test(a.quote) : true)) ?? null;
}

/** 口にした不安 → 先回りで渡す事実（お客様が既に聞いた事実・ブランドの合わない事実を除く）。最大3 */
export function proactiveFactsFor(anxieties: ReadonlyArray<FineAnxiety>, o: { askedIds?: ReadonlyArray<string>; account?: string | null } = {}): Array<{ fact: CompanyFact; anxiety: FineAnxiety; why: string }> {
  const asked = new Set(o.askedIds ?? []);
  const acct = (o.account ?? "").trim().toLowerCase();
  const out: Array<{ fact: CompanyFact; anxiety: FineAnxiety; why: string }> = [];
  for (const a of anxieties) {
    if (a.form === "質問") continue; // 質問の形（審査は何日かかりますか）は ask の正規表現が拾う＝先回りではない
    const row = rowFor(a); if (!row) continue;
    for (const id of row.facts) {
      const f = COMPANY_FACTS.find((x) => x.id === id);
      if (!f || asked.has(id) || out.some((x) => x.fact.id === id)) continue;
      if (f.brand && !(f.brand as readonly string[]).includes(acct)) continue; // アカウント不明ならブランド別の事実は渡さない（company-facts と同じ）
      out.push({ fact: f, anxiety: a, why: row.why });
      if (out.length >= 3) return out;
    }
  }
  return out;
}

/** ブレインの会社の事実の注記の末尾に足す1ブロック。当たらなければ空文字 */
export function buildProactiveFactsNote(customerTexts: string | string[] | null | undefined, o: { account?: string | null } = {}): string {
  const texts = (Array.isArray(customerTexts) ? customerTexts : [customerTexts ?? ""]).map((x) => String(x ?? "")).filter(Boolean);
  if (!texts.length) return "";
  const anxieties = texts.flatMap((t) => readAnxietyFine(t));
  if (!anxieties.length) return "";
  const askedIds = matchCompanyFacts(texts, { account: o.account ?? null }).map((f) => f.id);
  const hit = proactiveFactsFor(anxieties, { askedIds, account: o.account ?? null });
  if (!hit.length) return "";
  const lines = hit.map((h) => `- 不安（${h.anxiety.target}${h.anxiety.detail ? `／${h.anxiety.detail}` : ""}「${h.anxiety.quote}」）に関係する事実: ${h.fact.fact}`);
  return `\n【🏢 先回りで使える会社の事実（お客様は聞いていないが、口にした不安に関係する）】\n${lines.join("\n")}\n→ この事実に反することを書かない。お客様の不安に答える時だけ使う。使わなくてもよい。物件・保証会社で変わる事は言い切らない。\n`;
}
