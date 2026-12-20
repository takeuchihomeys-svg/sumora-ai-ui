// scripts/count-post-form-cond-addons.ts — 条件の用紙より後のお客様の発言の「条件の言い足し」が、検索の値（property_customers の列・条件の履歴）に入ったか（読むだけ・LLM なし・DB に書かない）
// 2026-12-09 作業員F（統括役の頼み・物件検索とブレインのつなぎ・作業員D の調べ「条件の段は用紙の欄からしか築年数・広さを読まない」の続き）。
//   ① 窓の中に条件の用紙（【ご入居の時期】・お部屋探しご条件）を送った会話 → 用紙より後のお客様の発言を型（築・広さ・階・駅距離・設備・家賃・エリア）で読む
//      （希望の言い方・条件の言い方がある文だけ。送った物件を指す文・問いだけの文は外す）
//   ② その言い足しの後 72時間の property_condition_history に、型に合う列の変更があれば「反映あり」
//   ③ 反映なしの言い足しは、後 14日に送った物件（property_pickups の sent_at・terms.buildingAge・summary_text の㎡／sent_properties.rent）が言い足しに沿っているかで「手で使った」を見る
//   会話 id は頭8字だけ・本文は伏せた先頭だけ（--show の時だけ手元に）。YUMA などテストの会話は外す。昼（9〜22時 JST）は --days=3 まで。
// 使い方: npx tsx --env-file=.env.local scripts/count-post-form-cond-addons.ts [--days=90] [--show] [--json=<out>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isTestConversation } from "../app/lib/test-conversations";
import { maskExamText } from "./lib/brain-exam-mask";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "90"));
const SHOW = process.argv.includes("--show");
const hourJst = (new Date().getUTCHours() + 9) % 24;
if (hourJst >= 9 && hourJst < 22 && days > 3 && !process.argv.includes("--daytime-ok")) { console.error(`昼（JST ${hourJst}時）は --days=3 まで`); process.exit(1); }
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export type AddKind = "age" | "size" | "floor" | "walk" | "equip" | "rent" | "area";
const KIND_JA: Record<AddKind, string> = { age: "築", size: "広さ", floor: "階", walk: "駅距離", equip: "設備", rent: "家賃", area: "エリア" };
const KIND_RE: Array<[AddKind, RegExp]> = [
  ["age", /築浅|築[0-9０-９]+年|築年数|新しめ|新しい(?:お部屋|物件|とこ|ところ)|新築/],
  ["size", /広め|広い|広く|狭い|狭く|[0-9０-９.]+\s*(?:㎡|平米|帖|畳)|平米/],
  ["floor", /[0-9０-９一二三]階以上|[1１一]階(?:は|以外|NG|じゃない|でない)|高層|上の階/],
  ["walk", /駅近|駅(?:から|に)近|徒歩[0-9０-９]+分/],
  ["equip", /オートロック|バス・?トイレ別|風呂トイレ別|お風呂.{0,3}トイレ.{0,3}別|独立洗面|洗濯機置|室内洗濯|駐車場|駐輪場|宅配ボックス|ペット|エアコン|追い?焚き|ネット無料|インターネット無料|エレベーター|2口|二口|ガスコンロ|カウンターキッチン|角部屋|南向き/],
  ["rent", /[0-9０-９]+(?:\.[0-9０-９]+)?\s*万(?:円)?\s*(?:以内|以下|まで|くらい|ぐらい|前後|台)|家賃|予算/],
  ["area", /(?:駅|区|市|町)(?:周辺|付近|辺り|あたり|方面|沿い)|沿線|エリア|(?:区|市)(?:で|も|内)/],
];
/** 条件の言い方（希望・範囲・避けたい） */
const FRAME_RE = /がいい|が良い|希望|欲しい|ほしい|以内|以下|以上|まで|で探|探して|探せ|お願い|条件|NG|嫌|避け|じゃない(?:方|ほう)|ない方|ないほう|(?:だと|なら)(?:嬉しい|助かり|いい)|優先|譲れ|必須|絶対/;
/** 送った・持ち込んだ物件を指す文（ここは問いの番で、言い足しではない） */
const POINT_RE = /この(?:物件|お部屋|部屋)|ここ(?:は|って|の)|こちらの(?:物件|お部屋)|号室|https?:\/\/|\[画像\]|送って(?:頂|いただ|もらっ)た/;
const FORM_RE = /【ご入居の時期】|お部屋探しご条件|①【/;
const STOP_RE = /申込書|お申込み(?:頂|いただ)き|審査(?:結果|通過|に通)/;

