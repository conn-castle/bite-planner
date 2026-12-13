import { describe, expect, it } from 'vitest'
import type { GroceryOrder, Product } from '../../lib/api/types'
import { applyEdits, isOrderEdit } from './edits'

const YELLOW: Product = {
  product_id: 'yellow',
  name: 'Wegmans Onions, Yellow',
  size: '2 lb',
  price_cents: 229,
  price_per_lb_cents: null,
  estimated_lb: null,
  image_url: 'https://example.test/yellow.jpg',
  bought_before: true,
  count: 1,
}
const SWEET: Product = { ...YELLOW, product_id: 'sweet', name: 'Sweet Onions', image_url: 'https://example.test/sweet.jpg', count: 2 }

const order: GroceryOrder = {
  book_state: null,
  book_on: null,
  booking: null,
  book_issue: null, can_confirm_absent: false,
  id: 'order-2',
  number: 2,
  status: 'draft',
  created_by: { user_id: 'sam', name: 'Sam' },
  created_at: '2026-09-25T12:00:00Z',
  target_date: '2026-09-29',
  decide_by_date: '2026-09-28',
  reminders_start_date: null,
  earliest_delivery_date: '2026-09-26',
  delivery_time_zone: 'America/New_York',
  delivery_date: '2026-09-29',
  delivery_by: null,
  next_delivery_date: '2026-10-02',
  recipe_changes: [], recipes_editable: true, reached_step: 'pick',
  jobs: [],
  picks: [{ meal_id: 'tacos', servings: 4 }],
  lock: null,
  shopping_list: null,
  quote: null,

}

const picked = (shown: GroceryOrder) => shown.picks.map((pick) => pick.meal_id)

describe('applyEdits', () => {
  it('shows the order as the server has it when nothing is being saved', () => {
    expect(applyEdits(order, [])).toBe(order)
  })

  it('shows picks and dates still being saved', () => {
    const shown = applyEdits(order, [
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'soup', picked: true, servings: 4 },
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'tacos', picked: false },
      { kind: 'dates', session: 'phone', orderId: 'order-2', dates: { delivery_date: '2026-09-30', delivery_by: '15:00:00', next_delivery_date: null } },
    ])
    expect(picked(shown)).toEqual(['soup'])
    expect(shown.delivery_date).toBe('2026-09-30')
    expect(shown.delivery_by).toBe('15:00:00')
    expect(shown.next_delivery_date).toBeNull()
  })

  it('lets the latest change to a meal win, whatever came before', () => {
    const shown = applyEdits(order, [
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'soup', picked: true, servings: 4 },
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'soup', picked: false },
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'soup', picked: true, servings: 4 },
    ])
    expect(picked(shown)).toEqual(['tacos', 'soup'])
  })

  it('shows servings still being saved, and a new pick at the servings it starts at', () => {
    const shown = applyEdits(order, [
      { kind: 'servings', session: 'phone', orderId: 'order-2', mealId: 'tacos', servings: 6 },
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'soup', picked: true, servings: 2 },
    ])
    expect(shown.picks).toEqual([
      { meal_id: 'tacos', servings: 6 },
      { meal_id: 'soup', servings: 2 },
    ])
  })

  it("keeps a pick's servings when it's picked again, and gives a meal that isn't picked none", () => {
    const shown = applyEdits(order, [
      { kind: 'servings', session: 'phone', orderId: 'order-2', mealId: 'tacos', servings: 6 },
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'tacos', picked: true, servings: 4 },
      // Refused by the server (not picked), so not shown either.
      { kind: 'servings', session: 'phone', orderId: 'order-2', mealId: 'soup', servings: 3 },
    ])
    expect(shown.picks).toEqual([{ meal_id: 'tacos', servings: 6 }])
  })

  it('drops servings still being saved when the meal is unpicked', () => {
    const shown = applyEdits(order, [
      { kind: 'servings', session: 'phone', orderId: 'order-2', mealId: 'tacos', servings: 6 },
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'tacos', picked: false },
    ])
    expect(shown.picks).toEqual([])
  })

  it('ignores changes to other orders', () => {
    const shown = applyEdits(order, [{ kind: 'meal', session: 'phone', orderId: 'order-1', mealId: 'soup', picked: true, servings: 4 }])
    expect(picked(shown)).toEqual(['tacos'])
  })

  it('shows a "not for us" mark still being saved, which takes the meal out of the picks', () => {
    const withIdeas: GroceryOrder = {
      ...order,
      jobs: [
        {
          id: 'job',
          meal_id: null, started_at: null, finished_at: null, kind: 'generate_meals',
          status: 'succeeded',
          error: null,
          requested_by: { user_id: 'sam', name: 'Sam' },
          created_at: '2026-09-25T12:00:00Z',
          meals: ['tacos', 'soup'].map((id) => ({
            id,
            name: id,
            description: null,
            active_time_minutes: null,
            total_time_minutes: null,
            revision: 0, ingredient_count: 2,
            picture: null,
            rating: null,
          })),
        },
      ],
    }
    const marked = applyEdits(withIdeas, [{ kind: 'not-for-us', session: 'phone', orderId: 'order-2', mealId: 'tacos', notForUs: true }])
    expect(picked(marked)).toEqual([])
    expect(marked.jobs[0]?.meals.map((meal) => meal.rating)).toEqual(['not_for_us', null])

    // A pick made while the mark is still being saved isn't shown: the server refuses it.
    const pickedAfter = applyEdits(withIdeas, [
      { kind: 'not-for-us', session: 'phone', orderId: 'order-2', mealId: 'soup', notForUs: true },
      { kind: 'meal', session: 'phone', orderId: 'order-2', mealId: 'soup', picked: true, servings: 4 },
    ])
    expect(picked(pickedAfter)).toEqual(['tacos'])

    // Undoing it leaves the meal unpicked, as the server does.
    const undone = applyEdits(marked, [{ kind: 'not-for-us', session: 'phone', orderId: 'order-2', mealId: 'tacos', notForUs: false }])
    expect(picked(undone)).toEqual([])
    expect(undone.jobs[0]?.meals.map((meal) => meal.rating)).toEqual([null, null])
  })
})

