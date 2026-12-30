// Rule-based misconception classifier: what went wrong → misconception tags (content/misconceptions.yaml), best first.
// Pure, so the browser and the tests share it. The mastery model (M3) consumes the same tags; the AI tutor (M4)
// gets them as context.
//
// Signals, strongest first:
//   1. the tags of failed tests (authored: "failing this test most likely means …")
//   2. static findings from harness.static_checks (the code's shape: print without return, function never called …)
//   3. the Python error (type + message)
//   4. output shape (right words, wrong spacing/capitals)

/** Python error → tag. Message patterns match CPython 3.14 wording. */
export function tagsForError(err) {
  if (!err) return [];
  const m = String(err.message || '');
  switch (err.type) {
    case 'TypeError':
      if (/can only concatenate str \(not "(int|float)"\) to str/.test(m)) return ['types.mixing_error'];
      if (/unsupported operand type\(s\) for [-+*/%]+: '(int|float)' and 'str'/.test(m)) return ['io.input_is_str', 'types.mixing_error'];
      if (/unsupported operand type\(s\) for [-*/%]+: 'str' and '(int|float|str)'/.test(m)) return ['io.input_is_str', 'types.mixing_error'];
      if (/can't multiply sequence by non-int of type 'str'/.test(m)) return ['io.input_is_str'];
      if (/'[<>]=?' not supported between instances of '(str|int|float)' and '(str|int|float)'/.test(m)) return ['io.input_is_str'];
      if (/missing \d+ required positional argument|takes \d+ positional arguments? but \d+ (was|were) given|takes 0 positional/.test(m))
        return ['func.missing_args'];
      if (/'NoneType'|NoneType/.test(m)) return ['func.return_none'];
      return [];
    case 'ValueError':
      if (/invalid literal for int\(\) with base 10: '[-+]?\d*\.\d+'/.test(m)) return ['types.int_of_float_text'];
      return [];
    case 'NameError':
      return ['var.typo_name'];
    case 'UnboundLocalError':
      return ['func.local_var'];
    case 'IndentationError':
    case 'TabError':
      return ['syntax.indent'];
    case 'SyntaxError':
      if (/expected ':'/.test(m)) return ['syntax.missing_colon'];
      if (/Maybe you meant '=='|cannot assign to (comparison|expression)/.test(m))
        return ['bool.assign_vs_equal'];
      return [];
    case 'RecursionError':
      return ['ps.no_stop_rule'];
    case 'ZeroDivisionError':
      return ['ps.divide_by_empty'];
    default:
      return [];
  }
}

/** harness.static_checks finding id → tag. */
const FINDING_TAGS = {
  print_in_function_no_return: 'func.print_not_return',
  func_defined_not_called: 'func.not_called',
  input_used_as_number: 'io.input_is_str',
  while_var_not_updated: 'loop.infinite_while',
};

/** Tags for static findings alone (the playground, where there are no tests). */
export const tagsForFindings = (findings = []) => [...new Set(findings.map((f) => FINDING_TAGS[f.id]).filter(Boolean))];

/**
 * @param res      harness run_tests result ({compile_error, results[], timed_out})
 * @param findings harness static_checks list (optional)
 * @param opts     {type}: challenge type, to skip findings that don't apply (a program challenge has no function to call)
 * @returns ordered, de-duplicated tag ids
 */
export function classify(res, findings = [], { type } = {}) {
  const out = [];
  const add = (...tags) => tags.forEach((t) => t && !out.includes(t) && out.push(t));
  if (!res) return out;
  if (res.compile_error) {
    add(...tagsForError(res.compile_error));
    return out;
  }
  const failed = (res.results || []).filter((r) => !r.passed && !r.not_run);
  for (const r of failed) add(...(r.tags || []));
  for (const f of findings) {
    if (f.id === 'func_defined_not_called' && type === 'write_function') continue; // the tests call it
    add(FINDING_TAGS[f.id]);
  }
  for (const r of failed) add(...tagsForError(r.error));
  // a function that printed its answer but returned None
  if (failed.some((r) => r.kind === 'call' && !r.error && r.actual === 'None' && r.stdout)) add('func.print_not_return');
  else if (failed.some((r) => r.kind === 'call' && !r.error && r.actual === 'None')) add('func.return_none');
  // right digits, wrong type ("10" vs 10)
  if (failed.some((r) => r.kind === 'call' && r.actual_type === 'str' && ['int', 'float'].includes(r.expected_type)))
    add('func.return_str_not_number');
  if (failed.some((r) => r.timeout)) add('loop.infinite_while');
  if (failed.length && failed.every((r) => r.format_only)) add('output.format');
  return out;
}
