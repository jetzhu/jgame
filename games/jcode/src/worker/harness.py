"""jcode harness: run learner code, run challenge tests, and report static (AST) findings.

Runs inside Pyodide, both in the browser worker and in Node (tests and CI), so the two always grade the same way.
Standard library only. Results go back to JavaScript as JSON strings.

Conventions:
- Learner code is compiled as "<your code>"; tracebacks are trimmed to the learner's own frames.
- Run mode streams output through `write(stream, text)` and reads input through `read_line(prompt)`, which returns
  a str, None (end of input) or False (the Stop button was pressed while waiting).
- Test mode: each test gets a fresh namespace and its own stdin. Prompts printed by input() are NOT part of the
  captured output, so expected output only lists what the program prints.
- Values are compared strictly by type: "5" never equals 5, and 2.0 never equals 2 (floats compare approximately).
- A test may give a rule instead of an exact answer (`check`: a Python expression over `result`, `args`, `out` and
  `lines`), for programs whose output is random; `repeat` runs it several times and every run must pass.
- Helper files (`files_json`: {"shapes.py": "..."}) are written next to the program, so `import shapes` works.
"""

import ast
import builtins
import collections
import contextlib
import copy
import importlib
import io
import json
import linecache
import math
import os
import sys
import traceback

USER_FILE = "<your code>"
MAX_OUTPUT = 100_000  # characters per test (and the default per run); beyond this, output is dropped and flagged
RUN_OUTPUT_MIN = 1_000
RUN_OUTPUT_MAX = 2_000_000  # the largest a learner may choose: more can make a tablet's page slow
MAX_REPR = 300
RECURSION_LIMIT = 400


# ----------------------------------------------------------------------------------------------- helpers


def _short_repr(value, limit=MAX_REPR):
    try:
        r = repr(value)
        if type(value).__repr__ is object.__repr__:
            # a learner's object without __repr__: "<__main__.Pet object at 0x...>" means nothing to a kid
            name = type(value).__name__
            r = f"{name}({value})" if type(value).__str__ is not object.__str__ else f"{name} object"
    except Exception as e:  # a learner's __repr__ / __str__ can fail
        r = f"<unprintable {type(value).__name__}: {e}>"
    return r if len(r) <= limit else r[: limit - 3] + "..."


def _register_source(code):
    """Let traceback show the learner's source lines."""
    linecache.cache[USER_FILE] = (len(code), None, code.splitlines(True), USER_FILE)


def _source_line(code, lineno):
    lines = code.splitlines()
    if lineno and 1 <= lineno <= len(lines):
        return lines[lineno - 1]
    return None


def _error_info(exc, code):
    """A structured description of an exception, trimmed to the learner's own code."""
    if isinstance(exc, SyntaxError) and exc.filename == USER_FILE:
        line = exc.lineno
        text = "".join(traceback.format_exception_only(type(exc), exc))
        message = exc.msg
    else:
        frames = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename == USER_FILE]
        line = frames[-1].lineno if frames else None
        text = "".join(traceback.format_exception_only(type(exc), exc))
        if frames:
            text = "Traceback (most recent call last):\n" + "".join(traceback.format_list(frames)) + text
        message = str(exc)
    return {
        "type": type(exc).__name__,
        "message": message,
        "line": line,
        "source_line": _source_line(code, line),
        "traceback": text,
    }


class _Sink(io.TextIOBase):
    """A text stream that forwards writes to a callback, with an output cap."""

    def __init__(self, name, forward, budget):
        self.name = name
        self._forward = forward
        self._budget = budget

    def writable(self):
        return True

    def write(self, s):
        s = str(s)
        if s:
            room = self._budget["left"]
            if room <= 0:
                self._budget["truncated"] = True
            else:
                part = s[:room]
                self._budget["left"] -= len(part)
                if len(part) < len(s):
                    self._budget["truncated"] = True
                self._forward(self.name, part)
        return len(s)


