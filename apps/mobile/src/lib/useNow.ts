import { useEffect, useState } from 'react'
import type { ISODate } from './api/types'
import { localDate } from './dates'

/** The current time, updated every `intervalMs` while the component is mounted. */
export function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

// How often useToday checks whether the phone's calendar day has changed.
const DAY_CHECK_MS = 60_000

/**
 * Today in `timeZone` (or the phone's time zone when omitted), kept current
 * while the component is mounted (so a screen left open moves on at midnight).
 * It re-renders only when the day changes.
 */
export function useToday(timeZone?: string): ISODate {
  const [state, setState] = useState(() => ({ timeZone, day: localDate(new Date(), timeZone) }))
  const day = state.timeZone === timeZone ? state.day : localDate(new Date(), timeZone)
  useEffect(() => {
    const update = () => {
      const next = localDate(new Date(), timeZone)
      setState((current) => (current.timeZone === timeZone && current.day === next ? current : { timeZone, day: next }))
    }
    const timer = setInterval(update, DAY_CHECK_MS)
    return () => clearInterval(timer)
  }, [timeZone])
  return day
}
