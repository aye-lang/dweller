#!/usr/bin/env python3
"""List, validate and run the daily journeys of browser/tools/daily.json (docs/plans/daily.md, phase P0).

    daily.py list [--file F] [--site S]
    daily.py run [--site S] [--journey ID] [--file F] [--binary B] [--profile DIR] [--headless] [--out DIR]

`run` starts the window once per journey on a copy of the profile
(DWELLER_PROFILE; the owner's profile is never written), feeds the steps
as `--events` words of browser/ui/script.aye and writes the evidence to
<out>/<date>/<journey>/: result.json, screen.png, stderr.log, console.log,
evidence.log (the `evidence:` lines: HTTP errors, unhandled rejections,
worker errors; their count is result.json's evidence_lines) and
telemetry.jsonl; with DWELLER_READS set (it goes to the window), also
reads.log (the `reads:` lines: what page scripts read on platform
objects, browser/js/reads.aye). result.json also has each click, type, key and compose
step's ms from its input to the frame that shows it (`steps`), their p95
and the loops over 100 ms after the first paint (see timing). A `go` path that is not a URL is taken from the
current directory. Exit 1 when a journey failed.
"""
import argparse
import datetime
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile
import time

from window_env import window_env

ROOT = Path(__file__).resolve().parents[2]
JOURNEYS = Path(__file__).with_name("daily.json")
# The step kinds of daily.json's _comment; a step has exactly one, plus an optional timeout_s.
KINDS = ("go", "click", "type", "key", "compose", "wheel", "wait", "wait_text", "check", "sleep_s", "stop")
FIELDS = {"id", "site", "name", "signed_in", "steps", "file"}


def load(path):
    """The journeys of path, validated; raises ValueError naming the first problem."""
    try:
        data = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as err:
        raise ValueError(f"{path}: {err}")
    journeys = data.get("journeys") if isinstance(data, dict) else None
    if not isinstance(journeys, list) or not journeys:
        raise ValueError(f"{path}: no \"journeys\" list")
    seen = set()
    for n, journey in enumerate(journeys):
        where = f"{path}: journey {n}"
        if not isinstance(journey, dict):
            raise ValueError(f"{where}: not an object")
        jid = journey.get("id")
        if not isinstance(jid, str) or not jid:
            raise ValueError(f"{where}: no id")
        where = f"{path}: journey {jid}"
        if jid in seen:
            raise ValueError(f"{where}: id used twice")
        seen.add(jid)
        unknown = set(journey) - FIELDS
        if unknown:
            raise ValueError(f"{where}: unknown fields {', '.join(sorted(unknown))}")
        for field in ("site", "name"):
            if not isinstance(journey.get(field), str) or not journey[field]:
                raise ValueError(f"{where}: no {field}")
        if not isinstance(journey.get("signed_in"), bool):
            raise ValueError(f"{where}: signed_in must be true or false")
        steps = journey.get("steps")
        if not isinstance(steps, list) or not steps:
            raise ValueError(f"{where}: no steps")
        for i, step in enumerate(steps):
            if not isinstance(step, dict):
                raise ValueError(f"{where}: step {i} is not an object")
            kinds = [key for key in step if key != "timeout_s"]
            if len(kinds) != 1:
                raise ValueError(f"{where}: step {i} has {len(kinds)} kinds ({', '.join(kinds)}); it needs exactly one")
            if kinds[0] not in KINDS:
                raise ValueError(f"{where}: step {i} has unknown kind {kinds[0]}; one of {', '.join(KINDS)}")
    return journeys


# How long a find: or until: word waits without timeout:MS (ui/script.aye).
DEFAULT_LIMIT_MS = 15000
# The longest text: or compose: word (its SDL event holds 31 bytes) and the longest word.
TEXT_MAX = 31
WORD_MAX = 1024
# --frames counts only the frames drawn while the script does not wait
# (ui/script-behind.aye), so the window closes this many frames after the
# last word: the screenshot shows the page as the journey left it.
FRAMES = 60
CONSOLE_LINE = re.compile(r"^\[[a-z]+\] ")
# The DWELLER_TIMING records (perf/perf.aye; the value is in ns), parsed as window_perf.py does.
RECORD = re.compile(r"DWELLER_TIMING\t([^\t]+)\t(\d+)\t([^\n]*)")
# The steps timed from input to frame, by the label of their input_to_frame
# records (ui/note-input-sent.aye; text input is labelled key too).
TIMED = {"click": "click", "type": "key", "key": "key", "compose": "key"}
# A word with no event before each type, key and compose step: its
# "script: until" line marks where the step starts in stderr, as a click
# step's find: line does.
MARK = "until:true"
# A loop of the window (`ui_loop`) or a task of a renderer (`r_task`) over this is a slow loop.
SLOW_LOOP_MS = 100