class _HeadTail:
    """Run-mode output with a cap that keeps the start and the end.

    The first part of the output streams live. Past that, output is held back and only the last `tail` characters
    are kept; when the program asks for input or ends, the held-back part is sent after a marker saying how much was
    skipped. The end is usually what matters (the final answer, or the error), so it is never the part that is lost.
    After input() a little more output streams live again, so a reply to the answer shows at once.

    Markers go out as `forward("skip", text)`: "pending" when skipping starts (the page says the end is still to
    come), then "<lines>,<chars>" just before the kept end.

    Stop and the time limit raise KeyboardInterrupt wherever Python checks for it: at a function's start, a loop's
    jump back, and after most calls (len() included). So each step first works out what it will change, using any
    calls it needs, and then changes the state with plain assignments only, a call coming at most last. Every character
    is then either shown once or counted as skipped, whenever the interrupt lands.
    """

    SMALL_TAIL = 2_000  # kept at each answer once the run's extra room is used up

    def __init__(self, forward, limit):
        self._forward = forward
        self._tail_size = max(200, limit // 5)
        self._head_left = limit - self._tail_size
        # Room for what is shown at each answer to input() (the kept end, then a little live output), shared by the
        # whole run: a run shows about twice its size at most, plus a small end at each answer after that.
        self._extra = limit
        self._held = collections.deque()  # [stream, text] pieces, oldest first
        self._held_len = 0
        self._dropped_chars = 0
        self._dropped_lines = 0
        self._dropped_last = "\n"  # the last character skipped, to start the kept end on a fresh line
        self._pending_sent = False
        self.truncated = False

    def write(self, stream, s):
        if not s:
            return
        if self._head_left > 0:
            part = s[: self._head_left]
            n = len(part)
            rest = s[n:]
            self._head_left -= n
            self._forward(stream, part)
            if not rest:
                return
            s = rest
        n = len(s)
        self._held_len += n
        self._held.append([stream, s])
        self._trim(self._tail_size)
        if self._dropped_chars and not self._pending_sent:
            self._pending_sent = True
            self._forward("skip", "pending")

    def _trim(self, keep):
        """Skip the oldest held text until at most `keep` characters are held. An interrupt can stop this part way;
        flush() trims again, so the end it sends is never longer than it should be."""
        held = self._held
        while self._held_len > keep and held:
            over = self._held_len - keep
            first = held[0]
            text = first[1]
            whole = len(text) <= over
            cut = text if whole else text[:over]
            c = len(cut)
            lines = cut.count("\n")
            # from here on, plain assignments until the last line
            self._held_len -= c
            self._dropped_chars += c
            self._dropped_lines += lines
            self._dropped_last = cut[-1]
            self.truncated = True
            if whole:
                held.popleft()
            else:
                first[1] = text[c:]

    def _to_next_line(self, within=2000):
        """The kept end starts mid-line: skip to the start of the next line, unless that line is very long."""
        held = self._held
        scanned = 0
        for i, (_stream, text) in enumerate(held):
            nl = text.find("\n", 0, max(0, within - scanned))
            if nl >= 0:
                if scanned + nl + 1 >= self._held_len:
                    return  # nothing would be left: keep the partial line
                for _ in range(i):
                    gone = held[0][1]
                    c = len(gone)
                    lines = gone.count("\n")
                    self._held_len -= c
                    self._dropped_chars += c
                    self._dropped_lines += lines
                    held.popleft()
                first = held[0]
                text = first[1]
                self._held_len -= nl + 1
                self._dropped_chars += nl + 1
                self._dropped_lines += 1
                self._dropped_last = "\n"  # done: a retried flush must not skip another line
                first[1] = text[nl + 1 :]
                return
            scanned += len(text)
            if scanned >= within:
                return

    def flush(self, final=False):
        """Send what was held back (before input(), and with final=True when the run ends). True if Stop or the time
        limit came while sending: the sending still finished, and the caller decides what the interrupt means."""
        # 0. the held length from the pieces themselves (an interrupt in write() can leave the count behind), then
        #    trim to what may be kept now: the normal end while the run's extra room lasts, a small one after that
        held_len = sum(len(t) for _, t in self._held)
        self._held_len = held_len
        self._trim(self._tail_size if final else min(self._tail_size, max(self._extra, self.SMALL_TAIL)))
        if self._dropped_chars and self._dropped_last != "\n":
            self._to_next_line()
        # 1. work out what to send (neighbours on the same stream go as one piece: few calls to the page)
        runs = []  # [stream, [texts]]: joined once at the end (adding strings one by one is slow at this size)
        for stream, text in self._held:
            if not text:
                continue
            if runs and runs[-1][0] == stream:
                runs[-1][1].append(text)
            else:
                runs.append([stream, [text]])
        sends = [("skip", f"{self._dropped_lines},{self._dropped_chars}")] if self._dropped_chars else []
        sends += [(stream, "".join(texts)) for stream, texts in runs]
        fresh = collections.deque()
        kept = sum(len(t) for _, t in self._held)
        extra = max(0, self._extra - kept)
        refill = min(self._tail_size, extra)  # after an answer, the reply shows at once
        extra -= max(0, refill - self._head_left)  # only what is added to live room that was left
        head_left = max(self._head_left, refill)
        # 2. take it all out, with plain assignments: an interrupted flush never sends anything twice
        self._held = fresh
        self._held_len = 0
        self._dropped_chars = 0
        self._dropped_lines = 0
        self._dropped_last = "\n"
        self._pending_sent = False
        self._head_left = head_left
        self._extra = extra
        # 3. send it all, even if interrupted (each piece once: it counts as sent before the call)
        interrupted = False
        i = 0
        while True:
            try:
                while i < len(sends):
                    item = sends[i]
                    i += 1
                    self._forward(item[0], item[1])
                break
            except KeyboardInterrupt:
                interrupted = True
        return interrupted


class _StreamTo(io.TextIOBase):
    """stdout or stderr of a run, written through a _HeadTail."""

    def __init__(self, name, output):
        self.name = name
        self._output = output

    def writable(self):
        return True

    def write(self, s):
        s = str(s)
        self._output.write(self.name, s)
        return len(s)


def _run_limit(max_output):
    try:
        n = int(max_output)
    except (TypeError, ValueError, OverflowError):
        return MAX_OUTPUT
    return min(max(n, RUN_OUTPUT_MIN), RUN_OUTPUT_MAX)


def _builtins_for(input_fn, typed_print):
    """A per-run copy of builtins, so overrides never leak between runs."""
    b = dict(builtins.__dict__)
    b["input"] = input_fn
    if typed_print:
        real_print = builtins.print

        def print_with_types(*args, sep=" ", end="\n", file=None, flush=False):
            parts = [f"{_short_repr(a)} ‹{type(a).__name__}›" for a in args]
            real_print(*parts, sep=sep, end=end, file=file, flush=flush)

        b["print"] = print_with_types
    return b


def _fresh_namespace(input_fn, typed_print=False):
    return {"__name__": "__main__", "__builtins__": _builtins_for(input_fn, typed_print)}


FILES_DIR = "/home/pyodide/jcode_files"
_installed = set()


def _install_files(files_json):
    """Write a challenge's helper modules (or remove the last ones), and forget any copy Python already imported."""
    files = json.loads(files_json) if isinstance(files_json, str) and files_json else {}
    os.makedirs(FILES_DIR, exist_ok=True)
    for name in list(_installed):
        if name not in files:
            with contextlib.suppress(OSError):
                os.remove(os.path.join(FILES_DIR, name))
            sys.modules.pop(name[:-3], None)
            _installed.discard(name)
    for name, text in files.items():
        if "/" in name or not name.endswith(".py"):
            continue
        with open(os.path.join(FILES_DIR, name), "w", encoding="utf-8") as f:
            f.write(str(text))
        _installed.add(name)
    _forget_modules()
    importlib.invalidate_caches()  # Python caches folder listings: a removed file must really be gone
    if FILES_DIR not in sys.path:
        sys.path.insert(0, FILES_DIR)


def _forget_modules():
    """Each run imports the helper modules afresh (a test must not see another test's changes)."""
    for name in _installed:
        sys.modules.pop(name[:-3], None)


# ----------------------------------------------------------------------------------------------- run mode


def run_code(code, write, read_line, show_types=False, files_json=None, max_output=None):
    """Run a whole program, streaming output. Returns JSON: {ok, error, interrupted, truncated}.

    `max_output` is the learner's output size (characters kept per run, clamped); see _HeadTail.
    """
    code = str(code)
    _install_files(files_json)
    _register_source(code)
    output = _HeadTail(write, _run_limit(max_output))
    out = _StreamTo("stdout", output)
    err = _StreamTo("stderr", output)

    def input_fn(prompt=""):
        prompt = str(prompt)
        if prompt:
            out.write(prompt)
        if output.flush():  # the question must show, with what was printed before it
            raise KeyboardInterrupt
        line = read_line(prompt)
        if line is False:
            raise KeyboardInterrupt
        if not isinstance(line, str):  # None, or Pyodide's jsnull/undefined: end of input
            raise EOFError("EOF when reading a line")
        return line

    result = {"ok": True, "error": None, "interrupted": False, "truncated": False}
    old_limit = sys.getrecursionlimit()
    sys.setrecursionlimit(RECURSION_LIMIT)
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            compiled = compile(code, USER_FILE, "exec")
            exec(compiled, _fresh_namespace(input_fn, show_types))
    except KeyboardInterrupt:
        result.update(ok=False, interrupted=True)
    except SystemExit:
        pass  # exit() / quit() just end the program
    except BaseException as e:  # noqa: BLE001 - every learner error is reported, not raised
        result.update(ok=False, error=_error_info(e, code))
    finally:
        sys.setrecursionlimit(old_limit)
        while True:  # Stop or the time limit can land here too: the kept end must still be sent, and run_code return
            try:
                output.flush(final=True)
                break
            except KeyboardInterrupt:
                pass
    result["truncated"] = output.truncated
    return json.dumps(result)


# ----------------------------------------------------------------------------------------------- test mode


def same_value(a, b):
    """Strict equality: types must match (bool is not int, "5" is not 5); floats compare approximately."""
    if type(a) is not type(b):
        return False
    if isinstance(a, float):
        if math.isnan(a) and math.isnan(b):
            return True
        return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)
    if isinstance(a, (list, tuple)):
        return len(a) == len(b) and all(same_value(x, y) for x, y in zip(a, b))
    if isinstance(a, dict):
        return a.keys() == b.keys() and all(same_value(a[k], b[k]) for k in a)
    return a == b


