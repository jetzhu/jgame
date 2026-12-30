# Writing jcode challenges

jcode is Python practice for kids in grades 5–8 (ages ~10–14). Every challenge practices one **knowledge point (KP)**
from `curriculum.yaml`. Mistakes point at **misconception tags** from `misconceptions.yaml`. Everything is in English
**and** Simplified Chinese.

Check your work with `npm run content` (everything), or `npm run content -- types-quotes` to self-test only matching
challenges. The checker validates structure and both languages. It also runs every challenge through the real grader
(Python 3.14 in Pyodide):

- **Code challenges**: the solution must pass every test, and the starter must fail at least one, in every language.
- **Puzzles**: a Parsons solution must pass, and the blocks in the shuffled order shown must fail (so the order
  matters); a fill-in template must pass with the intended answers.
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
type: predict                 # predict | type_detective | parsons | fill | fix_bug | write_function | write_program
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

### Puzzles (`parsons`, `fill`)

Graded by `tests` exactly like code challenges (below), so any order or answer that works counts.

```yaml
type: parsons                 # put the lines in order
solution: |                   # the program in the right order WITH its indentation (3-12 lines, blank lines ignored)
  total = 0
  for n in range(1, 4):
      total = total + n
  print(total)
indent: kid                   # kid (default): the kid indents the lines too; given: lines keep their indentation
distractors: ["total = total + 1"]   # optional: 0-2 lines that look right but don't belong (a common mistake)
tests: [...]
```

