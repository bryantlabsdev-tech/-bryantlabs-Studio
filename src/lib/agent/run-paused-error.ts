/** Run paused for later — not a build or task failure. */
export class RunPausedForLaterError extends Error {
  constructor(message = 'Run paused — resume when ready') {
    super(message)
    this.name = 'RunPausedForLaterError'
  }
}
