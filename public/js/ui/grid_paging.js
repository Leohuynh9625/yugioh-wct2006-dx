// Let the browser scroll the grid until a new wheel event starts at its edge.
export function bindGridPaging(grid, changePage, { fixed = false, blocked, onShiftWheel } = {}) {
  let lastTurn = -Infinity;
  let lastWheel = -Infinity;
  grid.addEventListener("wheel", ev => {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || !ev.deltaY ||
        Math.abs(ev.deltaX) > Math.abs(ev.deltaY) || blocked?.()) return;
    if (ev.shiftKey) {
      onShiftWheel?.(ev);
      return;
    }

    const now = performance.now();
    const gap = now - lastWheel;
    lastWheel = now;
    const direction = Math.sign(ev.deltaY);
    const bottom = grid.scrollHeight - grid.clientHeight;
    if (!fixed && (direction > 0 ? grid.scrollTop < bottom - 1 : grid.scrollTop > 1)) return;

    ev.preventDefault();
    // Ignore momentum at the edge and repeated turns during one continuous gesture.
    if (gap < 75 || now - lastTurn < 300) return;
    if (!changePage(direction)) return;
    lastTurn = now;
    if (!fixed) grid.scrollTop = direction > 0 ? 0 : grid.scrollHeight;
  }, { passive: false });
}
