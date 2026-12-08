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

/**
 * 竹内さんの決め（12/08 午後）: 町の語と「〇〇周辺」は所在地ではなく近くの駅で探す（「周辺は駅でカバーできる・地域だと検索絞りすぎて複雑になる」）。
 * 町の語 → 近くの駅（station_map の token）。推測で書かず、scripts/area-town-stations-1208.ts の裏付けで選んだ:
 *   ①その町の所在地の実際の物件（property_pickups の資料の「区＋町名」）の最寄り駅で2件以上・最短徒歩7分以内
 *   ②物件が一番多い駅から 1.5km 以内（osaka-geo の座標）③実際の検索（search_audits）で押した駅を見比べた。件数の多い順に最大5駅
 *   物件が少ない町（東高麗橋・本庄西・喜連西）は1件の駅・徒歩10分以内も足した（2駅に届かないため・why に書く）
 * 表に無い町（池田市渋谷 等・物件も検索も無い）は今までどおり要確認。
 */
export const AREA_TOWN_STATIONS: Readonly<Record<string, { stations: string[]; why: string }>> = {
  堀江: { stations: ["西長堀", "桜川", "西大橋", "四ツ橋", "心斎橋"], why: "物件61件（西長堀26・桜川26・西大橋16・四ツ橋13・心斎橋7）・検索で桜川13・西長堀7" },
  北堀江: { stations: ["西大橋", "四ツ橋", "西長堀", "桜川", "心斎橋"], why: "物件30件（西大橋11・四ツ橋9・西長堀9・桜川7・心斎橋7）" },
  南堀江: { stations: ["桜川", "西長堀", "西大橋", "ドーム前千代崎", "四ツ橋"], why: "物件32件（桜川20・西長堀17・西大橋6・ドーム前千代崎5・四ツ橋4）・検索で桜川3・西長堀3" },
  新町: { stations: ["西長堀", "阿波座", "四ツ橋", "桜川", "本町"], why: "物件40件（西長堀14・阿波座11・四ツ橋3・桜川3・本町2）・検索で桜川3・西長堀3" },
  江戸堀: { stations: ["阿波座", "肥後橋"], why: "物件14件（阿波座6・肥後橋3）" },
  島之内: { stations: ["長堀橋", "松屋町", "日本橋"], why: "物件10件（長堀橋9・松屋町5・日本橋3）・検索で松屋町1" },
  南船場: { stations: ["長堀橋", "松屋町", "堺筋本町", "なんば", "心斎橋"], why: "物件106件（長堀橋16・松屋町13・堺筋本町12・なんば7・心斎橋7）・検索で松屋町1" },
  東高麗橋: { stations: ["北浜", "天満橋", "堺筋本町"], why: "物件3件（北浜3・天満橋1・堺筋本町1）・少ないので1件の駅も" },
  本庄西: { stations: ["天神橋筋六丁目", "中崎町"], why: "物件4件（天神橋筋六丁目3・中崎町2・徒歩9分）・検索で天神橋筋六丁目2・中津2" },
  喜連西: { stations: ["喜連瓜破", "平野"], why: "物件2件（平野1・喜連瓜破1・徒歩9〜10分）・少ない" },
  // 2026-12-09 0時すぎ 竹内さん「それでよい」（統括役経由・実物 95d81930「瓦屋町周辺」）。谷町六丁目（3件・徒歩8分・0.37km）は徒歩7分の線の外なので入れない（竹内さんの決め）
  瓦屋町: { stations: ["松屋町", "長堀橋", "谷町九丁目", "日本橋"], why: "物件12件（松屋町8・長堀橋6・谷町九丁目4・日本橋3・最短徒歩3〜6分）・検索で松屋町1・谷町六丁目は徒歩8分で外す（竹内さん 12/09）" },
  // ミナミは町ではなく地名（osaka-geo の「ミナミ（難波・心斎橋）」）。検索で押した駅も心斎橋・なんば・難波
  ミナミ: { stations: ["なんば", "難波", "心斎橋"], why: "osaka-geo の地名の定義（難波・心斎橋）・検索で心斎橋・なんば・難波" },
  みなみ: { stations: ["なんば", "難波", "心斎橋"], why: "ミナミと同じ" },
};

