// 返信の文の統括の配線（2026-11-05 作業員9）: COMPOSE_CONDUCTOR が off の時、generate-reply の文が1字も変わらない事を確かめる
// 実行: npx tsx app/lib/__tests__/reply-compose-conductor-wiring.test.ts
//   route.ts の中で composeConductor を使う所が全部「composeConductorOn() が on の時だけ値が入る変数」を通るか（off なら null＝注記も digest も足さない）を読む
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { composeConductorOn } from "../reply-compose-conductor";

let passed = 0, failed = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`, extra ?? ""); } };
const src = readFileSync(join(__dirname, "../../api/generate-reply/route.ts"), "utf8");

t("既定 on（2026-11-15）・off で戻す", composeConductorOn({}) && !composeConductorOn({ COMPOSE_CONDUCTOR: "off" }));
const decl = src.match(/const composeConductor = composeConductorOn\(\) && [^?]+\?/);
t("変数は composeConductorOn() の下でだけ作る（off なら null）", !!decl && /:\s*null;/.test(src.slice(src.indexOf("const composeConductor ="), src.indexOf("const composeConductor =") + 1400)));
const uses = [...src.matchAll(/composeConductor\b(?!On)/g)].map((m) => src.slice(Math.max(0, m.index! - 40), m.index! + 40));
// 2026-11-15 統括役: 14か所目＝言い回しの目録（patternCatalogNoteFor）が composeConductor?.mf.keep を読む所（?. で off の時は undefined＝目録は今まで通り）を見直して数を直した
// 2026-12-25 W1（統括役の頼み・main で落ちていた）: 15・16か所目＝16be2207e（12/12 作業員R1 #884）の書き手の側の印
//   `if (composeConductor) noteWriterPartMarks({ composeConductor });` の1行（守りと渡す値で2か所）。off の時は null で呼ばない・印を置くだけで本文もプロンプトも変えない＝意図どおり
t("使う所は宣言1・ログ5・注記2・digest 5・目録1・印2 の16か所だけ（増えたら off の時の影響をここで見直す）", uses.length === 16, uses.length);
t("印は composeConductor がある時だけ（書き手の側の印・記録だけ）", /if \(composeConductor\) noteWriterPartMarks\(\{ composeConductor \}\);/.test(src));
t("注記は composeConductor?.note がある時だけ", /if \(composeConductor\?\.note\) lines\.push\(composeConductor\.note\.trim\(\)\);/.test(src));
t("digest は composeConductor がある時だけ（無ければ {}）", /\.\.\.\(composeConductor \? \(\(\) => \{[\s\S]{0,600}\}\)\(\) : \{\}\)/.test(src));
t("ログは composeConductor がある時だけ", /if \(composeConductor\) console\.info\("\[compose-conductor\]"/.test(src));
t("本文を書き換えない（draftBody への代入に使わない）", !/draftBody\s*=\s*[^;\n]*composeConductor/.test(src));

t("近い番の割合を書き手の統括に渡す（nearKeepShare: composeNearKeepShare）", /nearKeepShare: composeNearKeepShare/.test(src));
t("近い番の割合を引くのは COMPOSE_CONDUCTOR が on で了承・検討の番だけ", /const composeNearKeepShare: number | null = composeConductorOn() && conversationId && (composeConductorScene === "ack" || composeConductorScene === "considering")/.test(src));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
