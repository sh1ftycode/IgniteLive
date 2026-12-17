# Changelog

What's new in each version of Ignite. The release page for each version
starts with its section from this file (see `.github/workflows/build.yml`).
For versions before 1.6.1, see the
[GitHub releases](https://github.com/sh1ftycode/IgniteLive/releases).

## 2.0.8

### New

- **Show TikTok page.** Settings › Connections has a button that shows the TikTok page Ignite reads. Closing it
  hides it again, and reading goes on.
- **Chat and song request replies from your LIVE page.** Ignite types them into the comment box on TikTok's page,
  signed in as you, one every 3 seconds at most. No Ignite account or TikTok link on the website is needed.
- **Mute on TikTok from your LIVE page.** Mute a viewer for the rest of the LIVE from the chat or Viewers menu.
  Ignite uses the menu on their latest comment on TikTok's page and shows what TikTok says it did. It works for
  viewers who commented since the page opened.

### Changed

- **TikTok is read from your LIVE page only.** Chat, gifts, likes, follows, shares, joins, viewers and the end of
  the LIVE all come from TikTok's own LIVE page, in a hidden page with no video. It works signed out too. Signed in,
  it reads the page as TikTok shows it to you.
- **No signing service.** Ignite no longer asks Euler Stream to sign TikTok connections, so it is never rate
  limited. The LIVE's title, cover and followers come from TikTok's own pages.
- **One TikTok sign-in.** The TikTok sign-in in Settings › Connections is the only one. It shows the account's
  name, and it turns on the chat box on the Chat page.

### Removed

- The Experimental switch on Chat that read TikTok through Ignite's own connection.
- TikTok kick, unmute, timed mutes, and making or removing moderators.

## 2.0.7

### New

- **A simpler Ignite: five tabs.** Home, Chat, Music, Overlays and Settings. Every page is still there, as a tab
  inside one of them: Viewers is in Chat, Alerts and Themes in Overlays, and Connections, Preferences, Account,
  Games and Analytics in Settings.
- **Make the sidebar yours.** The button at the bottom of the sidebar moves tabs up or down, renames them and hides
  the ones you don't use.
- **Choose what Home shows.** Go Live, your stats, channels, chat and stream key to start with. Customize Home adds
  OBS controls, the checklist, recent gifts and more, in the order you like.
- **Basic and advanced settings.** Settings shows the common options. "Show advanced settings" adds the rest.
- **Setup is three steps:** your channels, OBS, and going live. One button adds your overlays to OBS and tunes it
  for this computer.
- **Gifts stack in chat.** A viewer's combo is one line that counts up, and the same gift again adds to it.
- **Read TikTok chat from your LIVE page too.** In Settings › Connections, sign in to TikTok and Ignite also reads your
  chat the way TikTok shows it to you, in a hidden page with no video. Messages both get arrive once. The log says
  how many it caught that the direct connection missed.
- **TikTok emotes and questions reach chat.** Emote-only messages show as [emote], and LIVE questions as comments.
- **Song requests can be switched off.** Music → Song requests. Off, the request command does nothing and the
  overlays stop showing how to request.

### Changed

- **Discord only posts when you press Go Live.** Chat, gifts and follows no longer go to the webhook, and their
  switches are gone.
- **The log lists TikTok messages Ignite skipped,** by type, once a minute.

## 2.0.6

### Fixed

- **Hosted links wear your overlay Look and Size** (Pill, Neon; Small, Large), like the overlays on your PC.
- **Linux: the AppImage starts on Hyprland again.** It restarts itself to run under XWayland, and that restart
  failed with "Cannot mount AppImage, please check your FUSE setup."

## 2.0.5

### New

- **Now Playing shows the cover, ringed by a visualizer.** The song's cover art sits in a ring of bars that moves to
  the music, with the title, the artist, who asked for it and how far it has played. The video stays in Ignite.
- **The visualizer hears the song.** The Now Playing and Visualizer overlays move to Ignite's own sound and pulse on
  the beat. Only Ignite is heard, never the rest of your computer.
- **10 new overlay themes:** Vinyl Lounge, Aurora, Comic Pop, Y2K Chrome, Matcha Café, Pocket Handheld, Film Noir,
  Molten, Cosmos and Paper Cut.
- **Lock the pop-out chat from the Chat page or the tray.** Locked, every click goes through it to your game.

### Changed

- **The pop-out chat is see-through.** Each message has its own soft backing, so it reads over any game. Locked, its
  header fades until you point at it.
- **Every overlay theme is restyled,** and the queue shows each song's cover and length.

### Fixed

- **The pop-out chat opens with the chat so far,** not empty, and the Chat page follows new messages without
  scrolling.
- **Hyprland: the pop-out chat floats and stays on top** instead of opening as a tiled window.

## 2.0.4

### New

- **TikTok chat runs on TikTok-Live-Connector.** Ignite reads TikTok chat with
  [TikTok-Live-Connector](https://github.com/zerodytrash/TikTok-Live-Connector) 2.6.0, inside the app.
- **The "is LIVE" post on Discord shows your stream.** It is an embed with the LIVE's title, its cover picture and a
  link. TikTok uses the LIVE's own title and cover.
- **Chat on Discord comes as embeds.** Several lines go in one message, and they no longer ping anyone.
- **The web dashboard looks like the app.** Same sidebar, top bar, pages and footer. It shows which chats are
  connected and the LIVE's title.

### Changed

- **Ignite starts faster.** The start-up screen is shorter, and the updater and each page load once the window is up.
- **Electron 45.7.0.**

### Fixed

- **Pages no longer refresh while you look at them.** A page plays its opening animation once, not on every update,
  and an update that changes nothing redraws nothing.
- **Chat connections stay shown.** Each platform shows Connected as soon as Ignite reads its chat, and stays that way
  until it stops.
- **No more false "is LIVE" posts on Discord.** A LIVE is announced once, even after Ignite restarts, and never for
  test events.
- **Signing in works on Linux desktops without a keychain running** (Hyprland, Sway). Ignite starts KWallet's
  keychain itself. The first time, KWallet asks you to create a wallet.

## 2.0.3

### New

- **Music plays in Ignite, always.** Songs play in Ignite's own player on this PC. The Now Playing overlay in OBS shows
  the cover, title and length. OBS needs Ignite's audio: add Desktop Audio or an Application Audio Capture for Ignite.
- **A music bar in the sidebar.** Shows the song and its progress, with Previous, Pause or Play, Skip and volume.
- **A start-up screen** while Ignite connects.

### Fixed

- **The volume slider stays where you set it.**
- **TikTok no longer announces a LIVE on Discord when the creator is offline.** A chat that connects to an offline room
  was counted as live, so the "is LIVE" message came back about every 30 minutes.

## 2.0.2

### Fixed

- **The Overview no longer refreshes over and over.** Its page redraws at most every quarter of a second, with the
  latest numbers, instead of on every chat or audience change. Audience stats are sent only when they change.

## 2.0.1

### New

- **Dashboard backgrounds are kept.** Every picture you upload stays in the Themes page until you remove it (up to 12).
  Pick any of them with one click. Remove a picture with the × on its tile.
- **Overlay looks.** Every overlay can wear a Pill or Neon look, in Small, Normal or Large. Pick them once in the
  Look card on the Overlays page. Overlays in OBS update when they reload (Reload in OBS).
- **Pill and Neon** are also available as `style=pill` or `style=neon` in an overlay's link, with `bar=slim` or
  `bar=large`.

### Changed

- **Overlays start after a restart.** Ignite waits a few seconds for the overlay port if a copy that was just closed still holds it.
- **The pop-out chat stays on top.** It sits above windowed (borderless) fullscreen games and other apps. Games in
  exclusive fullscreen still cover every window.

## 2.0.0

Ignite 2.0.0 is the new Ignite: the Electron app is the only interface, and the PyQt code is gone.

### New

- **Setup guide goes away for good.** Once every step is done, the guide in the sidebar disappears and stays gone.
  Skipping the guide also hides it.
- **Music player fits the Music page.** The in-app player fills the width of its box on the Music page.

### Fixed

- **Text to speech plays.** Voices from Edge and TikTok were blocked by the window's security policy. They play now.
- **The Music player fills its box.** The in-app player is a full embed on the Music page, and the song fills the box.
- **Overlay appearance is on the Overlays page.** Accent, font and custom CSS moved there from the Themes page.
- **New icon.** The app, the website and the web panel use the violet Ignite flame.
- **Setup guide.** It goes away for good once every step is done.

### Changed

- **The PyQt interface is removed.** The core no longer uses Qt. Signals and timers are plain Python (`core/signals.py`),
  the host runs its own main loop (`bridge/host.py`), and text to speech plays in the Ignite window.
- **Text to speech uses the computer's voices in the Ignite window.** Edge and TikTok voices play the same way.
- **Packaging.** The PyQt installer, Inno Setup script and PyInstaller app spec are removed. Ignite Desktop is built by
  `packaging/build_desktop.py`. Flatpak is not built for this release.
- **Core tests run in CI** (`.github/workflows/desktop.yml`).

## 1.9.6

Ignite is now the Electron app only. The PyQt app is no longer built or released.

### New

- **Ignite Desktop only.** This release is the Electron app, with everything listed under 1.9.5. The files keep the
  names of the earlier releases: `Ignite-Setup-1.9.6.exe` for Windows, `Ignite-1.9.6-x86_64.AppImage` for Linux, and
  `Ignite-1.9.6-arm64.dmg` for macOS (the macOS build is not tested on a Mac yet).

### Changed

- **The PyQt app is no longer released.** Its last release is 1.9.5. If you still run the PyQt app, its in-app update
  asks for `Ignite-Setup-1.9.6.exe`, which is Ignite Desktop. Ignite Desktop installs into its own folder, `Ignite Desktop`, and keeps your settings, profiles and keys in `%APPDATA%\Ignite`. If the update doesn't start, download
  `Ignite-Setup-1.9.6.exe` from this release and run it.

## 1.9.5

### New

- **The Electron interface does what the PyQt app did.** Every page is in it, and it now has the controls that were
  only in the PyQt app:
  - **Updates.** Ignite checks for new versions, downloads them in the background, and installs them when you quit.
    **Restart and update** installs right away. What's new shows the release notes. Turn it off in Preferences → General.
  - **Tray.** Start or stop streaming, record, save a replay, pop-out chat, mute speech, and Panic, from the tray.
  - **Stream Control.** Stopping asks first. Ending the LIVE asks first. **Check first** runs the pre-stream checks,
    and Go Live asks before starting when a check fails. **Update while live** is there behind the experimental setting.
    A Streamlabs token can be used if browser sign-in fails.
  - **Live Chat.** Connect and disconnect each platform, or all of them. Send to TikTok chat. Show or hide comments,
    gifts, follows and joins. Text size, mute speech and skip message. Right-click a viewer to block them, moderate
    them on TikTok, or copy their name.
  - **Alerts.** Activity (follows, gifts and shares since Ignite opened) and Sounds (play, open the folder, refresh)
    tabs. Duplicate, import and export rules. Add the Auto-Clip or TT Interactive rules. A simulate dialog for
    testing offline, with roles, gift combos and viewer counts.
  - **Viewers.** A Points tab for earning, spending and sound prices. The full TikTok moderation menu: moderator,
    mute for 30 seconds, 5 minutes or the LIVE, kick and let back in.
  - **Overlays.** Each overlay's description and URL options, a theme for its link, whether it is open in OBS, and
    sample tests for every overlay that has one. Add all overlays to OBS.
  - **Analytics.** Export a stream as CSV, delete a report, open a saved clip, and open the streams folder.
  - **API & Integrations.** Overlay links from your account, New links and New control key, and the API on this PC
    with its events address, control key and example command. TikTok account status.
  - **Overview.** Viewers, chat per minute, gifts and new followers. Switch scenes. A chat box. The command bar.
  - **Music.** The chat commands, as viewers type them.
  - **Games.** Save, Test and Start from each game's settings. Open the images folder for a boss picture.
  - **Preferences.** An About page with the version, the setup guide, the update check, and the folders.
  - **Help.** Feedback & requests opens the feedback form on your Ignite account.
- **Linux.** The Electron interface builds an AppImage.
- **A separate Electron installer.** It is **Ignite Desktop**: `Ignite-Desktop-Setup-1.9.5.exe` on Windows, and
  `Ignite-Desktop-1.9.5-<arch>.AppImage` on Linux. It installs to its own folder, so it can sit next to the PyQt app.
  Both use the same settings, profiles and logs in `%APPDATA%\Ignite` (or `~/.config/ignite` on Linux).
- **A macOS build of the Electron interface** (unsigned, and not yet tried on a Mac).

### Changed

- The PyQt app is unchanged. Its installer, `Ignite-Setup-1.9.5.exe`, is in this release, so the PyQt app's updater
  can install 1.9.5.
- Tag builds now include the Electron interface. Its installers and update information (`latest*.yml`) are attached to
  the release.
- Chat lines carry the viewer's key so moderation can find them. Overlays receive the same key; they do not use it.

### Fixed

- The **Open folder** buttons (sounds, images, streams, Ignite) did nothing. They open the folder now.

### Not in this release

- A native Android app. Android still runs the web dashboard in a window. A native app is planned for V2.
- A Linux-specific layout. Linux runs the same Electron interface.

## 1.9.4

### New

- **Windows only in this release.** The installer is `Ignite-Setup-1.9.4.exe`. Linux, Flatpak and Android builds are not
  part of 1.9.4. The new interface does not update itself yet: download the new installer from this release.
- **An Electron interface**, in `desktop/`, in front of the same core: Overview, Stream Control, Live Chat, Alerts,
  Music, Games, Viewers, Overlays, Themes, Analytics, API & Integrations, Preferences, Account and a setup guide, with
  the editors for rules, goals, games, themes, points and profiles, a floating pop-out chat window, a dashboard
  background picture, and overlay accent/font/custom-CSS overrides. See `docs/ELECTRON.md`.
- Music can play in Ignite itself from the new interface, and album art now loads there.
- **Sign in or create an Ignite account with a username and password** (new account endpoints and an app method for
  them), next to the existing browser sign-in.
- Messages about your account no longer say "server" or show addresses.

### Fixed

- The pop-out chat's padlock needed several clicks to unlock. The header now stays clickable while the window is
  locked, and clicks pass through everywhere else.
- Chat from TikTok was dropped when TikTok sent comment times in seconds. Both units are accepted now.
- A TikTok LIVE that TikTok reported as "not found" stopped the chat until restart. It now keeps checking every minute.
- Text to speech keeps using the current Windows output device, so a changed output gets the voice.
- Autoplay has its own card on the Music page, with its status line.

### Fixed (earlier)

- **Updating from the app could quietly do nothing.** The setup was started while Ignite was still closing, and now
  and then it was gone within half a second without replacing anything, so Ignite just came back as the old version.
  The update now waits until Ignite has fully exited, then runs the setup, and the setup writes its own log to
  `ignite-setup.log` in Ignite's logs folder, so a failed update explains itself.

## 1.9.3

### New and changed

- **Overview rebuilt to match the design:** four stat tiles (Viewers with a small trend line, Chat per min,
  Gifts, New followers), the chat beside the stream preview and go-live controls, **Scenes you can switch from
  the Overview**, recent events, and a Ctrl+K bar along the bottom. The numbers come from live data.
- **Flatter cards and buttons:** plain card titles, no divider lines, borderless buttons.
- **Chat rows follow the design:** name first, a blue Mod badge, the platform as a quiet word, neutral avatars.
- **Inter is now bundled** (SIL Open Font License), so Ignite looks the same on every PC.
- Shortcut letters (underlined) no longer show in Settings forms; the shortcuts still work. Menus keep them.
- **Setup guide rebuilt as the design's five steps**, full window: Account, Connect your channel, Pick a look,
  Add it to OBS, then Test everything and Go live. PC and OBS tuning, the OBS connection, text to speech, loyalty
  points, the panic scene and the stream key are all still there, tucked into the step they belong to.
- **Hosted links are now THE links.** Sign in and every overlay link is Ignite's, and OBS is pointed at it. If the
  server can't be reached, OBS is pointed at the same overlay on this PC (the backup) and back again when the
  server answers. Overlays and Integrations show the hosted link first with the PC link as a labelled backup.
- **Themes**, a new screen in the sidebar: one look for the dashboard and the overlays. Pick any of the 21
  built-in themes (the dashboard wears it too, unless you turn off "Match my overlays"), switch with the season
  automatically, or **make your own**: five colours, corner radius and an overlay font, with a preview of the
  overlays and of the dashboard and a check that the text can still be read. Your themes are saved, and can be
  duplicated, exported to a file and imported again. Saved with your settings, so they sync with your account.
- **Dashboard background** (Themes): a picture behind the screens, from four built-in ones or your own, with Hue,
  Blur and Dim, and Full, Subtle or Off. Panels turn slightly see-through so the picture shows, and Subtle keeps
  text easy to read. Your picture is copied into the Ignite folder (`backgrounds`) and stays on this PC. Overlays
  stay see-through: they sit on top of your scene in OBS, so a picture there would cover your stream.
- **Music plays in Ignite (optional):** "Play music in Ignite" on Live Chat → Song Requests runs the player inside
  Ignite, visible in that tab, instead of inside the Now Playing overlay in OBS. The overlay then only shows the
  cover, title and progress, and plays again if you switch this off. In OBS, add Ignite's audio (Application Audio
  Capture, or Desktop Audio). Off by default, so nothing changes until you turn it on.
- **Covers instead of videos:** a pasted music-video link is swapped for the same song's art track (the album cover)
  when YouTube Music has a clear match, and songs without cover art look one up on Apple's public iTunes search
  (only the title and artist are sent).
- Every checkbox is a toggle switch; form labels lose their trailing colons; tables have taller rows.
- The "Ignite server" card is gone from Integrations, and screens now say "your Ignite account".

### Removed

- The Overview's analytics chart and quick-action buttons. Analytics has the same reports, and the sidebar and
  Ctrl+K reach every screen.

## 1.9.2

### Added

- **A new look:** a calmer, dark-first design with one ember accent (red only for live), rounder
  cards without outlines, new stat tiles, and a matching light mode. The web dashboard follows it.
- **Command bar (Ctrl+K):** type to jump to a screen, panic, skip a song, switch an OBS scene or
  change the theme. Nothing happens until you press Enter.

### Also in this version

- **Overlay preview in the app:** Overlays → Preview with Sample Data runs the
  selected overlay inside Ignite (16:9, with sample songs and chat). Open in
  Browser still opens it in your web browser.
- **Server health check:** Ignite pings your Ignite server every 15 seconds
  (every 5 while it is down). After two missed answers it tells you once, and
  hosted overlay links use this PC until the server is back.
- **Discord application from the server:** a server can hand out the Discord
  application Rich Presence shows as (`IGNITE_DISCORD_APP_ID`, served at
  `/v1/config`). Your own Application ID, now under Advanced, still wins.

- **Account button in the header:** "Sign in" until you have an account, then
  your name, and "Server offline" when it isn't answering. The Setup Guide now
  suggests signing in first, and the API tab shows which server it uses, with
  one button to Preferences → Server.
- **Pictures kept for a week:** chat profile pictures and gift icons are saved
  in the Ignite folder (`images`, 50 MB at most) and used again at once, or when
  the network can't give a new one.
- Docs: `docs/MIGRATION.md` (what changes when you update, and that settings
  carry over by themselves) and `docs/DEPRECATIONS.md` (legacy code and when it
  can go).

### Changed

- **Setup Guide look:** one centred column with a progress bar, status tiles that turn green when
  ready, and dashed "+ Twitch" / "+ YouTube" buttons that open Preferences.
- **The Ignite server is built in and private:** there is no Server URL to type, it isn't shown
  anywhere in the app or the log, and it can't be changed from the settings. Builds without a server
  (running from source without `IGNITE_MAIN_SERVER`) simply have no account features. Ignite is a
  hosted service, so self-hosted servers on a home network and the device-token box are gone; plain
  `http://` only works to this PC, for development.
- **Preferences → Experimental:** reading TikTok chat through the Ignite server
  and changing the title while live moved here, off unless you turn them on.
- **Remote control is on while signed in** to an Ignite account, and its
  checkbox is locked until you sign out.
- **Server reads are retried** twice before Ignite says the server can't be
  reached, and every failure is logged with what was being asked.
- **Setup Guide is part of the main window** instead of a separate window.
  Finish Later returns you to the page you were on.
- **Stream preview resizes:** it fetches frames at the size it is shown, and
  can be made smaller.

### Removed

- OBS performance numbers: bitrate, dropped frames, FPS, CPU and memory, the
  "Warn when dropping" setting, and the low-disk and frame-skip checklist items.
  OBS control (scenes, recording, clips, tuning) is unchanged.

## 1.9.1

### Changed

- **TikTok chat defaults to your own connection:** signed-in Ignite now reads TikTok chat
  itself (free, direct, no key needed) instead of through the Ignite server by default.
  The server's Euler Stream key is shared across every signed-in account, so routing
  everyone's live chat through it burned that shared quota for no benefit while the PC was
  on. The Server tab in Preferences has a new "Read TikTok chat through the server instead
  of this PC" checkbox for anyone who wants it back (e.g. an unreliable home connection).
  Dashboards reading TikTok chat while the PC is off are unaffected either way.
- **Capacity-aware server fallback:** a PC reading TikTok through the Ignite server now
  checks the server's capacity over plain HTTP before ever opening the connection; when
  the server is full, it goes straight to reading TikTok itself instead of dialing in to be
  told so.
- **Fewer wasted up/down arrows:** `QAbstractSpinBox` fields (Health, Win by, Time limit,
  and similar number fields across the app) no longer show their up/down arrows as a
  detached, gapped box; they now sit flush against the field's edge, matching every other
  input.

### Fixed

- The Ignite server re-serializes TikTok chat to JSON once per batch instead of once per
  reader, so accounts with several open dashboards sharing one TikTok connection cost less.

## 1.9.0

### Changed

- **A new look:** the desktop app's menu bar, toolbar, docks and status bar are
  replaced by a sidebar (Overview, Stream Control, Live Chat, Alerts,
  Analytics, Overlays, Integrations, Settings) and a header with connection
  and stream status, Panic, notifications and a profile menu, all built from
  one shared component library and Lucide icon set.
- **Overview:** a new first screen — metrics, a live OBS preview, go-live
  controls, chat, a chart of recent streams, and recent follows/gifts/shares —
  using only numbers Ignite already tracks.
- **Settings:** Preferences now lives in the window instead of a separate
  dialog.

## 1.8.6

### Changed

- **IgniteLiveAPI:** TikTok chat now runs through IgniteLiveAPI, Ignite's own
  fork of TikTokLive. Euler Stream's OAuth login for chat replies and
  moderation is unchanged.

### Fixed

- **Duplicate joins:** viewers who joined a TikTok LIVE no longer appear twice
  in the chat feed (the synthetic join event is now skipped since the real one
  already handles it).

## 1.8.5

### Fixed

- **Flatpak updates:** "Can't pull from untrusted non-gpg verified remote".
  Ignite's Flatpak repository is now signed, the key comes with every
  .flatpak and .flatpakref, and the Update button adds it to installs made
  before (once; a system-wide install asks for your password).

## 1.8.4

### New

- **Minecraft actions (ServerTap):** rules can run console commands on your
  Minecraft server, or broadcast a message to everyone in the game, through
  the ServerTap plugin. A command can run once per gift in a combo (at most
  50). Viewers' names come through as one plain word, so they can't add
  anything to a command. Set the server up in File → Preferences →
  Minecraft (with Test Connection).
- **Add TT Interactive Rules** (Actions tab): gifts spawn mobs, items and
  events through TT Interactive Stream Games' `/ttinteractive gift`.
- **Discord Rich Presence:** your Discord profile shows that you're live,
  where, viewers and likes, the song playing and the game running, with up
  to two buttons (e.g. Watch on TikTok). Built from modules you turn on or
  off, with presets or your own two lines. Just tick it in File →
  Preferences → Discord: it shows as "Playing Ignite" (or your own Discord
  application, if you enter one).
- **More in action rules:**
  - gift rules can have a coin range ("99–498 coins") so tiers don't
    overlap, and `{each}` gives one gift's value;
  - a **First message** trigger welcomes viewers once a stream;
  - a **Wait** action puts the rule's steps in order;
  - an alert can set how long it stays on screen;
  - **Export… and Import…** save rules to a file and add them from one.

## 1.8.3

### New

- **Song requests overlay:** what happened to each request, as cards that
  stay up long enough to read: added (and where in the queue), refused (and
  why) or skipped, coloured by outcome. Add it from the Overlays tab.
  Options: how long cards stay, how many at once, newest at the bottom.

- **Feedback & requests:** Help → Feedback & Requests opens a form on the
  Ignite server's website for bugs and ideas (also linked from its home
  page). The server's admins read and sort them in the control panel.
