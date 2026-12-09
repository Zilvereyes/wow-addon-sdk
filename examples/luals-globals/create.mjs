// Prints a Lua Language Server definition file for the global names of one or more AddOns.
// Usage: node examples/luals-globals/create.mjs <AddOn folder>... [--out <file>]
// Without --out, the text is printed. Only files listed in each AddOn's .toc file are read.
// Lines with conditions or path variables, and Include elements in XML, are not followed.
import fs from 'node:fs';
import path from 'node:path';
import { parseToc } from '@wow-addon/toc-parser';
import { toGlobalDeclarations } from '@wow-addon/toc-metadata-adapter';
import { analyzeLua } from '@wow-addon/lua-analysis';
import { analyzeXml } from '@wow-addon/xml-analysis';
import { createLuaLsGlobals } from '@wow-addon/luals-globals';

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const out = outIndex >= 0 ? args[outIndex + 1] : undefined;
const folders = outIndex >= 0 ? args.slice(0, outIndex) : args;
if (folders.length === 0 || (outIndex >= 0 && !out)) {
  console.error('Usage: node examples/luals-globals/create.mjs <AddOn folder>... [--out <file>]');
  process.exit(2);
}

const ui = localName => ({ namespaceUri: 'http://www.blizzard.com/wow/ui/', localName });
const policy = {
  roots: [ui('Ui')], frameElements: ['Frame', 'Button', 'CheckButton', 'EditBox', 'ScrollFrame', 'Slider', 'StatusBar', 'FontString', 'Texture'].map(ui),
  includeElements: [ui('Include')], scriptElements: [ui('Script')], handlerContainers: [], handlerElements: [],
};

const declarations = [];
// Templates from earlier XML files, in load order, so that their named children are found.
let templates = [];
for (const folder of folders) {
  const addon = path.basename(path.resolve(folder));
  // Messages show paths that start at the AddOn folder, for example MyAddon/Core.lua.
  const read = file => fs.readFileSync(path.join(folder, ...file.split(/[\\/]/)), 'utf8');
  const toc = parseToc(read(`${addon}.toc`), `${addon}/${addon}.toc`);
  declarations.push(...toGlobalDeclarations([toc.metadata]));
  for (const entry of toc.metadata.fileEntries) {
    if (entry.conditions.length > 0 || entry.path.includes('[')) continue;
    const label = `${addon}/${entry.path.replace(/\\/g, '/')}`;
    if (/\.lua$/i.test(entry.path)) declarations.push(...analyzeLua(read(entry.path), label, { addonId: addon }).declarations);
    else if (/\.xml$/i.test(entry.path)) {
      const result = analyzeXml(read(entry.path), label, { addonId: addon, policy, templates });
      declarations.push(...result.declarations);
      templates = result.templates;
    }
  }
}

const { text, skipped } = createLuaLsGlobals(declarations);
for (const { name, reason, source } of skipped) console.error(`Skipped ${name} (${reason}): ${source.file}:${source.range.start.line + 1}`);
if (out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
}
else process.stdout.write(text);
