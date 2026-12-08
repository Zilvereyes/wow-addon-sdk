import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseXml } from '@wow-addon/xml-parser';
import { analyzeXml } from '@wow-addon/xml-analysis';
import { verifyXmlSyntax } from '../scripts/selected-source-syntax-validation.mjs';
import { verifyXmlProvider } from '../scripts/xml-provider-validation.mjs';
import { getGraphRequest } from '../scripts/selected-source-context.mjs';
import { analyzeSelectedSources } from '../scripts/selected-source-graph.mjs';
import { context, memoryHost, simple } from './selected-source-engine-fixtures.mjs';

const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const select = localName => ({ namespaceUri: null, localName });
const policy = { roots: [select('Ui')], frameElements: [select('Frame')], includeElements: [select('Include')],
  scriptElements: [select('Script')], handlerContainers: [select('Scripts')], handlerElements: [select('OnLoad')] };
const parse = (text, options) => parseXml(text, 'Fixture.xml', options);
const analyze = text => analyzeXml(text, 'Fixture.xml', { addonId: 'demo', policy });
const codes = result => result.diagnostics.map(diagnostic => diagnostic.code);
const warning = (line, column) => ({ code: 'XML0006', severity: 'warning',
  message: 'The undeclared xsi prefix of the root schemaLocation attribute was accepted.',
  source: { file: 'Fixture.xml', range: { start: { line, column }, end: { line, column: column + 18 } } } });
const url = 'http://www.blizzard.com/wow/ui/';

test('an undeclared xsi prefix on the root schemaLocation attribute is accepted with one warning', () => {
  for (const [text, line, column] of [
    [`<Ui xsi:schemaLocation="${url}"><Frame name="A">x</Frame></Ui>`, 0, 4],
    [`<Ui xsi:schemaLocation="${url} ..\\FrameXML\\UI.xsd"/>`, 0, 4],
    [`<Ui xsi:schemaLocation=""/>`, 0, 4],
    [`﻿<?xml version="1.0"?>\r\n<Other a="1"\r\n  xsi:schemaLocation = 'x'></Other>`, 2, 2],
    [`<Ui xmlns="${url}" xsi:schemaLocation="x"><Frame/></Ui>`, 0, 5 + `xmlns="${url}"`.length],
  ]) {
    const result = parse(text);
    assert.equal(result.complete, true, text);
    assert.deepEqual(result.diagnostics, [warning(line, column)], text);
    assert.deepEqual(result.elements[0].attributes.at(-1).name,
      { qualifiedName: 'xsi:schemaLocation', localName: 'schemaLocation', prefix: 'xsi', namespaceUri: XSI });
    verifyXmlSyntax(result, text, 'Fixture.xml');
  }
  const accepted = parse('<Ui xsi:schemaLocation="x"><Frame name="A">x</Frame></Ui>');
  assert.deepEqual([accepted.elements.length, accepted.text.length], [2, 1]);
});

test('declared prefixes and parsing without namespaces give no warning', () => {
  for (const uri of [XSI, 'urn:other']) {
    const result = parse(`<Ui xsi:schemaLocation="x" xmlns:xsi="${uri}"><Frame xsi:other="y"/></Ui>`);
    assert.deepEqual([result.complete, result.diagnostics], [true, []]);
    assert.equal(result.elements[0].attributes[0].name.namespaceUri, uri);
  }
  for (const text of ['<Ui xsi:schemaLocation="x"/>', '<Ui foo:bar="x"/>']) {
    const result = parse(text, { namespaceAware: false });
    assert.deepEqual([result.complete, result.diagnostics], [true, []]);
  }
});

test('every other undeclared prefix and broken file is still rejected at the same position', () => {
  for (const text of [
    '<Ui xsi:other="x"/>', '<Ui xsi:schemalocation="x"/>', '<Ui xsi:schemaLocation="x" xsi:other="y"/>', '<Ui xsi:other="y" xsi:schemaLocation="x"/>',
    '<Ui XSI:schemaLocation="x"/>', '<Ui foo:schemaLocation="x"/>', '<Ui xsi:schemaLocation="x" foo:bar="y"/>',
    '<xsi:Ui/>', '<xsi:Ui xsi:schemaLocation="x"/>', '<xsi:schemaLocation/>', '<xsi:schemaLocation xsi:schemaLocation="x"/>', '<Ui><Frame xsi:schemaLocation="x"/></Ui>',
    '<Ui xsi:schemaLocation="x"><Frame xsi:schemaLocation="y"/></Ui>', '<Ui xsi:schemaLocation="x"><xsi:Frame/></Ui>',
    '<Ui xsi:schemaLocation="x" xsi:schemaLocation="y"/>', '<Ui xmlns:xsi="" xsi:schemaLocation="x"/>',
    `<Ui xmlns:a="${XSI}" a:schemaLocation="x" xsi:schemaLocation="y"/>`,
    '<Ui xsi:schemaLocation="x"></Wrong>', '<Ui xsi:schemaLocation="x"/><Ui/>',
  ]) {
    const result = parse(text);
    assert.deepEqual([result.complete, result.elements, result.text, codes(result)], [false, [], [], ['XML0002']], text);
    assert.equal(result.diagnostics[0].severity, 'error');
  }
  // The same spelling with another prefix of equal length shows where an undeclared prefix is reported.
  for (const text of ['<Ui xsi:other="x"/>', '<Ui xsi:other="x">\n</Ui>', '<xsi:Ui/>', '<xsi:schemaLocation/>']) {
    assert.deepEqual(parse(text).diagnostics, parse(text.replaceAll('xsi:', 'foo:')).diagnostics, text);
  }
});

