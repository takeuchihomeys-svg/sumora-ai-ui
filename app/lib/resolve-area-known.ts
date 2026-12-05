// app/lib/resolve-area-known.ts — resolve-area で、LLM の前に名簿（osaka-geo の駅の索引）で駅に直す語を選ぶ（2026-12-05 作業員D・純関数）
//   駅を58個以上並べた desired_area で realpro の駅が0個になった穴（Haiku の抽出の JSON が max_tokens で切れた）の直し。
//   市・区・郡・都道府県の付く語（茨木市・守口市）は駅か地域か文脈で決まるので LLM に残す。数字で始まる語も残す。
import { isKnownStation, normStation } from "./osaka-geo";

/** 名簿に完全に当たる駅の語と、その他の語に分ける */
export function splitKnownStations(tokens: ReadonlyArray<string>): { known: string[]; rest: string[] } {
  const known: string[] = [], rest: string[] = [];
  for (const t of tokens) {
    if (!/[都道府県市区郡]/.test(t) && !/^[0-9０-９]/.test(t) && isKnownStation(t)) known.push(t);
    else rest.push(t);
  }
  return { known, rest };
}

/** station_map に問い合わせる名前（書いた形と寄せた形の両方） */
export const lookupNames = (known: ReadonlyArray<string>): string[] => [...new Set(known.flatMap((t) => [t, normStation(t)]))];

/** 直った後に LLM に渡す語（直らなかった名簿の語＋その他の語）。全部直れば空＝LLM を呼ばない */
export function tokensForLlm(tokens: ReadonlyArray<string>, resolvedNames: ReadonlySet<string>): string[] {
  const { known } = splitKnownStations(tokens);
  const ok = new Set(known.filter((t) => resolvedNames.has(t) || resolvedNames.has(normStation(t))));
  return tokens.filter((t) => !ok.has(t));
}

/**
 * 駅の名前（と「駅」）と区切りだけの文か（括弧・周辺・エリア・まで・分 等の言い方が無い）。
 *   resolve-area の語の分けは括弧の中と「周辺・エリア・付近」を消すので、語が全部駅に直っても、言い方のある文は LLM に全文を渡す
 *   （直近150人の比べ 12/05: 「中央区(日本橋近く)」の日本橋・「谷町九丁目エリア」の広がり・「なんば周辺」の区が落ちた）。
 *   words＝路線・区として読めた語も含めて、文の中に書いてある語（parseTokens の後の語ではなく、字のまま当てる）
 */
export function isPureList(text: string, words: ReadonlyArray<string>): boolean {
  let s = String(text ?? "").normalize("NFKC");
  if (/[()（）]/.test(s)) return false;
  for (const w of [...words].sort((a, b) => b.length - a.length)) if (w) s = s.split(w.normalize("NFKC")).join(" ");
  return s.replace(/駅/g, "").replace(/[\s、。,，・/／]+/g, "") === "";
}
