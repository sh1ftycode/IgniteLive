# IgniteLive

One desktop app for running a TikTok LIVE from OBS: stream keys, OBS setup,
TikTok, Twitch and YouTube chat in one feed, chat-requested music, and text to
speech, all in one place.

> Ignite was called ShiftyTool before 1.2. On first start it renames the old
> ShiftyTool settings folder (and the server's data folder) to Ignite, and the
> Windows installer moves the program from `Programs\ShiftyTool` to
> `Programs\Ignite`. Keychain entries, `.shiftyprofile` files and `SHIFTYTOOL_*`
> environment variables keep working.

## Download

Get the latest build from [Releases](https://github.com/sh1ftycode/IgniteLive/releases):

- **Windows:** `Ignite-Setup-<version>.exe` (installer) or the `-windows.zip`.
- **Linux:** the Flatpak (recommended): open
  [ignite.flatpakref](https://ignite.shiftytech.dev/ignite.flatpakref)
  in your software centre, or `flatpak install --user
  https://ignite.shiftytech.dev/ignite.flatpakref` (the
  release's `Ignite-<version>.flatpak` works too). It updates like any other
  Flatpak, or with Ignite's Update button. Or
  `Ignite-<version>-x86_64.AppImage`: `chmod +x` it and run it. Or unpack the
  `-linux.tar.gz` and run `Ignite/Ignite`.
- **Android:** `Ignite-<version>.apk`, a remote for Ignite on your PC through
  your Ignite server (see [android/README.md](android/README.md)).
- **iPhone:** open your Ignite server's dashboard in Safari, then **Share →
  Add to Home Screen**.

## Why

I was chilling in a VC with colleagues setting up OBS for TikTok and YouTube
multistreaming, and we realized how many buttons and apps it takes to get a
good-looking live setup. Ignite puts all of that into one program.

## What it does

- **Stream:** get a TikTok LIVE server/key through Streamlabs (experimental) or
  paste one manually, send it to OBS, start/stop streaming, end the LIVE.
  Video goes straight from OBS to TikTok. Works with the
  [Aitum Vertical Canvas](https://github.com/Aitum/obs-vertical-canvas) and
  [Aitum Multistream](https://github.com/Aitum/obs-aitum-multistream) plugins:
  pick which output gets the TikTok key, and only that one is started.
  **Update While Live (experimental, Preferences → Advanced):** change the
  title or category mid-stream. Ignite gets a new key, puts it on that output
  and restarts the LIVE; viewers see it end and a new one begin.
- **OBS control:** from the OBS menu and the toolbar: recording (with pause), the
  replay buffer with **Save Clip**, the virtual camera, screenshots, refreshing every
  overlay, and **Add Overlays to OBS…**: tick which overlays (or all of them)
  and which scene; ones already in OBS are skipped. With Aitum Vertical Canvas,
  its recording and backtrack (clips) are there too, and overlays can be
  added straight into vertical scenes (needs obs-websocket 5.7+). Live time, bitrate
  and dropped frames sit in the status bar, and Ignite warns you when the stream
  drops frames, lags, or runs low on disk. Automations (Preferences → OBS): record and run the replay buffer
  while live, and switch to a chosen scene when you go live. Moderators can type
  `!clip` to save a clip, and `!scene name` if you allow it.
- **Chat:** comments, gifts, follows, and viewer count from your TikTok LIVE,
  plus **Twitch** and **YouTube** live chat, merged into one feed with a badge
  for each platform. No Twitch or YouTube login or key: both are read the way
  their own websites show chat. Bits, subs, Super Chats and memberships count as
  gifts. Every tick of a TikTok gift combo floods the chat and fades away
  (the combo counts once, at its total), and "*name* joined" lines do the same.
  **Chat → Clear All Chats** empties the chat panel, the pop-out and the chat
  overlay. Optionally post to a Discord channel when you press Go Live, through a
  webhook (File → Preferences → Discord).
- **Chat text size:** the **A− / A+** buttons over the chat, or Ctrl + mouse
  wheel over it. The pop-out has its own size in its ☰ menu. Both are
  remembered.
- **Pop-out chat over your game:** Chat → Pop Out Chat (Ctrl+Shift+C) is a
  small always-on-top window with a see-through background: set how solid it
  is from 0 % (only the chat floats over the game) to 100 % in its ☰ menu.
  Text keeps an edge and numbers sit on small pills, so they read over
  anything. It also has the stats row, a **Viewers** tab, and the music
  buttons, each of which can be turned off there. Lock it to make it
  click-through: every click goes to the game behind it. Unlock it from
  Chat → Lock Pop-out Chat or the tray icon's menu. Games must run windowed or borderless: nothing can draw over
  exclusive fullscreen.
- **Viewers, followers, likes:** the Chat panel and the pop-out show whether
  you're live, the totals, and a chip per platform: watching now, followers
  (YouTube: subscribers), and likes. TikTok's come with its chat; YouTube's
  from the stream's page (subscribers rounded, as YouTube shows them);
  Twitch's from [DecAPI](https://decapi.me), a public service that is sent
  your channel name (Preferences → Chat platforms turns that off).
- **Who's watching:** the **Viewers** tab lists who is here and from which
  platform. No platform publishes its full viewer list, so it's what each one
  reveals: TikTok viewers as they join, plus everyone who chats, likes, gifts,
  follows or shares; Twitch's chat member list (up to about 1,000 names,
  never logged-out viewers); on YouTube only people who chat. Viewers leave
  the list 10 minutes after they were last seen (Twitch: when they leave
  chat), so it's usually shorter than the viewer count.
- **Text to speech:** reads chat aloud, by default as "From {platform}, {user}
  says {message}". Voices: Microsoft Edge's natural voices (default; free, no
  account, about 300 voices), TikTok's own voices (Jessie, C-3PO, Stitch,
  Ghostface…; needs your TikTok `sessionid` cookie), or your computer's offline
  voices. Choose platforms, events, who gets read, a `!tts`-only mode,
  cooldowns, blocked words, speed and pitch. Moderators can type `!skiptts`;
  Chat → Mute pauses it.
- **Make it yours:** every message viewers see or hear (song request replies,
  overlay labels, text to speech, Discord lines) is an editable template with
  `{placeholders}` and a live preview (Preferences → Messages). Commands and
  their prefix can be renamed (Preferences → Commands), and overlays take your
  own accent colours, font and CSS (Preferences → Appearance).
- **Music:** viewers on any platform type `!sr song - artist` or a YouTube (or YouTube
  Music) link. Searches come from YouTube Music's song catalog: official audio
  with album art, no music videos or covers. Songs play in the **Now Playing**
  overlay, in its cover square, with what's next and replies to viewers ("added",
  "not found", "queue full"), plus queue limits, cooldowns, and bans. No API key
  needed. When nobody has requested anything, a public Spotify, YouTube or
  YouTube Music playlist can fill the gaps, or **autoplay** plays songs like
  what chat requested (YouTube Music radio), so it stays in the room's genre.
  **Previous, play/pause and next** are on the Music tab, in the Music menu
  (Ctrl+Left, Ctrl+Space, Ctrl+Right) and on the pop-out chat, with the song's
  time and the volume. Previous starts the song over; pressed again in its
  first seconds, it goes back a song.
- **Actions:** rules that react to your LIVE. Pick a trigger (a gift, optionally
  by name or coin value; a follow; every N likes; a share; a chat command; a
  viewer milestone) and what happens: show an alert, play a sound, read a
  message aloud, switch an OBS scene, show or hide a source for a few seconds,
  or add a song request. Alerts and sounds play in the Alerts overlay, so they
  land in OBS's audio mix. Each rule has a **Test** button. Gift rules take a
  coin range for tiers, **Wait** puts steps in order, and **Export… /
  Import…** share rule sets as files.
- **Minecraft (ServerTap):** a rule can run a command on your Minecraft server
  or broadcast a message in the game, through the
  [ServerTap](https://servertap.io) plugin: File → Preferences → Minecraft for
  its address and key (change ServerTap's `key` from `change_me` first, and
  keep its port closed to the internet). Viewers' names go into commands as
  one plain word. **Add TT Interactive Rules** sets up TT Interactive Stream
  Games (`/ttinteractive gift {each} {user}`, once per gift).
- **Discord Rich Presence:** shows on your Discord profile that you're live,
  where, viewers and likes, the song and the game, with up to two buttons.
  Turn modules on or off and pick a preset or write the two lines yourself
  (File → Preferences → Discord). Your profile shows "Playing Ignite", or your
  own Discord application's name if you enter its ID. Needs the Discord app on
  the same PC.
- **Setup guide:** opens the first time (and from **Help → Setup Guide**, F1). It
  covers your PC, connecting OBS, tuning, TikTok (sign in and get a key without
  leaving the guide), overlays and extras, and ends with what's still open and a
  button to jump back to each. **Tune
  OBS** reads your processor, memory, graphics card and upload speed and
  recommends an output size, frame rate, encoder and bitrate for TikTok. It shows
  *now* vs *recommended* before changing anything, never touches your canvas or
  scenes, and **Undo Tuning** puts OBS back.
- **Test without going live:** View → **Simulate Events** sends fake gifts,
  follows, likes, shares, comments and viewer counts through everything (rules,
  goals, overlays, TTS, song requests). **Send Test** on the Alerts, Chat and
  Goals overlays, **Test** on each goal and rule, and **Play Sound** for sound
  files do the same for one thing at a time. Simulated events never count in
  stream reports, points or leaderboards.
- **Moderation (Preferences → Moderation):** one list of blocked words for text
  to speech, chat and alerts on stream, song requests and rule alerts.
  It matches whole words and sees through dodges like `b.a.d` or `b4d`. Links
  can be hidden on stream, and blocked viewers are ignored everywhere except your
  own chat panel (mods can `!block @name`). Songs can be refused when they're too
  long, of unknown length, or marked explicit (search then prefers clean
  versions), and refused songs can be banned automatically. Ignite can't
  delete messages on TikTok, Twitch or YouTube themselves.
- **Panic button:** one click or **Ctrl+Shift+P** mutes TTS, clears and holds
  alerts, pauses the music, pauses rules and games, switches to your BRB scene,
  and can mute your mic. **Resume** undoes exactly that.
- **Check before going live:** one button (Stream page or Stream menu) checks
  OBS, the key (present, unexpired, and actually in OBS), the chosen output,
  muted audio, the music player and Alerts overlays, the replay buffer, chat,
  and OBS health, with a **Fix** button where the app can sort it out. It also
  runs when you press **Start Streaming** and only stops you if something would
  break the stream.
- **Auto-clipping:** **Add Auto-Clip Rules** (Actions tab) saves the replay
  buffer 10 s after a big gift or a chat spike (3× the usual chat), so the clip
  includes your reaction. Clips come from OBS's replay buffer, or the Vertical
  Canvas's backtrack when TikTok streams from it. Any rule can save a clip, and
  `!clip` still works.
- **Stream reports:** every stream gets a report on the **Streams** tab: peak
  and average viewers, likes, coins, follows, a viewers-and-chat chart, when
  viewers left and what was playing then, how each song did against the rest of
  the stream, top gifters and chatters, and the clips. Stored locally per minute
  (no chat logs), exportable as CSV.
- **Loyalty points (Viewers tab, off by default):** viewers earn points for
  being around (active in the last 10 minutes), chatting, gifting, following and
  sharing, and spend them on song requests, `!bump` (play my song next), `!say`
  (read my message aloud) and `!sound <name>` (each sound can have its own
  price). `!points` shows a balance; moderators can `!give @name 100`. Failed
  requests are refunded. The Viewers tab lists everyone with all-time totals,
  and rules can give points too. Kept on your computer only.
- **Leaderboards:** a Leaderboard overlay for top gifters, likers or chatters
  (this stream or all time) or the most points. When first place changes it
  shows a "takes the top spot" callout, and "New #1" rules can add a sound or
  TTS.
- **Commands overlay:** every chat command viewers can use, in one overlay:
  song requests, points (with their price), text to speech and your action
  rules' commands, with any names you changed, plus how to play while a game
  runs. Moderator commands only with `&mods=1`. A long list scrolls slowly.
- **Viewer games (Games tab):** a gift-powered **tug-of-war** (each team has its
  own gifts, or viewers `!join` a team), a **boss fight** where likes and gifts
  deal damage and each defeated boss comes back stronger, and **chat polls**
  (vote with `1`, `!vote 1`, or the option). One runs at a time on the Game
  overlay. Rules can start games and celebrate the winner, each game has a
  **Test** button with pretend players, and stream reports show which games got
  chat going.
- **Goals:** progress bars for likes, coins, follows, shares, or one gift
  (Overlays tab → Goals). When a goal is reached it can stay full, start over,
  or raise its target, and a "Goal reached" rule can celebrate it. Progress
  survives an app restart mid-stream.
- **Profiles:** File → Profiles saves your whole setup (rules, goals, sounds,
  texts, commands, overlay style, TTS and song-request rules) to switch between
  later, or exports it as a `.igniteprofile` file to share. Usernames,
  connections, keys, and passwords are never included. Importing shows what will
  change first.
- **Overlays:** now playing (which plays the music), up next, visualizer, chat,
  gift/follow alerts, and goal bars for OBS, in 31 themes (Minimal, Neon Arcade, Esports HUD,
  Retro 8-bit, Cozy Lo-fi, Synthwave Sunset, Cyberpunk, Frosted Glass, Hacker
  Terminal, Fantasy Quest, Pastel Kawaii, Blood Moon, Deep Ocean,
  Neo-Brutalist, Vinyl Lounge, Aurora, Comic Pop, Y2K Chrome, Matcha Café,
  Pocket Handheld, Film Noir, Molten, Cosmos, Paper Cut, the seasons Spring, Summer, Autumn and Winter, and the
  holidays Halloween, Thanksgiving and Christmas), each with its own
  animations, that switch live from the app. **Seasonal** follows the calendar
  by itself: Halloween from October 15, Thanksgiving through Thanksgiving Day,
  Christmas until December 26, and the season the rest of the year.
  **Browse Themes** (Overlays tab) shows them all side by side with sample songs
  and chat, and **Preview with Sample Data** shows any overlay without going live.
- **Workspace:** a standard desktop window with menus, a toolbar, tabs you can
  close and rearrange (View brings them back), and dockable Chat,
  Connections, and Activity panels. It fits small screens (down to 720×480):
  pages scroll and button rows wrap rather than cutting anything off, and the
  panels keep their share of the window as you resize it. Closing the window keeps Ignite running in
  the system tray (its menu can start the stream, save a clip, or panic); File →
  Quit or the tray's Quit really quits. Uses your system font, in Dark, Light, a
  season (Spring, Summer, Autumn, Winter), a holiday (Halloween, Thanksgiving,
  Christmas), or Seasonal, which follows the calendar like the overlays
  (Preferences → Appearance).
- **Updates, inside Ignite:** Ignite checks its GitHub releases every few hours
  and downloads a new version in the background, checked against the release's
  SHA-256 list. It installs when you quit Ignite, or right away from the
  **Update** button in the status bar or the banner ("Restart and Update"),
  never mid-stream. Every build updates itself: the Windows installer and zip,
  the AppImage and tar.gz, and the Flatpak (through Flatpak). **What's New**
  shows the release notes in Ignite. Turn automatic updates off in Preferences
  → Advanced; the Update button still checks and installs when you click it.
- **Logs:** everything goes to `logs/ignite.log` in the Ignite folder (File →
  Open Log Folder), rotated at 2 MB, never to a terminal or console window. Set
  `IGNITE_DEBUG=1` to also see it in the terminal.
- **Server (optional):** keeps your stream key for 48 hours even when the app
  is closed, syncs settings between computers, and runs song search. Use
  `https://` for a server on the internet; plain `http://` only works for this
  PC and your local network. If the server doesn't keep stream keys, Ignite
  keeps yours in this PC's keychain instead.
- **Hosted links:** API tab → Hosted links → Turn On. Every overlay gets
  a link on the Ignite server, like a TikFinity widget link, to paste into any
  streaming app on any PC. There's no sign-up: Ignite makes your account when
  you turn it on.
- **API for widgets and other apps:** API tab. Your own widgets,
  other streaming apps (Streamlabs Desktop, TikTok LIVE Studio, Meld, vMix…),
  Stream Deck buttons and bots can use Ignite on this PC. They get every chat
  event and Ignite's live state over a WebSocket, and with the control key they
  can run what the app's buttons do: go live, scenes, clips, music, alerts, text
  to speech, Panic. See [docs/API.md](docs/API.md).

> Streamlabs key generation uses undocumented routes and may break without
> notice. Manual keys always work.

See [docs/DESIGN.md](docs/DESIGN.md) for the research, architecture, risks,
and what's been verified.

## The new interface (Electron)

Ignite is moving to an Electron interface (`desktop/`) in front of the same Python core. It runs end to end today and
is not yet what the installers ship; see [docs/ELECTRON.md](docs/ELECTRON.md) for what is done, what is not, and how to
run, test and build it:

```
cd desktop && npm install && npm start     # needs the Python core: pip install -e ".[desktop]"
python packaging/build_desktop.py          # installer for this OS (core + interface)
```

## Releasing

1. Set `__version__` in `src/ignite_live/__init__.py` and add a `## X.Y.Z`
   section at the top of [CHANGELOG.md](CHANGELOG.md). The release page
   starts with it.
2. Commit both as `Ignite X.Y.Z`.
3. Run `python packaging/release.py --push`. It checks that `main` is clean and
   up to date, that the changelog has the version, and that the tag is new,
   runs the tests, then tags `vX.Y.Z` and pushes. GitHub Actions builds
   Windows and Linux and publishes the release, which Ignite's auto-updater
   then offers to everyone. Without `--push`, it only checks and tags.

## Credits

Behavior was researched from these projects. Ignite is an independent
implementation and contains none of their code.

- [Loukious/StreamLabsTikTokStreamKeyGenerator](https://github.com/Loukious/StreamLabsTikTokStreamKeyGenerator)
- [Loukious/TikTokStreamKeyGenerator](https://github.com/Loukious/TikTokStreamKeyGenerator)
- [isaackogan/TikTokLive](https://github.com/isaackogan/TikTokLive)
- [overabstractor/MusicBot](https://github.com/overabstractor/MusicBot)

Ignite Desktop includes [zerodytrash/TikTok-Live-Connector](https://github.com/zerodytrash/TikTok-Live-Connector)
(AGPL-3.0) to read TikTok chat.
