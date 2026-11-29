"""Rule presets the Alerts page adds (Auto-Clip, TT Interactive), and the merge rules they share with the rules file.

Core code, not Qt: the windowless host (bridge) adds them for the Electron interface too.
"""

from __future__ import annotations

from dataclasses import replace

from ignite_live.actions.rules import CLIP_DELAY_S, MAX_RULES, Action, Rule, Trigger, new_id, parse_rules, to_dict


def auto_clip_rules() -> list[Rule]:
    clip = Action("clip", seconds=CLIP_DELAY_S)
    return [
        Rule(id=new_id(), name="Big gift → clip", trigger=Trigger("gift", min_coins=1000), actions=(clip,),
             cooldown_s=60),
        Rule(id=new_id(), name="Chat spike → clip", trigger=Trigger("spike", every=15, factor=3), actions=(clip,),
             cooldown_s=60),
    ]


def tt_interactive_rules() -> list[Rule]:
    """Rules for TT Interactive Stream Games (a Minecraft plugin): its own command turns a gift's coins into an
    in-game effect (chickens, zombies, TNT rain, a boss wave), run here through ServerTap."""
    return [
        Rule(id=new_id(), name="Gift → Minecraft (TT Interactive)", trigger=Trigger("gift"),
             actions=(Action("minecraft", "ttinteractive gift {each} {user}", mode="command", repeat="per_gift"),)),
        Rule(id=new_id(), name="Follow → Minecraft message", trigger=Trigger("follow"),
             actions=(Action("minecraft", "{user} just followed!", mode="broadcast"),)),
        Rule(id=new_id(), name="Every 100 likes → Minecraft chicken", enabled=False, trigger=Trigger("like", every=100),
             actions=(Action("minecraft", "ttinteractive gift 1 {user}", mode="command"),)),
    ]


PRESETS = {"auto_clip": auto_clip_rules, "tt_interactive": tt_interactive_rules}


def add_preset(raw_rules: list[dict], which: str) -> tuple[list[dict], int]:
    """The rules with a preset's rules added (those whose names are not there yet), and how many were added."""
    rules = parse_rules(raw_rules)
    names = {rule.name for rule in rules}
    added = [rule for rule in PRESETS[which]() if rule.name not in names]
    merged = rules + added
    return [to_dict(rule) for rule in merged], len(added)


def import_rules(raw_rules: list[dict], found: object) -> tuple[list[dict], int, int]:
    """The rules with the ones in a rules file added under new ids (never overwriting yours), up to MAX_RULES.

    Returns (rules, added, skipped): skipped rules did not fit."""
    parsed = parse_rules(found.get("rules") if isinstance(found, dict) else found)
    rules = parse_rules(raw_rules)
    room = max(0, MAX_RULES - len(rules))
    added = [replace(rule, id=new_id()) for rule in parsed[:room]]
    return [to_dict(rule) for rule in rules + added], len(added), len(parsed) - len(added)
