// app/lib/aix-property-choices.ts — AIX【物件確認した】【見積書送る】で選ぶ「この会話の AIX ツールの物件」の一覧（純関数・DB/ネットに触れない・画面から import してよい）
//
// 2026-12-06 作業員A（竹内さん 17時・最優先「物件確認した・見積書送る で、AIX ツールの物件から選択できるようにする。そうすればより簡単に送れる」）:
//   集める元（読むのは app/api/aix-property-choices・どれも読むだけ）:
//     売上サポの行（property_pickups）／送った物件（sent_properties・お客様に届いた行）／送った画像（sent_image_properties・物件確認した＝お客様の持ち込み・見積）／
//     見積の記録（estimate_records）／見積書ツールの引き継ぎで分かるお客様の物件（引用・名前・持ち込み）
//   まとめ方: 建物名＋号室（sent-room-match と同じ正規化）で1つに。号室の無い行は、同じ建物の号室のある物がちょうど1つならそこへ寄せ、それ以外は建物名だけの別の物。新しい順。
//   札: どこから来たか（「12/03 送った」「お客様が送った」「売上サポ 12/06」「見積 12/04」）を短く。
//   押した時に入れる物: 物件名・号室・資料の画像（お客様に送る1ページ目＞送った画像＞お客様の画像）・PDF・売上サポの行の id（見積書ツールを物件セットで開く）・送った見積書の画像。
//   スイッチ NEXT_PUBLIC_AIX_PROPERTY_CHOICE（既定 off・画面が読む）
import { normRoomName, roomKeyOf, usableRoomName } from "./sent-room-match";

export type ChoiceSource = "pickup" | "sent" | "customer" | "estimate";
export type AixPropertyChoice = {
  key: string;
  name: string;
  room: string | null;
  /** 「物件名 号室」 */
  label: string;
  /** 一番新しい出来事の時刻（並び） */
  at: string;
  /** 出所の札（新しい順・最大3） */
  badges: string[];
  sources: ChoiceSource[];
  /** 資料の画像（先頭が一番よい物・最大4） */
  imageUrls: string[];
  pdfUrl: string | null;
  /** 売上サポの行（見積書ツールを物件セットで開く・一番新しい行） */
  pickupId: number | null;
  /** 送った見積書の画像（一番新しい物） */
  estimateImageUrl: string | null;
  /** 見積の記録がある（画像が無くても） */
  hasEstimateRecord: boolean;
};

export type ChoiceInput = {
  pickups: ReadonlyArray<{ id: number; property_name: string | null; room_no: string | null; created_at: string; sent_at: string | null; status: string | null; page_image_url?: string | null; trim_image_url?: string | null; pdf_blob_url?: string | null; pdf_url?: string | null }>;
  sent: ReadonlyArray<{ property_name: string | null; room_no: string | null; sent_at: string | null; channel: string | null; source: string | null; image_url?: string | null }>;
  sentImages: ReadonlyArray<{ property_name: string | null; room_no: string | null; channel: string | null; created_at: string; image_url: string | null }>;
  estimates: ReadonlyArray<{ property_name: string | null; room_no: string | null; created_at: string }>;
  /** 見積書ツールの引き継ぎの物件（お客様が指した物だけ渡す） */
  customer: ReadonlyArray<{ name: string; room: string | null; at: string | null; imageUrls: string[] }>;
};

const JST = 9 * 3600_000;
export function mmdd(iso: string | null | undefined): string {
  const t = Date.parse(String(iso ?? ""));
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + JST);
  return `${d.getUTCMonth() + 1}/${String(d.getUTCDate()).padStart(2, "0")}`;
}
const CHANNEL_JA: Record<string, string> = { pickup: "ピックアップ", recommendation: "オススメ", check: "物件確認", estimate: "見積", staff_image: "画像" };

/** まとめる鍵（号室あり＝建物名＋号室・無し＝建物名だけ・読めない名前は null） */
export function choiceKey(name: string | null | undefined, room: string | null | undefined): string | null {
  const n = normRoomName(name);
  if (!n || !usableRoomName(name)) return null;
  const r = roomKeyOf(room);
  return r ? `${n}|${r}` : `${n}|`;
}

type Ev = { at: string; badge: string; source: ChoiceSource; name: string; room: string | null; images?: Array<string | null | undefined>; pdf?: string | null; pickupId?: number | null; estimateImage?: string | null; estimateRecord?: boolean };

