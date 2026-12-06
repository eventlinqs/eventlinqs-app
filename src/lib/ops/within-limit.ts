/**
 * A TURN THAT CANNOT OUTLIVE ITS FUNCTION UNRECORDED (lessons register row 172, 6 December 2026). The platform stops a
 * function at its maximum duration and no line after that runs, so a run that writes its record only at its end is
 * silent when it overruns: on production the collection run of 04:25 UTC that day read six sources and wrote no row at
 * all. The work is raced against a limit set inside the function's time: done by then, its value; not done, the caller
 * writes its own record at once, while the function still lives. The timer never outlives the race.
 */
export type WithinLimit<T> = { readonly done: true; readonly value: T } | { readonly done: false }

export async function withinLimit<T>(work: Promise<T>, msLeft: number): Promise<WithinLimit<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<WithinLimit<T>>((resolve) => {
    timer = setTimeout(() => resolve({ done: false }), Math.max(0, msLeft))
  })
  try {
    return await Promise.race([work.then((value): WithinLimit<T> => ({ done: true, value })), limit])
  } finally {
    clearTimeout(timer)
  }
}
