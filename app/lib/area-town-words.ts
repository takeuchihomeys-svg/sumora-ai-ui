// app/lib/area-town-words.ts — 町か駅か決まっていない語（純関数・2026-12-08 作業員D・統括役の頼み）
//
// 竹内さん（12/08）: 物件検索は所在地か駅のどちらか一方でしか探せない。堀江・新町のように所在地（町）で探すか駅で探すか分からない語は
//   自分で決めず、統括役が竹内さんに確かめる。決まるまでは条件整理で「要確認」の印（other_requests に1行）を付け、desired_area は書き換えない。
// 表に入れるのは、駅の表（station_map）に確かな駅の行が無く、拡張の町の表（popup-maps.js TOWN_CODE_MAP）に町がある語だけ（推測で足さない）。
//   駅と町の両方ある語（天満・阿倍野・福島・野田・桃谷 等）は駅として読めるので、ここには入れない（一覧は報告に）
export const AREA_TOWN_PENDING_HEAD = "エリア要確認（所在地か駅か決め待ち）: ";

/** 語 → 所在地の案（区＋町名・拡張の TOWN_CODE_MAP にある物） */
export const AREA_TOWN_WORDS: Readonly<Record<string, { ward: string; towns: string[] }>> = {
  堀江: { ward: "大阪市西区", towns: ["北堀江", "南堀江"] },
  北堀江: { ward: "大阪市西区", towns: ["北堀江"] },
  南堀江: { ward: "大阪市西区", towns: ["南堀江"] },
  新町: { ward: "大阪市西区", towns: ["新町"] },
  江戸堀: { ward: "大阪市西区", towns: ["江戸堀"] },
  島之内: { ward: "大阪市中央区", towns: ["島之内"] },
  南船場: { ward: "大阪市中央区", towns: ["南船場"] },
  東高麗橋: { ward: "大阪市中央区", towns: ["東高麗橋"] },
  本庄西: { ward: "大阪市北区", towns: ["本庄西"] },
  喜連西: { ward: "大阪市平野区", towns: ["喜連西"] },
};

const SUFFIX = /(周辺|付近|辺り|あたり|近辺|近く|界隈|エリア|方面)+$/;
const PREFIX = /^(大阪府)?(大阪市)?(の)?(西区|中央区|北区|平野区)?(の)?/;

/** desired_area の中の決め待ちの語（区切りごとに見る・「〇〇周辺」「大阪市の堀江」も拾う・部分一致はしない） */
export function areaTownPendingWords(desiredArea: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of String(desiredArea ?? "").split(/[・、,，\/／\s()（）]+/)) {
    const w = part.trim().replace(/駅$/, "").replace(SUFFIX, "").replace(PREFIX, "").trim();
    if (w && AREA_TOWN_WORDS[w] && !out.includes(w)) out.push(w);
  }
  return out;
}

/** other_requests に要確認の1行（同じ行が既にあれば同じ物を返す） */
export function withAreaTownPendingNote(otherRequests: string | null | undefined, words: readonly string[]): string {
  const cur = String(otherRequests ?? "");
  if (!words.length) return cur;
  const line = `${AREA_TOWN_PENDING_HEAD}${words.join("・")}`;
  if (cur.split(/\r?\n/).some((l) => l.trim() === line)) return cur;
  return cur.trim() ? `${cur}\n${line}` : line;
}
