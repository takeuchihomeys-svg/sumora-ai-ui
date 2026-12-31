// scripts/lib/extension-api-regions.ts — 拡張が呼ぶ口の場所の名簿（sin1 に置く＝vercel.json／iad1 に残す＝ここ・わけ付き）と、場所の決まっていない口の見つけ方（純関数＋ファイルの読み・LLM なし・DB なし）
//
// 2026-12-24 作業員W2（台帳 #1633・竹内さんの決め 12/24 19時「シンガポールで問題ないならシンガポールで行った方がいい」・KB 14097f34 の続き）:
//   #1481（12/23）で拡張が呼ぶ物件検索の口を sin1（DB の隣）に移した時、口の名簿を手で並べたので、拡張が本当に呼ぶ 36 の口（コメントにだけ出る4つを除く）のうち
//   14 が iad1 のままだった（統括役が 2.8.380 の拡張の /api/ と vercel.json を突き合わせて見つけた。例: search-params（sin1）→ resolve-area（iad1）→ DB（シンガポール）の遠回り）。
//   #1633 で 8 を sin1 へ（統括役の名簿の7つ＋名簿の外の seed-maps）・6 は下の名簿で残す（LINE・Blob・DB を読まない・感想）。
//   → 拡張が呼ぶ口は「sin1 に置く（vercel.json の functions.<path>.regions）」か「iad1 に残す（下の名簿・わけ付き）」のどちらかに必ず入る形にする。
//     どちらにも無い口（拡張に新しく足した口）は、毎朝と3時間ごとの流れの点検の settings_reach の行（scripts/check-improve-flow.ts）が赤にする。
//   ★ 拡張に口を足したら、vercel.json に sin1 を書くか、ここに残すわけを1行足す（どちらも無いと赤）。
//   数え方（静的）: chrome-extension/*.js の行の頭から始まるコメントを除いた本文の "/api/<道>" を、口のファイル（app/api/<道>/route.ts）がある一番長い頭に寄せる
//   （/api/property-pickups/talk?x=1 → property-pickups/talk・/api/x/123 → x）。口のファイルが無い道（外の API・消えた口）は数えない。
//   ※ 倉庫の拡張は 2.8.380。Chrome で動いている 2.8.381〜388 は git に無い（12/24 統括役）＝その版で足した口は、倉庫に入るまで数えられない。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { regionDeclsFromVercelJson } from "./settings-reach";

// 行の頭から始まるコメントだけを除く（「//」の行と、行の頭の「/ *」から「* /」まで）。
//   settings-reach の stripComments（TS 向け）を拡張の JS に当てると、本文の文字列 "image/ *" のような所から次のコメントの終わりまでを消し、
//   本当に呼んでいる口を6つ落とした（blob-upload・screen-watch・automation/trigger・property-pickups/trim・cron の2つ）＝見張りが黙る側に倒れる。
//   行の途中のコメントは残す（そこに書いた道は数える＝赤に倒れる側・害は小さい）。
//   ※ この注は「/ *」「* /」を離して書く（くっつけるとブロックのコメントが途中で閉じ、ファイルが読めなくなる）
export function stripLeadingComments(code: string): string {
  return code.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, " ").replace(/^[ \t]*\/\/[^\n]*/gm, "");
}

/** iad1 に残す口（道は app/api の下・わけ）。sin1 の名簿と重ねない（重なれば赤） */
export const EXTENSION_API_STAY_IAD1: Readonly<Record<string, string>> = {
  "notify-group": "LINE の群れへ送る口（KB 14097f34「返信・ブレイン・LINE の口は iad1 のまま」・統括役 12/24 の移さない物）",
  "compare-properties": "比べた結果を LINE の群れへ送る（pushToLine・notify-group と同じ型）。DB の読み2・Claude 1回＝移しても縮むのは1秒未満",
  "merge-pdfs": "Blob に置いて LINE へ送る（統括役 12/24 の移さない物）",
  "blob-upload": "Blob に置く口（統括役 12/24 の移さない物）",
  "property-pickups/trim": "Blob に置く（put を最大10回・blob-upload と同じ型）。DB は読み1＋書き最大10・本番14日で7回だけ",
  "chrome-extension-feedback": "統括役 12/24 の移さない物",
  "merge-conditions": "DB を読まない（Claude だけ）＝ DB の隣に置く効きが無く、Claude（米国）が遠くなる",
  "cron/auto-property-search": "cron の口（統括役 12/24 の移さない物）",
  "cron/pickup-auto-complete": "cron の口（統括役 12/24 の移さない物）",
};

