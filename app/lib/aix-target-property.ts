// app/lib/aix-target-property.ts — AIX を開いた時の「対象の物件」（物件名・号室）を決める1か所（純関数・DB/LLM なし・画面からも読む）
//
// 2026-12-10 作業員D（竹内さん 12/10 P1「AIXなどで対象物件反映させるところもちゃんと連携して反映できるようにする…他のAIXでもここちゃんと連携されるように
//   対象の物件ちゃんと把握されるようにする…細部までこだわって徹底的に改善する」・KB 77fdf8ed／前の決め P1 25714f9b・P2 dd773fde）。
// 実例 54f412ce（12/09）: お客様は「スプランディッド大阪EAST」を前の通（12/08）で名前を出し、次の通で「最短の入居はいつ」と聞いた。
//   ブレインは current_property=「スプランディッド大阪EAST 902号室」と読んでいた（last_brain_meta・判断は最新の発言に対して新しい）のに、
//   AIX【確認した→入居日について】の物件名の欄は空だった。層（なぜ空だったか）:
//     ① 材料はあった（ブレインの読みは正しい）
//     ② 画面に届いていない: page.tsx はブレインの物件を suggested_aix_meta（AIX を勧めた番だけ）と下書きの控えからしか取らず、
//        返信を勧めた番（reply_mode=auto_reply）は suggested_aix_meta が null＝ブレインの物件が AixModal に渡らない（last_brain_meta は画面に読み込まない）
//     ③ 届いても先入れしない: 10/13（0593a0aa・90d263b1）に「候補の一番上に出すだけ・先入れは当たり率を測ってから」と決め、測る前に止まっていた。
//        AixModal の先入れ（aix-prefill.propertyNamePrefill）は 売上サポの物件／今回の発言で名前を出した送った物件 だけ＝今回の発言に名前が無いと空
//     ④ 10/28 の決め（25714f9b・物件確認した はブレインの台帳から入れる）は NEXT_PUBLIC_AIX_BROUGHT_PREFILL（既定 off）で、物件あった・なかった の2つだけ
// 決め方（上から・根拠が無ければ空＝推測で入れない）:
//   1. 今までの先入れ（売上サポで選んだ物件／お客様が今回の発言で名前を出した、送った物件）＝ propertyNamePrefill のまま
//   2. ブレインの今の物件（current_property）: 判断が最新のお客様の発言に対して新しい時だけ（isBrainPickFresh）。
//      さらに、その建物の名前がお客様の発言（直近の会話）か、お客様が送ってきた物件の候補に出ている時だけ（こちらが送った文だけを根拠にしない）
//   3. それ以外は空（今まで通り候補のボタンから選ぶ）
// 全部の AIX の物件名の欄は AixModal の namePrefill（1か所）から入るので、ここを namePrefill の後ろに足せば全部の AIX に効く。
// スイッチ: NEXT_PUBLIC_AIX_TARGET_PROPERTY（既定 off・画面はビルド時の NEXT_PUBLIC_ だけ読める）
import { propertyNamePrefill, propertyBaseName, type Prefilled, type PropertyNameInput } from "./aix-prefill";
import { isBrainPickFresh, brainPickRef, type BrainPropertyPick } from "./customer-state";

export function aixTargetPropertyOn(v: string | undefined = typeof process !== "undefined" ? process.env.NEXT_PUBLIC_AIX_TARGET_PROPERTY : undefined): boolean {
  return (v ?? "").trim().toLowerCase() === "on";
}

export type TargetPropertyInput = PropertyNameInput & {
  /** ブレインの今の物件（suggested_aix_meta・last_brain_meta の新しい方＝brainPickFromMetas） */
  brain?: BrainPropertyPick | null;
  /** 最新のお客様の発言の時刻（ブレインの判断の鮮度） */
  latestCustomerAt?: string | null;
  /** 直近のお客様の発言（古い→新しいどちらでもよい）。ブレインの物件の根拠を探す */
  customerTexts?: ReadonlyArray<string | null | undefined>;
  /** お客様が送ってきた物件の候補の名前（customerPropertyOptionsForAix の name） */
  customerShared?: ReadonlyArray<string>;
};

const squash = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/[　\s]+/g, "").toLowerCase();

/** 対象の物件（決まらない時は null）。source=brain は「ブレインの読み」 */
export function aixTargetProperty(o: TargetPropertyInput): Prefilled<string> | null {
  const base = propertyNamePrefill(o);
  if (base) return base;
  const pick = o.brain ?? null;
  if (!pick || !isBrainPickFresh(pick, o.latestCustomerAt ?? null)) return null;
  const ref = brainPickRef(pick);
  const display = (pick.name ?? ref?.display ?? "").trim();
  const b = squash(propertyBaseName(display));
  if (!display || b.length < 3) return null;
  const inCustomer = (o.customerTexts ?? []).some((t) => squash(t).includes(b));
  const inShared = (o.customerShared ?? []).some((n) => { const x = squash(propertyBaseName(n)); return x.length >= 3 && (x.includes(b) || b.includes(x)); });
  if (!inCustomer && !inShared) return null;
  return { value: display, source: "brain", reason: inCustomer ? "ブレインの今の物件（お客様の発言に名前あり）" : "ブレインの今の物件（お客様が送ってきた物件）" };
}