describe('changes to the shopping list', () => {
  const listed: GroceryOrder = {
    ...order,
    shopping_list: {
      job: {
        id: 'build',
        meal_id: null, started_at: null, finished_at: null, kind: 'build_list',
        status: 'succeeded',
        error: null,
        requested_by: { user_id: 'sam', name: 'Sam' },
        created_at: '2026-09-25T12:00:00Z',
        meals: [],
      },
      current: true,
      source_current: true,
      shop: null,
      shop_current: false,
      address_problem: null,
      store: 'Wegmans',
      items: [
        { id: 'onions', name: 'onions', quantity: 2, recipe_quantity: 2, unit: null, aisle: 'produce', meal_ids: [], on_hand: false, removed: false, product: YELLOW, alternatives: [SWEET], more_alternatives_query: null, more_alternatives: [], no_alternatives_reason: null, not_found: false, skippable_reason: null },
        { id: 'beef', name: 'ground beef', quantity: 1, recipe_quantity: 1, unit: 'lb', aisle: 'meat_seafood', meal_ids: [], on_hand: false, removed: false, product: null, alternatives: [], more_alternatives_query: null, more_alternatives: [], no_alternatives_reason: null, not_found: false, skippable_reason: null },
      ],
    },
  }

  it('shows items taken off while they are saved', () => {
    const shown = applyEdits(listed, [{ kind: 'item', session: 'phone', orderId: 'order-2', itemId: 'onions', removed: true }])
    expect(shown.shopping_list?.items.map((item) => [item.id, item.removed])).toEqual([
      ['onions', true],
      ['beef', false],
    ])
  })

  it('shows a product switched to an alternative, the old one now an alternative, and a new count', () => {
    const [onions] = applyEdits(listed, [
      { kind: 'item', session: 'phone', orderId: 'order-2', itemId: 'onions', alternative: 'sweet' },
      { kind: 'item', session: 'phone', orderId: 'order-2', itemId: 'onions', count: 3 },
    ]).shopping_list?.items ?? []
    expect(onions.product).toEqual({ ...SWEET, count: 3 })
    expect(onions.alternatives.map((product) => product.product_id)).toEqual(['yellow'])
  })

  it('shows a saved broad choice immediately, preserves curated options, and lets the old choice return', () => {
    const red: Product = { ...SWEET, product_id: 'red', name: 'Red onions', image_url: null, count: 3 }
    const withMore: GroceryOrder = {
      ...listed,
      shopping_list: listed.shopping_list && {
        ...listed.shopping_list,
        items: listed.shopping_list.items.map((item) => ({
          ...item, more_alternatives_query: 'onions', more_alternatives: [red, YELLOW],
        })),
      },
    }
    const switched = applyEdits(withMore, [{ kind: 'item', session: 'phone', orderId: 'order-2', itemId: 'onions', alternative: 'red' }])
    const onions = switched.shopping_list?.items[0]
    expect(onions?.product).toEqual(red)
    expect(onions?.alternatives).toEqual([SWEET])
    expect(onions?.more_alternatives).toEqual([YELLOW])
    const restored = applyEdits(switched, [{ kind: 'item', session: 'phone', orderId: 'order-2', itemId: 'onions', alternative: 'yellow' }])
    expect(restored.shopping_list?.items[0].product).toEqual(YELLOW)
    expect(restored.shopping_list?.items[0].alternatives).toEqual([SWEET])
  })

  it('keeps the saved product details when a pending switch is already reflected in a refetch', () => {
    const refreshed = {
      ...listed,
      shopping_list: listed.shopping_list && {
        ...listed.shopping_list,
        items: listed.shopping_list.items.map((item) => item.id === 'onions' ? {
          ...item, product: SWEET, alternatives: [YELLOW], more_alternatives_query: 'onions',
          more_alternatives: [{ ...SWEET, name: 'Onions', image_url: null, count: 1 }],
        } : item),
      },
    }
    const shown = applyEdits(refreshed, [{ kind: 'item', session: 'phone', orderId: 'order-2', itemId: 'onions', alternative: 'sweet' }])
    expect(shown.shopping_list?.items[0]).toEqual(refreshed.shopping_list?.items[0])
  })

  it('is recognized as a change to the order', () => {
    expect(isOrderEdit({ kind: 'item', session: 's', orderId: 'o', itemId: 'i', removed: true })).toBe(true)
    expect(isOrderEdit({ kind: 'item', session: 's', orderId: 'o', itemId: 'i', count: 2 })).toBe(true)
    expect(isOrderEdit({ kind: 'item', session: 's', orderId: 'o', itemId: 'i', alternative: '3371870' })).toBe(true)
    expect(isOrderEdit({ kind: 'item', session: 's', orderId: 'o', itemId: 'i', count: 1.5 })).toBe(false)
    expect(isOrderEdit({ kind: 'item', session: 's', orderId: 'o', itemId: 'i', count: 0 })).toBe(false)
  })
})

