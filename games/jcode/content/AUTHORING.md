# Writing jcode challenges

jcode is Python practice for kids in grades 5–8 (ages ~10–14). Every challenge practices one **knowledge point (KP)**
from `curriculum.yaml`. Mistakes point at **misconception tags** from `misconceptions.yaml`. Everything is in English
**and** Simplified Chinese.

Check your work with `npm run content` (everything), or `npm run content -- types-quotes` to self-test only matching
challenges. The checker validates structure and both languages. It also runs every challenge through the real grader
(Python 3.14 in Pyodide):

- **Code challenges**: the solution must pass every test, and the starter must fail at least one, in every language.
- **Read challenges**: exactly one choice must match what Python really does, in every language. Answers are always
  computed by running the code; you never type the right answer in.

Model files: `challenges/u2-types/types-quotes-01..04.yaml` (one of each read/fix kind) and
`challenges/u8-functions/func-return-01.yaml` (write a function).

## File and id

`challenges/<unit>/<id>.yaml`. The id is the KP with dots turned into dashes, plus a number: `var-assign-01`,
`types-type-func-02`, `io-input-03`, `func-define-call-01`. The file name must be `<id>.yaml`. A KP that has any
challenges needs at least 3.

## Fields

```yaml
id: types-quotes-02
kp: types.quotes              # the one KP this practices (must exist in curriculum.yaml)
also: [var.assign]            # optional: other KPs it touches (KP ids, NOT misconception tags)
type: predict                 # predict | type_detective | fix_bug | write_function | write_program
difficulty: 1                 # 1 (warm-up) to 5 (stretch). Most M2 content is 1-3.
title: { en: ..., zh: ... }
story: { en: ..., zh: ... }   # the task: one to three short sentences
hints:                        # 2 or 3, each more specific: a nudge question, then the idea, then where to look
  - { en: ..., zh: ... }
```

### Read challenges (`predict`, `type_detective`)

```yaml
code: |                       # the code the kid reads; it must run without input()
  a = 5
  b = "5"
# or per language, when it prints words:   code: { en: |..., zh: |... }
explain: { en: ..., zh: ... }   # REQUIRED: why the answer is what it is, shown after they answer

# predict: the choices are complete outputs ("\n" between lines)
choices: ["name\nMia", "Mia\nMia"]          # or { en: [...], zh: [...] } (same length and order)

# type_detective:
ask: type        # type: choices are type names: [int, str, float, bool]
                 # value: choices are Python reprs: ["4", "'4'", "4.0", "True"]  (text shows WITH quotes)
                 # error: choices are exception names, plus `none` for "runs fine": [TypeError, ValueError, none]
probe: b         # for type/value: the expression checked after the code runs (not needed for ask: error)

choice_tags:     # optional: a wrong choice (as written in the en list) → the misconception it shows
  int: [types.quoted_number]
```

2 to 5 choices. Exactly one is right. Make every wrong choice a mistake a real kid would make, and tag it.

### Code challenges (`fix_bug`, `write_function`, `write_program`)

```yaml
starter: |        # what the kid starts with (string, or {en, zh} when prompts or comments differ)
solution: |       # a correct answer (never sent to the browser)
tests:
  # function tests (write_function): the return value must match EXACTLY, including its type ("10" is not 10)
  - { kind: call, fn: double, args: [5], expect: 10, visible: true, tags_on_fail: [func.print_not_return] }
  # program tests: stdin lines in, printed output compared (input() prompts are NOT part of the output)
  - { kind: stdout, stdin: "3\n4\n", expect_stdout: "7\n", visible: true }
  - { kind: stdout, stdin: "Mia\n", expect_stdout: { en: "Hello Mia\n", zh: "你好 Mia\n" } }   # when words print
```

- At least 2 tests (1 is fine for a program that reads no input) and at least 1 `visible: true`. No two tests may be
  identical. Hidden tests catch edge cases (0, negatives, other inputs).
- `tags_on_fail`: the misconception that failing this test most likely means.
- Use `expect_py: "(1, 'a')"` / `args_py` only when JSON can't express the value (tuples).
- Avoid output that depends on float rounding (e.g. 0.1 + 0.2).
- A `fix_bug` starter should have one clear bug that matches the KP, and must run or fail in a way that teaches.

## Writing for kids

- Short sentences, everyday words, at a 4th–5th-grade reading level. One idea per challenge.
- Friendly themes: games, pets, snacks, sports, space, school. Varied names (Mia, Leo, Ava, Sam, Kai, Zoe, Lin, Omar…).
- Only use Python the KP's prerequisites allow (see `needs` in curriculum.yaml). The types unit uses no loops or
  functions. The functions unit may use `if` and simple `for` loops sparingly; the learner has met them.
- Hints never contain the solution code. The last hint may say *where* to change something and *what kind* of change.
- Keep code identifiers, keywords and built-ins in English in both languages. Chinese versions may translate
  comments, prompts and printed words (then give `code`/`starter`/`choices`/`expect_stdout` per language).

## Chinese text

- Natural Simplified Chinese written for a Chinese 5th grader, not a word-for-word translation.
- Use Chinese punctuation in prose: ，。！？：“” (curly quotes, not "). Code stays as code.
- Python terms: 变量, 字符串/文字 (str), 整数 (int), 小数/浮点数 (float), 布尔值 (bool), 函数, 参数, 返回值, 打印.
