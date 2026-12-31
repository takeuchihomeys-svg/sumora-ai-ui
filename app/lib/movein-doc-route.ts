// app/lib/movein-doc-route.ts — 入居日の問いの分かれ道（竹内さん 12/31 の決め 7b576a28）を1つの表で持つ（純関数・DB/LLM なし）
//
// なぜ（2026-12-31 作業員W1・台帳 #2168・統括役 12/31 16時台の書面2の OK）:
//   入居日の問いを読む所が4つあり、それぞれ別の読みで手を決めていた（私の要約）:
//     R1 場面の証拠 S2_move_in（aix-scene-evidence → aix-movein-about）＝会話の字だけ（資料を読む前に作られる）
//     R2 ブレインの AIX の一覧（aix-catalog・aix-catalog-about-siblings・aix-catalog-decided）＝古い線（資料にあれば返信）か退役した 2331d3a4 の字
//     R3 資料の道（procedure-question.routeConfirmTopic・contract-terms-question.routeContractTerm の入居）＝即入居・日付は返信、退去予定日は目安の逆算
//     R4 出口（brain-check-pattern・two-stage の moveInAboutDirect）＝R1 の about_move_in をそのまま使う
//   竹内さんの決め 7b576a28（12/31・2331d3a4 を退役）の私の要約: ①資料に空室や入居の時期（即入居でなくても「12月下旬」など）が書いてあり
//   入居日が分かる時は AIX【物件確認した→物件について→入居日について】で資料の時期をそのまま送る／②資料が退去予定・清掃中の時、
//   または資料から入居日が分からない時は管理会社に確かめて AIX【確認した（条件・交渉）→管理会社に確認した】（退去予定の物件の
//   「いつ入居」は今まで通り先に確認の約束の返信・3b053f2f）。
// 置き方:
//   ・分かれ道（形＝場合分け・順の手ではない）はこの表 MOVEIN_CASE_ROUTE の7行だけで持つ。4つの読み手はこの表から作った字と道を使う。
//   ・(4) 空室だけ（時期も即入居も無い）は竹内さんの答え（12/31 22時台 選択式・問い 6928c0ac → ア＝物件について・KB 820275ca）で ①（about）。
//     (4) の行の route だけを替えた（R1 の文・R2 の行・R3 の道・R4 の出口・試験の表が一緒に動く・2026-12-31 統括役・作業員W1 の予想 ② は外れ）。
//   ・10/15 の決め②（退去予定の最短の入居時期の目安を返信で・4bde71a3＝11/05 に退役し 75120859 No.9 へ）は、新しい決め（3b053f2f・7b576a28）を先にする。
//     退去予定は ②（確認の約束の返信）にし、退去予定日からの目安は約束の返信の中の材料として残す（統括役 12/31 の OK）。
//   ・スイッチ AIX_MOVEIN_DOC_ROUTE（段階・既定 off）。off は4つの読み手の字・道・印が1字も変わらない。
//     出口が about_move_in を読む時（AIX_MOVEIN_ABOUT_PICKER）だけ効く（読まない値を一覧や材料で勧めない）。
//   ・画面の束からも読まれる部品（aix-catalog-about-siblings）が使うので、読むのは staged-global だけ（switch-stage を import しない）。
//   ・資料の行を読む関数（procedure-question.readMoveInMaterial）の答え（lines・kind）を受け取る＝ここから procedure-question を import しない（輪にしない）。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
const envOf = (env?: Env): Env => env ?? (typeof process !== "undefined" ? process.env : {});

export const AIX_MOVEIN_DOC_ROUTE_SWITCH = "AIX_MOVEIN_DOC_ROUTE";
/** スイッチだけ（段階・既定 off・env の =on も効く） */
export function aixMoveInDocRouteOn(env?: Env): boolean {
  return stagedOnGlobal(AIX_MOVEIN_DOC_ROUTE_SWITCH, envOf(env));
}
/** 効く時＝このスイッチと、出口が about_move_in を読む AIX_MOVEIN_ABOUT_PICKER（aix-movein-about.aixMoveInAboutOn と同じ名・ここは staged-global で読む）の両方 */
export function moveInDocRouteActive(env?: Env): boolean {
  const e = envOf(env);
  return aixMoveInDocRouteOn(e) && stagedOnGlobal("AIX_MOVEIN_ABOUT_PICKER", e);
}

