// scripts/lib/exam-env-fp.ts — 試験の「環境のスイッチの指紋」（どのスイッチを既定と違う値で回したか）
//
// 2026-10-21 試験のブレインの穴: 使い回しの鍵・持ち越しの鍵・録音（LLM カセット）の鍵にスイッチ（DAY_SUBJECT_READER 等）が入っていなかった。
//   DAY_SUBJECT_READER=on で回した後に off（対照）で回すと、off の回が on の答えを使い回し、on/off の比べが無効になっていた。
//
// 指紋の決まり:
//   1. 対象の名前 = app/ の本番コード（__tests__ を除く）が読む env.X / env["X"] の名前 ∪ スイッチの形の名前（FP_SWITCH_RE）。
//      2026-12-27 作業員W1（#1943）: 名前を定数（const X = "名前"）に置いて読む口（stagedOn 系・g(X, env)・env[X]）に渡す名前も入る（collectReaders）。
//      鍵・秘密・URL・試験の道具（LLM_*・EXAM_*・REPLAY_* 等）・モデルの選び（DEEPSEEK_MODEL・CLAUDE_*MODEL＝別に鍵に入る）は外す（FP_EXCLUDE_RE）。
//   2. 既定 = 作業ツリーの .env.local の値（試験は --env-file=.env.local で回す＝本番と同じ構成。.env.local に無い＝付けない）。
//      指紋に入るのは「今の環境の値が既定と違う」名前だけ＝付けていない回（main・既定）の指紋は空（""）＝今までの鍵・置き場はそのまま使える。
//   3. 値の比べは「コードがどう読むか」で: コードの読み方が全部 `(env.X ?? "d").trim().toLowerCase() === "on"`（!== "off" 等）の形で
//      同じ文字と比べているなら、効く値（=on / !=on）で比べる＝付けない と 既定の値を明示（X=off）は同じ指紋。読み方が分からない名前は
//      前後の空白を除いた生の値（付けない＝""）で比べる（安全側＝違えば別の鍵）。
//   4. 文字 = 違う名前を並べた「NAME=値」の列（値は今の生の値・付けない時は (unset)）。hash = その sha256 の先頭 10字（空なら ""）。
//   5. 2026-12-29 作業員W2（台帳 #2072・統括役 12/29 14:55「直し A と B は1組で」）: 段で読むスイッチ（stagedOn 系の口に渡す名前・段の表 STAGED_SWITCHES の行）は、
//      名前に KEY 等の秘密の形があっても指紋に入れる（appStageNames）。値は段（on／off／all／割合）＝秘密ではない。試験の道具の頭（FP_TOOL_RE）は今まで通り外す。
//      ・なぜ: 秘密の形の外し（KEY）が NEAR_MAP_KEY に当たり、nmk1890-off と nmk1890-on（12/29）の指紋が同じ c3bc65700c になった。下ごしらえは on の脚を
//        「この版で流れた」と数えて飛ばし（04:50 の係の1行「0/25 → 要らない」）、on の脚は 25問全部で鍵が要る読みが欠けた（57回）＝比べにならない。
//        同じ型: 段で読む名前のうち秘密の形は5つ（NEAR_MAP_KEY・NEAR_MAP_KEY_RECORD・BRAIN_INPUT_KEY_STRICT・DEPOSIT_KEY_FILL・FC_REVISION_KEEP_BRAIN_KEY）。
//        使い回しの鍵・録音の鍵・main の取り置き・前（main）の子の env（defaultEnvOf が戻さず on のまま前を回しうる）も同じ穴だった。
//      ・本物の秘密（API の鍵・トークン・URL）は段の口で読まない＝入らない（試験で止める: 秘密の形の段の名前は全部、段の表の行にある）。
//      ・止める: EXAM_ENV_FP_STAGE_NAMES=off（段の名前を渡さない＝12/29 より前の外し方）。これらの名前を既定と違う値で付けない回の指紋は1字も変わらない。
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** 鍵・秘密・URL の形（値を指紋・記録に書かない）。段で読むスイッチ（appStageNames）は形が当たっても秘密でない（isSecretEnvName・2026-12-29 #2072） */
export const FP_SECRET_SHAPE_RE = /KEY|SECRET|TOKEN|PASSWORD|_URL$|^NEXT_PUBLIC_SUPABASE/;
/** 試験の道具・モデルの選び（別の鍵に入る）・端末の物（段で読む名前でも指紋に入れない） */
export const FP_TOOL_RE = /^(?:LLM_|EXAM_|BRAIN_EXAM_|REPLAY_|NODE_|VERCEL|CRON_|TEST_CLOCK|DEEPSEEK_MODEL$|CLAUDE_\w*MODEL|CLAUDE_SONNET55_ACTIONS$|TZ$|CI$|PATH$|HOME$|TEMP$|TMP$|PWD$|SHELL$|USER|LANG$|TERM)/;
/** 指紋から外す名前（鍵・秘密・URL・試験の道具・モデルの選び＝別の鍵に入る・端末の物）＝秘密の形と道具の和（12/29 より前の1本と同じ文字・段の名前を渡さない時の外し方） */
export const FP_EXCLUDE_RE = new RegExp(`${FP_SECRET_SHAPE_RE.source}|${FP_TOOL_RE.source}`);
/** コードから見つからなくても（env[`X_${part}`] のような読み方）スイッチとみる名前の形 */
export const FP_SWITCH_RE = /^(?:DAY_SUBJECT_READER|STAFF_ONLY_AIX_|WRITING_BLUEPRINT|APPLY_ROUTE_MAP|SECOND_MSG_MATERIALS|OTHER_VIEWING_INVITE|SCREENING_PII_CLAUDE|ACK_|WRITER_|LINE_WATCH_|COMPANY_FACT_|BRAIN_|AIX_|TWO_STAGE_|SEARCH_|TURN_|CONFIRM_|REPEAT_|FINAL_CHECK_|PICKUP_|VIEWING_|EXHAUSTED_|ROOM_PHOTO_|CONTRACT_|REPLY_)/;