def normalize_output(s):
    """Ignore trailing spaces on each line and trailing blank lines; everything else counts."""
    lines = s.replace("\r\n", "\n").split("\n")
    lines = [ln.rstrip() for ln in lines]
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines)


def _loose(s):
    return " ".join(normalize_output(s).casefold().split())


def _test_value(test, name):
    """A test value from JSON (`args`/`expect`), or from a Python literal (`args_py`/`expect_py`) for tuples etc."""
    if name + "_py" in test:
        return ast.literal_eval(test[name + "_py"])
    return copy.deepcopy(test.get(name))


def _call_text(fn, args):
    return f"{fn}({', '.join(_short_repr(a) for a in args)})"


def _rule_holds(rule, **names):
    """Evaluate a test's `check` expression. Only plain builtins are available; any error means the rule failed."""
    env = {"__builtins__": builtins.__dict__, **names}
    try:
        return bool(eval(compile(str(rule), "<check>", "eval"), env))
    except Exception:  # noqa: BLE001
        return False


def _run_one(compiled, code, test):
    kind = test.get("kind", "stdout")
    stdin_lines = io.StringIO(test.get("stdin", ""))
    budget = {"left": MAX_OUTPUT, "truncated": False}
    captured = []
    sink = _Sink("stdout", lambda _n, s: captured.append(s), budget)

    def input_fn(prompt=""):  # prompts are not captured in test mode
        line = stdin_lines.readline()
        if line == "":
            raise EOFError("EOF when reading a line")
        return line.rstrip("\n")

    res = {"kind": kind, "passed": False, "error": None, "stdout": "", "truncated": False}
    ns = _fresh_namespace(input_fn)
    try:
        with contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
            exec(compiled, ns)
            if kind == "call":
                fn_name = test["fn"]
                args = _test_value(test, "args") or []
                expect = _test_value(test, "expect")
                res["input"] = _call_text(fn_name, args)
                res["expected"] = _short_repr(expect)
                fn = ns.get(fn_name)
                if not callable(fn):
                    res["error"] = {
                        "type": "MissingFunction",
                        "message": f"no function named {fn_name}",
                        "line": None,
                        "source_line": None,
                        "traceback": "",
                    }
                else:
                    actual = fn(*args)
                    res["actual"] = _short_repr(actual)
                    res["actual_type"] = type(actual).__name__
                    if "check" in test:
                        res["expected"] = test.get("check_text") or str(test["check"])
                        res["passed"] = _rule_holds(test["check"], result=actual, args=args)
                    else:
                        res["expected_type"] = type(expect).__name__
                        res["passed"] = same_value(actual, expect)
    except KeyboardInterrupt:
        raise
    except SystemExit:
        pass
    except BaseException as e:  # noqa: BLE001
        res["error"] = _error_info(e, code)

    out = "".join(captured)
    res["stdout"] = out
    res["truncated"] = budget["truncated"]
    if kind == "stdout":
        res["input"] = test.get("stdin", "")
        res["actual"] = out
        if "check" in test:
            res["expected"] = test.get("check_text") or str(test["check"])
            if res["error"] is None:
                text = normalize_output(out)
                res["passed"] = _rule_holds(test["check"], out=text, lines=text.split("\n") if text else [])
        else:
            expect = test.get("expect_stdout", "")
            res["expected"] = expect
            if res["error"] is None:
                res["passed"] = normalize_output(out) == normalize_output(expect)
                if not res["passed"] and _loose(out) == _loose(expect):
                    res["format_only"] = True
    return res


