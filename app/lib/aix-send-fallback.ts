// app/lib/aix-send-fallback.ts — AIX【物件ピックアップした】の JSON の部品が拾えず文が空になった時の出口の守り（空で返さず、今までの作り方に落とす）
//
// 2026-12-03 作業員A（D の見つけ・統括役「出口の守り: 部品が拾えない時は空で返さず、今までの文の作り方に落とす」）:
//   YUMA の場面1（第二の段を使った束・PROPERTY_CONDITION_TIERS と AIX_PICKUP_* が on）を Claude で回すと、決まりの鍵（intro/pickup/expanded/…）でない
//   JSON（greeting・condition・condition_line）が返り、joinAixJsonParts が何も拾えず message_text が "" になった（2回とも）。DeepSeek は文になる。
// 決め（順に試す・どれも既定の動きを壊さない＝文が拾えた時は何もしない）:
//   ① 段の材料の行（tiersReason の note・words・anchor・extra・fit・guidance）を指示から外して、もう1回だけ作る＝今までの作り方（材料なし）で作り直す
//   ② それでも拾えなければ、最初の答えの JSON の文字の値を順に並べる（鍵が決まりに無くても文は入っている）。JSON の形の残り（{ } "鍵":）が残る時は使わない
//   ③ どれも駄目なら ""（今まで通り・呼ぶ側の失敗の扱い）
// スイッチ AIX_SEND_EMPTY_FALLBACK（既定 off）。① の作り直しは Claude を1回多く呼ぶ（空の時だけ）。
import { joinAixJsonParts } from "./aix-json-parts";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const aixSendEmptyFallbackOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_SEND_EMPTY_FALLBACK", env, STAGE_OFF);

/** 指示から段の材料の行を外す（入っていなければ同じ物） */
export function stripMaterialLines(user: string, lines: ReadonlyArray<string | null | undefined>): string {
  let u = String(user ?? "");
  for (const l of lines) {
    const x = String(l ?? "").trim();
    if (x) u = u.split(x).join("");
  }
  return u.replace(/\n{3,}/g, "\n\n");
}

/** JSON の文字の値を順に並べる（決まりの鍵でなくても）。JSON の形が残る・空なら "" */
export function valuesInOrder(raw: string): string {
  const m = String(raw ?? "").match(/\{[\s\S]*\}/);
  if (!m) return "";
  try {
    const o = JSON.parse(m[0]) as Record<string, unknown>;
    const vals = Object.values(o).filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim());
    const text = vals.join("\n\n").trim();
    if (!text || /[{}]|"[A-Za-z_]+"\s*:/.test(text)) return "";
    return text;
  } catch { return ""; }
}

export type FallbackResult = { text: string; how: "rebuilt" | "values" | "none"; parts: Record<string, string> | null };

/** 文が空の時の作り直し（文が有れば呼ばない） */
export async function sendTextFallback(o: {
  raw: string;
  user: string;
  order: ReadonlyArray<string>;
  materialLines: ReadonlyArray<string | null | undefined>;
  call: (user: string) => Promise<string>;
  env?: Env;
}): Promise<FallbackResult> {
  if (!aixSendEmptyFallbackOn(o.env)) return { text: "", how: "none", parts: null };
  const stripped = stripMaterialLines(o.user, o.materialLines);
  if (stripped !== o.user) {
    try {
      const raw2 = await o.call(stripped);
      const j = joinAixJsonParts(raw2, o.order);
      // 本体の部品（pickup）が拾えた時だけ採る（締めだけ拾えた等の欠けた文は採らない）
      const hasMain = !o.order.includes("pickup") || !!j.parts?.pickup?.trim();
      if (j.text.trim() && hasMain) return { text: j.text, how: "rebuilt", parts: j.salvaged ? null : j.parts };
    } catch { /* 下へ */ }
  }
  const v = valuesInOrder(o.raw);
  if (v) return { text: v, how: "values", parts: null };
  return { text: "", how: "none", parts: null };
}
