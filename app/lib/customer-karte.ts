// app/lib/customer-karte.ts — 台帳 #806 お客様のカルテ（一人ごとに毎番ブレインが読める1枚）（純関数・DB/LLM なし・既定 off）
// 2026-11-27 作業員L（竹内さん 11/27「1 2 4 の地図は特に強化する」・統括役の割り振り・葉×出す側の穴「お客様が待っている物」「送った物と反応」）:
//   新しく作るより先に、今ある物をつなぐ: 登録の条件（preferences・ng_points・希望・初期費用の上限）・会話の通（決める人・返事の速さ・言葉づかい・費用の感じ方）・
//   物件の台帳（送った物件×お客様の反応＝reaction-negatives.buildReactionNegatives の「見送り」と訳）。
//   入れない物: 審査の事情（screeningSensitiveSignal に当たる欄は落とす）・申込以降（呼ぶ側で出さない）・個人情報（名前・電話・勤め先＝maskPII を通す）。
//   切替: CUSTOMER_KARTE=on（既定 off）・印 customer_karte（material_marks・SWITCH_TARGET_MARK）。事実の数だけ・決めるのはブレイン
import { screeningSensitiveSignal } from "./screening-sensitive";
import { maskPII } from "./pii-mask";
import { buildReactionNegatives, REACTION_ATTR_JA, type RxSend, type RxMsg } from "./reaction-negatives";
import { karteTiersOn, karteTiersOf } from "./karte-tiers";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
// 2026-12-03 作業員L 2代目（統括役「CUSTOMER_KARTE_TIERS を on にできる所まで」）: カルテ本体は env だけで読んでいた＝本番の env に無く段（yuma・all）でも入れられなかった。
//   段階で読む（名簿に既定 off・env の on は今まで通り効く）。CUSTOMER_KARTE_TIERS はこれが on の時だけ効く
export const customerKarteOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CUSTOMER_KARTE", env, STAGE_OFF);
export type KarteMsg = { sender: string; text: string | null; created_at: string };
export type KartePc = { preferences?: string | null; ng_points?: string | null; desired_area?: string | null; floor_plan?: string | null; rent_max?: number | null; initial_cost_limit?: number | null;
  // 2026-12-02 夜 作業員L 2代目（#806 × 条件の段・CUSTOMER_KARTE_TIERS）: 段を列から作る時に使う列（brain-core の pc には既にある）
  rent_min?: number | null; building_age?: number | null; walk_minutes?: number | null; move_in_time?: string | null; floor_area_min?: number | null } | null;
export type KarteSent = { property_name: string; room_no?: string | null; sent_at: string; rent?: number | null };
export type Karte = { priorities: string | null; noGo: string | null; decider: string | null; replySpeed: string | null; wording: string | null; cost: string | null; declined: string | null; dropped: string[];
  /** 2026-12-02 夜（CUSTOMER_KARTE_TIERS=on で段から作った番だけ）: 第二でもよい・確かめる条件・段の元（form／columns） */
  second?: string | null; unsure?: string | null; tiersFrom?: "form" | "columns" | null };