def _run_repeated(compiled, code, test):
    """A test with `repeat: n` passes only if every one of n runs passes (for random programs); the first failure is
    the one reported."""
    res = None
    for _ in range(max(1, min(int(test.get("repeat", 1)), 200))):
        _forget_modules()
        res = _run_one(compiled, code, test)
        if not res["passed"]:
            break
    return res


def run_tests(code, tests_json, started=None, files_json=None):
    """Run every test. `started(i)` is called before test i (the host's per-test timer starts there).

    Returns JSON: {compile_error, results: [{i, kind, passed, ...}], passed, total, timed_out}.
    On a timeout (KeyboardInterrupt) the remaining tests are marked not_run.
    """
    code = str(code)
    tests = json.loads(str(tests_json))
    _install_files(files_json)
    _register_source(code)
    out = {"compile_error": None, "results": [], "passed": 0, "total": len(tests), "timed_out": False}
    try:
        compiled = compile(code, USER_FILE, "exec")
    except SyntaxError as e:
        out["compile_error"] = _error_info(e, code)
        out["results"] = [{"i": i, "passed": False, "not_run": True} for i in range(len(tests))]
        return json.dumps(out)

    old_limit = sys.getrecursionlimit()
    sys.setrecursionlimit(RECURSION_LIMIT)
    try:
        for i, test in enumerate(tests):
            if callable(started):  # JS null arrives as a JsNull object, not None
                started(i)
            try:
                res = _run_repeated(compiled, code, test)
            except KeyboardInterrupt:
                out["timed_out"] = True
                out["results"].append({"i": i, "passed": False, "timeout": True, "kind": test.get("kind", "stdout")})
                out["results"].extend({"i": j, "passed": False, "not_run": True} for j in range(i + 1, len(tests)))
                break
            res["i"] = i
            if not res["passed"] and test.get("tags_on_fail"):
                res["tags"] = list(test["tags_on_fail"])
            out["results"].append(res)
    finally:
        sys.setrecursionlimit(old_limit)
    out["passed"] = sum(1 for r in out["results"] if r["passed"])
    return json.dumps(out)


