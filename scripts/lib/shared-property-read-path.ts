// scripts/lib/shared-property-read-path.ts — お客様が送ってきた物件（URL・画像）の名前が、どこで読まれ・どこで落ちるかを1通ずつ決める（純関数・DB/LLM なし）
//
// 2026-12-25 作業員W1（台帳 #1671・統括役 12/24 23時半「#1662 の直し 1〜3 の後。直す前に読みの道を調べる（推測で直さない）」・
//   竹内さんの決め d2ea9e87「AIXの物件確認したの物件判断する部分かなり弱いので強化する」）:
//   #1662 の分け（12/24 23時）で、AIX【物件確認した】の物件名の欄に台帳（app/lib/property-thread.ts＝ブレインの物件ごとの記録・先入れの元）の
//   物件が無かった 32通のうち 17通は、お客様が URL か画像だけで物件を送った番だった。台帳のお客様の発言の枝をそのまま辿ると、名前の入り方は:
//     共有文（SUUMO「物件名 / URL」・athome「物件名：」）→ customerSharedPropertyNames → 台帳に入る（share_text）
//     画像の書き起こし（line-webhook の Vision → messages.text「[画像] 【見出し】\n…」）→ extractScreenshotProperty →
//       40字以内・文の形でない名前だけ台帳に入る（image_named）／名前の形はあるが線で落ちる（image_named_dropped）
//     持ち込みの後に名前だけ送る → customerNamedAfterShare → 台帳に入る（持ち込みの通の afterName）
//     SUUMO の URL だけ（共有文に名前が無い）→ 受け取った時にページを読み customer_portal_reads に名前を残す（app/lib/portal-read-store.ts・
//       PORTAL_READ_STORE）が、台帳は customer_portal_reads を読まない＝台帳に入らない（読むのは 🌟 の物件検索 customer-sent-property-server だけ）（suumo_url_bare）
//     SUUMO 以外の URL だけ（other_url_bare）・名前の無い物件の画像（image_nameless）・書き起こしの無い画像（image_untranscribed）→ どこも名前を持たない
//       （名前の無い画像を「こちらが送った部屋」に指紋で当てる部品 app/lib/turn-shared-property.ts は TURN_SHARED_PROPERTY_TARGET（既定 off・env だけ）で、
//        ブレインの今の番の物件にしか使わない＝台帳には入らない）
//   台帳に入った名前も、先入れ（app/lib/aix-brought-prefill.ts broughtForCheck）では cleanBroughtName の線を通った物だけが欄に入る（もう1つの落ちる所）。
//   ここは1通ずつ「どの道か・今の台帳に入る名前・ページの読みの名前・持ち込みの後の名前」を決め、送った AIX の物件名がどの道で読めたかを分けるだけ。
//   数えるのは scripts/audit-shared-property-read-path.ts（夜だけ）。台帳の作りが変わったら試験（台帳の文字を読む）が止まる＝ここも直す
import { customerSharedPropertyNames, customerNamedAfterShare } from "../../app/lib/customer-property-names";
import { extractScreenshotProperty } from "../../app/lib/own-property-match";
import { savedImageKind, imageKindGroup, stripImageLabel } from "../../app/lib/image-label";
import { PROPERTY_PORTAL_URL_RE } from "../../app/lib/customer-state";
import { matchLoose } from "../../app/lib/property-name-loose";
import { cleanBroughtName } from "../../app/lib/aix-brought-prefill";

export const READ_PATHS = ["share_text", "image_named", "image_named_dropped", "suumo_url_bare", "other_url_bare", "image_nameless", "image_untranscribed"] as const;
export type ReadPath = typeof READ_PATHS[number];
export const READ_PATH_JA: Readonly<Record<ReadPath, string>> = {
  share_text: "共有文の物件名（台帳に入る）",
  image_named: "画像の書き起こしの物件名（台帳に入る）",
  image_named_dropped: "画像の書き起こしに名前の形・台帳の線（40字・文の形）で落ちる",
  suumo_url_bare: "SUUMO の URL だけ（ページの読み customer_portal_reads だけが名前を持つ・台帳は読まない）",
  other_url_bare: "SUUMO 以外の URL だけ（どこも読まない）",
  image_nameless: "名前の無い物件の画像（㎡・間取り・家賃だけ）",
  image_untranscribed: "書き起こしの無い画像（[画像] だけ）",
};
/** 今の台帳（property-thread）に名前が入る道 */
export const LEDGER_NAMED_PATHS: ReadonlySet<ReadPath> = new Set<ReadPath>(["share_text", "image_named"]);