export type MoveInCase = 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** about＝① AIX【物件確認した→物件について→入居日について】／mgmt＝② 管理会社に確かめて AIX【確認した（条件・交渉）→管理会社に確認した】 */
export type MoveInRoute = "about" | "mgmt";
export type MoveInCaseRow = {
  route: MoveInRoute;
  /** ブレイン・ログに見せる短い語（資料の何で分けたか） */
  label: string;
  /** その行を決めた竹内さんの決めの KB の id（8字・現行） */
  kb: readonly string[];
  /** 竹内さんの答え待ちの問い（owner_questions の頭8字）。答えが来たら route を替えてこの欄を消す */
  pending?: string;
};

/** 入居日の分かれ道の表（竹内さん 12/31 7b576a28 の①②・私の要約）。順に決める時の優先は moveInCaseOf の順（退去予定 → 清掃中 → 即入居 → 時期 → 空室だけ → 無し） */
export const MOVEIN_CASE_ROUTE: Readonly<Record<MoveInCase, MoveInCaseRow>> = {
  1: { route: "about", label: "即入居の記載", kb: ["7b576a28", "48c1ba30"] },
  2: { route: "about", label: "空室で入居の時期の記載（即入居でなくても「12月下旬」など）", kb: ["7b576a28"] },
  3: { route: "about", label: "入居の時期の記載（現況に空室・退去予定・清掃中の字が無い）", kb: ["7b576a28"] },
  // (4) は竹内さんの答え（12/31 22時台 選択式・問い 6928c0ac → ア）で ①（KB 820275ca・資料の「空室」をそのまま伝える・管理会社に確かめない）
  4: { route: "about", label: "空室だけ（入居の時期も即入居も書いていない）", kb: ["820275ca", "7b576a28"] },
  5: { route: "mgmt", label: "退去予定・居住中（資料か会話）", kb: ["7b576a28", "3b053f2f"] },
  6: { route: "mgmt", label: "清掃中（クリーニング中）", kb: ["7b576a28"] },
  7: { route: "mgmt", label: "入居の時期の記載が無い・相談・未定", kb: ["7b576a28"] },
};
export const MOVEIN_CASES: readonly MoveInCase[] = [1, 2, 3, 4, 5, 6, 7];

/** 分かれ道の道（表の1行の route） */
export function moveInRouteOf(c: MoveInCase): MoveInRoute {
  return MOVEIN_CASE_ROUTE[c].route;
}

/** 道ごとの押す手（R2・R4 がこの値を使う） */
export const MOVEIN_ROUTE_HAND: Readonly<Record<MoveInRoute, { aix: "property_check_result"; checkPattern: "about_move_in" | "mgmt_move_in"; path: string }>> = {
  about: { aix: "property_check_result", checkPattern: "about_move_in", path: "物件確認した→物件について→入居日について" },
  mgmt: { aix: "property_check_result", checkPattern: "mgmt_move_in", path: "確認した（条件・交渉）→管理会社に確認した→入居日について" },
};

const norm = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");
/** readMoveInMaterial の leaving と同じ語 */
const LEAVING_RE = /退去予定|居住中|賃貸中|入居中/;
const CLEANING_RE = /清掃中|クリーニング中/;
const VACANT_RE = /空室/;
/** 入居の時期の欄（入居可能日・入居時期・引渡し 等）の頭 */
const TIMING_HEAD_RE = /^(?:入居可能日|入居可能時期|入居時期|入居日|引渡し?(?:可能)?(?:日|時期)?)\s*[:：]/;
const COMBINED_HEAD_RE = /^現況\s*\/\s*入居時期\s*[:：]?\s*/;

