"""The music chat commands as viewers type them, with the streamer's names: the Song requests card in the interfaces."""

from __future__ import annotations

from ignite_live.music.commands import CommandKind

COMMANDS = (
    (CommandKind.REQUEST, " song - artist", "Request a song, or paste a YouTube link"),
    (CommandKind.SKIP, "", "Skip your own song; moderators can skip any song"),
    (CommandKind.REVOKE, "", "Remove your latest request"),
    (CommandKind.CURRENT, "", "Show what's playing"),
    (CommandKind.QUEUE, "", "Show how many songs are queued"),
    (CommandKind.TTS_SKIP, "", "Moderators: stop the message being read aloud"),
    (CommandKind.CLIP, "", "Moderators: save the last moments as a clip (OBS replay buffer)"),
    (CommandKind.SCENE, " name", "Moderators: switch OBS scenes"),
)


def command_rows(prefix: str, aliases: dict) -> list[tuple[str, str]]:
    """(command, what it does) for each music command that is on. ``aliases``: kind -> names, first one is the main name."""
    rows = []
    for kind, args, meaning in COMMANDS:
        if kind not in aliases:  # Turned off (e.g. !scene in Preferences → OBS).
            continue
        names = aliases[kind]
        extra = f" (also {', '.join(prefix + n for n in names[1:])})" if len(names) > 1 else ""
        rows.append((f"{prefix}{names[0]}{args}", meaning + extra))
    return rows
