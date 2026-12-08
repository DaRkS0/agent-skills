#!/usr/bin/env node

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, test } = require('node:test');

const { render, stems, agyName, install, remove, MARKER } = require('./install-agy-commands.js');
const { parseFrontmatter } = require('./lib/skill-lint.js');

const sandboxes = [];

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-skills-agy-commands-test-'));
  sandboxes.push(dir);
  return dir;
}

afterEach(() => {
  while (sandboxes.length) fs.rmSync(sandboxes.pop(), { recursive: true, force: true });
});

test('renders every Claude command as a user-invoked agy skill', () => {
  const all = stems();
  assert.ok(all.includes('build') && all.includes('plan') && all.includes('ship-check'));
  for (const stem of all) {
    const fm = parseFrontmatter(render(stem));
    assert.equal(fm.name, agyName(stem));
    assert.ok(fm.description.length > 0, `${stem} has a description`);
    assert.equal(String(fm['disable-model-invocation']), 'true');
  }
});

test('renames /plan, which agy shadows with its built-in plan mode', () => {
  assert.equal(agyName('plan'), 'plan-tasks');
  assert.match(render('plan'), /The user ran `\/plan-tasks`/);
  assert.match(render('plan'), /Generated from \.claude\/commands\/plan\.md/);
});

test('keeps the command text and adds the persona note only where personas are used', () => {
  assert.match(render('build'), /\/build auto/);
  assert.match(render('ship-check'), /In Antigravity, the personas/);
  assert.doesNotMatch(render('spec'), /In Antigravity, the personas/);
});

test('installs, reinstalls over its own files, and removes them', () => {
  const dest = sandbox();
  const first = install(dest);
  assert.deepEqual(first.installed, stems().map(agyName));
  assert.deepEqual(first.skipped, []);
  assert.ok(fs.existsSync(path.join(dest, 'build', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dest, 'build', MARKER)));

  assert.deepEqual(install(dest).installed, stems().map(agyName));

  assert.deepEqual(remove(dest).sort(), stems().map(agyName).sort());
  assert.deepEqual(fs.readdirSync(dest), []);
});

test('never replaces or removes a skill it did not install', () => {
  const dest = sandbox();
  fs.mkdirSync(path.join(dest, 'build'));
  fs.writeFileSync(path.join(dest, 'build', 'SKILL.md'), 'mine');
  fs.mkdirSync(path.join(dest, 'unrelated'));

  const { skipped } = install(dest);
  assert.deepEqual(skipped, ['build']);
  assert.equal(fs.readFileSync(path.join(dest, 'build', 'SKILL.md'), 'utf8'), 'mine');

  remove(dest);
  assert.deepEqual(fs.readdirSync(dest).sort(), ['build', 'unrelated']);
});