/** 資料の行に入居の時期の欄（値つき）があるか。「現況/入居時期: 空室 / 相談」は / の後ろを時期の値と読む */
function hasTimingField(lines: readonly string[]): boolean {
  return lines.some((raw) => {
    const l = norm(raw).trim();
    if (TIMING_HEAD_RE.test(l)) return l.replace(/^[^:：]+[:：]\s*/, "").trim().length > 0;
    if (COMBINED_HEAD_RE.test(l)) return l.replace(COMBINED_HEAD_RE, "").split(/[\/／]/).slice(1).some((p) => p.trim().length > 0);
    return false;
  });
}

/**
 * 資料の読み（readMoveInMaterial の lines・kind）と会話の退去予定から、分かれ道の (1)〜(7) を決める。
 *   優先: 退去予定・居住中（資料か会話）→ 清掃中 → 即入居 → 時期（空室の字の有無で 2／3）→ 空室だけ → それ以外（記載なし・相談・未定）
 */
export function moveInCaseOf(i: { lines: readonly string[]; kind: "immediate" | "date" | "leaving" | "unknown"; moveOutInConversation?: boolean }): MoveInCase {
  const all = norm(i.lines.join(" "));
  if (i.moveOutInConversation || i.kind === "leaving" || LEAVING_RE.test(all)) return 5;
  if (CLEANING_RE.test(all)) return 6;
  if (i.kind === "immediate") return 1;
  if (i.kind === "date") return VACANT_RE.test(all) ? 2 : 3;
  if (VACANT_RE.test(all) && !hasTimingField(i.lines)) return 4;
  return 7;
}

/** 道ごとの「資料が … の時」の字（表の行の label から作る＝(4) の行を替えると字も動く） */
export function moveInRouteWhen(route: MoveInRoute): string {
  return MOVEIN_CASES.filter((c) => moveInRouteOf(c) === route).map((c) => MOVEIN_CASE_ROUTE[c].label).join("／");
}

/** 決めの KB（表の行と 3b053f2f）。文の中の id と揃える */
export const MOVEIN_DOC_ROUTE_KB: readonly string[] = [...new Set(["7b576a28", ...MOVEIN_CASES.flatMap((c) => [...MOVEIN_CASE_ROUTE[c].kb]), "3b053f2f"])];

/** ①②の1文（R1 の場面の証拠の注・R2 の一覧の境目の線が使う・表から作る） */
export function moveInDocRouteRuleText(): string {
  const about = MOVEIN_ROUTE_HAND.about, mgmt = MOVEIN_ROUTE_HAND.mgmt;
  return `入居日の AIX は資料で分ける（竹内さん 12/31 7b576a28）: ①資料が ${moveInRouteWhen("about")} の時は、返信にせず確認の約束も挟まず AIX【${about.path}】（check_pattern=${about.checkPattern}）で資料の時期をそのまま送る（日付・時期を作らない・早めない）`
    + `／②資料が ${moveInRouteWhen("mgmt")} の時は、本文で入居日を断言せず、管理会社に確かめて AIX【${mgmt.path}】（check_pattern=${mgmt.checkPattern}）で送る（退去予定の物件の「いつ入居」は先に確認の約束の返信・3b053f2f）`;
}

/** 読み手に渡す入居の行の形（ConfirmRoute・ContractRoute の共通の所） */
export type MoveInDocRouteLike = { topic?: string | null; moveInCase?: MoveInCase | null };
/** 出口（R4）が受け取る資料の読み（brain-core の confirmTopic・contractTerms をそのまま入れる） */
export type MoveInDocSource = { routes?: readonly MoveInDocRouteLike[] | null } | null | undefined;

/** 資料の読みから入居の分かれ道を1つ（無い・off で付いていない時は null＝資料を読めていない＝今まで通り） */
export function moveInCaseFromDocs(docs: readonly MoveInDocSource[] | null | undefined): MoveInCase | null {
  for (const d of docs ?? []) {
    for (const r of d?.routes ?? []) {
      if (r?.topic === "move_in" && r.moveInCase) return r.moveInCase;
    }
  }
  return null;
}