- **`&size=` on every overlay** makes its text bigger or smaller.

### Changed

- **Discord's "went live" for TikTok** is sent when you press Start
  Streaming, not when the stream key is made. A chat that reconnects
  mid-stream no longer announces it again.
- **Chat and leaderboard overlays have bigger, sharper text in less space:**
  the text follows the Browser Source's width (about 21 px at the default
  size instead of 13), so a small source stays readable. New leaderboard
  sources are shorter (460×340).
- **Now Playing's answers to chat** queue up instead of replacing each other,
  so a busy chat doesn't lose them.

## 1.8.2

### New

- **Sign in to TikTok** on your Ignite server's website (Account → TikTok):
  scan a QR code with the TikTok app on Euler Stream's page. Your TikTok
  password never reaches Ignite, and you can sign out on the website at any
  time.
- **Song requests answered in TikTok chat**, as you: "added", refused (and
  why), skipped, what's playing. Turn it on in File → Preferences → Chat
  platforms. At most one message every 3 seconds, so TikTok doesn't treat
  your account as a spammer.
- **Moderate your TikTok LIVE from Ignite:** the Viewers tab's TikTok button
  makes a viewer a moderator (or not), mutes them (30 seconds, 5 minutes or
  the rest of the LIVE), or kicks them out, and lets them back in. It works
  for viewers who've chatted, liked, gifted or joined since Ignite started.
  The button shows once your Ignite server's Euler Stream plan includes
  moderation (Euler's Webcast Premium add-on).

## 1.8.1

### Fixed

- **TikTok chat across reconnects.** When TikTok drops the connection,
  which happens now and then during a LIVE, the comments said while it was
  down now come through once Ignite reconnects, instead of being thrown
  away. Comments already shown aren't shown twice.
- **TikTok comments in a quiet chat** reach Ignite right away through the
  Ignite server, instead of waiting for the next like or join.
- **A PC clock that runs fast** no longer makes Ignite skip TikTok comments.
- **Songs that won't play outside YouTube** ("only on YouTube", removed, or
  a player error): for a `!sr song - artist` request, Ignite now tries up
  to two other versions of the same song before skipping it.

