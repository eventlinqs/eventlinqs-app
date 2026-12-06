import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DateControl } from '@/components/admin/ui/date-control'

/*
 * THE ONE DATE CONTROL ON A LIST PAGE (section 11 (d)): a list shows all dates until a period is chosen, so the control
 * offers "All dates"; every link names its period in full (on a list page an empty address means all dates, never
 * today) and keeps the page's own filters, such as the search.
 */
vi.mock('next/link', () => ({
  default: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const TODAY = '2026-12-07'
const href = (name: RegExp | string) => screen.getByRole('link', { name }).getAttribute('href')

describe('the date control on a list page', () => {
  it('all dates chosen: "All dates" is pressed, there is no previous or next, and each preset keeps the search', () => {
    render(<DateControl path="/admin/orders" period={{ kind: 'day', from: TODAY, to: TODAY, today: TODAY }} allDates="selected" keep={{ q: 'abc' }} />)
    expect(screen.getByRole('link', { name: 'All dates' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('link', { name: /^Previous/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /^Next/ })).toBeNull()
    expect(screen.getByText('All dates', { selector: '[data-period-label]' })).toBeTruthy()
    expect(href('Today')).toBe('/admin/orders?period=day&date=2026-12-07&q=abc')
    expect(href('Month')).toBe('/admin/orders?period=month&date=2026-12-01&q=abc')
    expect(href('All dates')).toBe('/admin/orders?q=abc')
  })

  it("a day chosen: previous and next name their day in full, today's included, and keep the search", () => {
    render(<DateControl path="/admin/orders" period={{ kind: 'day', from: '2026-12-08', to: '2026-12-08', today: '2026-12-08' }} allDates="offered" keep={{ q: 'abc' }} />)
    expect(screen.getByRole('link', { name: 'All dates' }).getAttribute('aria-pressed')).toBe('false')
    expect(href(/^Previous/)).toBe('/admin/orders?period=day&date=2026-12-07&q=abc')
    expect(href('Today')).toBe('/admin/orders?period=day&date=2026-12-08&q=abc')
    expect(href('All dates')).toBe('/admin/orders?q=abc')
  })

  it('without allDates, the summary pages keep their addresses exactly as before', () => {
    render(<DateControl path="/admin/today" period={{ kind: 'day', from: TODAY, to: TODAY, today: TODAY }} />)
    expect(href('Today')).toBe('/admin/today')
    expect(screen.queryByRole('link', { name: 'All dates' })).toBeNull()
  })
})