/**
 * 資料で①（物件について）に決まった入居の行がある時、「資料に全部ある→返信」の上書き（brain-core の confirm_topic_in_material・contract_terms_in_material）を止めるか。
 *   DOC_FACT_AIX が on の時はその上書きが AIX【物件について】へ送る（①と同じ手）ので止めない。off の時だけ止める（返信にすると ① と食い違う）。
 *   docFactOn は呼ぶ側（サーバーの読み込み）が check-source.docFactAixOn() を渡す（ここは check-source を import しない＝check-source がこの部品を読む・輪にしない）。
 */
export function moveInAboutKeepsAix(routes: readonly MoveInDocRouteLike[], docFactOn: boolean, env?: Env): boolean {
  if (docFactOn || !moveInDocRouteActive(env)) return false;
  return routes.some((r) => r?.topic === "move_in" && !!r.moveInCase && moveInRouteOf(r.moveInCase) === "about");
}

/** 材料の見出しの後ろに足す一言（分かれ道が付いた入居の行がある時だけ。見出しの「資料にあれば本文で答える」より入居の行の道が先）。無い時は null＝今の見出しのまま */
export function moveInDocRouteHeadAdd(routes: readonly MoveInDocRouteLike[]): string | null {
  return routes.some((r) => r?.topic === "move_in" && !!r.moveInCase) ? "（入居は下の行の道が先＝竹内さん 12/31 7b576a28）" : null;
}

/** 資料の入居の1行（R3 の材料の注。off・分かれ道が付いていない行は null＝今の行のまま） */
export function moveInDocRouteLine(r: { moveInCase?: MoveInCase | null; lines: readonly string[] }, label: string): string | null {
  if (!r.moveInCase) return null;
  const c = r.moveInCase;
  const row = MOVEIN_CASE_ROUTE[c];
  const facts = r.lines.filter((l) => !/^最短の入居時期の目安（逆算）/.test(l));
  const est = r.lines.find((l) => /^最短の入居時期の目安（逆算）/.test(l)) ?? null;
  const src = facts.length ? `資料に記載（文字のまま）「${facts.join("／")}」` : "資料に入居の記載なし";
  if (moveInRouteOf(c) === "about") {
    return `- ${label}: ${src}（${row.label}）→ 竹内さんの決め（12/31 7b576a28）の①: 返信にせず確認の約束も挟まず AIX【${MOVEIN_ROUTE_HAND.about.path}】（aix=property_check_result・check_pattern=${MOVEIN_ROUTE_HAND.about.checkPattern}）で資料の時期を文字のまま送る（足さない・早めない）`;
  }
  return `- ${label}: ${src}（${row.label}）→ 竹内さんの決め（12/31 7b576a28）の②: 本文で入居日を断言しない。管理会社に確かめて AIX【${MOVEIN_ROUTE_HAND.mgmt.path}】（aix=property_check_result・check_pattern=${MOVEIN_ROUTE_HAND.mgmt.checkPattern}）で送る`
    + (c === 5 ? "（退去予定の物件の「いつ入居」は先に確認の約束の返信・3b053f2f）" : "")
    + (est ? `。資料の退去予定日からの目安「${est.replace(/^最短の入居時期の目安（逆算）:\s*/, "")}」は、確認の約束の返信の中で目安として添えてよい（確定は管理会社に確かめた後の AIX・10/15 の目安は約束の返信の材料に残す）` : "");
}

/** 試験の印（効く時だけ）: 資料で分かれ道が決まった番は movein_doc_route＝(1)〜(7)・場面が入居日で資料を読めていない番は 9 */
export const MOVEIN_DOC_ROUTE_MARK = "movein_doc_route";
export function moveInDocRouteMarks(scene: { scene?: string | null } | null | undefined, docs: readonly MoveInDocSource[] | null | undefined, env?: Env): Record<string, number> {
  if (!moveInDocRouteActive(env)) return {};
  const c = moveInCaseFromDocs(docs);
  if (c) return { [MOVEIN_DOC_ROUTE_MARK]: c };
  return scene?.scene === "S2_move_in" ? { [MOVEIN_DOC_ROUTE_MARK]: 9 } : {};
}