def encoded(arg):
    """A find: or until: argument: a space ends a word, so whitespace and % are percent-encoded."""
    return "".join(f"%{ord(c):02X}" if c in "% \t\n\r" else c for c in arg)


def typed(value, where):
    """The text: words that type value (spaces as "_", at most TEXT_MAX bytes each)."""
    if "_" in value:
        raise ValueError(f"{where}: text: types \"_\" as a space, so {value!r} cannot be typed")
    words, chunk = [], ""
    for c in value.replace(" ", "_"):
        if len((chunk + c).encode()) > TEXT_MAX:
            words.append("text:" + chunk)
            chunk = ""
        chunk += c
    if chunk:
        words.append("text:" + chunk)
    return words


def plan(journey):
    """The start URL, the (word, 1-based step) pairs and the seconds the window may take; raises ValueError."""
    start, words = None, []
    limit = DEFAULT_LIMIT_MS
    seconds = 60.0
    for n, step in enumerate(journey["steps"], 1):
        kind = next(key for key in step if key != "timeout_s")
        value = step[kind]
        where = f"journey {journey['id']}: step {n} ({kind})"
        want = int(step.get("timeout_s", DEFAULT_LIMIT_MS / 1000) * 1000)
        seconds += want / 1000
        out = []
        if want != limit:
            out.append(f"timeout:{want}")
            limit = want
        if kind == "go" and n == 1:
            start = value
        elif kind == "go":
            if "_" in value:
                raise ValueError(f"{where}: text: types \"_\" as a space, so the URL {value} cannot be typed")
            # Mark the old document, then wait until a document without
            # the mark is past loading, so later words never see the old page.
            out += ["until:" + encoded("window.__dailyOld=1"), "key:cmd+l", *typed(value, where), "key:return",
                    "until:" + encoded('!window.__dailyOld&&document.readyState!="loading"')]
        elif kind == "click":
            out += ["find:" + encoded(value), "click:found"]
        elif kind == "type":
            out += [MARK, *typed(value, where)]
        elif kind == "key":
            out += [MARK, "key:" + value]
        elif kind == "compose":
            if "_" in value or len(value.encode()) > TEXT_MAX:
                raise ValueError(f"{where}: compose: takes at most {TEXT_MAX} bytes and no \"_\": {value!r}")
            out += [MARK, "compose:" + value.replace(" ", "_")]
        elif kind == "wheel":
            out += [f"wheel:{1 if value > 0 else -1}"] * abs(value)
        elif kind == "wait":
            out.append("find:" + encoded(value))
        elif kind == "wait_text":
            out.append("until:" + encoded(f"document.body.innerText.includes({json.dumps(value)})"))
        elif kind == "check":
            out.append("until:" + encoded(value))
        elif kind == "sleep_s":
            # The script has no word that waits real time: one until: keeps
            # the page's clock, a second one waits until it moved on (with a
            # limit that long more). A navigation meanwhile drops the mark
            # and the step misses.
            ms = int(value * 1000)
            seconds += value
            out.append("until:" + encoded("(window.__dailyT=performance.now())>0"))
            out.append(f"timeout:{ms + want}")
            out.append("until:" + encoded(f"performance.now()-window.__dailyT>={ms}"))
            limit = ms + want
        elif kind == "stop":
            out.append("find:" + encoded(value))
            out.append("until:" + encoded(f"!document.querySelector({json.dumps(value)}).disabled"))
        for word in out:
            if len(word.encode()) > WORD_MAX:
                raise ValueError(f"{where}: the word {word[:40]}... is over {WORD_MAX} bytes")
            words.append((word, n))
    return start, words, seconds


def copy_profile(source, dest):
    """Copies the profile without its telemetry, lock and socket files (an empty profile when there is none)."""
    if not source.is_dir():
        dest.mkdir()
        return

    def skipped(directory, names):
        return {name for name in names
                if (Path(directory) == source and name == "telemetry") or name == "lock" or name.endswith(".lock")
                or stat.S_ISSOCK(os.lstat(os.path.join(directory, name)).st_mode)}

    shutil.copytree(source, dest, ignore=skipped, symlinks=True)