# ----------------------------------------------------------------------------------------------- inspect (read-type challenges)


def inspect_code(code, probe=None, files_json=None):
    """Run a short snippet the learner reads (predict / type-detective challenges) and report what really happens.

    No stdin (input() raises EOFError). If `probe` is given and the code ran without error, it is evaluated in the
    program's namespace. Returns JSON: {stdout, error: {type, message, line} | None, value_repr, type_name}.
    The answer to a read-type challenge is always computed here, never typed in by an author.
    """
    code = str(code)
    _install_files(files_json)
    _register_source(code)
    captured = []
    budget = {"left": MAX_OUTPUT, "truncated": False}
    sink = _Sink("stdout", lambda _n, s: captured.append(s), budget)

    def no_input(prompt=""):
        raise EOFError("EOF when reading a line")

    ns = _fresh_namespace(no_input)
    out = {"stdout": "", "error": None, "value_repr": None, "type_name": None}
    try:
        with contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
            exec(compile(code, USER_FILE, "exec"), ns)
            if probe:
                value = eval(compile(str(probe), "<probe>", "eval"), ns)
                out["value_repr"] = _short_repr(value)
                out["type_name"] = type(value).__name__
    except KeyboardInterrupt:
        raise
    except BaseException as e:  # noqa: BLE001
        info = _error_info(e, code)
        out["error"] = {"type": info["type"], "message": info["message"], "line": info["line"]}
    out["stdout"] = "".join(captured)
    return json.dumps(out)


