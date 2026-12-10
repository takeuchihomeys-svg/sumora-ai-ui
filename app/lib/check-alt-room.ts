// app/lib/check-alt-room.ts — AIX【物件確認した】→「別の部屋が募集してた（満室だが代替あり）」の部屋の読み取りと、竹内さんの形の文（純関数・DB/LLM なし）
//
// 2026-12-10 作業員D（竹内さん 12/10 19:15 の直接の指示・統括役経由・AI 提案タブ 07f16c38／11e72a73 に竹内さんの言葉のまま記録・KB【決定】2行）:
//   ①「自動で読み取れるようにする。自動読み取りもちゃんと質高く読み取るようにする。ボタンが必要ならボタンつけて読み取るのも大丈夫。
//     生成の際にちゃんと作れたら問題ないが ここ自動でちゃんと理解して反映できるのならここの部分べつになくても大丈夫ボタン人押してちゃんと読みとって理解できれば良い
//     分からない場合の時の為に入力する形で」（欄: 募集終了だったお部屋（階数・号室）／代わりに案内するお部屋（号室））
//   ②「残り1部屋」のボタン（代替お部屋の間取り と 物件・部屋の画像 の間）: 押した時だけ ONE_ROOM_LINE を入れる。
//   竹内さんの実物（12/10 19:12・名前と建物名は伏せた）:
//     「〇〇さんお送り頂きました〇〇 9階のお部屋につきまして確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！
//      同じ間取りのお部屋でこちら4階部分のお部屋募集でております！！
//      1部屋のみの募集となりますのでお気に召されましたらお申込みしお部屋抑えさせて頂きます！！
//      お手隙の際にご査収ください😌！！」
//   旧の固定の文（aix/action の同じ間取り）は「募集終了しておりました！！／別の階数となりますが、同じ間取りで／[物件名]で現在募集中のお部屋御座いましたので、
//     最大限割引しました御見積書と併せてお送りさせて頂きました！！」＝代わりの部屋の階を書かず、見積書を同封していなくても見積書の文が入る。
// 読みの元（欄が空の時だけ・根拠が無ければ null＝今の入力の欄のまま）:
//   募集終了だった部屋 … お客様が送った物件の文（「〇〇 9階」「〇〇 905号室」）。こちらが「〇〇 9階の募集状況確認させて頂きます」と約束した文でもよい（同じ部屋）
//   代わりの部屋     … 同封の見積書の読み（見出しの「〇〇 402号室」）・物件資料の画像の読み（所在階・号室）。終わった部屋と同じ階・号室なら採らない
// スイッチ: 画面 NEXT_PUBLIC_CHECK_ALT_ASSIST（欄の先入れ・残り1部屋のボタン・既定 off）／文 CHECK_ALT_TAKEUCHI_FORM（段階で読む・既定 off）

import { stagedOnGlobal } from "./staged-global";

/** 資料の画像から読む代わりの部屋の階（読めなければ置き換えで消す） */
export const ALT_FLOOR_SLOT = "[募集中の階]";
/** 置き換えの後に残った印を消す（読めなかった時） */
export function dropAltSlot(text: string): string { return String(text ?? "").split(`こちら${ALT_FLOOR_SLOT}の`).join("こちらの").split(ALT_FLOOR_SLOT).join(""); }
export const ONE_ROOM_LINE = "1部屋のみの募集となりますのでお気に召されましたらお申込みしお部屋抑えさせて頂きます！！";

export function checkAltAssistOn(v: string | undefined = typeof process !== "undefined" ? process.env.NEXT_PUBLIC_CHECK_ALT_ASSIST : undefined): boolean {
  return (v ?? "").trim().toLowerCase() === "on";
}
export function checkAltTakeuchiFormOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("CHECK_ALT_TAKEUCHI_FORM", env);
}

export type Room = { floor: number | null; unit: string | null };
const nfkc = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");
const kanjiFloor: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

/** 文から部屋（階・号室）を1つ読む。号室があれば階は号室の上の桁から（3〜4桁の時だけ） */
export function roomOfText(text: string | null | undefined): Room | null {
  const t = nfkc(text).replace(/https?:\/\/\S+/g, " ");
  const unitM = t.match(/(?<![0-9])([0-9]{3,4})\s*号室?/) ?? t.match(/(?<![0-9A-Za-z])([0-9]{3,4})(?=\s*(?:の(?:お)?部屋|$))/m);
  const floorM = t.match(/(?<![0-9])([0-9]{1,2})\s*(?:階|F)(?![0-9])/) ?? t.match(/([一二三四五六七八九十])階/);
  const unit = unitM ? unitM[1].replace(/^0+/, "") : null;
  let floor: number | null = floorM ? (/^[0-9]+$/.test(floorM[1]) ? Number(floorM[1]) : kanjiFloor[floorM[1]] ?? null) : null;
  if (floor == null && unit && unit.length >= 3) floor = Number(unit.slice(0, unit.length - 2)) || null;
  if (floor != null && (floor < 1 || floor > 60)) floor = null;
  return floor == null && !unit ? null : { floor, unit };
}

