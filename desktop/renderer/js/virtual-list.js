// A list that only keeps the rows you can see in the page. For chat and logs: thousands of rows cost the same as a screenful.

/** Which rows to draw: from `first` up to (not including) `last`, with `overscan` extra above and below. */
export function visibleRange({ scrollTop, viewport, rowHeight, count, overscan = 6 }) {
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const last = Math.min(count, Math.ceil((scrollTop + viewport) / rowHeight) + overscan);
  return { first, last };
}

export function atBottom({ scrollTop, viewport, total }, slack = 24) {
  return total - (scrollTop + viewport) <= slack;
}

/**
 * Mounts a virtual list into `container` (which must scroll). `renderRow(item, index)` returns an element.
 * Follows new rows while the reader is at the bottom; once they scroll up, it stays put and `onAway(true)` fires.
 */
export function createVirtualList(container, { rowHeight, renderRow, onAway = () => {} }) {
  const spacer = document.createElement('div');
  spacer.className = 'spacer';
  const rows = document.createElement('div');
  rows.className = 'rows';
  container.append(spacer, rows);
  let items = [];
  let pinned = true;
  let frame = 0;

  function draw() {
    frame = 0;
    const range = visibleRange({ scrollTop: container.scrollTop, viewport: container.clientHeight, rowHeight, count: items.length });
    spacer.style.height = `${items.length * rowHeight}px`;
    rows.style.transform = `translateY(${range.first * rowHeight}px)`;
    const fragment = document.createDocumentFragment();
    for (let i = range.first; i < range.last; i += 1) fragment.append(renderRow(items[i], i));
    rows.replaceChildren(fragment);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function onScroll() {
    const nowPinned = atBottom({ scrollTop: container.scrollTop, viewport: container.clientHeight, total: items.length * rowHeight });
    if (nowPinned !== pinned) {
      pinned = nowPinned;
      onAway(!pinned);
    }
    schedule();
  }

  container.addEventListener('scroll', onScroll, { passive: true });
  const resize = new ResizeObserver(schedule);
  resize.observe(container);

  return {
    setItems(next) {
      items = next;
      if (pinned) container.scrollTop = items.length * rowHeight;
      schedule();
    },
    toBottom() {
      pinned = true;
      onAway(false);
      container.scrollTop = items.length * rowHeight;
      schedule();
    },
    destroy() {
      cancelAnimationFrame(frame);
      container.removeEventListener('scroll', onScroll);
      resize.disconnect();
      spacer.remove();
      rows.remove();
    },
  };
}