# ----------------------------------------------------------------------------------------------- static checks

_STR_METHODS_RETURNING_NEW = {
    "upper", "lower", "strip", "lstrip", "rstrip", "replace", "title", "capitalize", "swapcase", "casefold", "zfill",
}
_NONE_METHODS = {"sort", "append", "reverse", "extend", "insert", "remove", "clear"}


def _names_loaded(node):
    return {n.id for n in ast.walk(node) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}


def _names_stored(nodes):
    stored = set()
    for node in nodes:
        for n in ast.walk(node):
            if isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)):
                stored.add(n.id)
            elif isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and isinstance(n.func.value, ast.Name):
                stored.add(n.func.value.id)  # x.append(...) changes x
    return stored


def _has_exit(nodes):
    return any(isinstance(n, (ast.Break, ast.Return, ast.Raise)) for node in nodes for n in ast.walk(node))


def _is_call_to(node, name):
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == name


def _is_number(node):
    return isinstance(node, ast.Constant) and type(node.value) in (int, float)


def _ends_with_return(body):
    return bool(body) and isinstance(body[-1], ast.Return)


def _is_empty_start(node):
    """0, 0.0, "", [] - typical accumulator starting values."""
    if isinstance(node, ast.Constant) and node.value in (0, 0.0, "") and type(node.value) is not bool:
        return True
    return isinstance(node, ast.List) and not node.elts


