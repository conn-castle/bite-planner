import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { OrderSession } from './lock'
import { ListStep } from './ListStep'
import { FinishShopping } from './FinishShopping'
import { describe, expect, it, vi } from 'vitest'
import type { GroceryOrder, Job, ShoppingItem } from '../../lib/api/types'
import { stepShown } from './steps'

const batch: Job = {
  id: 'batch',
  meal_id: null, started_at: null, finished_at: null, kind: 'generate_meals',
  status: 'succeeded',
  error: null,
  requested_by: { user_id: 'me', name: 'Nick' },
  created_at: '2026-09-24T09:00:00Z',
  meals: [{ id: 'tacos', name: 'Tacos', description: null, active_time_minutes: 20, total_time_minutes: 30, revision: 0, ingredient_count: 2, rating: null, picture: null }],
}
const order = (fields: Partial<GroceryOrder>): GroceryOrder => ({
  book_state: null,
  book_on: null,
  booking: null,
  book_issue: null, can_confirm_absent: false,
  id: 'draft',
  number: 4,
  status: 'draft',
  created_by: { user_id: 'me', name: 'Nick' },
  created_at: '2026-09-24T09:00:00Z',
  target_date: '2026-09-27',
  decide_by_date: '2026-09-26',
  reminders_start_date: null,
  earliest_delivery_date: '2026-09-25',
  delivery_time_zone: 'America/New_York',
  delivery_date: null,
  delivery_by: null,
  next_delivery_date: null,
  recipe_changes: [], recipes_editable: true, reached_step: 'pick',
  jobs: [batch],
  picks: [{ meal_id: 'tacos', servings: 4 }],
  lock: null,
  shopping_list: null,
  quote: null,

  ...fields,
})
const onions: ShoppingItem = {
  id: 'onions',
  name: 'yellow onions',
  quantity: 2,
  recipe_quantity: 2,
  unit: null,
  aisle: 'produce',
  meal_ids: ['tacos'],
  on_hand: false,
  removed: false,
  product: {
    product_id: '17499438',
    name: 'Wegmans Onions, Yellow',
    size: '2 lb',
    price_cents: 229,
    price_per_lb_cents: null,
    estimated_lb: null,
    image_url: null,
    bought_before: true,
    count: 1,
  },
  alternatives: [],
  more_alternatives_query: null,
  more_alternatives: [],
  no_alternatives_reason: null,
  not_found: false,
  skippable_reason: null,
}
const list = (current: boolean) => ({
  job: { ...batch, id: 'build', kind: 'build_list' as const },
  current,
  source_current: current,
  shop: { ...batch, id: 'shop', kind: 'shop' as const },
  shop_current: true,
  address_problem: null,
  store: 'Wegmans',
  items: [onions],
})

describe('stepShown', () => {
  it('resumes an in-person trip without entering delivery or triggering a quote', () => {
    const trip = order({ shopping_list: list(true), reached_step: 'review', in_person: true })
    expect(stepShown(trip, undefined)).toBe('list')
    expect(stepShown(trip, 'delivery')).toBe('list')
  })

  it('shows the step the member is at when the order supports it', () => {
    const ready = order({ shopping_list: list(true) })
    for (const step of ['pick', 'servings', 'list', 'delivery', 'next', 'review'] as const) {
      expect(stepShown(ready, step)).toBe(step)
    }
  })

  it("opens where the order's flow got to, and shows the step the member goes to after", () => {
    const reviewed = order({ shopping_list: list(true), reached_step: 'review' })
    expect(stepShown(reviewed, undefined)).toBe('review')
    expect(stepShown(reviewed, 'servings')).toBe('servings')
    expect(stepShown(order({ shopping_list: list(true) }), undefined)).toBe('pick')
  })

  it('opens as far as the order allows when it no longer supports the step its flow got to', () => {
    // The picks changed after the list was made: their list is next.
    expect(stepShown(order({ shopping_list: list(false), reached_step: 'review' }), undefined)).toBe('list')
    expect(stepShown(order({ picks: [], reached_step: 'review' }), undefined)).toBe('pick')
    // Everything on the list was taken off since.
    const emptied = { ...list(true), items: [{ ...onions, removed: true }] }
    expect(stepShown(order({ shopping_list: emptied, reached_step: 'review' }), undefined)).toBe('list')
  })

  it('goes back to picking when there is nothing picked', () => {
    expect(stepShown(order({ picks: [] }), 'review')).toBe('pick')
  })

  it('goes back to the delivery date when there is none (the first order)', () => {
    const first = order({ target_date: null, shopping_list: list(true) })
    expect(stepShown(first, 'next')).toBe('delivery')
    expect(stepShown(first, 'review')).toBe('delivery')
  })

  it('keeps the steps after the list for a list made for the picks now and shopped: the list waits otherwise', () => {
    for (const step of ['delivery', 'next', 'review'] as const) {
      expect(stepShown(order({ shopping_list: null }), step)).toBe('list')
      expect(stepShown(order({ shopping_list: list(false) }), step)).toBe('list')
      expect(stepShown(order({ shopping_list: { ...list(true), shop: null } }), step)).toBe('list')
    }
  })
})

