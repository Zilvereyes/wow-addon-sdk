#!/usr/bin/env node
/** Compare compiled exported declaration files with reviewed baseline. */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import ts from 'typescript';
const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const packages = ['diagnostics','addon-metadata','toc-parser','global-registry','toc-metadata-adapter','lua-analysis','xml-parser','xml-analysis','file-references','luals-globals','game-api-names'];
const errors=[];
// Approved per-package root surfaces: [exports, runtime exports, release tag].
// Issue #103 made the 8 packages of the 0.8.0 release public; the newer 3 stay beta.
const surfaces = new Map([
  ['diagnostics', [5, 0, 'public']], ['addon-metadata', [16, 4, 'public']], ['toc-parser', [2, 1, 'public']],
  ['global-registry', [11, 2, 'public']], ['toc-metadata-adapter', [18, 5, 'public']],
  ['lua-analysis', [5, 1, 'public']], ['xml-parser', [9, 1, 'public']], ['xml-analysis', [14, 2, 'public']],
  ['file-references', [5, 1, 'beta']],
  ['luals-globals', [5, 1, 'beta']],
  ['game-api-names', [6, 3, 'beta']],
]);
function checkSurface(name, filename) {
  const missing = [];
  const ast = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const [expectedTotal, expectedRuntime, release] = surfaces.get(name);
  let total = 0, runtime = 0, tagged = 0;
  if (ast.parseDiagnostics.length) errors.push(`invalid compiled declarations for ${name}`);
  for (const statement of ast.statements) {
    if (ts.isExportDeclaration(statement) || ts.isExportAssignment(statement)) {
      errors.push(`unreviewed public export shape for ${name}`);
      continue;
    }
    if (!statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    let count = 1;
    if (ts.isVariableStatement(statement)) { count = statement.declarationList.declarations.length; runtime += count; }
    else if (ts.isFunctionDeclaration(statement) || ts.isEnumDeclaration(statement)) runtime++;
    else if (!ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)) {
      errors.push(`unreviewed public export shape for ${name}`);
    }
    total += count;
    // Each export has exactly the package's release tag and no other.
    const releaseTags = ts.getJSDocTags(statement).map(tag => tag.tagName.text).filter(tag => ['public', 'beta', 'alpha', 'internal'].includes(tag));
    if (releaseTags.length === 1 && releaseTags[0] === release) tagged += count;
    else missing.push(statement.name?.getText?.() ?? statement.declarationList?.declarations.map(d => d.name.getText()).join(', '));
  }
  if (total !== expectedTotal || runtime !== expectedRuntime || tagged !== expectedTotal) {
    errors.push(`public API surface for ${name} must retain ${expectedTotal} ${release} exports (${expectedRuntime} runtime); found ${total} exports, ${runtime} runtime, ${tagged} ${release}${missing.length ? `; without exactly @${release}: ${missing.join(', ')}` : ''}`);
  }
}
for (const name of packages) {
  const built=path.join(root,'packages',name,'dist','index.d.ts');
  const baseline=path.join(root,'api','baselines',`${name}.d.ts`);
  if (!existsSync(built) || !existsSync(baseline)) { errors.push(`missing compiled or baseline API for ${name}`); continue; }
  const normalize = x => readFileSync(x,'utf8').replace(/\r\n/g,'\n').trimEnd();
  if (normalize(built) !== normalize(baseline)) errors.push(`public API changed: ${name} (review change and update api/baselines)`);
  checkSurface(name, built);
}
if (errors.length) {
  for (const error of errors) console.error(`API ERROR: ${error}`);
  process.exitCode = 1;
} else console.log(`API snapshot PASS: ${packages.length} declaration surfaces match reviewed baselines; 96 exports: 80 public, 16 beta (21 runtime, 75 type-only)`);