export type ShareMsg = { id: string; sender: string | null; text: string | null; created_at: string };
export type PortalRead = { url: string; message_id: string | null; property_name: string | null; status: string | null };
export type ShareRead = {
  msgId: string; at: string; path: ReadPath;
  /** 今の台帳に入る名前（share_text・image_named の時だけ） */
  ledgerNames: string[];
  /** 線で落ちた画像の名前（image_named_dropped の時だけ・数えるため） */
  droppedName: string | null;
  /** 受け取った時のページの読みの名前（SUUMO の URL の時だけ・読めた物だけ） */
  portalNames: string[];
  /** ページの読みの行があるか（失敗も含む） */
  portalRows: number;
  /** 持ち込みの後 72時間以内にお客様が名前だけ送った名前（台帳に入る） */
  afterNames: string[];
};

/** 台帳（property-thread）の画像の枝の線と同じ（書き起こしの文を物件名にしない・YUMA の実物 10/08）。台帳の文字が変わったら試験が止まる */
export const LEDGER_IMAGE_NAME_BAD_RE = /[。！!？?]|ません|おります|ございます|です|ます$/;
export const ledgerImageNameOk = (name: string) => name.length <= 40 && !LEDGER_IMAGE_NAME_BAD_RE.test(name);

const IMAGE_RE = /^\s*\[画像\]/;
const SUUMO_RE = /suumo\.jp/;

/** お客様の1通が物件の持ち込みなら道を決める（持ち込みでない通は null） */
export function readPathOf(m: ShareMsg, portal: ReadonlyArray<PortalRead>): Omit<ShareRead, "afterNames"> | null {
  if (m.sender !== "customer") return null;
  const text = String(m.text ?? "");
  const base = { msgId: m.id, at: m.created_at, ledgerNames: [] as string[], droppedName: null as string | null, portalNames: [] as string[], portalRows: 0 };
  if (IMAGE_RE.test(text)) {
    const kind = savedImageKind(text);
    if (kind && imageKindGroup(kind) === "non_property") return null; // 物件以外の画像（ペット・手続きの画面…）は持ち込みでない
    const body = stripImageLabel(text.replace(/^\s*\[画像\]\s*/, "")).trim();
    if (!body) return { ...base, path: "image_untranscribed" };
    const sp = extractScreenshotProperty(text);
    if (sp?.name) {
      const label = sp.room ? `${sp.name} ${sp.room}号室` : sp.name;
      return ledgerImageNameOk(sp.name) ? { ...base, path: "image_named", ledgerNames: [label] } : { ...base, path: "image_named_dropped", droppedName: label };
    }
    return { ...base, path: "image_nameless" };
  }
  if (!/https?:\/\//.test(text) || !PROPERTY_PORTAL_URL_RE.test(text)) return null;
  const cands = customerSharedPropertyNames([{ sender: "customer", text, createdAt: m.created_at }], { limit: 5 });
  if (cands.length) return { ...base, path: "share_text", ledgerNames: cands.map((c) => c.name) };
  if (!SUUMO_RE.test(text)) return { ...base, path: "other_url_bare" };
  const rows = portal.filter((p) => (p.message_id && p.message_id === m.id) || (!!p.url && text.includes(p.url)));
  return { ...base, path: "suumo_url_bare", portalRows: rows.length, portalNames: rows.filter((p) => p.status === "ok" && (p.property_name ?? "").trim()).map((p) => String(p.property_name).trim()) };
}

/** 会話の通（古い順）から持ち込みの通を全部（持ち込みの後の名前だけの通を持ち込みに結ぶ） */
export function sharedReadsOf(msgsOldestFirst: ReadonlyArray<ShareMsg>, portal: ReadonlyArray<PortalRead>, env: Record<string, string | undefined> = {}): ShareRead[] {
  const after = customerNamedAfterShare(msgsOldestFirst.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })), { env });
  const out: ShareRead[] = [];
  for (const m of msgsOldestFirst) {
    const r = readPathOf(m, portal);
    if (!r) continue;
    out.push({ ...r, afterNames: after.filter((a) => a.sharedAt === m.created_at).map((a) => a.label) });
  }
  return out;
}

