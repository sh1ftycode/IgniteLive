"""Wording for people: the interface never says "server" about Ignite's own infrastructure.

Some messages written for the old desktop interface name "your Ignite server"; they go through here on their way
to the new one. Technical detail stays in the log.
"""

from __future__ import annotations

import re

_RULES = (
    (re.compile(r"https?://\S+"), "a link"),  # No addresses in ordinary messages.
    (re.compile(r"\b(?:your|the|this|an?)\s+(?:older\s+|plain\s+)*Ignite server\b", re.I), "your Ignite account"),
    (re.compile(r"\bIgnite server\b", re.I), "your Ignite account"),
    (re.compile(r"\bThis server\b"), "Your Ignite account"),
    (re.compile(r"\bthe server\b", re.I), "Ignite"),
    (re.compile(r"Port \d+ is in use\. Change it in Settings\."),
     "Overlays can't start: another copy of Ignite may still be running. Close it and restart Ignite."),
    # Places named by the old interface, as this one calls them.
    (re.compile(r"\bin Live Chat\b"), "on Home"),  # Where channels are set up.
    (re.compile(r"(?:File → )?Preferences → (?:Discord|OBS|Minecraft)\b"), "Settings › Connections"),
    (re.compile(r"(?:File → )?Preferences → Text to speech\b"), "Settings › Preferences › Text to speech"),
    (re.compile(r"(?:File → )?Preferences → Experimental\b"), "Settings › Preferences › General"),
)
# Connections that are Ignite's own plumbing, not something to show in the interface.
HIDDEN_SOURCES = {"backend", "remote", "api", "overlay"}


def shown_sources(statuses: dict) -> dict:
    """The connections worth showing: Ignite's own plumbing only appears when it has failed (the overlays)."""
    return {k: v for k, v in statuses.items() if k not in HIDDEN_SOURCES or (k == "overlay" and v.get("state") == "error")}


def scrub(text: str) -> str:
    for pattern, replacement in _RULES:
        text = pattern.sub(replacement, text)
    return text.strip()