type Msg = { sender: string; text?: string | null };
const CHECK_PROMISE_RE = /募集状況(?:の)?確認|確認させて頂きます|確認させていただきます|お調べ/;

/** 募集終了だった部屋（会話から）: 一番新しい「こちらの確認の約束」の文、無ければその前のお客様の文から（建物名と一緒に階・号室が書かれた物） */
export function endedRoomFromConversation(msgs: ReadonlyArray<Msg>, building?: string | null): Room | null {
  const b = nfkc(building).replace(/\s+/g, "");
  const hasB = (t: string) => !b || b.length < 3 || nfkc(t).replace(/\s+/g, "").includes(b.slice(0, Math.min(b.length, 8)));
  for (let i = msgs.length - 1; i >= 0 && i >= msgs.length - 12; i--) {
    const m = msgs[i]; const t = String(m.text ?? "");
    if (!t.trim() || /^\[(?:画像|動画|スタンプ|ファイル)\]$/.test(t.trim())) continue;
    if (m.sender !== "customer" && /募集に出ていない|募集終了|満室/.test(t)) return null; // もう結果を送った後＝別の番
    if (m.sender !== "customer" && !CHECK_PROMISE_RE.test(t)) continue;
    if (!hasB(t)) continue;
    const r = roomOfText(t.split(/\n/).filter((l) => !/https?:\/\//.test(l) || /階|号/.test(l)).join("\n"));
    if (r) return r;
  }
  return null;
}

/** 代わりの部屋（同封の見積書の読み・物件資料の読みの文から）。終わった部屋と同じなら採らない */
export function altRoomFromDocs(texts: ReadonlyArray<string | null | undefined>, ended: Room | null): Room | null {
  for (const t of texts) {
    const r = roomOfText(t);
    if (!r) continue;
    if (ended && ((ended.unit && r.unit && ended.unit === r.unit) || (!r.unit && ended.floor != null && r.floor === ended.floor))) continue;
    return r;
  }
  return null;
}

export const roomLabel = (r: Room | null | undefined, opts: { part?: boolean } = {}): string =>
  !r ? "" : r.unit ? `${r.unit}号室` : r.floor != null ? `${r.floor}階${opts.part ? "部分" : ""}` : "";

/** 竹内さんの形（同じ間取り）。[物件名] は呼ぶ側で置き換える。代わりの部屋が分からない時は「こちらのお部屋」 */
export function takeuchiAltSameText(o: { greeting?: string; /** 挨拶が無い時（今日もう送った）の呼びかけ（竹内さんの実物「〇〇さんお送り頂きました…」） */ callName?: string; /** 代わりの部屋が分からず資料の画像がある時: 「[募集中の階]」を置き、画像を読む呼び出しで置き換える（読めなければ消す） */ altPlaceholder?: boolean; ended: Room | null; alt: Room | null; oneRoom: boolean; estimateEnclosed: boolean }): string {
  const ended = roomLabel(o.ended);
  const alt = o.alt ? (o.alt.floor != null ? `${o.alt.floor}階部分` : roomLabel(o.alt)) : "";
  return [
    `${o.greeting ? `${o.greeting}\n` : o.callName ? `${o.callName}さん` : ""}お送り頂きました[物件名]${ended ? ` ${ended}` : ""}のお部屋につきまして確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！`,
    alt ? `同じ間取りのお部屋でこちら${alt}のお部屋募集でております！！` : o.altPlaceholder ? `同じ間取りのお部屋でこちら${ALT_FLOOR_SLOT}のお部屋募集でております！！` : "同じ間取りのお部屋でこちらのお部屋募集でております！！",
    o.oneRoom ? ONE_ROOM_LINE : "",
    o.estimateEnclosed ? "最大限割引しました初期費用の御見積書も併せてお送りさせて頂きました！！" : "",
    "お手隙の際にご査収ください😌！！",
  ].filter(Boolean).join("\n");
}