### Removed

- **Connect YouTube Music** (the pasted cookie) is gone, and a saved cookie
  is deleted from the keychain. Song requests, autoplay and public playlist
  links work as before.

## 1.8.0

### New

- **Commands overlay.** One overlay that lists every chat command viewers
  can use: song requests, points (with their price), text to speech and
  your action rules' commands, as you've named them, plus how to play while
  a game runs. Add it from the Overlays tab like the others.
- **An Update button in the status bar.** It shows what an update is doing
  (with the download's progress) and takes you to the next step in one
  click: check, download, or restart into the new version. **What's New**
  (Help menu, or the update banner) shows the release notes in Ignite.
- **Ignite as a Flatpak** for Linux, from Ignite's own Flatpak repository: it
  updates with the Update button, or like any other Flatpak.
- **The Ignite server's home page.** The server's address now opens a page
  to download Ignite for Windows, Linux and Android (or add it to an
  iPhone's Home Screen). The control panel moved to `/control/`; old links
  and bookmarks still lead there.

### Changed

- **Everything goes through the Ignite server.** Ignite checks for updates
  there first (GitHub only if the server doesn't answer), the Android app
  opens `/control/app`, and the Flatpak updates from the server's
  `/flatpak/`. The files themselves still come from GitHub, checked against
  each release's checksums.

- **Every copy of Ignite updates itself.** The Windows zip and the Linux
  tar.gz now download, check and install updates like the installer and the
  AppImage do, instead of sending you to the download page.

## 1.7.0

### New

- **Sign in to Ignite.** File → Preferences → Server → **Sign In…** opens
  the Ignite website with a short code: log in there with a password or
  Discord, check the code matches, and approve. No more copying a device
  token. Each signed-in PC is listed on the website under Account, where you
  can sign it out; **Sign Out** in Ignite signs it out there too.
- **TikTok chat through the Ignite server.** Once you're signed in, Ignite
  gets TikTok chat, gifts, likes, follows, shares, joins and viewer counts
  from the Ignite server (through Euler Stream) instead of running its own
  TikTok connection. If the server can't take it right now, Ignite connects
  to TikTok itself as before.
- **More of Ignite in the web dashboard.** With remote control on, the Ignite
  website's dashboard now has Viewers, Actions, Games, Overlays, Streams and
  Settings next to Stream and Music: turn rules on and off, start games,
  change the overlay theme, see your last streams, and change song request,
  text to speech, OBS, moderation and panic settings from any browser. On a
  phone it shows one panel at a time.
- **Ignite on your phone.** An Android app (`Ignite-<version>.apk` on the
  release page) and, on iPhone, the dashboard on your Home Screen (Safari →
  Share → Add to Home Screen): a remote for Ignite on your PC, through the
  Ignite server. It opens full screen, starts fast, and says so when your
  phone is offline.

### Faster

- **Busy LIVEs don't make chat fall behind any more.** Each new chat line
  made the chat panel measure every line again, so the more chat there was,
  the slower Ignite got: about 90 events a second at most, and a big LIVE
  sends more than that in likes and joins alone, so chat ran further and
  further behind. Lines are now measured once and the panel scrolls once per
  batch: about 5,600 to 8,600 events a second with the main window, the
  overlays and the leaderboards running. The leaderboards also skip
  re-sorting when an event can't change them, and the overlays and the
  server send each message to all their pages without re-encoding it for
  each.

### Fixed

- **Running Ignite from source on Python 3.15 works.** Anything it did in
  the background (saving viewer stats, song search, OBS, the server) failed
  with "'lazy_import' object is not callable".

## 1.6.5

### Changed

- **Ignite always uses the main Ignite server.** Hosted links, remote
  control and settings sync now always go through the official Ignite
  server, and Preferences → Server shows its address read-only. If you had
  set a different server, Ignite switches over on its next start: turn
  Hosted links on again (API tab) to get your new links, then paste them
  into OBS or your streaming app in place of the old ones.

## 1.6.4

### Fixed

- **Streamlabs sign-in opens your browser on Linux again.** On some Linux
  systems (for example Bazzite or Fedora with GNOME, where Firefox is a
  Flatpak), clicking Sign In did nothing: the AppImage and tar.gz builds
  passed their own bundled libraries to the system's link opener, which
  crashed before reaching a browser. Ignite now starts the browser with your
  system's own settings. If no browser opens anyway, it shows the sign-in
  link with a Copy Link button, and you can paste it into any browser on the
  same computer. The other buttons that open links or folders work again too.

## 1.6.3

### Fixed

- **Ignite servers behind Cloudflare work again.** Ignite's requests to an
  Ignite server (checking the connection, turning on hosted links, the links
  themselves, syncing the stream key) were refused with "Backend returned
  HTTP 403" when the server was behind a Cloudflare Tunnel, because
  Cloudflare blocks Python's default request signature. Ignite now
  identifies itself as Ignite.

## 1.6.2

### New

- **API tab.** A new tab with everything for widgets and other streaming
  apps in one place: hosted links and the API on this PC.
- **Hosted links for every overlay.** API tab → Hosted links → Turn On gives
  each overlay a link, like a TikFinity widget link, to paste into OBS,
  Streamlabs Desktop, TikTok LIVE Studio, Meld or vMix on any PC. There's no
  sign-up: Ignite makes your account when you turn it on. If the server stops
  answering, widgets on this PC switch to Ignite here by themselves, and go
  back once it's working again.
- **API for widgets and other streaming apps.** Your own widgets, Stream Deck
  buttons and bots can use Ignite on this PC: every chat event (comments,
  gifts, follows, likes, shares, joins, viewer counts) and Ignite's live state
  over a WebSocket. With the control key they can also run commands: go live,
  switch scenes, save clips, control the music, show alerts, use text to
  speech and Panic. The full reference is in [docs/API.md](docs/API.md).
- **Click-through pop-out chat.** When you lock the pop-out chat, clicks now go
  straight through it to your game. Unlock it from Chat → Lock Pop-out Chat or
  the tray icon's menu.
- **Chat text size.** Make the chat text bigger or smaller with the
  **A− / A+** buttons over the chat, or with Ctrl + mouse wheel. The pop-out
  has its own size in its menu. Both sizes are remembered.

### Changed

- **Less text on screen.** Long explanations now sit behind a **?** at the
  end of their section: hover over it or click it to read them.
- **No emoji.** The seasonal overlay themes no longer put emoji in their
  headings.

### Fixed

- **Autoplay's Start from now changes the artist.** If chat had ever
  requested a song (requests are remembered between streams), autoplay kept
  following those requests and ignored a new **Start from**. Now a new artist
  plays from the next song on, until chat requests something else.
- **Only one Ignite at a time.** Clicking Ignite in the taskbar, the Start
  menu or a shortcut while it's already running now brings the open window
  forward, even from the tray. Before, it started a second copy that fought the
  first one over chat and the overlays.
- **The chat panel shrinks with the window again.** It used to stay at a fixed
  width when the window was made smaller.

## 1.6.1

### New

- **Gift combos flood the chat.** Every tick of a TikTok gift combo now shows
  up in chat (Rose ×1, ×2, ×3…) and fades away after a few seconds. The combo
  still counts once, at its total, for points, goals, leaderboards, action
  rules, text to speech, Discord and gift alerts.
- **"Joined" lines in chat.** When someone joins, "*name* joined" appears in
  chat and fades away. You can turn them off with the new **Joins** filter.
  The viewers Twitch lists when chat first connects only go to the Viewers
  tab, so you don't get hundreds of "joined" lines at once.
- **Clear All Chats.** Find it in the Chat menu, on the Chat panel and in the
  pop-out's ☰ menu. It empties the chat panel, the pop-out chat and the chat
  overlay in OBS. Chat on TikTok, Twitch and YouTube themselves isn't
  touched.
- **Update While Live (experimental).** Change your TikTok title or category
  in the middle of a stream. Turn it on in Preferences → Advanced, then use
  **Update While Live…** on the Stream tab. TikTok can't change a LIVE that's
  already running, so Ignite gets a new key with the new title and category,
  puts it on your OBS output and restarts the LIVE. Viewers see the LIVE end
  and a new one start, and some may not follow. In Ignite it stays one stream:
  goals, points, leaderboards, the stream report and recording carry on. This
  uses Streamlabs' private API, so it may stop working without notice.
- **Music from the web dashboard.** With remote control on and no Now Playing
  overlay open in OBS, a dashboard tab can play the song requests.
- **New chat overlay options:** `&joins=0` hides "joined" lines, and
  `&eventfade=10` sets how many seconds gift and "joined" lines stay (the
  default is 6).
- **Simulator:** a **Gift combo** button, to try the gift flood without going
  live.

### Fixed

- Twitch, YouTube and TikTok chat, the Discord bridge, TikTok voices and
  remote control could fail with `CERTIFICATE_VERIFY_FAILED` on some systems,
  notably the Windows build running under Wine. They now trust the same
  certificates as Ignite's update checker.