The blocks are shuffled for the kid (never in the solution's order). Every line must matter: if the program still
passes with the lines in another order, the check fails it. Use `indent: given` for the easiest ones (difficulty 1-2).

```yaml
type: fill                    # fill in the blanks
template: |                   # ___ (three underscores) marks each blank: 1-4 blanks, each a short piece of one line
  age = ___(input("How old are you? "))
  print(age + ___)
blanks: [int, "1"]            # the intended answers, one per ___ (never sent to the browser)
tests: [...]
```

Blanks should be the idea being practiced (the `int`, the `range(1, 6)`, the `return`), not busywork.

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
- **Random results**: give a rule instead of an exact answer. `check` is a Python expression over `result` (the
  returned value) and `args` for call tests, or `out` (all printed text, trailing spaces trimmed) and `lines` for stdout
  tests. `check_text` says the rule in words for the kid. `repeat: 30` runs it 30 times; every run must pass.

  ```yaml
  - { kind: call, fn: roll, args: [], check: "type(result) is int and 1 <= result <= 6",
      check_text: { en: a whole number from 1 to 6, zh: 1 到 6 之间的整数 }, repeat: 40, visible: true }
  - { kind: stdout, check: "out in ('heads', 'tails')", check_text: { en: heads or tails, zh: heads 或 tails }, repeat: 20 }
  ```

  Make the starter's bug show up reliably within the repeats (e.g. `randint(0, 6)` gives a 0 in 40 tries).
- Avoid output that depends on float rounding (e.g. 0.1 + 0.2).
- A `fix_bug` starter should have one clear bug that matches the KP, and must run or fail in a way that teaches.

### Helper files (any type)

`files: { shapes.py: "def square(n):\n    return n * n\n" }` puts a module next to the program, so `import shapes`
works. The kid sees it read-only above the code. Use it for the modules KP (`func.modules`). Names: lowercase `.py`.

## Problems (the Problems page)

Units with `track: problems` in curriculum.yaml (`u10-problem-solving`) are not on the skill map. Their challenges are
**problems**, LeetCode-style: a bigger task that mixes skills the kid already has, and practices one *way of solving
problems* (the KP: number puzzles, searching, find the best, two pointers…).

- `type`: `write_function` (most), `write_program` (patterns and other printed output) or `fix_bug`.
- `also`: list the skills the problem uses (KP ids), so solving it counts for them too.
- `difficulty`: shown as **Easy** (1–2), **Medium** (3) or **Hard** (4–5). Per KP aim for one Easy, two Medium, one
  Hard.
- `story`: the problem statement. Say exactly what goes in and what must come back (or be printed), and what to do in
  the special cases (empty, zero, a tie). The visible tests are shown under it as *Example 1, Example 2…*, so don't
  repeat them in the story.
- `tests`: **at least 2 visible** (the examples) and **at least 2 hidden** (edge cases: 0, 1, empty, negative, the
  biggest, a tie, the answer at the very end). Usually 5–8 tests in all.
- `starter`: the `def` line with the parameters and a `pass` (or for a program, a comment saying what to read and
  print). For `fix_bug`, a full program with one realistic bug.
- `explain` (**required**): *how to think about it*, shown once the kid solves it: the idea in 2–4 short sentences,
  then one sentence about the edge case to watch. No code in it (they already have theirs).
- `hints`: 3, each more specific: a question that points at the way of thinking, then the plan in words, then where
  the tricky part is.
- Only use Python the KP's `needs` allow (the unit list below), even if the problem would be easier with more.

## Writing for kids

- Short sentences, everyday words, at a 4th–5th-grade reading level. One idea per challenge.
- Friendly themes: games, pets, snacks, sports, space, school. Varied names (Mia, Leo, Ava, Sam, Kai, Zoe, Lin, Omar…).
- Only use Python the KP's prerequisites allow (see `needs` in curriculum.yaml):
  - **First programs (u1)**: `print`, text in quotes, numbers, comments, simple math inside `print`. Variables only
    where a KP needs them (error kinds).
  - **Variables and types (u2)**: plus variables, `input`, `int`/`float`/`str`, `type`. No `if`, loops or functions.
  - **Operators (u3)**: plus `+ - * / // % **`, `round`, `abs`, `max`, `min`, f-strings. No `if`, loops or functions.
  - **Decisions (u4)**: plus comparisons, `and`/`or`/`not`, `if`/`elif`/`else`. No loops or functions.
  - **Loops (u5)**: plus `for`/`range`, `while`, `break`/`continue`, `import random`. No functions, lists only as a
    literal inside `random.choice([...])` or `for x in [...]` if at all.
  - **Functions (u8)**: plus `def`, `return`, default values, `assert`, `import` of helper files. Lists only as above.
  - **Strings in depth (u6)**: plus indexing, `len`, slicing, `for letter in word`, string methods that give back text
    or a number (`upper`, `lower`, `replace`, `strip`, `count`, `find`, `startswith`, `isdigit`…), `in`. No lists yet:
    no `split`, `list(...)` or list literals.
  - **Lists (u7)**: plus list literals, indexing and slicing, `append`/`insert`/`pop`/`remove`, `in`, `len`, `sum`,
    `min`, `max`, `sorted`, `.sort()`, `split`/`join`, lists of lists. No dictionaries or tuples (except `expect_py`).
  - **Dictionaries (u9)**: plus dictionaries, `[key]`, `get`, `keys`/`values`/`items`, `in`, `for key, value in
    d.items()`, a dictionary of lists and a list of dictionaries. No classes, sets or comprehensions.
  - **Classes (u11)**: plus `class`, `__init__`, `self`, attributes, methods, `__str__`, `__eq__`, objects inside
    objects. No inheritance, decorators or dataclasses. Functions can't return an object JSON can describe, so test
    classes with `stdout` tests, or with call tests that use a `check` rule (`fn` may be the class itself:
    `{ kind: call, fn: Pet, args: ["Rex"], check: "result.name == 'Rex'" }`), or with a small function the kid
    writes that uses the class and returns a plain value.
- Hints never contain the solution code. The last hint may say *where* to change something and *what kind* of change.
- Keep code identifiers, keywords and built-ins in English in both languages. Chinese versions may translate
  comments, prompts and printed words (then give `code`/`starter`/`choices`/`expect_stdout` per language).

## Chinese text

- Natural Simplified Chinese written for a Chinese 5th grader, not a word-for-word translation.
- Use Chinese punctuation in prose: ，。！？：“” (curly quotes, not "). Code stays as code.
- Python terms: 变量, 字符串/文字 (str), 整数 (int), 小数/浮点数 (float), 布尔值 (bool), 函数, 参数, 返回值, 打印.
