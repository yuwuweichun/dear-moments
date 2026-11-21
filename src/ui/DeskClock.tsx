import { useEffect, useState } from 'react'

import { toLocalDate } from '../domain/daily-entry'

const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const weekdayFormat = new Intl.DateTimeFormat('zh-CN', { weekday: 'long' })
const minute = 60_000

export function DeskClock() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer: number

    function tick() {
      const current = new Date()
      setNow(current)
      timer = window.setTimeout(tick, minute - (current.getTime() % minute))
    }

    tick()
    return () => window.clearTimeout(timer)
  }, [])

  const date = toLocalDate(now)
  const time = timeFormat.format(now)

  return (
    <time className="desk-time-hud" dateTime={`${date}T${time}`}>
      <span className="desk-time-hud__time">{time}</span>
      <span className="desk-time-hud__date">
        <span>{date.replaceAll('-', '.')}</span>
        <span className="desk-time-hud__weekday">{weekdayFormat.format(now)}</span>
      </span>
    </time>
  )
}
