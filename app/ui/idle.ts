// Work got ready ahead of time in small pieces, while the page has nothing else to do, so that what needs it
// later (the search's first letter, the study panel's similar verses) doesn't freeze a phone while it's made.

/** Runs `steps` to their end between frames, a few ms at a time. */
export function whenIdle(steps: Iterator<void>): void {
  requestIdleCallback((deadline) => {
    do if (steps.next().done) return;
    while (deadline.timeRemaining() > 4);
    whenIdle(steps);
  });
}
