// Content validation: structure, both languages, references and coverage. Pure (no I/O).
// Python-level correctness (solutions pass, starters fail, read-type answers) is checked by test/content.test.js.
import { isLocalized, forLocale, codeLines, splitTemplate, parsonsBlocks } from './answers.js';

export const LOCALES = ['en', 'zh'];
export const READ_TYPES = ['predict', 'type_detective'];
export const PUZZLE_TYPES = ['parsons', 'fill']; // graded by tests, like code challenges, but built from pieces
export const CODE_TYPES = ['fix_bug', 'write_function', 'write_program'];
export const TESTED_TYPES = [...PUZZLE_TYPES, ...CODE_TYPES];
export const TYPES = [...READ_TYPES, ...TESTED_TYPES];
export const MIN_CHALLENGES_PER_KP = 3;
export const TRACKS = ['learn', 'problems']; // learn: the skill map; problems: the Problems page (LeetCode-style)
export const PROBLEM_TYPES = ['write_function', 'write_program', 'fix_bug'];
const CJK = /[一-鿿]/;

export function validate({ curriculum, misconceptions, challenges }) {
  const errors = [];
  const err = (where, msg) => errors.push(`${where}: ${msg}`);

  const text = (where, v, { cjk = true, optional = false } = {}) => {
    if (v == null) return optional || err(where, 'missing');
    if (!isLocalized(v)) return err(where, 'must be {en, zh}');
    const extra = Object.keys(v).filter((k) => !LOCALES.includes(k));
    if (extra.length) err(where, `unexpected key(s) ${extra.join(', ')}: quote text that contains a comma or colon`);
    for (const l of LOCALES) {
      if (typeof v[l] !== 'string' || !v[l].trim()) err(where, `${l} text missing`);
    }
    if (cjk && typeof v.zh === 'string' && !CJK.test(v.zh)) err(where, 'zh text has no Chinese characters');
  };

  // ---- curriculum
  const course = curriculum.khan_course;
  const checkKhan = (where, k, { kp }) => {
    if (k == null) return;
    if (!course?.units?.[k.unit]) return err(where, `khan.unit ${k.unit} is not in khan_course.units`);
    if (!kp || !('lesson' in k)) return; // a skill Khan has no page for links to its unit
    if (!/^[a-z0-9-]+$/.test(k.lesson || '')) err(where, 'khan.lesson must be the lesson slug');
    if (!/^[av]\/[a-z0-9-]+$/.test(k.page || '')) err(where, 'khan.page must look like a/<slug> or v/<slug>');
    if (typeof k.title !== 'string' || !k.title) err(where, "khan.title (Khan's page title) missing");
  };
  const kps = new Map();
  const unitIds = new Set();
  for (const u of curriculum.units || []) {
    const w = `unit ${u.id}`;
    if (!u.id) err('curriculum', 'unit without id');
    if (unitIds.has(u.id)) err(w, 'duplicate unit id');
    unitIds.add(u.id);
    text(`${w} title`, u.title, { cjk: false });
    text(`${w} about`, u.about, { optional: true });
    checkKhan(w, u.khan, { kp: false });
    if (u.track != null && !TRACKS.includes(u.track)) err(w, `track must be one of ${TRACKS.join(', ')}`);
    for (const k of u.kps || []) {
      checkKhan(`kp ${k.id}`, k.khan, { kp: true });
      if (kps.has(k.id)) err(`kp ${k.id}`, 'duplicate kp id');
      kps.set(k.id, { ...k, unit: u.id, track: u.track || 'learn' });
      text(`kp ${k.id} title`, k.title, { cjk: false });
      text(`kp ${k.id} about`, k.about, { optional: true });
    }
  }
  for (const k of kps.values()) for (const n of k.needs || []) if (!kps.has(n)) err(`kp ${k.id}`, `needs unknown kp ${n}`);
  // no cycles in the prerequisite graph
  const state = new Map();
  const visit = (id, path) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'open') return err(`kp ${id}`, `prerequisite cycle: ${[...path, id].join(' → ')}`);
    state.set(id, 'open');
    for (const n of kps.get(id)?.needs || []) if (kps.has(n)) visit(n, [...path, id]);
    state.set(id, 'done');
  };
  for (const id of kps.keys()) visit(id, []);

  // ---- misconceptions
  const tags = new Set();
  for (const m of misconceptions.misconceptions || []) {
    const w = `misconception ${m.id}`;
    if (tags.has(m.id)) err(w, 'duplicate id');
    tags.add(m.id);
    if (!m.kps?.length) err(w, 'no kps');
    for (const k of m.kps || []) if (!kps.has(k)) err(w, `unknown kp ${k}`);
    text(`${w} coach`, m.coach);
  }
  const checkTags = (w, list) => {
    if (!Array.isArray(list)) return err(w, 'must be a list of tags');
    for (const t of list) if (!tags.has(t)) err(w, `unknown misconception tag ${t}`);
  };

  // ---- challenges
  const ids = new Set();
  const perKp = new Map();
  for (const c of challenges) {
    const w = `challenge ${c.id || c._file}`;
    if (!c.id || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id)) err(w, 'id must be lowercase-with-dashes');
    if (c._file && c._file !== `${c.id}.yaml`) err(w, `file name must be ${c.id}.yaml (is ${c._file})`);
    if (ids.has(c.id)) err(w, 'duplicate id');
    ids.add(c.id);
    if (!TYPES.includes(c.type)) err(w, `type must be one of ${TYPES.join(', ')}`);
    if (!kps.has(c.kp)) err(w, `unknown kp ${c.kp}`);
    else perKp.set(c.kp, (perKp.get(c.kp) || 0) + 1);
    if (kps.get(c.kp)?.track === 'problems') {
      // A problem is a bigger coding task: examples to look at, hidden tests, and how to think about it once solved.
      if (!PROBLEM_TYPES.includes(c.type)) err(w, `a problem must be ${PROBLEM_TYPES.join(', ')}`);
      if (c.explain == null) err(w, 'a problem needs explain: how to think about it, shown once it is solved');
      const shown = (c.tests || []).filter((t) => t.visible).length;
      if (shown < 2 && (c.tests || []).length > 1) err(w, 'a problem needs at least 2 visible tests (its examples)');
      if ((c.tests || []).length - shown < 2) err(w, 'a problem needs at least 2 hidden tests (edge cases)');
    }
    for (const k of c.also || []) if (!kps.has(k)) err(w, `unknown kp in also: ${k}`);
    if (!Number.isInteger(c.difficulty) || c.difficulty < 1 || c.difficulty > 5) err(w, 'difficulty must be 1-5');
    text(`${w} title`, c.title);
    text(`${w} story`, c.story);
    if (!Array.isArray(c.hints) || c.hints.length < 2 || c.hints.length > 3) err(w, 'needs 2 or 3 hints');
    (c.hints || []).forEach((h, i) => text(`${w} hint ${i + 1}`, h));

    const code = (field, name) => {
      if (field == null) return err(w, `${name} missing`);
      if (isLocalized(field)) {
        const extra = Object.keys(field).filter((k) => !LOCALES.includes(k));
        if (extra.length) err(w, `${name}: unexpected key(s) ${extra.join(', ')}`);
      }
      for (const l of LOCALES) {
        const v = forLocale(field, l);
        if (typeof v !== 'string' || !v.trim()) err(w, `${name} (${l}) must be non-empty code`);
      }
    };

    if (c.files != null) {
      for (const l of LOCALES) {
        const f = forLocale(c.files, l);
        if (!f || typeof f !== 'object' || Array.isArray(f) || !Object.keys(f).length) err(w, `files (${l}) must map file names to code`);
        else
          for (const [name, text] of Object.entries(f)) {
            if (!/^[a-z][a-z0-9_]*\.py$/.test(name)) err(w, `files: "${name}" must be a lowercase name ending in .py`);
            if (typeof text !== 'string' || !text.trim()) err(w, `files: ${name} (${l}) is empty`);
          }
      }
    }

    if (READ_TYPES.includes(c.type)) {
      code(c.code, 'code');
      text(`${w} explain`, c.explain);
      for (const f of ['tests', 'solution', 'starter']) if (c[f] != null) err(w, `${f} is not used by ${c.type}`);
      const lists = LOCALES.map((l) => forLocale(c.choices, l));
      for (const [i, list] of lists.entries()) {
        if (!Array.isArray(list) || list.length < 2 || list.length > 5) err(w, `choices (${LOCALES[i]}) needs 2-5 options`);
        else if (new Set(list.map(String)).size !== list.length) err(w, `choices (${LOCALES[i]}) has duplicates`);
      }
      if (Array.isArray(lists[0]) && Array.isArray(lists[1]) && lists[0].length !== lists[1].length) err(w, 'choices: en and zh lists differ in length');
      if (c.type === 'type_detective') {
        if (!['type', 'value', 'error'].includes(c.ask)) err(w, 'ask must be type, value or error');
        if (c.ask !== 'error' && !c.probe) err(w, `probe (the expression to check) is required for ask: ${c.ask}`);
      } else if (c.ask || c.probe) err(w, 'ask/probe only apply to type_detective');
      if (c.choice_tags) {
        const en = (forLocale(c.choices, 'en') || []).map(String);
        for (const [choice, list] of Object.entries(c.choice_tags)) {
          if (!en.includes(choice)) err(w, `choice_tags key "${choice}" is not one of the (en) choices`);
          checkTags(`${w} choice_tags[${choice}]`, list);
        }
      }
    } else if (TESTED_TYPES.includes(c.type)) {
      if (c.type === 'parsons') {
        code(c.solution, 'solution');
        if (c.starter != null) err(w, 'parsons has no starter: the blocks come from the solution');
        if (!['kid', 'given'].includes(c.indent ?? 'kid')) err(w, 'indent must be kid (the kid sets it) or given');
        const counts = LOCALES.map((l) => codeLines(forLocale(c.solution, l)).length);
        if (counts[0] < 3 || counts[0] > 12) err(w, `a parsons solution needs 3-12 lines (has ${counts[0]})`);
        const dist = LOCALES.map((l) => forLocale(c.distractors, l) || []);
        if (c.distractors != null && dist.some((d) => !Array.isArray(d))) err(w, 'distractors must be a list of lines');
        if (counts[0] + dist[0].length !== counts[1] + dist[1].length) err(w, 'en and zh solutions (with distractors) must have the same number of lines');
        for (const l of LOCALES) {
          const sol = new Set(codeLines(forLocale(c.solution, l)).map((x) => x.text));
          for (const d of forLocale(c.distractors, l) || []) if (sol.has(String(d).trim())) err(w, `distractor "${d}" (${l}) is also a solution line`);
        }
      } else if (c.type === 'fill') {
        code(c.template, 'template');
        if (c.starter != null || c.solution != null) err(w, 'fill has no starter or solution: give template and blanks');
        for (const l of LOCALES) {
          const n = splitTemplate(forLocale(c.template, l)).length - 1;
          const b = forLocale(c.blanks, l);
          if (n < 1 || n > 4) err(w, `template (${l}) needs 1-4 blanks written as ___ (has ${n})`);
          if (!Array.isArray(b) || b.length !== n) err(w, `blanks (${l}) must list one answer per ___ (${n})`);
          else if (b.some((v) => String(v).includes('\n') || !String(v).trim())) err(w, `blanks (${l}): each answer is a short piece of one line`);
        }
      } else {
        code(c.starter, 'starter');
        code(c.solution, 'solution');
      }
      if (c.choices || c.code) err(w, 'choices/code are only for read-type challenges');
      text(`${w} explain`, c.explain, { optional: true });
      // A program that reads no input (or a function called with no arguments) gets the same input every run, so one
      // test is enough; otherwise at least 2.
      const noInput = (c.tests || []).every((t) => ((t.kind || 'stdout') === 'stdout' ? !t.stdin : !(t.args || []).length && !t.args_py));
      if (!Array.isArray(c.tests) || c.tests.length < (noInput ? 1 : 2)) err(w, noInput ? 'needs a test' : 'needs at least 2 tests');
      else if (!c.tests.some((t) => t.visible)) err(w, 'needs at least one visible test');
      const sig = (t) => JSON.stringify([t.kind || 'stdout', t.fn, t.args, t.args_py, t.stdin, t.expect, t.expect_py, t.expect_stdout, t.check]);
      const sigs = (c.tests || []).map(sig);
      if (new Set(sigs).size !== sigs.length) err(w, 'has two identical tests (merge their tags_on_fail into one)');
      (c.tests || []).forEach((t, i) => {
        const tw = `${w} test ${i + 1}`;
        const kind = t.kind || 'stdout';
        if (t.check != null) {
          if (typeof t.check !== 'string' || !t.check.trim()) err(tw, 'check must be a Python expression');
          text(`${tw} check_text`, t.check_text);
          if ('expect' in t || 'expect_py' in t || 'expect_stdout' in t) err(tw, 'give either check or an expected value, not both');
        } else if (t.check_text != null) err(tw, 'check_text without check');
        if (t.repeat != null && (!Number.isInteger(t.repeat) || t.repeat < 1 || t.repeat > 200)) err(tw, 'repeat must be 1-200');
        if (kind === 'call') {
          if (!t.fn) err(tw, 'call test needs fn');
          if (!('args' in t) && !('args_py' in t)) err(tw, 'call test needs args (or args_py)');
          if (!('expect' in t) && !('expect_py' in t) && t.check == null) err(tw, 'call test needs expect (or expect_py, or check)');
        } else if (kind === 'stdout') {
          if (t.check == null) for (const l of LOCALES) if (typeof forLocale(t.expect_stdout, l) !== 'string') err(tw, `stdout test needs expect_stdout (${l})`);
        } else err(tw, `unknown test kind ${kind}`);
        if (t.tags_on_fail) checkTags(`${tw} tags_on_fail`, t.tags_on_fail);
      });
      if (c.type === 'write_function' && !(c.tests || []).some((t) => t.kind === 'call')) err(w, 'write_function needs call tests');
    }
  }
  for (const [kp, n] of perKp) {
    if (n < MIN_CHALLENGES_PER_KP) err(`kp ${kp}`, `has ${n} challenge(s); a practiced KP needs at least ${MIN_CHALLENGES_PER_KP}`);
    if (!kps.get(kp)?.about) err(`kp ${kp}`, 'has challenges, so it needs an `about` line');
  }
  return errors;
}