const SUFFIX = /(周辺|付近|辺り|あたり|近辺|近く|界隈|エリア|方面)+$/;
const PREFIX = /^(大阪府)?(大阪市)?(の)?(西区|中央区|北区|平野区)?(の)?/;

/** 語の形をそろえる（「大阪市の堀江」「本庄西周辺」「堀江エリア」→ 堀江・本庄西） */
export const townWordKey = (part: string) => part.trim().replace(/駅$/, "").replace(SUFFIX, "").replace(PREFIX, "").trim();

/** 町の語 → 近くの駅（純関数・DB なし・表に無い語は null）。C の通勤の欄の読みからも使う */
export function townWordStations(word: string | null | undefined): string[] | null {
  const k = townWordKey(String(word ?? ""));
  return k && AREA_TOWN_STATIONS[k] ? [...AREA_TOWN_STATIONS[k].stations] : null;
}

/**
 * 2026-12-08 夜 作業員D（統括役の頼み・STORE の見張りで 95d81930「瓦屋町周辺」が印も付かずに残った）: 町の表に無い「〇〇町（周辺）」の語。
 *   区切りごとに見て、語の形（townWordKey）が「町」で終わり、駅の表に無く（isStation が false）、町の表（AREA_TOWN_WORDS・AREA_TOWN_STATIONS）にも無い物だけ。
 *   区・市を含む語は拾わない（区で探す話は別）。推測で駅に直さない＝要確認の1行に載せるだけ（AREA_TOWN_UNKNOWN_PENDING 既定 off）
 */
export function unknownTownWords(desiredArea: string | null | undefined, isStation: (w: string) => boolean): string[] {
  const out: string[] = [];
  for (const part of String(desiredArea ?? "").split(/[・、,，\/／\s()（）]+/)) {
    const w = townWordKey(part);
    if (!/^[^\s区市府県]{1,6}町$/.test(w)) continue;
    if (AREA_TOWN_WORDS[w] || AREA_TOWN_STATIONS[w] || isStation(w) || out.includes(w)) continue;
    out.push(w);
  }
  return out;
}

/** desired_area の中の決め待ちの語（区切りごとに見る・「〇〇周辺」「大阪市の堀江」も拾う・部分一致はしない） */
export function areaTownPendingWords(desiredArea: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of String(desiredArea ?? "").split(/[・、,，\/／\s()（）]+/)) {
    const w = townWordKey(part);
    if (w && AREA_TOWN_WORDS[w] && !out.includes(w)) out.push(w);
  }
  return out;
}

/**
 * desired_area の町の語を近くの駅に置き換えた文（区切りは「、」）。町の語が1つも無い時は null。
 * 町の語でない区切りはそのまま残す（後の駅の読みと「区切りごとに必ず当たる」の確かめに任せる＝黙って落とさない）
 */
export function replaceTownWordsWithStations(desiredArea: string | null | undefined): { text: string; words: string[] } | null {
  const parts = String(desiredArea ?? "").split(/[・、,，\/／\s()（）]+/).map((p) => p.trim()).filter(Boolean);
  const words: string[] = [], out: string[] = [];
  for (const p of parts) {
    const st = townWordStations(p);
    if (st) { const k = townWordKey(p); if (!words.includes(k)) words.push(k); out.push(...st); } else out.push(p);
  }
  return words.length ? { text: out.join("、"), words } : null;
}

/** other_requests から要確認の1行を外す（町の語を駅にできた時） */
export function withoutAreaTownPendingNote(otherRequests: string | null | undefined): string {
  return String(otherRequests ?? "").split(/\r?\n/).filter((l) => !l.trim().startsWith(AREA_TOWN_PENDING_HEAD)).join("\n");
}

/** other_requests に要確認の1行（同じ行が既にあれば同じ物を返す） */
export function withAreaTownPendingNote(otherRequests: string | null | undefined, words: readonly string[]): string {
  const cur = String(otherRequests ?? "");
  if (!words.length) return cur;
  const line = `${AREA_TOWN_PENDING_HEAD}${words.join("・")}`;
  if (cur.split(/\r?\n/).some((l) => l.trim() === line)) return cur;
  return cur.trim() ? `${cur}\n${line}` : line;
}