export function buildAixPropertyChoices(i: ChoiceInput, max = 20): AixPropertyChoice[] {
  const evs: Ev[] = [];
  for (const p of i.pickups) {
    if (!p.property_name) continue;
    const sent = !!p.sent_at || p.status === "sent";
    evs.push({ at: p.sent_at ?? p.created_at, badge: sent ? `${mmdd(p.sent_at ?? p.created_at)} 送った` : `売上サポ ${mmdd(p.created_at)}`, source: sent ? "sent" : "pickup", name: p.property_name, room: p.room_no,
      images: [p.page_image_url, p.trim_image_url], pdf: p.pdf_blob_url ?? p.pdf_url ?? null, pickupId: p.id });
  }
  for (const s of i.sent) {
    if (!s.property_name || !s.sent_at) continue;
    const isCheck = s.channel === "check" || s.source === "aix:property_check_result";
    evs.push({ at: s.sent_at, badge: isCheck ? `お客様が送った（${mmdd(s.sent_at)} 確認）` : `${mmdd(s.sent_at)} 送った${s.channel && CHANNEL_JA[s.channel] ? `（${CHANNEL_JA[s.channel]}）` : ""}`,
      source: isCheck ? "customer" : "sent", name: s.property_name, room: s.room_no, images: [s.image_url] });
  }
  for (const s of i.sentImages) {
    if (!s.property_name) continue;
    if (s.channel === "estimate") evs.push({ at: s.created_at, badge: `見積 ${mmdd(s.created_at)} 送った`, source: "estimate", name: s.property_name, room: s.room_no, estimateImage: s.image_url });
    else if (s.channel === "check") evs.push({ at: s.created_at, badge: `お客様が送った（${mmdd(s.created_at)} 確認）`, source: "customer", name: s.property_name, room: s.room_no, images: [s.image_url] });
    else evs.push({ at: s.created_at, badge: `${mmdd(s.created_at)} 送った${s.channel && CHANNEL_JA[s.channel] ? `（${CHANNEL_JA[s.channel]}）` : ""}`, source: "sent", name: s.property_name, room: s.room_no, images: [s.image_url] });
  }
  for (const e of i.estimates) if (e.property_name) evs.push({ at: e.created_at, badge: `見積 ${mmdd(e.created_at)}`, source: "estimate", name: e.property_name, room: e.room_no, estimateRecord: true });
  for (const c of i.customer) evs.push({ at: c.at ?? "", badge: `お客様が送った${c.at ? `（${mmdd(c.at)}）` : ""}`, source: "customer", name: c.name, room: c.room, images: c.imageUrls });

  const byKey = new Map<string, { evs: Ev[] }>();
  for (const e of evs) {
    const k = choiceKey(e.name, e.room);
    if (!k) continue;
    const g = byKey.get(k) ?? { evs: [] };
    g.evs.push(e);
    byKey.set(k, g);
  }
  // 号室の無い記録は、同じ建物の号室のある物がちょうど1つの時だけそこへ寄せる（2つ以上なら決めない＝別の物のまま）
  for (const [k, g] of [...byKey]) {
    if (!k.endsWith("|")) continue;
    const roomed = [...byKey.keys()].filter((x) => x !== k && x.startsWith(k));
    if (roomed.length === 1) { byKey.get(roomed[0])!.evs.push(...g.evs); byKey.delete(k); }
  }
  const out: AixPropertyChoice[] = [];
  for (const [key, g] of byKey) {
    const es = g.evs.slice().sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
    // 表示の名前・号室: 号室のある一番新しい出来事（無ければ一番新しい物）
    const head = es.find((e) => String(e.room ?? "").trim()) ?? es[0];
    const room = head.room && String(head.room).trim() ? String(head.room).trim().replace(/号室?$/, "") : null;
    const name = String(head.name).trim();
    const badges: string[] = [];
    for (const e of es) if (!badges.includes(e.badge)) badges.push(e.badge);
    const imgs: string[] = [];
    // 資料の画像の順: 売上サポの資料（お客様に送る1ページ目）→ 送った画像 → お客様の画像
    for (const src of ["pickup", "sent", "customer"] as const) for (const e of es) if ((src === "pickup" ? e.pickupId != null : e.source === src)) for (const u of e.images ?? []) if (u && !imgs.includes(u)) imgs.push(u);
    out.push({
      key, name, room, label: `${name}${room ? ` ${room}` : ""}`, at: es[0].at, badges: badges.slice(0, 3),
      sources: [...new Set(es.map((e) => e.source))],
      imageUrls: imgs.slice(0, 4),
      pdfUrl: es.find((e) => e.pdf)?.pdf ?? null,
      pickupId: es.find((e) => e.pickupId != null)?.pickupId ?? null,
      estimateImageUrl: es.find((e) => e.estimateImage)?.estimateImage ?? null,
      hasEstimateRecord: es.some((e) => e.estimateRecord || e.estimateImage),
    });
  }
  return out.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0)).slice(0, max);
}

/** 画面のスイッチ（NEXT_PUBLIC_ は画面の組み立て時に埋まる＝引数で渡せるようにする） */
export function aixPropertyChoiceOn(v: string | undefined = process.env.NEXT_PUBLIC_AIX_PROPERTY_CHOICE): boolean {
  return (v ?? "").trim().toLowerCase() === "on";
}