/** A Khan reference → {unit, unit_title, title, url} for the browser. */
export function khanLink(course, k) {
  if (!k || !course) return undefined;
  const u = course.units[k.unit];
  const unitUrl = `${course.url}/${course.id}:${u.slug}`;
  if (!k.lesson) return { unit: k.unit, unit_title: u.title, url: unitUrl };
  return { unit: k.unit, unit_title: u.title, title: k.title, url: `${unitUrl}/${course.id}:${k.lesson}/${k.page}` };
}

/** Compile validated content into what the browser gets: no solutions, challenges grouped under their KPs. */
export function compile({ curriculum, misconceptions, challenges }) {
  const course = curriculum.khan_course;
  const byKp = new Map();
  const sorted = [...challenges].sort((a, b) => a.difficulty - b.difficulty || a.id.localeCompare(b.id));
  for (const c of sorted) byKp.set(c.kp, [...(byKp.get(c.kp) || []), c.id]);
  const courseUnits = course ? Object.fromEntries(Object.entries(course.units).map(([n, u]) => [n, u.title])) : {};
  const out = { course: course && { title: course.title, url: course.url, units: courseUnits }, units: [], challenges: {}, misconceptions: {} };
  for (const u of curriculum.units) {
    out.units.push({
      id: u.id,
      track: u.track || 'learn',
      title: u.title,
      about: u.about,
      khan: khanLink(course, u.khan),
      kps: u.kps.map((k) => ({ id: k.id, title: k.title, about: k.about, needs: k.needs || [], khan: khanLink(course, k.khan), challenges: byKp.get(k.id) || [] })),
    });
  }
  for (const c of sorted) {
    const { solution, blanks, distractors, _file, _dir, ...pub } = c; // solutions never reach the browser
    if (c.type === 'parsons') {
      const blocks = Object.fromEntries(LOCALES.map((l) => [l, parsonsBlocks(c, l)]));
      pub.blocks = JSON.stringify(blocks.en) === JSON.stringify(blocks.zh) ? blocks.en : blocks;
    }
    out.challenges[c.id] = pub;
  }
  for (const m of misconceptions.misconceptions) out.misconceptions[m.id] = { kps: m.kps, coach: m.coach };
  return out;
}
