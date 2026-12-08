#!/usr/bin/env node
/**
 * install-agy-commands.js
 *
 * Antigravity CLI (agy) plugins cannot carry slash commands: `agy plugin
 * install` reports the TOMLs in commands/ as "converted to skills" but never
 * writes them (agent-skills #445, antigravity-cli #788). agy does load global
 * skills from ~/.gemini/config/skills/<name>/SKILL.md as slash commands, and its
 * own migration guide moves deprecated .agents/workflows there. This script
 * renders each command in .claude/commands/ as such a skill, so /build,
 * /ship-check and the rest work in agy with the same text.
 *
 *   node scripts/install-agy-commands.js             install into ~/.gemini/config/skills
 *   node scripts/install-agy-commands.js --dir DIR   install into DIR instead
 *   node scripts/install-agy-commands.js --remove    remove what this script installed
 *   node scripts/install-agy-commands.js --check     render every command, write nothing
 *
 * Each installed skill carries a MARKER file. Reinstalling or removing touches
 * only marked folders, so a user's own skill of the same name is never replaced.
 * /plan installs as /plan-tasks, because agy's built-in /plan shadows it.
 * The plugin copy works too: node ~/.gemini/config/plugins/agent-skills/scripts/install-agy-commands.js
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseFrontmatter } = require(path.join(__dirname, 'lib', 'skill-lint.js'));

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, '.claude', 'commands');
const DEFAULT_DIR = path.join(os.homedir(), '.gemini', 'config', 'skills');
const MARKER = '.agent-skills-command';
// agy's built-in /plan and /planning shadow a skill of the same name.
const RENAME = { plan: 'plan-tasks' };

function agyName(stem) {
  return RENAME[stem] || stem;
}

const PREAMBLE = [
  '<!-- Generated from .claude/commands/{stem}.md by scripts/install-agy-commands.js. Edit the source, then reinstall. -->',
  '',
  'The user ran `/{stem}`; any text after it is `$ARGUMENTS`. In this command, `agent-skills:<name>` means the skill `<name>` from the agent-skills plugin (`/agent-skills:<name>` in agy).',
].join('\n');

const PERSONA_NOTE = [
  '',
  'In Antigravity, the personas are the agent-skills plugin agents (`code-reviewer`, `security-auditor`, `test-engineer` and the other auditors). Start each persona with your subagent tool; when no subagent tool is available, use the fallback below for harnesses without an Agent tool.',
].join('\n');

function stems(src = SRC) {
  return fs
    .readdirSync(src)
    .filter((f) => f.endsWith('.md'))
    .map((f) => path.basename(f, '.md'))
    .sort();
}

function render(stem, src = SRC) {
  const text = fs.readFileSync(path.join(src, `${stem}.md`), 'utf8');
  const fm = parseFrontmatter(text);
  if (!fm || typeof fm.description !== 'string' || !fm.description.trim()) {
    throw new Error(`${stem}.md has no description in its frontmatter`);
  }
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^\n+/, '');
  const usesPersonas = /subagent_type|persona/i.test(body);
  return [
    '---',
    `name: ${agyName(stem)}`,
    `description: ${JSON.stringify(fm.description)}`,
    // User-invoked only, so the model keeps routing intent to the real skills.
    'disable-model-invocation: true',
    '---',
    '',
    PREAMBLE.replace('{stem}', stem).replace('{stem}', agyName(stem)) + (usesPersonas ? PERSONA_NOTE : ''),
    '',
    body.trimEnd(),
    '',
  ].join('\n');
}

function isOurs(dir) {
  return fs.existsSync(path.join(dir, MARKER));
}

/** Removes every folder in `dest` that this script installed. Returns their names. */
function remove(dest) {
  if (!fs.existsSync(dest)) return [];
  const removed = [];
  for (const name of fs.readdirSync(dest)) {
    const dir = path.join(dest, name);
    if (isOurs(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      removed.push(name);
    }
  }
  return removed;
}

/** Installs every command into `dest`. Returns { installed, skipped }. */
function install(dest, src = SRC) {
  const rendered = stems(src).map((stem) => [stem, render(stem, src)]);
  remove(dest);
  fs.mkdirSync(dest, { recursive: true });
  const installed = [];
  const skipped = [];
  for (const [stem, content] of rendered) {
    const name = agyName(stem);
    const dir = path.join(dest, name);
    if (fs.existsSync(dir)) {
      skipped.push(name);
      continue;
    }
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'SKILL.md'), content);
    fs.writeFileSync(path.join(dir, MARKER), `Installed by agent-skills scripts/install-agy-commands.js from .claude/commands/${stem}.md\n`);
    installed.push(name);
  }
  return { installed, skipped };
}

function main(argv) {
  if (argv.includes('--check')) {
    const all = stems();
    for (const stem of all) render(stem);
    console.log(`rendered ${all.length} agy command skills`);
    return 0;
  }
  const at = argv.indexOf('--dir');
  const dest = at === -1 ? DEFAULT_DIR : path.resolve(argv[at + 1] || '');
  if (at !== -1 && !argv[at + 1]) {
    console.error('--dir needs a path');
    return 2;
  }
  if (argv.includes('--remove')) {
    const removed = remove(dest);
    console.log(removed.length ? `removed ${removed.join(', ')} from ${dest}` : `nothing to remove in ${dest}`);
    return 0;
  }
  const { installed, skipped } = install(dest);
  console.log(`installed ${installed.length} commands into ${dest}: ${installed.map((s) => `/${s}`).join(' ')}`);
  for (const s of skipped) console.log(`  skipped /${s}: ${path.join(dest, s)} exists and was not installed by this script`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { render, stems, agyName, install, remove, MARKER };