def static_checks(code):
    """Heuristic findings about the learner's code. They are signals for the mistake classifier, not verdicts.

    Returns JSON: [{"id": str, "line": int, ...}]. A syntax error returns [].
    """
    try:
        tree = ast.parse(str(code))
    except SyntaxError:
        return json.dumps([])
    found = []

    def add(fid, node, **extra):
        found.append({"id": fid, "line": getattr(node, "lineno", None), **extra})

    all_loaded = _names_loaded(tree)
    input_names = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and _is_call_to(node.value, "input"):
            input_names |= {t.id for t in node.targets if isinstance(t, ast.Name)}
    converted = set()
    for node in ast.walk(tree):
        # x = int(x) / float(x) after x = input() counts as converted
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Name):
            if node.value.func.id in ("int", "float") and any(isinstance(a, ast.Name) for a in node.value.args):
                converted |= {t.id for t in node.targets if isinstance(t, ast.Name)}
    raw_input_names = input_names - converted

    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            body_nodes = [n for stmt in node.body for n in ast.walk(stmt)]
            prints = any(_is_call_to(n, "print") for n in body_nodes)
            returns_value = any(isinstance(n, ast.Return) and n.value is not None for n in body_nodes)
            if prints and not returns_value:
                add("print_in_function_no_return", node, function=node.name)
            if node in tree.body and node.name not in all_loaded:
                add("func_defined_not_called", node, function=node.name)

        elif isinstance(node, ast.While):
            cond_names = _names_loaded(node.test)
            is_constant_true = isinstance(node.test, ast.Constant) and bool(node.test.value)
            if not _has_exit(node.body):
                if is_constant_true or (cond_names and not (cond_names & _names_stored(node.body))):
                    add("while_var_not_updated", node, names=sorted(cond_names))

        elif isinstance(node, ast.For):
            # an accumulator reset inside the loop body: total = 0 ... total += x
            starts = {}
            for stmt in node.body:
                if isinstance(stmt, ast.Assign) and _is_empty_start(stmt.value):
                    for t in stmt.targets:
                        if isinstance(t, ast.Name):
                            starts[t.id] = stmt
                elif isinstance(stmt, ast.AugAssign) and isinstance(stmt.target, ast.Name) and stmt.target.id in starts:
                    add("accumulator_init_in_loop", starts[stmt.target.id], name=stmt.target.id)
            # removing from the list being looped over
            if isinstance(node.iter, ast.Name):
                for n in (m for stmt in node.body for m in ast.walk(stmt)):
                    if (
                        isinstance(n, ast.Call)
                        and isinstance(n.func, ast.Attribute)
                        and n.func.attr in ("remove", "pop")
                        and isinstance(n.func.value, ast.Name)
                        and n.func.value.id == node.iter.id
                    ):
                        add("remove_while_iterating", n, name=node.iter.id)
            # if ...: return A  else: return B  inside a loop -> only the first item is ever checked
            for stmt in node.body:
                if isinstance(stmt, ast.If) and _ends_with_return(stmt.body) and _ends_with_return(stmt.orelse):
                    add("return_in_loop_first_iteration", stmt)

        elif isinstance(node, ast.Assign) and isinstance(node.value, ast.Call):
            f = node.value.func
            if isinstance(f, ast.Attribute) and f.attr in _NONE_METHODS:
                add("none_method_result_assigned", node, method=f.attr)

        elif isinstance(node, ast.Expr) and isinstance(node.value, ast.Call):
            f = node.value.func
            if isinstance(f, ast.Attribute) and f.attr in _STR_METHODS_RETURNING_NEW:
                add("str_method_result_discarded", node, method=f.attr)

        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "range":
            for arg in node.args:
                if (
                    isinstance(arg, ast.BinOp)
                    and isinstance(arg.op, ast.Add)
                    and _is_call_to(arg.left, "len")
                    and isinstance(arg.right, ast.Constant)
                    and arg.right.value == 1
                ):
                    add("range_len_plus_one", node)

        elif isinstance(node, ast.Compare) and raw_input_names:
            sides = [node.left, *node.comparators]
            if any(isinstance(s, ast.Name) and s.id in raw_input_names for s in sides) and any(map(_is_number, sides)):
                add("input_used_as_number", node, kind="compare")

        elif isinstance(node, ast.BinOp) and raw_input_names and not isinstance(node.op, ast.Mod):
            sides = [node.left, node.right]
            if any(isinstance(s, ast.Name) and s.id in raw_input_names for s in sides) and any(map(_is_number, sides)):
                add("input_used_as_number", node, kind="math")
            elif isinstance(node.op, ast.Add) and all(isinstance(s, ast.Name) and s.id in raw_input_names for s in sides):
                add("input_used_as_number", node, kind="join")  # input() + input(): "3" + "4" is "34"

    found.sort(key=lambda f: (f["line"] or 0, f["id"]))
    return json.dumps(found)