export type ExtFile = { name: string; code: string };

/** 拡張のコードが呼ぶ口（app/api の下の道）→ 呼ぶファイル。routeExists は「app/api/<道>/route.ts がある」 */
export function extensionApiCalls(files: ReadonlyArray<ExtFile>, routeExists: (route: string) => boolean): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  for (const f of files) {
    for (const m of stripLeadingComments(f.code).matchAll(/\/api\/([A-Za-z0-9](?:[A-Za-z0-9\-/]*[A-Za-z0-9])?)/g)) {
      const parts = m[1].split("/");
      let hit: string | null = null;
      for (let i = parts.length; i >= 1 && !hit; i--) { const c = parts.slice(0, i).join("/"); if (routeExists(c)) hit = c; }
      if (!hit) continue;
      if (!out.has(hit)) out.set(hit, new Set());
      out.get(hit)!.add(f.name);
    }
  }
  return new Map([...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]): [string, string[]] => [k, [...v].sort()]));
}

export type ExtPlacement = {
  /** 拡張が呼ぶ口の数 */
  total: number;
  /** sin1 に置いた口の数 */
  sin1: number;
  /** iad1 に残す名簿の口の数（拡張が呼ぶ物だけ） */
  stay: number;
  /** sin1 にも残す名簿にも無い口（道と呼ぶファイル） */
  unplaced: Array<{ route: string; files: string[] }>;
  /** 残す名簿にあるのに sin1 に書いた口（名簿の食い違い） */
  stayButSin1: string[];
};
/** 拡張が呼ぶ口を sin1／残す／決まっていない に分ける（sin1 は app/api の下の道の集まり） */
export function extensionApiPlacement(calls: ReadonlyMap<string, ReadonlyArray<string>>, sin1: ReadonlySet<string>, stay: Readonly<Record<string, string>> = EXTENSION_API_STAY_IAD1): ExtPlacement {
  const unplaced: ExtPlacement["unplaced"] = [];
  let s = 0, k = 0;
  for (const [route, files] of calls) {
    if (sin1.has(route)) s++;
    else if (Object.prototype.hasOwnProperty.call(stay, route)) k++;
    else unplaced.push({ route, files: [...files] });
  }
  const stayButSin1 = Object.keys(stay).filter((r) => sin1.has(r)).sort();
  return { total: calls.size, sin1: s, stay: k, unplaced, stayButSin1 };
}

/** vercel.json の本文から、sin1 に置いた口（app/api の下の道）の集まり */
export function sin1RoutesOfVercelJson(text: string | null): Set<string> {
  return new Set(regionDeclsFromVercelJson(text).filter((d) => d.want.includes("sin1")).map((d) => d.file.replace(/^app\/api\//, "").replace(/\/route\.tsx?$/, "")));
}

/** 倉庫（root）の chrome-extension/*.js と vercel.json から分ける。拡張のコードか vercel.json が読めなければ null（？） */
export function readExtensionApiPlacement(root: string): ExtPlacement | null {
  try {
    const dir = join(root, "chrome-extension");
    const vj = join(root, "vercel.json");
    if (!existsSync(dir) || !existsSync(vj)) return null;
    const files = readdirSync(dir).filter((f) => f.endsWith(".js")).map((name) => ({ name, code: readFileSync(join(dir, name), "utf8") }));
    if (!files.length) return null;
    const routeExists = (r: string) => existsSync(join(root, "app", "api", ...r.split("/"), "route.ts"));
    return extensionApiPlacement(extensionApiCalls(files, routeExists), sin1RoutesOfVercelJson(readFileSync(vj, "utf8")));
  } catch { return null; }
}