// 2026-11-28 作業員L（#806・統括役「埋まりの低い2つの欄を直す」）: 決める人の埋まり 3.4%。実物（前の60日・申込以降と申込の書類を外した通）で、
//   「友人の方に相談」「相方と色々と協議」「母と相談中」のように 相手と言葉の間に数字が入る・相手が友人や相方・言葉が協議／話し合い の形を拾えていなかった。
//   相手の後に 6字まで挟める・相手に 友人・友達・相方・兄弟姉妹・彼 を足す・言葉に 協議・話し合・意見・一緒に見る を足す。
//   「親切」「親身」は親ではない（誤って拾う）＝外す。「旦那の名義」「嫁が保証人」のように言葉が無い番は拾わない（審査の事情に寄るため）
export const DECIDER_RE = /(家族|ご主人|主人|夫|妻|旦那|嫁|彼氏|彼女|彼|パートナー|相方|友人|友達|両親|親(?!切|身|戚|子|指)|母|父|兄弟|姉(?!妹)|(?<!姉)妹|同居人)(?:さん)?(?:の方)?(?:と|に|へ|が|とも)?[^。！!？?\n]{0,6}?(?:相談|確認|聞いて|聞いてみ|話して|話し合|協議|決め|見せ|意見|一緒に(?:見|内覧|内見|行))/;
/** カルテだけで足す断りの言い方（前の60日の実物から・#806） */
export const KARTE_DECLINE_RE = /見送(?:り|ります|らせ)|パスで(?:お願い|おねがい)|(?:今回は|ここは|こちらは)?やめ(?:て)?(?:おき|とき)ます|微妙(?:です|なので|かな)|別の(?:ところ|物件|部屋|お部屋)で(?:お願い|おねがい)|別(?:を)?探します|(?:こちら|ここ|そちら)?(?:なし|無し)で[、,]?(?:お願い|おねがい)/;
const COST_RE =/初期費用|費用|安く|値下|割引|予算|高い|お得|抑え/;
const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
/** カルテ（純関数）。msgs は会話の通（新旧どちらの並びでもよい）・sent は送った物件・names は伏せる名前 */
export function karteOf(i: { pc: KartePc; msgs: readonly KarteMsg[]; sent?: readonly KarteSent[]; nowIso: string; names?: ReadonlyArray<string | null | undefined>; env?: Record<string, string | undefined> }): Karte {
  const ms = [...i.msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const cust = ms.filter((m) => m.sender === "customer" && String(m.text ?? "").trim());
  const dropped: string[] = [];
  const safe = (label: string, s: string | null): string | null => {
    if (!s) return null;
    const masked = maskPII(s, [...(i.names ?? [])]);
    if (screeningSensitiveSignal(masked)) { dropped.push(label); return null; } // 審査の事情は入れない（欄ごと落とす）
    return masked;
  };
  const pc = i.pc ?? {};
  const pri = [pc.desired_area, pc.floor_plan, pc.rent_max ? `家賃 ${Math.round(pc.rent_max / 1000) / 10}万まで` : null, pc.preferences].filter(Boolean).join("・");
  const decHits = cust.map((m) => String(m.text ?? "").match(DECIDER_RE)?.[1]).filter((x): x is string => !!x);
  const decCount = new Map<string, number>(); for (const d of decHits) decCount.set(d, (decCount.get(d) ?? 0) + 1);
  const dec = [...decCount].sort((a, b) => b[1] - a[1])[0];
  // 返事の速さ: こちらの最後の通（続けて送った時は最後の1通）から、お客様の次の通までの分（30日・中央）
  const since = Date.parse(i.nowIso) - 30 * 864e5; const gaps: number[] = [];
  for (let k = 0; k < ms.length; k++) { if (ms[k].sender === "customer" || Date.parse(ms[k].created_at) < since) continue; const nx = ms.slice(k + 1).find((m) => m.sender === "customer"); if (nx && !ms.slice(k + 1, ms.indexOf(nx)).some((m) => m.sender !== "customer")) gaps.push((Date.parse(nx.created_at) - Date.parse(ms[k].created_at)) / 60000); }
  const g = median(gaps.filter((x) => x >= 0 && x < 7 * 1440));
  const speed = g == null ? null : g < 30 ? `すぐ返す（中央 ${Math.round(g)}分）` : g < 360 ? `数時間で返す（中央 ${Math.round(g / 60)}時間）` : `間が空く（中央 ${Math.round(g / 60)}時間）`;
  // 言葉づかい: 丁寧・長さ・絵文字
  const ct = cust.map((m) => String(m.text ?? ""));
  const polite = ct.filter((t) => /です|ます|ございます|下さい|ください/.test(t)).length, emoji = ct.filter((t) => /[\u{1F300}-\u{1FAFF}☀-➿]|[!！]{2,}|笑|ｗ/u.test(t)).length;
  const avgLen = ct.length ? Math.round(ct.reduce((a, t) => a + t.length, 0) / ct.length) : 0;
  const wording = ct.length >= 3 ? `${polite / ct.length >= 0.5 ? "丁寧" : "くだけた"}・${avgLen <= 20 ? "短め" : avgLen <= 60 ? "ふつう" : "長め"}${emoji / ct.length >= 0.3 ? "・絵文字や笑いあり" : ""}` : null;
  const costN = ct.filter((t) => COST_RE.test(t)).length;
  const cost = costN || pc.initial_cost_limit ? `${pc.initial_cost_limit ? `初期費用は ${Math.round(pc.initial_cost_limit / 10000)}万まで・` : ""}費用の話 ${costN}回${costN >= 3 ? "（費用を気にする）" : ""}` : null;
  // 前に断った物件とその訳（送った物件×お客様の反応）
  let declined: string | null = null;
  if (i.sent?.length) {
    const sends: RxSend[] = i.sent.map((p) => ({ conv: "c", at: p.sent_at, props: [{ key: `${p.property_name}|${p.room_no ?? ""}`, name: p.property_name, floor: null, rentTotal: p.rent ?? null, areaSqm: null, walk: null, age: null }] }));
    const rx: RxMsg[] = cust.map((m) => ({ conv: "c", at: m.created_at, text: m.text }));
    const st = buildReactionNegatives({ sends, msgs: rx, now: i.nowIso });
    const dec2 = Object.entries(st.perProperty).filter(([, v]) => v.declined).slice(0, 3).map(([k, v]) => `${k.split("|")[0]}${v.attrs.length ? `（${v.attrs.map((a) => REACTION_ATTR_JA[a]).join("・")}）` : ""}`);
    // 2026-11-28 作業員L（#806）: 前に断った物件の埋まり 3.4%。共通の DECLINE_RE（reaction-negatives・本番の物件の並べ替えにも効く＝ここでは変えない）が
    //   「パスでお願いします」「今回はやめておきます」「微妙なので見送ります」「別のところでお願いします」「こちらなしでお願いします」を取りこぼしていた。
    //   カルテの中だけで足す: 送ってから 48時間以内のお客様の通で、断りの言い方があり、物件名（頭4字）が入っているか、その時に送った物件が1件だけの時。
    //   「明日は厳しいですか」（日にち）・「ちょっと気になって」（気がかり）・「他の物件も見たい」（追加の依頼）は断りではない＝入れない
    const extra: string[] = [];
    for (const p of i.sent) {
      const t0 = Date.parse(p.sent_at); if (!Number.isFinite(t0)) continue;
      const sameBlock = i.sent.filter((q) => Math.abs(Date.parse(q.sent_at) - t0) <= 30 * 60_000).length;
      const head = p.property_name.replace(/\s+/g, "").slice(0, 4);
      const hit = cust.some((m) => { const t = Date.parse(m.created_at); const tx = String(m.text ?? "").replace(/\s+/g, ""); return t > t0 && t - t0 <= 48 * 3_600_000 && KARTE_DECLINE_RE.test(tx) && (sameBlock === 1 || (head.length >= 3 && tx.includes(head))); });
      const name = p.property_name.trim();
      if (hit && !extra.includes(name) && !dec2.some((d) => d.startsWith(name))) extra.push(name);
    }
    const all = [...dec2, ...extra].slice(0, 3);
    if (all.length) declined = all.join("／");
  }
  // 2026-12-02 夜 作業員L 2代目（#806 × 条件の段・CUSTOMER_KARTE_TIERS 既定 off）: 段の第一→優先する条件・第二→第二でもよい・必須と NG→譲れない線・要確認→確かめる条件。
  //   段の読みは condition-tiers のまま（新しい読みを作らない）。段に第一が無い時は今までの登録の1行。段を作れた番は譲れない線も段だけ（列 ng_points の生の字に戻さない＝LLM の要約で強さを盛った「1階不可」「ワンルーム」が戻るため・正解の束 cr026・cr029・cr037）
  const kt = karteTiersOn(i.env) ? karteTiersOf({ columns: i.pc, msgs: i.msgs, env: i.env }) : null;
  return {
    priorities: safe("優先する条件", kt?.first ? clip(kt.first, 160) : pri ? clip(pri) : null), noGo: safe("譲れない線", kt ? (kt.noGo ? clip(kt.noGo, 120) : null) : pc.ng_points ? clip(String(pc.ng_points)) : null),
    ...(kt ? { second: safe("第二でもよい", kt.second ? clip(kt.second, 120) : null), unsure: safe("確かめる条件", kt.unsure ? clip(kt.unsure, 120) : null), tiersFrom: kt.first ? kt.source : null } : {}),
    decider: dec ? `${dec[0]}と相談して決める（${dec[1]}回）` : null, replySpeed: speed, wording, cost, declined: safe("前に断った物件", declined), dropped,
  };
}
/** 材料の1枚（無い欄は出さない・全部無ければ空） */
export function karteBlock(k: Karte): string {
  const t = !!k.tiersFrom; // 段の第一から作った番は欄の名前に強さを添える（印にもなる）。第二・要確認は段から作った番だけ値がある
  const rows = [[t ? "優先する条件（第一）" : "優先する条件", k.priorities], ["第二でもよい", k.second ?? null], [t || k.second || k.unsure ? "譲れない線（必須・NG）" : "譲れない線", k.noGo], ["確かめる条件（要確認）", k.unsure ?? null], ["決める人", k.decider], ["返事の速さ", k.replySpeed], ["言葉づかい", k.wording], ["費用の感じ方", k.cost], ["前に断った物件と訳", k.declined]].filter(([, v]) => v) as Array<[string, string]>;
  return rows.length ? `【お客様のカルテ（記録と会話から・事実だけ）】\n${rows.map(([a, b]) => `- ${a}: ${b}`).join("\n")}` : "";
}
