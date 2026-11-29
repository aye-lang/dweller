#!/usr/bin/env python3
"""List and validate the daily journeys of browser/tools/daily.json (docs/plans/daily.md, phase P0)."""
import argparse
import json
from pathlib import Path
import sys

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
    args = parser.parse_args()
    try:
        args.func(args)
    except ValueError as err:
        sys.exit(f"daily.py: {err}")


if __name__ == "__main__":
    main()