test('analyzeXml passes the warning on without becoming incomplete because of it', () => {
  const body = '<Frame name="A"><Scripts><OnLoad>x()</OnLoad></Scripts></Frame><Include file="b.xml"/></Ui>';
  const text = `<Ui xsi:schemaLocation="x">${body}`, result = analyze(text);
  assert.deepEqual([result.complete, result.diagnostics], [true, [warning(0, 4)]]);
  assert.deepEqual([result.frames.length, result.references.length, result.scripts.length, result.declarations[0].name], [1, 1, 1, 'A']);
  const { outcome, metrics } = verifyXmlProvider(result, parse(text), text, 'Fixture.xml', policy, { addonId: 'demo', conditions: [] });
  assert.deepEqual([outcome, metrics.diagnosticsByCode], ['validated', {}]);
  const skipped = analyze('<Ui xsi:schemaLocation="x"><Include/></Ui>');
  assert.deepEqual([skipped.complete, codes(skipped)], [false, ['XML0006', 'XUI0004']]);
  const root = analyze('<Other xsi:schemaLocation="x"/>');
  assert.deepEqual([root.complete, codes(root)], [false, ['XML0006', 'XUI0004']]);
  assert.deepEqual(codes(analyze('<Ui foo:bar="x"/>')), ['XML0002']);
});

test('the independent checks reject a missing, moved, repeated or invented warning', () => {
  const text = '<Ui xsi:schemaLocation="x"><Frame/></Ui>', plain = '<Ui><Frame/></Ui>';
  const syntax = parse(text), provider = analyze(text), association = { addonId: 'demo', conditions: [] };
  const moved = { ...warning(0, 4), source: syntax.elements[1].source };
  for (const diagnostics of [[], [moved], [warning(0, 4), warning(0, 4)], [{ ...warning(0, 4), severity: 'error' }]]) {
    assert.throws(() => verifyXmlSyntax({ ...syntax, diagnostics }, text, 'Fixture.xml'));
    assert.throws(() => verifyXmlProvider({ ...provider, diagnostics }, syntax, text, 'Fixture.xml', policy, association));
  }
  const invented = { ...warning(0, 1), source: parse(plain).elements[0].nameSource };
  assert.throws(() => verifyXmlSyntax({ ...parse(plain), diagnostics: [invented] }, plain, 'Fixture.xml'));
  assert.throws(() => verifyXmlProvider({ ...analyze(plain), diagnostics: [invented] }, parse(plain), plain, 'Fixture.xml', policy, association));
});

test('the selected-source graph reads the file and counts its warning once', async () => {
  const files = simple();
  files['Demo/Child.xml'] = '<Ui xsi:schemaLocation="x"><Script>Child=1</Script></Ui>';
  const { diagnostics, aggregate } = await analyzeSelectedSources(getGraphRequest(context()), memoryHost(files).host);
  assert.deepEqual(diagnostics.map(diagnostic => diagnostic.code), ['XML0006']);
  assert.deepEqual(aggregate.languages.xml.analysisDiagnosticsByCode, { XML0006: 1 });
  assert.deepEqual([aggregate.languages.xml.syntaxAcceptedFiles, aggregate.languages.xml.syntaxRejectedFiles], [2, 0]);
  // The graph is complete, but a run with any diagnostic is never reported as passed.
  assert.deepEqual([aggregate.completeUnderPolicy, aggregate.status, aggregate.resolution.blockedGroups], [true, 'incomplete', 0]);
});

test('the folder check accepts the file and does not list the warning as a problem', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wow-xsi-corpus-'));
  try {
    fs.mkdirSync(path.join(root, 'Demo'));
    fs.writeFileSync(path.join(root, 'Demo', 'Demo.toc'), 'View.xml\n');
    fs.writeFileSync(path.join(root, 'Demo', 'View.xml'), '<Ui xsi:schemaLocation="x"><Frame name="A"/></Ui>');
    const { stdout, status } = spawnSync(process.execPath, ['scripts/inspect-addon-corpus.mjs', root, '--xml-analysis',
      '--xml-provider-profile', 'examples/xml-provider-profile.json', '--list-problems'], { encoding: 'utf8', windowsHide: true });
    const report = JSON.parse(stdout);
    assert.deepEqual([status, report.status, report.problems], [0, 'passed', []]);
    assert.deepEqual([report.xmlAnalysis.accepted, report.xmlAnalysis.rejected, report.xmlAnalysis.complete], [1, 0, true]);
    assert.deepEqual([report.xmlAnalysis.diagnosticsByCode, report.xmlProvider.diagnosticsByCode], [{ XML0006: 1 }, {}]);
    assert.equal(report.xmlProvider.projectionComplete, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