def outcome(journey, words, stderr, code):
    """(pass, failed step number or None, reason) from the window's stderr and exit status."""
    steps = journey["steps"]
    probes = [n for word, n in words if word.startswith(("find:", "until:"))]
    done = 0
    for line in stderr.splitlines():
        if line.startswith("script: miss "):
            n = probes[done] if done < len(probes) else len(steps)
            return False, n, line
        if line.startswith(("script: found ", "script: until ")):
            done += 1
    if code != 0:
        return False, None, f"window exited {code}"
    if done < len(probes):
        return False, probes[done], f"the window closed before step {probes[done]}"
    return True, None, ""


def pct(xs, q):
    """The q quantile of xs (window_perf.py's); None when xs is empty."""
    if not xs:
        return None
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(q * len(xs)))]


def timing(journey, words, stderr):
    """result.json's timing fields from the window's DWELLER_TIMING records.

    An input_to_frame record runs from an input sent to the renderer to the
    ack that follows the frame holding it (ui/note-input-acked.aye). While
    one input is outstanding, later inputs start no record; at the ack the
    next record starts for them, labelled with the first input's kind. A
    text: word is one input (one SDL text event) however many characters
    it holds, so it gives one record; a type step of several words, or
    inputs sent while a slow handler runs, give a chain of several, and a
    step's time is the sum of its records: from its first input to the
    frame that shows its last one.

    The records come in the order of the inputs. Each timed step starts at
    its probe's line (find: or MARK), and a record goes to the step started
    last, except that the step before it, while it has no record, takes the
    next record of its label: its ack can come after the next step's probe,
    as the renderer answers probes before it paints. Records labelled move,
    wheel or host belong to no step.
    """
    kinds = {n: next(key for key in step if key != "timeout_s") for n, step in enumerate(journey["steps"], 1)}
    probes = [n for word, n in words if word.startswith(("find:", "until:"))]
    times = {n: [] for n, kind in kinds.items() if kind in TIMED}
    done, current, late, painted, loops = 0, None, None, False, 0
    for line in stderr.splitlines():
        if line.startswith(("script: found ", "script: until ")):
            n = probes[done] if done < len(probes) else None
            done += 1
            if n in times and n != current:
                late = current if current and not times[current] else None
                current = n
            continue
        record = RECORD.search(line)
        if not record:
            continue
        name, ms, label = record.group(1), int(record.group(2)) / 1e6, record.group(3)
        if name == "ui_first_paint":
            painted = True
        elif name in ("ui_loop", "r_task") and painted and ms > SLOW_LOOP_MS:
            loops += 1
        elif name == "input_to_frame" and label in ("click", "key"):
            if late and TIMED[kinds[late]] == label:
                times[late].append(ms)
                late = None
            elif current:
                times[current].append(ms)
    steps = [{"step": n, "kind": kinds[n], "input_to_frame_ms": round(sum(xs), 1) if xs else None}
             for n, xs in times.items()]
    p95 = {}
    for kind in ("click", "key"):
        xs = [s["input_to_frame_ms"] for s in steps if TIMED[s["kind"]] == kind and s["input_to_frame_ms"] is not None]
        p95[kind] = pct(xs, 0.95)
    return {"click_p95_ms": p95["click"], "key_p95_ms": p95["key"], "loops_over_100ms": loops, "steps": steps}


def run_journey(args, journey, folder):
    """Runs one journey in the window; writes its evidence to folder; returns its result."""
    result = {"id": journey["id"], "pass": False, "failed_step": None, "reason": "", "seconds": 0.0, "evidence_lines": 0,
              "click_p95_ms": None, "key_p95_ms": None, "loops_over_100ms": None, "steps": []}
    try:
        start, words, limit = plan(journey)
    except ValueError as err:
        result["reason"] = str(err)
        result["failed_step"] = int(re.search(r"step (\d+)", str(err)).group(1))
        return result
    scratch = Path(tempfile.mkdtemp(prefix="dweller-daily-"))
    try:
        profile = scratch / "profile"
        copy_profile(args.profile, profile)
        env = window_env(not args.headless, DWELLER_PROFILE=str(profile), DWELLER_CONSOLE="1", DWELLER_TIMING="1")
        if journey.get("file"):
            # The page's file picker answers with the journey's file (picker-args.aye).
            env["DWELLER_PICKER"] = "printf '%s\\n' " + shlex.quote(str(Path(journey["file"]).resolve()))
        cmd = [str(args.binary), *([start] if start else []), "--frames", str(FRAMES),
               "--events", " ".join(word for word, _ in words), "--save", str(folder / "screen.png")]
        began = time.monotonic()
        try:
            done = subprocess.run(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True,
                                  errors="replace", timeout=limit)
            stderr, code = done.stderr, done.returncode
        except subprocess.TimeoutExpired as err:
            # The output so far comes as bytes even with text=True.
            stderr, code = (err.stderr or b"").decode(errors="replace"), None
        result["seconds"] = round(time.monotonic() - began, 1)
        (folder / "stderr.log").write_text(stderr)
        (folder / "console.log").write_text("".join(line + "\n" for line in stderr.splitlines() if CONSOLE_LINE.match(line)))
        evidence = [line for line in stderr.splitlines() if line.startswith("evidence: ")]
        (folder / "evidence.log").write_text("".join(line + "\n" for line in evidence))
        result["evidence_lines"] = len(evidence)
        if os.environ.get("DWELLER_READS"):
            reads = [line for line in stderr.splitlines() if line.startswith(("reads: ", "reads(worker): "))]
            (folder / "reads.log").write_text("".join(line + "\n" for line in reads))
        result.update(timing(journey, words, stderr))
        # The copy has no telemetry of its own: every line is this run's.
        (folder / "telemetry.jsonl").write_text("".join(p.read_text() for p in sorted((profile / "telemetry").glob("*.jsonl"))))
        if code is None:
            result["reason"] = f"the window did not close in {limit:.0f} s"
        else:
            result["pass"], result["failed_step"], result["reason"] = outcome(journey, words, stderr, code)
    finally:
        shutil.rmtree(scratch, True)
    return result