/** 1通から言い足しの型（純関数） */
export function addKindsOf(text: string): AddKind[] {
  const out = new Set<AddKind>();
  for (const s of text.normalize("NFKC").split(/\n|(?<=[。！!？?])/).map((x) => x.trim()).filter(Boolean)) {
    if (POINT_RE.test(s) || !FRAME_RE.test(s)) continue;
    for (const [k, re] of KIND_RE) if (re.test(s)) out.add(k);
  }
  return [...out];
}
const FIELDS: Record<AddKind, string[]> = {
  age: ["building_age"], size: ["floor_area_min", "floor_plan"], floor: ["floor_min", "other_requests", "preferences"], walk: ["walk_minutes"],
  equip: ["other_requests", "preferences", "ng_points"], rent: ["rent_max", "rent_min"], area: ["desired_area", "commute_station"],
};

type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string };
async function pageAll<T>(q: (from: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) { const { data, error } = await q(from); if (error) throw error; out.push(...(data ?? [])); if (!data || data.length < 1000) break; }
  return out;
}

async function main() {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const forms: Msg[] = [];
  for (const pat of ["%【ご入居の時期】%", "%お部屋探しご条件%"]) forms.push(...await pageAll<Msg>((f) => sb.from("messages").select("conversation_id, sender, text, created_at").eq("sender", "customer").gte("created_at", since).ilike("text", pat).order("created_at").range(f, f + 999)));
  const formAt = new Map<string, string>();
  for (const m of forms) { if (isTestConversation(m.conversation_id)) continue; const p = formAt.get(m.conversation_id); if (!p || m.created_at < p) formAt.set(m.conversation_id, m.created_at); }
  const convIds = [...formAt.keys()];
  const pcOf = new Map<string, string | null>();
  for (let i = 0; i < convIds.length; i += 200) {
    const { data } = await sb.from("conversations").select("id, property_customer_id").in("id", convIds.slice(i, i + 200));
    for (const r of (data ?? []) as Array<{ id: string; property_customer_id: string | null }>) pcOf.set(r.id, r.property_customer_id);
  }
  type Row = { conv: string; at: string; kinds: AddKind[]; reflected: AddKind[]; notReflected: AddKind[]; used: Record<string, string>; text: string };
  const rows: Row[] = [];
  let n = 0;
  for (const cid of convIds) {
    if (++n % 100 === 0) console.error(`… ${n}/${convIds.length}`);
    const fa = formAt.get(cid)!;
    const msgs = await pageAll<Msg>((f) => sb.from("messages").select("conversation_id, sender, text, created_at").eq("conversation_id", cid).eq("sender", "customer").gt("created_at", fa).order("created_at").range(f, f + 999));
    const pc = pcOf.get(cid) ?? null;
    let hist: Array<{ changed_field: string; created_at: string }> = [];
    let picks: Array<{ sent_at: string; terms: { buildingAge?: unknown } | null; summary_text: string | null }> = [];
    let sends: Array<{ sent_at: string; rent: number | null }> = [];
    let loaded = false;
    for (const m of msgs) {
      const t = String(m.text ?? "");
      if (STOP_RE.test(t)) break;
      if (FORM_RE.test(t)) continue;
      const kinds = addKindsOf(t);
      if (!kinds.length) continue;
      if (!loaded) {
        loaded = true;
        if (pc) hist = (await sb.from("property_condition_history").select("changed_field, created_at").eq("property_customer_id", pc).gte("created_at", fa)).data as typeof hist ?? [];
        picks = (await sb.from("property_pickups").select("sent_at, terms, summary_text").eq("conversation_id", cid).not("sent_at", "is", null).gte("sent_at", fa)).data as typeof picks ?? [];
        sends = (await sb.from("sent_properties").select("sent_at, rent").eq("conversation_id", cid).gte("sent_at", fa)).data as typeof sends ?? [];
      }
      const t0 = Date.parse(m.created_at);
      const inWin = (iso: string, h: number) => { const x = Date.parse(iso); return x >= t0 - 5 * 60_000 && x <= t0 + h * 3600_000; };
      const reflected = kinds.filter((k) => hist.some((h) => FIELDS[k].includes(h.changed_field) && inWin(h.created_at, 72)));
      const notReflected = kinds.filter((k) => !reflected.includes(k));
      const used: Record<string, string> = {};
      const pAfter = picks.filter((p) => inWin(p.sent_at, 14 * 24));
      const sAfter = sends.filter((s) => inWin(s.sent_at, 14 * 24));
      const tn = t.normalize("NFKC");
      for (const k of notReflected) {
        if (!pAfter.length && !sAfter.length) { used[k] = "送付なし"; continue; }
        if (k === "age") {
          const lim = Number(/築([0-9]+)年/.exec(tn)?.[1] ?? (/築浅|新しめ|新しい/.test(tn) ? 10 : NaN));
          const ages = pAfter.map((p) => Number((p.terms as { buildingAge?: unknown } | null)?.buildingAge)).filter((x) => Number.isFinite(x));
          used[k] = !ages.length ? "築年の記録なし" : Number.isFinite(lim) ? `沿う ${ages.filter((a) => a <= lim).length}/${ages.length}（${lim}年以内）` : `築 ${ages.join(",")}`;
        } else if (k === "size") {
          const lim = Number(/([0-9.]+)\s*(?:㎡|平米)/.exec(tn)?.[1] ?? NaN);
          const areas = pAfter.map((p) => Number(/([0-9]+(?:\.[0-9]+)?)\s*(?:㎡|m²|平米)/.exec(p.summary_text ?? "")?.[1])).filter((x) => Number.isFinite(x));
          used[k] = !areas.length ? "広さの記録なし" : Number.isFinite(lim) ? `沿う ${areas.filter((a) => a >= lim).length}/${areas.length}（${lim}㎡以上）` : `㎡ ${areas.sort((a, b) => a - b).join(",")}`;
        } else if (k === "rent") {
          const man = Number(/([0-9]+(?:\.[0-9]+)?)\s*万/.exec(tn)?.[1] ?? NaN);
          const rents = sAfter.map((s) => s.rent).filter((x): x is number => typeof x === "number" && x > 0);
          used[k] = !rents.length ? "家賃の記録なし" : Number.isFinite(man) ? `沿う ${rents.filter((r) => r <= man * 10000).length}/${rents.length}（${man}万以内）` : `送付 ${rents.length}`;
        } else used[k] = `後に送付 ${Math.max(pAfter.length, sAfter.length)}件（中身の照らしなし）`;
      }
      rows.push({ conv: cid.slice(0, 8), at: m.created_at, kinds, reflected, notReflected, used, text: maskExamText(t, null).slice(0, 100) });
    }
  }
  const convs = new Set(rows.map((r) => r.conv));
  console.log(`用紙のある会話 ${convIds.length}（${days}日）→ 用紙より後に条件の言い足しがある会話 ${convs.size}・発言 ${rows.length}`);
  for (const k of Object.keys(KIND_JA) as AddKind[]) {
    const rk = rows.filter((r) => r.kinds.includes(k));
    if (!rk.length) continue;
    const ref = rk.filter((r) => r.reflected.includes(k)).length;
    const nr = rk.filter((r) => r.notReflected.includes(k));
    const noSend = nr.filter((r) => r.used[k] === "送付なし").length;
    console.log(`  ${KIND_JA[k]}: 発言 ${rk.length}（会話 ${new Set(rk.map((r) => r.conv)).size}）・反映あり ${ref}・反映なし ${nr.length}（後に送付なし ${noSend}）・反映なしの会話 ${new Set(nr.map((r) => r.conv)).size}`);
    console.log(`    反映なしの例: ${[...new Set(nr.map((r) => r.conv))].slice(0, 4).join("・")}`);
  }
  if (SHOW) for (const r of rows.filter((x) => x.notReflected.length)) console.log(`${r.conv} ${r.at} 型 ${r.kinds.map((k) => KIND_JA[k]).join("・")}／反映なし ${r.notReflected.map((k) => `${KIND_JA[k]}（${r.used[k]}）`).join("・")}\n  客: ${r.text.replace(/\s+/g, " ")}`);
  const j = arg("json"); if (j) writeFileSync(j, JSON.stringify(rows, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
