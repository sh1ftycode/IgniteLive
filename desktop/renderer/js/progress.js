// "Before you go live": every item is worked out from what Ignite knows, or from what you have opened yourself.

/** The five checks shown on the Overview. `checks` holds the pages you have looked at: { overlays, alerts }. */
export function checklist(state, checks = {}) {
  return [
    { id: 'obs', text: 'OBS Connected', done: !!(state.obs && state.obs.connected), page: 'integrations' },
    { id: 'key', text: 'Stream Key Set', done: !!(state.key && state.key.present), page: 'stream' },
    { id: 'overlays', text: 'Check Your Overlays', done: !!checks.overlays, page: 'overlays' },
    { id: 'alerts', text: 'Review Your Alerts', done: !!checks.alerts, page: 'alerts' },
    { id: 'title', text: 'Update Your Stream Title', done: !!(state.settings && state.settings.stream_title), page: 'stream' },
  ];
}

/** The sidebar's Setup Guide: those five, plus having a channel at all. */
export function guideProgress(state, checks = {}) {
  const hasChannel = Object.values(state.platforms || {}).some((p) => p.channel);
  const items = [hasChannel, ...checklist(state, checks).map((i) => i.done)];
  return { done: items.filter(Boolean).length, total: items.length };
}
