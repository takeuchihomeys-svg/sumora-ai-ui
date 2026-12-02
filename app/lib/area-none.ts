// app/lib/area-none.ts — 「エリアの指定なし」の言い方（⑨・竹内さんの決め「駅チカであれば問わない」＝エリアの指定なし→聞き直す）を、画面からも読める軽い形で持つ
//
// 2026-12-02 夕 作業員A（q481・D の見つけ）: hearing-form.pickupConditionsReady が、顧客の行の desired_area「駅チカであれば問わない」を
//   エリアありと数え、初回で物件ピックアップに行っていた（決め⑨は聞き直す）。D の condition-tiers.areaUnspecified と同じ判定を当てたいが、
//   hearing-form は画面（AixModal）からも読まれ、condition-tiers（area-want・osaka-geo の大きな表）を import すると画面の荷物が重くなる＝
//   正規表現だけを写してここに置く。元と同じかは試験（area-none.test）で condition-tiers.AREA_NONE_RE.source と比べて見張る（ずれたら赤）。
// スイッチ PICKUP_AREA_UNSPECIFIED（既定 off）。画面からも読まれるので switch-stage を import せず、サーバーで置かれる口を使う（area-want と同じ）。

export const AREA_NONE_RE = /^(?:指定なし|指定無し|特に(?:なし|無し|ない|指定なし)|なし|無し|どこでも|こだわらない|お任せ|おまかせ|未定)$|駅[チち]カ(?:なら|であれば|なら特に)?(?:どこでも|問わない|こだわらない)|(?:エリア|場所|地域)(?:は|に)?(?:問わない|こだわらない|どこでも)/;

/** condition-tiers.areaUnspecified と同じ判定（NFKC・末尾の句点を落とす） */
export function areaNoneText(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC").trim().replace(/[。．.！!]+$/, "");
  return !!t && AREA_NONE_RE.test(t);
}

type StagedFn = (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean;
export function pickupAreaUnspecifiedOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  if (g) return g("PICKUP_AREA_UNSPECIFIED", env, { kind: "off" });
  return (env.PICKUP_AREA_UNSPECIFIED ?? "").trim().toLowerCase() === "on";
}