def run_journeys(args):
    journeys = [j for j in load(args.file)
                if (not args.site or j["site"] == args.site) and (not args.journey or j["id"] == args.journey)]
    if not journeys:
        raise ValueError("no journey matches")
    if not args.binary.exists():
        raise ValueError(f"no binary {args.binary} (browser/build.sh)")
    # The UTC day, as the window's report folders and telemetry day files.
    day = args.out / datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    width = max(len(j["id"]) for j in journeys)
    failed = 0
    for j in journeys:
        folder = day / j["id"]
        shutil.rmtree(folder, True)
        folder.mkdir(parents=True)
        result = run_journey(args, j, folder)
        (folder / "result.json").write_text(json.dumps(result, indent=1) + "\n")
        where = "-"
        if result["failed_step"]:
            step = j["steps"][result["failed_step"] - 1]
            kind = next(key for key in step if key != "timeout_s")
            where = f"step {result['failed_step']} {kind}:{step[kind]}"
        if not result["pass"]:
            failed += 1
            if not result["failed_step"]:
                where = result["reason"]
        verdict = "PASS" if result["pass"] else "FAIL"
        click, key, loops = (("-" if result[k] is None else f"{result[k]:.0f}")
                             for k in ("click_p95_ms", "key_p95_ms", "loops_over_100ms"))
        print(f"{j['id']:<{width}}  {verdict}  {where}  click_p95 {click}  key_p95 {key}  loops>100ms {loops}", flush=True)
    print(f"{len(journeys) - failed} passed, {failed} failed")
    if failed:
        sys.exit(1)


def list_journeys(args):
    journeys = [j for j in load(args.file) if not args.site or j["site"] == args.site]
    width = max((len(j["id"]) for j in journeys), default=0)
    for j in journeys:
        flag = "signed-in" if j["signed_in"] else "logged-out"
        print(f"{j['id']:<{width}}  {flag:<10}  {len(j['steps']):>2} steps  {j['name']}")
    print(f"{len(journeys)} journeys")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    listing = commands.add_parser("list", help="validate the journeys file and print one line per journey")
    listing.add_argument("--file", type=Path, default=JOURNEYS, help="the journeys file")
    listing.add_argument("--site", help="only this site's journeys (youtube, claude, chatgpt, twitch, x)")
    listing.set_defaults(func=list_journeys)
    running = commands.add_parser("run", help="run the journeys in the window and write their evidence")
    running.add_argument("--file", type=Path, default=JOURNEYS, help="the journeys file")
    running.add_argument("--site", help="only this site's journeys")
    running.add_argument("--journey", help="only the journey of this id")
    running.add_argument("--binary", type=Path, default=ROOT / "target/dweller", help="the window's binary (browser/build.sh)")
    running.add_argument("--profile", type=Path, default=Path.home() / ".dweller", help="the profile copied for each journey")
    running.add_argument("--headless", action="store_true", help="SDL's dummy driver instead of a real window (tests)")
    running.add_argument("--out", type=Path, default=ROOT / "target/daily", help="the evidence directory")
    running.set_defaults(func=run_journeys)
    args = parser.parse_args()
    try:
        args.func(args)
    except ValueError as err:
        sys.exit(f"daily.py: {err}")


if __name__ == "__main__":
    main()
