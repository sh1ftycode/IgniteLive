# Product ideas

Ideas for Ignite's Electron interface, judged by what they solve, what they cost and whether they slow it down.

## Implemented

- **Before you go live checklist** (Overview). Four steps worked out from the real state (channel added, chat connected,
  OBS connected, stream key made), each with a button to the right page. Nothing is assumed: a step is done only when the
  core says so.
- **Search everywhere, Ctrl+K** (the Search button, any page). Jumps to a page, finds any setting by its plain name and
  takes you to it, and runs common actions (start or stop streaming, panic, reload overlays, clear chat, TikTok access).
- **Chat highlight words** (Live Chat). Messages containing your words get a marked row; remembered between launches.
  Plus platform and gift filters, "jump to latest", and a virtual list that stays light however long a stream runs.
- **Quick actions and panic** (toolbar and Overview). Panic and Resume are always one click away; start/stop, connect
  chats, reload overlays are on the Overview.
- **Stream title and category** (Stream Control), where the stream key provider supports it.
- **Test tools** (Alerts, Overlays): show a test alert, pretend a follow or a gift, send sample data to the overlay you
  are previewing. Test events are the core's existing simulated events: they are not counted in reports or points.
- **Stream history with plain explanations** (Analytics). Last streams, one chart you choose the metric of, and a sentence
  under each metric saying what it counts. Only what Ignite measured; unknown numbers are left out, never shown as zero.
- **Reconnect honesty**. While the core restarts or reconnects, the page dims and says so, so old numbers are never
  mistaken for current ones.
- **Compact sidebar**, keyboard shortcuts (Ctrl+1 to 9 for pages), notification list in the toolbar.
- **A rule editor that reads as a sentence** (Alerts). Every trigger and action from the old interface, with the fields
  for each kind appearing as you pick them, and the placeholders for that trigger shown underneath.
- **Themes with contrast checks** (Themes). A custom theme warns on its tile when its text would be hard to read.
- **OBS tuning in the setup guide**. Ignite looks at this computer and at OBS, suggests settings, and changes only the
  rows you tick. Undo puts back what OBS had before.
- **Stream reports in full** (Analytics). Where viewers dropped off and what was on at the time, how busy chat was during
  each song and game, clips saved, and a copy-to-spreadsheet button.
- **Plain words for platform codes**. Streamlabs' `never_applied` now reads "You have not applied for TikTok LIVE access
  from a computer yet."

## Recommended

- **Stream notes and reminders** and a per-stream "what to say next" list; stored with the interface's preferences.
- **Customizable hotkeys** for quick actions (Electron global shortcuts, with a conflict check).
- **Starting-soon countdown**: a timer overlay page that the core already knows how to serve.
- **Stream presets**: title, category, scene, overlay look saved together, applied in one click.
- **Session timeline**: gifts, follows, song changes and scene changes on one strip under the Analytics chart (the stream
  report already records them per minute).
- **An Electron updater** (`electron-updater`), once the release channel is decided.
- **Contextual tips** on empty pages (Alerts with no rules, Overlays before OBS is connected).

## Future possibilities

- **Community themes and plugins**: the core's theme data is already importable and exportable; a signed theme format and
  a plugin permission model need design first.
- **Webhooks and macros**: chained actions on events, with a visual builder.
- **Phone companion** and **device sync of layouts**: the account and the bridge's event stream are the right base.
- **Moderation review queue**, **viewer insights** (heat maps, top supporters): need data Ignite does not collect today;
  collecting it needs a clear reason and a privacy decision.
- **Customizable dashboard layout** (drag and arrange tiles): worth it only after more pages exist to arrange.
