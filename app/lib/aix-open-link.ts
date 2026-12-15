// app/lib/aix-open-link.ts — 別の画面からトーク画面の AIX を「開くだけ」で渡す URL（/?conv=<会話>&open_aix=<種類>）
// 2026-12-16 作業員W4（竹内さん「AIX物件確認したまでおこなう」KB ad4efacc 案1）: AIX ツールのトークでお客様の持ち込み物件の印を押したら、
//   その会話の AIX【物件確認した】を開く（物件名は AIX の側が持ち込みの台帳から入れる・送るのはスタッフ）。
//   受ける種類は名簿の物だけ（知らない値は開かない）。作る側（PickupReview）と読む側（page.tsx）が同じ関数を使う
export const OPEN_AIX_TYPES = ["property_check_result"] as const;
export type OpenAixType = (typeof OPEN_AIX_TYPES)[number];
const ID_RE = /^[0-9a-f-]{36}$/i;

export function buildOpenAixHref(conversationId: string | null | undefined, aix: OpenAixType): string | null {
  if (!conversationId || !ID_RE.test(conversationId)) return null;
  return `/?conv=${encodeURIComponent(conversationId)}&open_aix=${encodeURIComponent(aix)}`;
}

export function parseOpenAixLink(search: string): { conv: string; aix: OpenAixType } | null {
  const q = new URLSearchParams(search);
  const conv = (q.get("conv") ?? "").trim();
  const aix = (q.get("open_aix") ?? "").trim();
  if (!ID_RE.test(conv)) return null;
  if (!(OPEN_AIX_TYPES as readonly string[]).includes(aix)) return null;
  return { conv, aix: aix as OpenAixType };
}
