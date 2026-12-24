// scripts/lib/tsc-files.ts — 変えたファイルだけの型の点検（全体の tsc の代わりではない・合流の前に作業員が自分の変えたファイルを見る）。LLM 0・DB 0
// 2026-12-25 作業員W1（統括役 12/25 07時「mini-tc の穴: なぜ ProcessEnv の4件を拾わなかったかを確かめて、拾う形にする」）:
//   作業員の手元の点検（scratchpad の mini-tc）は compilerOptions を手で書き types: ["node"] だけ＝Next の型（next/types/global.d.ts の
//   NodeJS.ProcessEnv の readonly NODE_ENV 必須）が入らず、`{...} as NodeJS.ProcessEnv`（TS2352）を4件見落として「0」と報告した
//   （tsc-merge-1225r の3件・1225t の1件。GitHub の tsc は app の下の import で Next の型が全体に効く）。
//   ここでは tsconfig.json の決まり（lib・isolatedModules・jsx・paths…）をそのまま使い、next-env.d.ts と同じ参照（types="next"）を
//   仮のファイルで入れる。Next の型が入らなかった時は nextTypes=false（点検そのものが本物と違う＝0 を信じない）。
//   出すのは渡したファイルの中の誤りと、ファイルの無い誤り（決まりの誤り）だけ。読み込んだ先のファイルの誤りは出さない（全体の tsc の番）
import ts from "typescript";
import { join, normalize, resolve } from "node:path";

/** next-env.d.ts と同じ参照（Next が作るファイル・git には無い） */
export const NEXT_ENV_SRC = '/// <reference types="next" />\n/// <reference types="next/image-types/global" />\n';
export type TscFileDiag = { file: string | null; line: number; col: number; code: number; msg: string };
export type TscFilesResult = { diags: TscFileDiag[]; files: number; nextTypes: boolean; configError: string | null };

export function checkFiles(root: string, files: ReadonlyArray<string>): TscFilesResult {
  const r = resolve(root);
  const cfg = ts.readConfigFile(join(r, "tsconfig.json"), ts.sys.readFile);
  if (cfg.error) return { diags: [], files: 0, nextTypes: false, configError: ts.flattenDiagnosticMessageText(cfg.error.messageText, "\n") };
  // include は使わない（全部のファイルを読まない）＝決まり（compilerOptions）だけ取る
  const parsed = ts.parseJsonConfigFileContent({ ...cfg.config, include: undefined, files: [] }, ts.sys, r);
  const options: ts.CompilerOptions = { ...parsed.options, noEmit: true, incremental: false };
  delete options.tsBuildInfoFile;
  delete (options as Record<string, unknown>).plugins;
  const norm = (p: string) => normalize(p).toLowerCase();
  const virt = join(r, "__tsc_files_next_env__.d.ts"); // 倉庫の根に置いた形＝types="next" を根から上へ探す（作業の写しは本体の node_modules に届く）
  const host = ts.createCompilerHost(options);
  const get = host.getSourceFile.bind(host), exists = host.fileExists.bind(host), read = host.readFile.bind(host);
  host.fileExists = (p) => norm(p) === norm(virt) || exists(p);
  host.readFile = (p) => (norm(p) === norm(virt) ? NEXT_ENV_SRC : read(p));
  host.getSourceFile = (p, lang, onErr, create) => (norm(p) === norm(virt) ? ts.createSourceFile(p, NEXT_ENV_SRC, lang) : get(p, lang, onErr, create));
  const abs = files.map((f) => resolve(r, f));
  const program = ts.createProgram([virt, ...abs], options, host);
  const want = new Set(abs.map(norm));
  const diags = ts.getPreEmitDiagnostics(program).filter((d) => (d.file ? want.has(norm(d.file.fileName)) : true)).map((d): TscFileDiag => {
    const msg = ts.flattenDiagnosticMessageText(d.messageText, "\n");
    if (!d.file || d.start == null) return { file: d.file?.fileName ?? null, line: 0, col: 0, code: d.code, msg };
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    return { file: d.file.fileName, line: line + 1, col: character + 1, code: d.code, msg };
  });
  const nextTypes = program.getSourceFiles().some((f) => /[\\/]next[\\/]types[\\/]global\.d\.ts$/i.test(f.fileName));
  return { diags, files: program.getSourceFiles().length, nextTypes, configError: null };
}