export const SEND_KINDS = ["no_share", "ledger_hit", "clean_dropped", "after_name_hit", "portal_fixable", "dropped_fixable", "ledger_other", "suumo_unread", "other_url", "nameless_image", "untranscribed"] as const;
export type SendKind = typeof SEND_KINDS[number];
export const SEND_KIND_JA: Readonly<Record<SendKind, string>> = {
  no_share: "窓にお客様の持ち込みが無い（この台帳の型でない）",
  ledger_hit: "今の台帳の名前で当たる（先入れの線 cleanBroughtName も通る）",
  clean_dropped: "台帳の名前では当たるが、先入れの線（cleanBroughtName）で欄から消える",
  after_name_hit: "持ち込みの後の名前だけの通で当たる（台帳に入る）",
  portal_fixable: "台帳に無い・SUUMO のページの読みで当たる（customer_portal_reads をつなげば入る）",
  dropped_fixable: "台帳に無い・線で落ちた画像の名前で当たる",
  ledger_other: "持ち込みの名前はあるが送った物件と違う（スタッフが別の物件を選んだ）",
  suumo_unread: "SUUMO の URL だけ・ページの読みが無いか名前が違う",
  other_url: "SUUMO 以外の URL だけ（どこも読まない）",
  nameless_image: "名前の無い物件の画像",
  untranscribed: "書き起こしの無い画像",
};
const hit = (names: ReadonlyArray<string>, sent: ReadonlyArray<string>) => names.some((a) => sent.some((b) => { const k = matchLoose(a, b); return k === "same_room" || k === "same_building"; }));

/** 送った AIX【物件確認した】の物件名が、窓の持ち込みのどの道で読めたか（上から決める） */
export function sendKindOf(sent: ReadonlyArray<string>, shares: ReadonlyArray<ShareRead>): SendKind {
  const names = sent.map((s) => String(s ?? "").trim()).filter(Boolean);
  if (!shares.length) return "no_share";
  const ledger = shares.flatMap((s) => s.ledgerNames);
  if (hit(ledger.map((n) => cleanBroughtName(n)).filter((n): n is string => !!n), names)) return "ledger_hit";
  if (hit(ledger, names)) return "clean_dropped";
  if (hit(shares.flatMap((s) => s.afterNames), names)) return "after_name_hit";
  if (hit(shares.flatMap((s) => s.portalNames), names)) return "portal_fixable";
  if (hit(shares.flatMap((s) => (s.droppedName ? [s.droppedName] : [])), names)) return "dropped_fixable";
  const paths = new Set(shares.map((s) => s.path));
  if (shares.some((s) => s.ledgerNames.length || s.afterNames.length)) return "ledger_other";
  if (paths.has("suumo_url_bare")) return "suumo_unread";
  if (paths.has("other_url_bare")) return "other_url";
  if (paths.has("image_nameless") || paths.has("image_named_dropped")) return "nameless_image";
  return "untranscribed";
}

/** 窓＝台帳の先入れ broughtForCheck と同じ区切り: 前の物件確認した の送信より後〜この送信まで・その中の一番新しい持ち込みから72時間 */
export function windowShares(shares: ReadonlyArray<ShareRead>, sendAt: string, prevCheckAt: string | null, hours = 72): ShareRead[] {
  const t = Date.parse(sendAt), p = prevCheckAt ? Date.parse(prevCheckAt) : -Infinity;
  const xs = shares.filter((s) => { const x = Date.parse(s.at); return x > p && x <= t; });
  if (!xs.length) return [];
  const newest = Math.max(...xs.map((s) => Date.parse(s.at)));
  return xs.filter((s) => newest - Date.parse(s.at) <= hours * 3_600_000);
}