describe('isOrderEdit', () => {
  it('recognizes a pick, an unpick, servings, a "not for us" mark, and a change of dates', () => {
    expect(isOrderEdit({ kind: 'meal', session: 's', orderId: 'o', mealId: 'm', picked: true, servings: 4 })).toBe(true)
    expect(isOrderEdit({ kind: 'meal', session: 's', orderId: 'o', mealId: 'm', picked: false })).toBe(true)
    expect(isOrderEdit({ kind: 'servings', session: 's', orderId: 'o', mealId: 'm', servings: 6 })).toBe(true)
    expect(isOrderEdit({ kind: 'not-for-us', session: 's', orderId: 'o', mealId: 'm', notForUs: false })).toBe(true)
    expect(
      isOrderEdit({
        kind: 'dates',
        session: 's',
        orderId: 'o',
        dates: { delivery_date: '2026-09-30', delivery_by: '15:00:00', next_delivery_date: null },
      }),
    ).toBe(true)
    // Saved before there was a delivery time: not a change this app can show.
    expect(isOrderEdit({ kind: 'dates', session: 's', orderId: 'o', dates: { delivery_date: '2026-09-30', next_delivery_date: null } })).toBe(false)
  })

  it('rejects anything else a pending mutation may hold', () => {
    expect(isOrderEdit(undefined)).toBe(false)
    expect(isOrderEdit({ orderId: 'o' })).toBe(false)
    // Made outside an ordering session (e.g. saved by an older version of the app).
    expect(isOrderEdit({ orderId: 'o', mealId: 'm', picked: false })).toBe(false)
    expect(isOrderEdit({ orderId: 'o', jobId: 'j' })).toBe(false)
    expect(isOrderEdit({ orderId: 'o', mealId: 'm' })).toBe(false)
    expect(isOrderEdit({ orderId: 'o', mealId: 'm', picked: true })).toBe(false)
    expect(isOrderEdit({ orderId: 'o', mealId: 'm', servings: 'six' })).toBe(false)
    expect(isOrderEdit({ orderId: 'o', dates: { delivery_date: 5 } })).toBe(false)
    expect(isOrderEdit({ kind: 'meal', session: 's', orderId: 'o', mealId: 'm', picked: true })).toBe(false)
    expect(isOrderEdit({ kind: 'servings', session: 's', orderId: 'o', mealId: 'm', servings: 'six' })).toBe(false)
    expect(isOrderEdit({ kind: 'dates', session: 's', orderId: 'o', dates: { delivery_date: 5 } })).toBe(false)
    // Placing the order, made in the same scope as the changes, has dates too.
    const dates = { delivery_date: '2026-09-30', delivery_by: '15:00:00', next_delivery_date: '2026-10-03' }
    expect(isOrderEdit({ session: 's', orderId: 'o', dates, quoteId: 'q' })).toBe(false)
    // Saved by the version before changes had a kind: still sent, but not shown while it is.
    expect(isOrderEdit({ session: 's', orderId: 'o', mealId: 'm', picked: false })).toBe(false)
  })
})
