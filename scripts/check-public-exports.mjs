#!/usr/bin/env node
/** Enforce deliberate public entry points and package distribution contents. */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const expected = ['diagnostics','addon-metadata','toc-parser','global-registry','toc-metadata-adapter','lua-analysis','xml-parser','xml-analysis','file-references','luals-globals','game-api-names'];
const errors = [];
const runtimeEntry = './dist/index.js';
const typeEntry = './dist/index.d.ts';
const reviewedBackends = {
  luaparse: {
    version: '0.3.1',
    integrity: 'sha512-b21h2bFEbtGXmVqguHogbyrMAA0wOHyp9u/rx+w6Yc9pW1t9YjhGUsp87lYcp7pFRqSWN/PhFkrdIqKEUzRjjQ==',
  },
  saxes: {
    version: '6.0.0',
    integrity: 'sha512-xAg7SOnEhrm5zI3puOOKyy1OMcMlIJZYNJY7xLBwSze0UjhPLnWfj2GF2EpT0jmzaJKIWKHLsaSSajf35bcYnA==',
  },
  xmlchars: {
    version: '2.2.0',
    integrity: 'sha512-JZnDKK8B0RCDw84FNdDAIpZK+JuJw+s7Lz8nksI7SIuU3UXJJslUthsi+uWBUYOwPFwW7W7PRLRfUKpxjtjFCw==',
  },
};
function checkDependencyFields(manifest, name) {
  for (const field of ['optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies']) {
    if (Object.hasOwn(manifest, field)) errors.push(`${name}: unsupported runtime dependency field ${field}`);
  }
}
function checkBackendEntry(manifest, folder, resolver, specifier, reviewedMain) {
  // These pinned CommonJS artifacts have no conditional exports or alternate
  // loader/bundler entry points. In particular, require.resolve alone cannot
  // attest an added ESM-only exports.import redirect.
  if (manifest.main !== reviewedMain || ['exports', 'module', 'browser', 'type'].some(field => Object.hasOwn(manifest, field))) {
    errors.push(`${specifier}: unreviewed backend entry point metadata`);
  }
  if (resolver.resolve(specifier) !== path.join(folder, reviewedMain)) {
    errors.push(`${specifier}: unreviewed backend entry point resolution`);
  }
  checkDependencyFields(manifest, specifier);
}
const expectedLicense = fs.readFileSync(path.join(root, 'LICENSE'));
for (const name of expected) {
  const p = path.join(root,'packages',name,'package.json');
  const pkg = JSON.parse(fs.readFileSync(p,'utf8'));
  checkDependencyFields(pkg, name);
  if (pkg.type !== 'module') errors.push(`${name}: wrong package.json type`);
  if (pkg.main !== runtimeEntry) errors.push(`${name}: wrong package.json main`);
  if (pkg.types !== typeEntry) errors.push(`${name}: wrong package.json types`);
  const keys = Object.keys(pkg.exports ?? {});
  if (keys.length !== 1 || keys[0] !== '.') errors.push(`${name}: exports must expose only '.'`);
  const conditions = Object.keys(pkg.exports?.['.'] ?? {});
  if (conditions.length !== 2 || !conditions.includes('types') || !conditions.includes('default')) {
    errors.push(`${name}: root export conditions must be exactly types and default`);
  }
  if (pkg.exports?.['.']?.types !== typeEntry) errors.push(`${name}: wrong type entry point`);
  if (pkg.exports?.['.']?.default !== runtimeEntry) errors.push(`${name}: wrong runtime entry point`);
  const publishFiles = name === 'xml-parser' ? ['dist', 'THIRD-PARTY-NOTICES.txt'] : ['dist'];
  if (JSON.stringify(pkg.files) !== JSON.stringify(publishFiles)) errors.push(`${name}: unexpected publish files`);
  if (pkg.license !== 'MIT') errors.push(`${name}: missing MIT license manifest`);
  const licensePath = path.join(root, 'packages', name, 'LICENSE');
  if (!fs.existsSync(licensePath)) errors.push(`${name}: missing publishable MIT LICENSE file`);
  else if (!fs.readFileSync(licensePath).equals(expectedLicense)) errors.push(`${name}: workspace LICENSE differs from repository LICENSE`);
}
// Only the optional Lua and XML packages have approved third-party runtime edges.
// Verify the installed artifact, not just a semver declaration or MIT label.
try {
  const requireFromLua = createRequire(path.join(root, 'packages/lua-analysis/package.json'));
  const manifestPath = requireFromLua.resolve('luaparse/package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const folder = path.dirname(manifestPath);
  checkBackendEntry(manifest, folder, requireFromLua, 'luaparse', 'luaparse.js');
  const hash = file => createHash('sha256').update(fs.readFileSync(path.join(folder, file))).digest('hex');
  if (manifest.name !== 'luaparse' || manifest.version !== reviewedBackends.luaparse.version || manifest.license !== 'MIT' ||
      Object.keys(manifest.dependencies ?? {}).length !== 0) errors.push('Lua backend manifest differs from the reviewed dependency');
  if (Object.keys(manifest.scripts ?? {}).some(name => /^(preinstall|install|postinstall|prepare)$/.test(name))) {
    errors.push('Lua backend has an unreviewed install lifecycle script');
  }
  if (hash('luaparse.js') !== '1c70940a6e46be63c84c285036925715f110bf06cbf058922372fb5c9d060b27') errors.push('Lua backend source differs from reviewed bytes');
  if (hash('LICENSE') !== 'bedf97319fd3fb51c22dc5a44daf603ca4b2515ae75cae8ac677fb6bd40ec34e') errors.push('Lua backend LICENSE differs from reviewed notice');
} catch {
  errors.push('Cannot verify the reviewed Lua backend artifact/license');
}
try {
  const requireFromXml = createRequire(path.join(root, 'packages/xml-parser/package.json'));
  const saxesManifestPath = requireFromXml.resolve('saxes/package.json');
  const saxesFolder = path.dirname(saxesManifestPath);
  const requireFromSaxes = createRequire(saxesManifestPath);
  const xmlcharsManifestPath = requireFromXml.resolve('xmlchars/package.json');
  const xmlcharsFolder = path.dirname(xmlcharsManifestPath);
  const saxes = JSON.parse(fs.readFileSync(saxesManifestPath, 'utf8'));
  const xmlchars = JSON.parse(fs.readFileSync(xmlcharsManifestPath, 'utf8'));
  checkBackendEntry(saxes, saxesFolder, requireFromXml, 'saxes', 'saxes.js');
  checkBackendEntry(xmlchars, xmlcharsFolder, requireFromXml, 'xmlchars', 'xmlchars.js');
  const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (saxes.name !== 'saxes' || saxes.version !== reviewedBackends.saxes.version || saxes.license !== 'ISC' ||
      JSON.stringify(saxes.dependencies) !== JSON.stringify({ xmlchars: '^2.2.0' })) {
    errors.push('XML backend manifest differs from the reviewed dependency');
  }
  if (xmlchars.name !== 'xmlchars' || xmlchars.version !== reviewedBackends.xmlchars.version || xmlchars.license !== 'MIT' ||
      Object.keys(xmlchars.dependencies ?? {}).length !== 0) errors.push('XML character backend manifest differs from the reviewed dependency');
  if (requireFromSaxes.resolve('xmlchars/package.json') !== xmlcharsManifestPath) {
    errors.push('XML parser resolves a different character backend than its reviewed direct pin');
  }
  // Bind the exact deep specifiers loaded by the reviewed saxes source as well
  // as the root package. Resolution reads metadata without importing code.
  for (const deep of ['xml/1.0/ed5', 'xml/1.1/ed2', 'xmlns/1.0/ed3']) {
    if (requireFromSaxes.resolve(`xmlchars/${deep}`) !== path.join(xmlcharsFolder, `${deep}.js`)) {
      errors.push(`xmlchars/${deep}: unreviewed backend entry point resolution`);
    }
  }
  for (const manifest of [saxes, xmlchars]) {
    if (Object.keys(manifest.scripts ?? {}).some(name => /^(preinstall|install|postinstall|prepare)$/.test(name))) {
      errors.push('XML backend has an unreviewed install lifecycle script');
    }
  }
  const reviewedRuntime = [
    [path.join(saxesFolder, 'saxes.js'), 'd00e2ba27ed7d6ac961d03ff14d6b8c0eb5bf063ed2c996c22c6df06ac121423'],
    [path.join(xmlcharsFolder, 'xmlchars.js'), 'd5024cfd86dc4624feda301419bb56f5f3bd2b63963c2bdf88aff7c6afb6bdf2'],
    [path.join(xmlcharsFolder, 'xml/1.0/ed5.js'), 'ea350479ab6f6553c0c3395c30ec440fb39821f6902081939831ddf1b5e8fd0f'],
    [path.join(xmlcharsFolder, 'xml/1.1/ed2.js'), '461d5c71cc6076dc16aebbfd2d3c506481df5a74f43631d82372a6ffdc239d69'],
    [path.join(xmlcharsFolder, 'xmlns/1.0/ed3.js'), 'ff14ffa3a2cdfdd1b6077c4a8443dc949f53d5bb56de5ed89d4dbc5d9fdf08f7'],
  ];
  for (const [file, digest] of reviewedRuntime) {
    if (hash(file) !== digest) errors.push('XML backend source differs from reviewed bytes');
  }
  if (hash(path.join(xmlcharsFolder, 'LICENSE')) !== '45d196313c2647d313cc65ca9b093d2d6974b64d35ee7346f2c60c9d518dff2c') {
    errors.push('XML character backend LICENSE differs from reviewed notice');
  }
  // The saxes npm artifact omits its license. This published SDK notice contains
  // the complete pinned upstream saxes notice followed by xmlchars' MIT notice.
  if (hash(path.join(root, 'packages/xml-parser/THIRD-PARTY-NOTICES.txt')) !==
      'b794316d83690e28cf0e1d3b618a704fdf331ff775288ad651a149831ee816fe') {
    errors.push('XML third-party notices differ from the complete reviewed license bytes');
  }
} catch {
  errors.push('Cannot verify the reviewed XML backend artifacts/licenses');
}
try {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const records = Object.entries(lock.packages ?? {});
  for (const [name, { version, integrity }] of Object.entries(reviewedBackends)) {
    const installPath = `node_modules/${name}`;
    const matches = records.filter(([key]) => key === installPath || key.endsWith(`/${installPath}`));
    const error = `Backend lock artifact differs from reviewed ${name}`;
    if (matches.length !== 1 || matches[0][0] !== installPath) {
      errors.push(`${error} (location)`);
      continue;
    }
    const [, record] = matches[0];
    const resolved = `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
    for (const [field, value] of Object.entries({ version, integrity, resolved })) {
      if (record?.[field] !== value) errors.push(`${error} (${field})`);
    }
  }
} catch {
  errors.push('Cannot verify the reviewed backend lock artifacts');
}
if (errors.length) { errors.forEach(x=>console.error(`PUBLIC EXPORT ERROR: ${x}`)); process.exitCode=1; }
else console.log(`Public exports PASS: ${expected.length} packages have explicit root entry points`);