vi.mock('../../lib/auth/neonAuth', () => ({ neonAuth: {} }))
vi.mock('../../lib/log', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../notifications/notifications', () => ({ useNotifiedOfJob: vi.fn() }))
vi.mock('../settings/settings', () => ({ useHousehold: () => ({ shown: { decide_by_offset_days: 1 } }) }))

it('offers Finish with an unmatched ingredient and lists exactly what will be skipped', () => {
  const items = [
    { ...onions, checked: true },
    { ...onions, id: 'lime', name: 'Limes', not_found: true, product: null },
  ]
  const trip = order({ in_person: true, shopping_list: { ...list(true), items } })
  const actions = { onBack: vi.fn(), onClose: vi.fn() }
  const screen = (finish: boolean) => renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <OrderSession value="phone">
        {finish ? <FinishShopping {...actions} order={trip} shopId="shop" items={items} /> :
          <ListStep {...actions} order={trip} onShowProducts={vi.fn()} onOpenProduct={vi.fn()} onOpenMeal={vi.fn()} onNext={vi.fn()} />}
      </OrderSession>
    </QueryClientProvider>,
  )
  const shopping = screen(false)
  expect(shopping).toContain('aria-checked="true"')
  expect(shopping).toContain('Wegmans Onions, Yellow')
  expect(shopping).toContain('No match')
  expect(shopping).toContain('1 of 2 checked')
  expect(shopping).toContain('>Finish</button>')
  const finish = screen(true)
  expect(finish).toContain('1 item will be skipped')
  expect(finish).toContain('Limes')
  expect(finish).not.toContain('yellow onions')
  expect(finish).toContain('Next order date')
  expect(finish).toContain('>Confirm</button>')
})

it.each([
  { meal_ids: [], opens: null, label: null },
  { meal_ids: ['tacos'], opens: 'yellow onions: open Tacos', label: 'Tacos' },
  { meal_ids: ['tacos', 'curry'], opens: 'yellow onions: choose from 2 recipes', label: '2 recipes' },
])('opens the recipes of a trip item used by $meal_ids.length recipes from the item, checking it off with its circle', ({ meal_ids, opens, label }) => {
  const curry = { ...batch.meals[0], id: 'curry', name: 'Curry' }
  const trip = order({
    in_person: true,
    jobs: [{ ...batch, meals: [...batch.meals, curry] }],
    picks: [{ meal_id: 'tacos', servings: 4 }, { meal_id: 'curry', servings: 2 }],
    shopping_list: { ...list(true), items: [{ ...onions, meal_ids }] },
  })
  const shopping = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <OrderSession value="phone">
        <ListStep order={trip} onBack={vi.fn()} onClose={vi.fn()} onShowProducts={vi.fn()} onOpenProduct={vi.fn()} onOpenMeal={vi.fn()} onNext={vi.fn()} />
      </OrderSession>
    </QueryClientProvider>,
  )
  const checkbox = shopping.match(/<button[^>]*role="checkbox"[^>]*>/g) ?? []
  expect(checkbox).toHaveLength(1)
  if (opens) {
    // The circle alone is the checkbox; the item itself opens the recipe.
    expect(checkbox[0]).toContain('aria-label="yellow onions"')
    expect(shopping).toContain(`aria-label="${opens}"`)
    expect(shopping).toContain(`>${label}</span>`)
  } else {
    // The whole row stays the checkbox.
    expect(checkbox[0]).not.toContain('aria-label')
    expect(shopping).not.toContain('yellow onions:')
  }
})
