const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { test } = require('node:test');
const { loadNycConfig } = require('@istanbuljs/load-nyc-config');
const Handlebars = require('handlebars');
const serialize = require('serialize-javascript');
const uri = require('fast-uri');
const { packages } = require('../package-lock.json');

test('locked es-toolkit copies exclude the affected range (GHSA-mc5p-3gj7-h877)', () => {
  const affected = Object.entries(packages)
    .filter(([name]) => /(?:^|\/)node_modules\/es-toolkit$/.test(name))
    .filter(([, { version }]) => {
      const [major, minor, patch] = version.split('.').map(Number);
      return major === 1 && minor >= 26 && (minor < 53 || (minor === 53 && patch < 1));
    })
    .map(([name, { version }]) => `${name}@${version}`);
  assert.deepEqual(affected, []);
});

test('locked parse5 copies exclude the affected range (GHSA-wp8c-jm64-5g84)', () => {
  const affected = Object.entries(packages)
    .filter(([name]) => /(?:^|\/)node_modules\/parse5$/.test(name))
    .filter(([, { version }]) => {
      const [major, minor, patch] = version.split('.').map(Number);
      return major === 7 || (major === 8 && (minor === 0 || (minor === 1 && patch < 1)));
    })
    .map(([name, { version }]) => `${name}@${version}`);
  assert.deepEqual(affected, []);
});

// jsdom 26 loads parse5 synchronously from CommonJS. Exercise its document,
// fragment, source-location and serialization adapters across the ESM upgrade.
test('Jest jsdom parses and serializes task markup with source locations', t => {
  const jestRequire = createRequire(require.resolve('jest-environment-jsdom'));
  const { JSDOM } = jestRequire('jsdom');
  const markup = '<main><label>Plan 📅 &amp; review</label></main>';
  const dom = new JSDOM(markup, { includeNodeLocations: true });
  t.after(() => dom.window.close());
  const main = dom.window.document.querySelector('main');
  const location = dom.nodeLocation(main.firstElementChild);
  assert.equal(markup.slice(location.startOffset, location.endOffset), main.innerHTML);
  assert.equal(main.textContent, 'Plan 📅 & review');
  main.innerHTML = '<input type="checkbox" checked> Done &amp; filed';
  assert.equal(main.firstElementChild.checked, true);
  assert.equal(main.outerHTML, '<main><input type="checkbox" checked=""> Done &amp; filed</main>');
});

test('all locked cross-spawn copies contain the Windows security fix (GHSA-ghv9-86vm-4v8m)', () => {
  const affected = Object.entries(packages)
    .filter(([name]) => /(?:^|\/)node_modules\/cross-spawn$/.test(name))
    .filter(([, { version }]) => {
      const [major, minor, patch] = version.split('.').map(Number);
      return major < 6 || (major === 6 && minor === 0 && patch < 7) || (major === 7 && minor === 0);
    })
    .map(([name, { version }]) => `${name}@${version}`);
  assert.deepEqual(affected, []);
});

test('all locked ws copies meet the patched version for their major (GHSA-37g9-w4hg-h9qr)', () => {
  const patched = { 5: [2, 8], 6: [2, 7], 7: [5, 14], 8: [23, 0] };
  const affected = Object.entries(packages)
    .filter(([name]) => /(?:^|\/)node_modules\/ws$/.test(name))
    .filter(([, { version }]) => {
      const [major, minor, patch] = version.split('.').map(Number);
      if (major < 5) return true;
      const floor = patched[major];
      return floor && (minor < floor[0] || (minor === floor[0] && patch < floor[1]));
    })
    .map(([name, { version }]) => `${name}@${version}`);
  assert.deepEqual(affected, []);
});

test('all locked fast-xml-parser copies contain the validator fix (GHSA-7cfw-w2rf-f3jc)', () => {
  const affected = Object.entries(packages)
    .filter(([name]) => /(?:^|\/)node_modules\/fast-xml-parser$/.test(name))
    .filter(([, { version }]) => {
      const [major, minor, patch] = version.split('.').map(Number);
      return major < 5 || (major === 5 && (minor < 12 || (minor === 12 && patch < 1)));
    })
    .map(([name, { version }]) => `${name}@${version}`);
  assert.deepEqual(affected, []);
});

test('all locked semver copies meet the patched version for their major (GHSA-rfgr-cjwv-66j6)', () => {
  const patched = { 5: [7, 3], 6: [3, 2], 7: [8, 6] };
  const affected = Object.entries(packages)
    .filter(([name]) => /(?:^|\/)node_modules\/semver$/.test(name))
    .filter(([, { version }]) => {
      const [major, minor, patch] = version.split('.').map(Number);
      if (major < 5) return true;
      const floor = patched[major];
      return floor && (minor < floor[0] || (minor === floor[0] && patch < floor[1]));
    })
    .map(([name, { version }]) => `${name}@${version}`);
  assert.deepEqual(affected, []);
});

// These dependencies belong to Mocha and the lint/configuration toolchain, not
// the shipped plugin. Keep the advisory fixtures inert: never evaluate them.
test('Mocha serializer escapes a bare script terminator at the end of function source', () => {
  function fixture() {}
  fixture.toString = () => 'function fixture(){ return 1 }//</script';
  const output = serialize({ nested: { fixture } }, { space: 2 });
  assert.equal(output.toLowerCase().includes('</script'), false);
});

test('Mocha serializer retains trusted function and regular expression values', () => {
  const output = serialize({ fixture: function fixture() { return 1; }, pattern: /fixture/gi });
  assert.match(output, /function fixture\(\)/);
  assert.match(output, /return 1/);
  assert.match(output, /new RegExp\("fixture", "gi"\)/);
});