export type EnvReader = { kind: "bool"; lit: string; dflt: string; lower: boolean } | { kind: "raw" };
export type EnvFingerprint = { pairs: Array<[string, string]>; text: string; hash: string };
export const EMPTY_ENV_FP: EnvFingerprint = { pairs: [], text: "", hash: "" };

/** .env.local の読み（KEY=VALUE・# の行・引用符・BOM） */
export function parseDotenv(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of src.replace(/^﻿/, "").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

/**
 * ソースの文字から、名前ごとの読み方を集める。1か所でも形が読めない・比べる文字や既定が違う → raw
 *   読める形: `env.X ?? "d")[.trim()][.toLowerCase()] ===|!== "lit"` ／ `env.X ===|!== "lit"`（process.env. も同じ）
 *   2026-12-29 作業員W2（#2072）: o.stageNames を渡すと、段で読む口（stagedOn 系の1つ目に文字・表[i].name・定数で渡す名前）と段の表の行（{ name: "X", defaultStage: … }）の
 *   名前もそこへ足す（網は1か所＝#1943 の決め。読み方の Map は1字も変わらない・段の表の行だけの名前は読む名前に入れない＝今まで通り）
 */
export function collectReaders(sources: string[], o: { stageNames?: Set<string> } = {}): Map<string, EnvReader> {
  const stageNames = o.stageNames;
  const seen = new Map<string, Array<EnvReader>>();
  // 2026-10-21 確かめる人: process.env?.X（?. の読み方）が拾えず PII_MASK_KEEP_OWNER・STAFF_RESULT_GATE・RENT_BAND_SCORING 等が指紋から漏れていた → ?. も拾う
  const ref = /\benv(?:\??\.([A-Z][A-Z0-9_]{2,})|(?:\?\.)?\[\s*["'`]([A-Z][A-Z0-9_]{2,})["'`]\s*\])/g;
  const shape = /^\s*(?:\?\?\s*(["'])([^"'\n]*)\1\s*\))?((?:\s*\.\s*(?:trim|toLowerCase|toUpperCase)\(\))*)\s*\)?((?:\s*\.\s*(?:trim|toLowerCase|toUpperCase)\(\))*)\s*(===|!==)\s*(["'])([^"'\n]*)\6/;
  for (const src of sources) {
    let m: RegExpExecArray | null;
    ref.lastIndex = 0;
    while ((m = ref.exec(src))) {
      const name = m[1] ?? m[2];
      const s = shape.exec(src.slice(m.index + m[0].length, m.index + m[0].length + 120));
      // toUpperCase で比べる読み方は効く値の比べ（小文字に揃える）と合わない → raw（安全側）
      const r: EnvReader = s && !/toUpperCase/.test(`${s[3]}${s[4]}`) ? { kind: "bool", lit: /toLowerCase/.test(`${s[3]}${s[4]}`) ? s[7].toLowerCase() : s[7], dflt: s[2] ?? "", lower: /toLowerCase/.test(`${s[3]}${s[4]}`) } : { kind: "raw" };
      const a = seen.get(name) ?? []; a.push(r); seen.set(name, a);
    }
  }
  // 2026-10-21 確かめる人: 名前を文字で渡して中で env[name] を読む手伝いの関数（flag("ITSUDEMO_R13", env)・meetingDayWordOn(env, "MEETING_DAY_WORD")）と、
  //   「戻す X=off」の書き置きだけで読み方が見えない名前も拾う（読み方が分からない＝raw＝安全側）。手伝い経由の名前は bool の読み方があっても raw にする
  const viaHelper = /\b[A-Za-z_$][\w$]*\(\s*(?:["'`]([A-Z][A-Z0-9_]{3,})["'`]\s*,\s*[\w$.?]*\benv\b|[\w$.?]*\benv\s*,\s*["'`]([A-Z][A-Z0-9_]{3,})["'`])/g;
  const docSwitch = /\b([A-Z][A-Z0-9_]{3,})\s*=\s*(?:on|off)\b/g;
  // 2026-11-29 作業員L（統括役: A の l-sct-1129・l-asn-1129 が「コードが読まない env の名前」で止まった）: 段階で読む口
  //   stageOn("X", null, env)・stageOnNow("X", conversationId) は2つ目が env でなく、上の手伝いの網に当たらなかった＝読む名前に入れる（raw）
  // 2026-12-10 作業員C（12/10 晩 c-ref-anchor・c-rootcause-f が「コードが読まない env の名前」で断られた）: stagedOnGlobal("X")（env を渡さない段階の口・
  //   property-thread.ts の PROPERTY_REF_ANCHOR_HINT・PROPERTY_THREAD_SAME_BUILDING_FOCUS）も網に入れる（Global を足した）
  const viaStage = /\bstage(?:d)?On(?:Now|Global)?\(\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]/g;
  // 2026-12-09 作業員L2代目（統括役: l2-q565-guard が「コードが読まない env の名前 BRAIN_COND_OBJECT_GUARD」で断られた）: 名前を変数に置いてから
  //   env[name]・g(name, env, …)（段階で読む口 __switchStagedOn）で読む形（const name = "X"）が網に当たらなかった（app/ に5か所）＝読む名前に入れる（raw）
  const viaNameVar = /\bconst\s+name\s*=\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]\s*;[\s\S]{0,400}?(?:\benv\s*\[\s*name\s*\]|\(\s*name\s*,\s*[\w$.?]*\benv\b)/g;
  // 2026-12-12 作業員C（統括役: 12/11 晩 c-prorated-mgmt が「コードが読まない env の名前 COMPANY_FACT_PRORATED_MGMT」で断られた・本番は all）:
  //   名前の表（const T = [{ name: "X" }, …]）を stagedOn(T[i].name, …) で読む形（company-facts-staged.ts の STAGED_COMPANY_FACT_TABLE）が網に当たらなかった
  //   ＝ stagedOn に添字で渡している表の中の name だけを読む名前に入れる（raw）。段の表 STAGED_SWITCHES のような、読まない名簿の表は stagedOn(表[i]) の形が無いので入らない
  const viaTableUse = /\bstage(?:d)?On(?:Now|Global)?\(\s*([A-Z][A-Z0-9_]{2,})\s*\[/g;
  for (const src of sources) {
    let m: RegExpExecArray | null;
    viaTableUse.lastIndex = 0;
    const tables = new Set<string>();
    while ((m = viaTableUse.exec(src))) tables.add(m[1]);
    for (const t of tables) {
      const body = new RegExp(`\\b(?:const|let)\\s+${t}\\s*(?::[^=]+)?=\\s*\\[([\\s\\S]*?)\\]\\s*(?:as\\s+const\\s*)?;`).exec(src)?.[1] ?? "";
      const nm = /\bname\s*:\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]/g;
      let k: RegExpExecArray | null;
      while ((k = nm.exec(body))) { const a = seen.get(k[1]) ?? []; a.push({ kind: "raw" }); seen.set(k[1], a); stageNames?.add(k[1]); }
    }
  }
  // 2026-12-29 作業員W2（#2072）: 段の表の行（app/lib/switch-stage.ts の STAGED_SWITCHES の { name: "X", defaultStage: … }）は段のスイッチ＝段の名前だけに足す（読む名前には入れない）
  const stageRow = /\{\s*name\s*:\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]\s*,\s*defaultStage\s*:/g;
  for (const src of sources) {
    let m: RegExpExecArray | null;
    if (stageNames) { stageRow.lastIndex = 0; while ((m = stageRow.exec(src))) stageNames.add(m[1]); }
    viaNameVar.lastIndex = 0;
    while ((m = viaNameVar.exec(src))) { const a = seen.get(m[1]) ?? []; a.push({ kind: "raw" }); seen.set(m[1], a); }
    viaStage.lastIndex = 0;
    while ((m = viaStage.exec(src))) { const a = seen.get(m[1]) ?? []; a.push({ kind: "raw" }); seen.set(m[1], a); stageNames?.add(m[1]); }
    viaHelper.lastIndex = 0;
    while ((m = viaHelper.exec(src))) { const name = m[1] ?? m[2]; const a = seen.get(name) ?? []; a.push({ kind: "raw" }); seen.set(name, a); }
    docSwitch.lastIndex = 0;
    while ((m = docSwitch.exec(src))) { if (!seen.has(m[1])) seen.set(m[1], [{ kind: "raw" }]); }
  }
  // 2026-12-27 作業員W1（#1943・統括役 12/27 23時台の決め「網の側を1か所で直す」）: 名前を定数に置いてから読む口に渡す形
  //   （export const X_SWITCH = "名前"; … stagedOnGlobal(X_SWITCH, env)）が網に当たらなかった。積む時の点検が止め（AIX_CATALOG_DECIDED・
  //   AIX_PICKER_MOVE_1219・BRAIN_AIX_REGISTRY_FACTS・NANISOTSU_FIRST_ENTRANCE の4つ）、名前の頭（FP_SWITCH_RE）に当たらない
  //   NANISOTSU_FIRST_ENTRANCE は on でも指紋が off と同じだった。
  //   ＝ const X = "名前" を、読む口（stagedOn 系の1つ目・g(X, env, …) の手伝い・env[X]）に X を渡している時だけ読む名前に入れる（raw）。
  //   X は同じファイルの手前の定義を先に見る（無ければ同じファイルの定義・それも無ければ他のファイルの export の定義が1つの名前だけを指す時）。
  //   定義だけで読む口に渡さない定数・名前が2つ以上に割れる export は入れない（今まで通り「コードが読まない名前」で止まる）。
  const constDef = /\b(export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=;\n]+)?=\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]\s*(?:as\s+const\s*)?[;\n]/g;
  const constUse = [
    /\bstage(?:d)?On(?:Now|Global)?\(\s*([A-Za-z_$][\w$]*)\s*[,)]/g,
    /\b[A-Za-z_$][\w$]*\(\s*([A-Za-z_$][\w$]*)\s*,\s*[\w$.?]*\benv\b/g,
    /\benv\s*(?:\?\.)?\[\s*([A-Za-z_$][\w$]*)\s*\]/g,
  ];
  const defsOf = (src: string) => { const out: Array<{ id: string; name: string; at: number; exported: boolean }> = []; let m: RegExpExecArray | null; constDef.lastIndex = 0; while ((m = constDef.exec(src))) out.push({ id: m[2], name: m[3], at: m.index, exported: !!m[1] }); return out; };
  const fileDefs = sources.map(defsOf);
  const exportedNames = new Map<string, Set<string>>();
  for (const ds of fileDefs) for (const d of ds) if (d.exported) exportedNames.set(d.id, (exportedNames.get(d.id) ?? new Set<string>()).add(d.name));
  sources.forEach((src, i) => {
    for (const re of constUse) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) {
        const id = m[1], at = m.index;
        const same = fileDefs[i].filter((d) => d.id === id);
        const before = same.filter((d) => d.at < at);
        const ex = exportedNames.get(id);
        const name = (before.length ? before[before.length - 1] : same[0])?.name ?? (ex && ex.size === 1 ? [...ex][0] : undefined);
        if (name) { const a = seen.get(name) ?? []; a.push({ kind: "raw" }); seen.set(name, a); if (re === constUse[0]) stageNames?.add(name); } // 段の名前は stagedOn 系の口だけ（g(X, env)・env[X] の手伝いは段と決められない）
      }
    }
  });
  const out = new Map<string, EnvReader>();
  for (const [name, rs] of seen) {
    const b = rs.filter((r): r is Extract<EnvReader, { kind: "bool" }> => r.kind === "bool");
    const same = b.length === rs.length && b.every((r) => r.lit === b[0].lit && r.dflt === b[0].dflt && r.lower === b[0].lower);
    out.set(name, same ? b[0] : { kind: "raw" });
  }
  return out;
}

/** 効く値（比べ用）: bool の読み方なら "=lit" / "!=lit"、それ以外は前後の空白を除いた生の値（付けない＝""） */
export function canonValue(v: string | undefined, r: EnvReader | undefined): string {
  if (r?.kind === "bool") {
    let x = (v ?? r.dflt).trim(); if (r.lower) x = x.toLowerCase();
    return x === r.lit ? `=${r.lit}` : `!=${r.lit}`;
  }
  return (v ?? "").trim();
}

function walk(dir: string, out: string[]) {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (n === "node_modules" || n === "__tests__" || n.startsWith(".")) continue;
    const p = join(dir, n);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out);
    else if (/\.(?:ts|tsx|mts|js|mjs)$/.test(n) && !/\.test\.[tj]sx?$/.test(n)) out.push(p);
  }
}
const scanMemo = new Map<string, { readers: Map<string, EnvReader>; stageNames: ReadonlySet<string> }>();
/** root/app（本番コード）を1回だけ読んで、読み方と段の名前を一緒に出す（同じ root は1回だけ読む） */
function appScan(root: string): { readers: Map<string, EnvReader>; stageNames: ReadonlySet<string> } {
  const hit = scanMemo.get(root); if (hit) return hit;
  const files: string[] = []; walk(join(root, "app"), files);
  const stageNames = new Set<string>();
  const readers = collectReaders(files.map((f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } }), { stageNames });
  const v = { readers, stageNames };
  scanMemo.set(root, v);
  return v;
}
/** root/app（本番コード）の読み方（同じ root は1回だけ読む） */
export function appReaders(root = "."): Map<string, EnvReader> { return appScan(root).readers; }
/** root/app（本番コード）の段で読むスイッチの名前（stagedOn 系の口・段の表の行・2026-12-29 #2072） */
export function appStageNames(root = "."): ReadonlySet<string> { return appScan(root).stageNames; }
/** 指紋で秘密の形の外しを越える段の名前。EXAM_ENV_FP_STAGE_NAMES=off で渡さない（12/29 より前の外し方＝秘密の形は全部外す） */
export function fpStageNamesOf(env: Record<string, string | undefined> = process.env, root = "."): ReadonlySet<string> | undefined {
  return String(env.EXAM_ENV_FP_STAGE_NAMES ?? "").trim().toLowerCase() === "off" ? undefined : appStageNames(root);
}
export function readDotenvLocal(root = "."): Record<string, string> {
  const f = join(root, ".env.local");
  if (!existsSync(f)) return {};
  try { return parseDotenv(readFileSync(f, "utf8")); } catch { return {}; }
}

/**
 * 2026-11-21 作業員H（#475 土台が無い: 試験の前と今の構成の一致）: 係が依頼の env の下に敷いた本番のスイッチの組（下敷き）を、前の「既定」にも入れる。
 *   今まで前は .env.local の既定・今は下敷き（約60個）＋依頼の env で回り、前と今の違いが2つ重なっていた（11/15 からの依頼119本・q439/q450 の二分の両方の半分の外れ）。
 *   係は依頼ごとに下敷きをファイルに書き、EXAM_UNDERLAY_FILE で渡す（{ env: {...} } か平らな {...}）。無い・読めない時は {}＝今まで通り。止める: EXAM_UNDERLAY_BASE=off
 */
export function underlayOf(env: Record<string, string | undefined>, read: (f: string) => string = (f) => readFileSync(f, "utf8")): Record<string, string> {
  if (String(env.EXAM_UNDERLAY_BASE ?? "").trim().toLowerCase() === "off") return {};
  const f = String(env.EXAM_UNDERLAY_FILE ?? "").trim();
  if (!f) return {};
  try {
    const j = JSON.parse(read(f)) as Record<string, unknown>;
    const m = (j && typeof j.env === "object" && j.env ? j.env : j) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(m).filter(([k, v]) => typeof v === "string" && /^[A-Z][A-Z0-9_]*$/.test(k))) as Record<string, string>;
  } catch { return {}; }
}
/** 前の既定＝.env.local に下敷きを重ねた物（下敷きが無ければ .env.local のまま） */
export function baseDotenvOf(env: Record<string, string | undefined>, root = "."): Record<string, string> {
  return { ...readDotenvLocal(root), ...underlayOf(env) };
}
/** 指紋を前の既定（baseDotenvOf）に対して取る＝前と今の違いが依頼の env だけになる */
export function examEnvFingerprintVsBase(env: Record<string, string | undefined> = process.env, root = "."): EnvFingerprint {
  if (String(env.EXAM_ENV_FP ?? "").trim().toLowerCase() === "off") return EMPTY_ENV_FP;
  return envFingerprintOf(env, baseDotenvOf(env, root), appReaders(root), fpStageNamesOf(env, root));
}

/** 秘密の形の名前か（純関数）: 形が当たっても段で読むスイッチ（stageNames）は秘密でない。stageNames を渡さない時は形だけ（12/29 より前と同じ） */
export function isSecretEnvName(name: string, stageNames?: ReadonlySet<string>): boolean {
  return FP_SECRET_SHAPE_RE.test(name) && !stageNames?.has(name);
}

/** 対象の名前か（試験の道具でない・秘密でない・コードが読むかスイッチの形）。stageNames を渡さない時は今まで通り（FP_EXCLUDE_RE で外す） */
export function isFpName(name: string, readers: Map<string, EnvReader>, stageNames?: ReadonlySet<string>): boolean {
  if (FP_TOOL_RE.test(name) || isSecretEnvName(name, stageNames)) return false;
  return readers.has(name) || FP_SWITCH_RE.test(name);
}

/** 指紋（純粋・テスト用に readers・dotenv・段の名前を渡せる） */
export function envFingerprintOf(env: Record<string, string | undefined>, dotenv: Record<string, string>, readers: Map<string, EnvReader>, stageNames?: ReadonlySet<string>): EnvFingerprint {
  const names = [...new Set([...Object.keys(env), ...Object.keys(dotenv)])].filter((k) => isFpName(k, readers, stageNames)).sort();
  const pairs: Array<[string, string]> = [];
  for (const k of names) {
    const r = readers.get(k);
    if (canonValue(env[k], r) !== canonValue(dotenv[k], r)) pairs.push([k, env[k] === undefined ? "(unset)" : String(env[k]).trim()]);
  }
  const text = pairs.map(([k, v]) => `${k}=${v}`).join(",");
  return { pairs, text, hash: text ? createHash("sha256").update(text).digest("hex").slice(0, 10) : "" };
}

/** 今の作業ツリー（root）の指紋。EXAM_ENV_FP=off で止める（旧＝指紋なし） */
export function examEnvFingerprint(env: Record<string, string | undefined> = process.env, root = "."): EnvFingerprint {
  if (String(env.EXAM_ENV_FP ?? "").trim().toLowerCase() === "off") return EMPTY_ENV_FP;
  return envFingerprintOf(env, readDotenvLocal(root), appReaders(root), fpStageNamesOf(env, root));
}

/** 試験だけで相手（OpenAI）を替える名前。前（main）の子には渡さない（2026-12-29 作業員W1 #2064: 入口の係 EXAM_CONDUCTOR_PROVIDER／EXAM_CONDUCTOR_MODEL も） */
export const EXAM_PROVIDER_ENV_NAMES = ["EXAM_BRAIN_PROVIDER", "EXAM_BRAIN_MODEL", "EXAM_WRITER_PROVIDER", "EXAM_WRITER_MODEL", "EXAM_CONDUCTOR_PROVIDER", "EXAM_CONDUCTOR_MODEL"] as const;
/** 既定の環境（main＝本番の構成）: 指紋に入る名前を .env.local の値に戻す（.env.local に無い名前は消す） */
export function defaultEnvOf(env: Record<string, string | undefined>, fp: EnvFingerprint, dotenv: Record<string, string>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...env };
  for (const [k] of fp.pairs) { if (k in dotenv) out[k] = dotenv[k]; else delete out[k]; }
  // 2026-12-01 作業員L（#670・竹内さん 12/01「ブレインのところをオープンAIにスイッチできるように」の試験の組を作っていて見つけた）:
  //   試験だけの相手の切り替え（EXAM_BRAIN_PROVIDER／EXAM_WRITER_PROVIDER とモデル）は EXAM_ で指紋の外なので、前（main）を作る子にもそのまま渡っていた
  //   ＝前を作り直す晩は「前」も OpenAI で答え、main の取り置きに OpenAI の答えが Claude の前として残る。前は本番の構成（Claude）なので必ず外す
  for (const k of EXAM_PROVIDER_ENV_NAMES) delete out[k];
  return out;
}

/** 見せる形（見出し・結果に残す） */
export function formatEnvFp(fp: EnvFingerprint): string { return fp.hash ? `${fp.hash}（${fp.text}）` : "既定（.env.local のまま・スイッチを替えていない）"; }

/** 2つの回の指紋が違う時の注意（同じなら null）。古い結果（指紋なし）は既定とみる */
export function envFpMismatchNote(cur: { hash?: string; text?: string } | null | undefined, base: { hash?: string; text?: string } | null | undefined, baseName = "前"): string | null {
  const a = cur?.hash ?? "", b = base?.hash ?? "";
  if (a === b) return null;
  return `⚠ スイッチの指紋が違う: 今 ${a ? `${a}（${cur?.text ?? ""}）` : "既定"} ／ ${baseName} ${b ? `${b}（${base?.text ?? ""}）` : "既定"}${a && !b ? "（前＝本番の構成と比べている）" : ""}`;
}
