import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextOrder, PlacedOrder } from '../../lib/api/types'
import { queryKeys } from '../../lib/query/keys'
import { coveringFrom } from './home'
import { OrderPage } from './OrderPage'
import { WeekPage } from './WeekPage'

vi.mock('@ionic/react', () => ({
  useIonAlert: () => [vi.fn()],
  useIonRouter: () => ({ push: vi.fn(), goBack: vi.fn(), canGoBack: () => false }),
  useIonViewDidEnter: vi.fn(),
  useIonViewDidLeave: vi.fn(),
}))
vi.mock('react-router-dom', () => ({
  useParams: () => ({ orderId: 'order-3' }),
}))
vi.mock('../../ui/Page', () => ({
  Page: ({ title, children }: { title: string; children: ReactNode }) => <main data-title={title}>{children}</main>,
  NavPage: ({ title, children }: { title: string; children: ReactNode }) => <main data-title={title}>{children}</main>,
}))
vi.mock('../orders/OrderFlow', () => ({
  OrderFlowModal: () => null,
}))
vi.mock('../../lib/auth/neonAuth', () => ({ neonAuth: {} }))
vi.mock('../../lib/log', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, errorFields: () => ({}) }))
vi.mock('../session/session', () => ({ useSession: () => ({ data: { user: { id: 'me' } } }) }))
vi.mock('../notifications/notifications', () => ({
  awaitIdeas: vi.fn(),
  clearTapped: vi.fn(),
  onTap: () => () => {},
  resolveTap: vi.fn(),
  stopAwaitingIdeas: vi.fn(),
  useYourReminder: () => ({ time: null, off: true }),
}))

const meal = {
  id: 'meal-1',
  name: 'Tacos',
  description: null,
  active_time_minutes: 20,
  total_time_minutes: 30,
  revision: 0,
  ingredient_count: 2,
  rating: null,
  picture: null,
  servings: 2,
}

const next: NextOrder = {
  number: 4,
  target_date: '2026-12-13',
  decide_by_date: '2026-12-12',
  reminders_start_date: null,
  earliest_delivery_date: '2026-12-12',
  delivery_time_zone: 'America/New_York',
  draft: null,
}

function makeOrder(id: string, number: number, inPerson: boolean): PlacedOrder {
  return {
    id,
    number,
    in_person: inPerson,
    book_state: 'booked',
    book_on: '2026-12-08',
    booking: null,
    book_issue: null,
    can_confirm_absent: false,
    placed_at: '2026-12-13T03:30:00Z',
    placed_by: { user_id: 'sam', name: 'Sam' },
    delivery_date: '2026-12-12',
    delivery_by: null,
    next_delivery_date: '2026-12-13',
    meals: [meal],
    shopping_list: [],
  }
}

function clientWith(placed: PlacedOrder[], phoneToday: string): QueryClient {
  const client = new QueryClient()
  client.setQueryData(queryKeys.nextOrder, next)
  client.setQueryData([...queryKeys.placedOrders, coveringFrom(phoneToday)], placed)
  return client
}

beforeEach(() => {
  vi.useFakeTimers()
  // 22:30 on Dec 12 in New York is 04:30 on Dec 13 in Berlin.
  vi.stubEnv('TZ', 'Europe/Berlin')
  vi.setSystemTime(new Date('2026-12-13T03:30:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('WeekPage and OrderPage across time zones', () => {
  it('keeps a just-confirmed one-meal in-person trip on hand on Home and OrderPage when the phone is ahead of the store day', () => {
    const trip = makeOrder('order-3', 3, true)
    const client = clientWith([trip], '2026-12-13')

    const homeHtml = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <WeekPage />
      </QueryClientProvider>,
    )
    expect(homeHtml).toContain('Shopped in person')
    expect(homeHtml).toContain('1 meal on hand')
    expect(homeHtml).toContain('Day 1/1')
    expect(homeHtml).not.toContain('No meals on hand since')

    const orderHtml = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <OrderPage tab={{ href: '/week', backLabel: 'Orders' }} />
      </QueryClientProvider>,
    )
    expect(orderHtml).toContain('1 meal on hand')
    expect(orderHtml).toContain('Day 1/1')
    expect(orderHtml).toContain('by Sam')
    expect(orderHtml).not.toContain('Day 2/1')
  })

  it('still treats a regular delivery whose next delivery is the phone day as finished on Home', () => {
    const delivery = makeOrder('order-3', 3, false)
    const client = clientWith([delivery], '2026-12-13')

    const homeHtml = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <WeekPage />
      </QueryClientProvider>,
    )
    expect(homeHtml).not.toContain('1 meal on hand')
    expect(homeHtml).toContain('No meals on hand since')
  })
})
