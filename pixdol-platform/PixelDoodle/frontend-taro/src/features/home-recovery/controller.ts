export interface HomeLayoutResult { root: boolean; cards: number; tab: boolean }
interface RecoveryOptions {
  alreadyRebuilt?: boolean
  inspect: (done: (result: HomeLayoutResult) => void) => void
  rebuild: () => void
  fail: () => void
  record: (event: string, result: HomeLayoutResult | undefined, recovery: number) => void
}

// A visible cycle owns one rebuild and a hard deadline, including stalled native queries.
export function startHomeRecovery(options: RecoveryOptions) {
  let active = true
  let recovery = options.alreadyRebuilt ? 1 : 0
  let checkTimer: ReturnType<typeof setTimeout>
  const stop = () => { active = false; clearTimeout(checkTimer); clearTimeout(deadline) }
  const deadline = setTimeout(() => {
    if (!active) return
    options.record('home-recovery-failed', undefined, recovery)
    stop()
    options.fail()
  }, 2000)
  const check = () => {
    if (!active) return
    options.inspect(result => {
      if (!active) return
      options.record('home-layout', result, recovery)
      if (result.root && result.cards === 4 && result.tab) {
        options.record('home-ready', result, recovery)
        stop()
      } else if (recovery === 0) {
        recovery = 1
        options.record('home-rebuild', result, recovery)
        options.rebuild()
        checkTimer = setTimeout(check, 100)
      } else {
        checkTimer = setTimeout(check, 200)
      }
    })
  }
  checkTimer = setTimeout(check, 50)
  return stop
}