test('configuration URI parser rejects percent-encoded schemes instead of activating them', () => {
  for (const value of ['%6Aavascript:alert(1)', '%u006Aavascript:alert(1)']) {
    assert.ok(uri.parse(value).error);
    assert.throws(() => uri.resolve('https://a.example/', value), /scheme.*malformed/i);
  }
  assert.equal(uri.equal('%68ttp://a/', 'http://a/'), false);
  assert.equal(uri.resolve('https://a.example/config/', '../schema.json'), 'https://a.example/schema.json');
});

// This is ts-jest's development-only dependency, not a plugin template API.
// Regressions cover the three public advisories fixed in Handlebars 4.7.10.
test('Handlebars precompilation escapes inline script terminators', () => {
  const source = Handlebars.precompile('safe</script><script>fixture</script>');
  assert.equal(source.toLowerCase().includes('</script>'), false);
});

test('Handlebars rejects malformed AST block parameters before code generation', () => {
  const ast = Handlebars.parse('{{#if value}}fixture{{/if}}');
  ast.body[0].program.blockParams = { length: '0' };
  assert.throws(() => Handlebars.precompile(ast));
});

test('Handlebars denies prototype-owned constructors even with prototype methods enabled', () => {
  const template = Handlebars.compile('{{#if (lookup prototype "constructor")}}exposed{{else}}blocked{{/if}}');
  assert.equal(template({ prototype: Function.prototype }, { allowProtoMethodsByDefault: true }), 'blocked');
});

test('Handlebars trusted string templates retain escaping and block behavior', () => {
  const template = Handlebars.compile('{{#each entries}}{{name}}={{#if enabled}}yes{{else}}no{{/if}};{{/each}}');
  assert.equal(template({ entries: [{ name: '<fixture>', enabled: true }, { name: 'plain', enabled: false }] }), '&lt;fixture&gt;=yes;plain=no;');
});

// Launcher-only XML dependency: exercise its public ESM entry, as the launcher
// does. Tiny malformed fixtures count scans instead of timing or running a DoS.
// Restore the synchronous, fixture-scoped instrumentation before any assertion.
test('launcher XML parser scans unterminated stop-node bodies in bounded linear work', async () => {
  const { XMLParser } = await import('fast-xml-parser');
  const counts = [32, 64].map(size => {
    const input = '<stop>' + '<a '.repeat(size);
    const parser = new XMLParser({ stopNodes: ['stop'] });
    const original = String.prototype.charCodeAt;
    let scans = 0;
    let failure;
    try {
      String.prototype.charCodeAt = function (index) {
        if (this.valueOf() === input) scans++;
        return original.call(this, index);
      };
      try {
        parser.parse(input);
      } catch (error) {
        failure = error;
      }
    } finally {
      String.prototype.charCodeAt = original;
    }
    assert.match(failure?.message ?? '', /Unexpected end of stop/);
    assert.ok(scans <= input.length * 4, `${scans} character scans for ${input.length} characters`);
    return scans;
  });
  assert.ok(counts[1] <= counts[0] * 3, `doubling input changed scans from ${counts[0]} to ${counts[1]}`);
});

test('launcher XML parser retains release-feed attributes, repeated entries and stop-node text', async () => {
  const { XMLParser } = await import('fast-xml-parser');
  const parser = new XMLParser({ ignoreAttributes: false, stopNodes: ['rss.channel.item.description'] });
  const xml = '<rss><channel><item><title>1.15.0</title><description><b>Notes</b> &amp; text</description><enclosure url="https://example.invalid/app.gz" length="42"/></item><item><title>1.13.4</title></item></channel></rss>';
  assert.deepEqual(parser.parse(xml), { rss: { channel: { item: [
    { title: '1.15.0', description: '<b>Notes</b> &amp; text', enclosure: { '@_url': 'https://example.invalid/app.gz', '@_length': '42' } },
    { title: '1.13.4' },
  ] } } });
});

// Only this legacy coverage loader needs the scoped YAML override. Do not change
// plugin dependencies or globally replace parsers used by unrelated tools.
test('coverage loader resolves the patched, sprintf-free YAML dependency', () => {
  const loaderRequire = createRequire(require.resolve('@istanbuljs/load-nyc-config'));
  assert.equal(loaderRequire('js-yaml/package.json').version, '4.3.2');
  assert.equal(require('source-map-js/package.json').version, '1.2.2');
});

test('coverage YAML and JSON inheritance retain typed values and array normalization', async t => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'task-planner-nyc-'));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  await fs.writeFile(path.join(cwd, 'package.json'), JSON.stringify({ name: 'disposable-coverage-fixture', nyc: { extension: '.tsx' } }));
  await fs.writeFile(path.join(cwd, 'base.json'), JSON.stringify({ branches: 75, exclude: ['generated/**'], 'check-coverage': true }));
  await fs.writeFile(path.join(cwd, '.nycrc.yaml'), 'extends: ./base.json\nlines: 80.5\nall: true\ninclude:\n  - "src/**/*.ts"\nreporter: lcov\n');
  const config = await loadNycConfig({ cwd });
  assert.equal(config.cwd, cwd);
  assert.equal(config.lines, 80.5);
  assert.equal(config.branches, 75);
  assert.equal(config.all, true);
  assert.equal(config.checkCoverage, true);
  assert.equal(config.reporter, 'lcov');
  assert.deepEqual(config.include, ['src/**/*.ts']);
  assert.deepEqual(config.exclude, ['generated/**']);
  assert.deepEqual(config.extension, ['.tsx']);
});
