import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GroceryOrder, Job, NextOrder, PlacedOrder } from '../../lib/api/types'
import { dayCaption, followingOrder, homeCards, homeStrip, onHand, phase, placedTitle, urgency } from './home'

const ME = 'me'
const TODAY = '2026-09-24'

// Time zones are set with vi.stubEnv('TZ', ...), which Node applies at once.
afterEach(() => {
  vi.unstubAllEnvs()
})

function placed(number: number, delivery: string, next: string, placedAt = '2026-09-10T15:00:00Z'): PlacedOrder {
  return {
    book_state: 'booked',
    book_on: '2026-09-20',
    booking: null,
    book_issue: null, can_confirm_absent: false,
    id: `order-${number}`,
    number,
    placed_at: placedAt,
    placed_by: { user_id: 'sam', name: 'Sam' },
    delivery_date: delivery,
    delivery_by: null,
    next_delivery_date: next,
    shopping_list: [],
    meals: [],
  }
}

function nextOrder(
  number: number,
  target: string | null,
  decideBy: string | null,
  draft: GroceryOrder | null = null,
  remindersStart: string | null = null,
): NextOrder {
  return {
    number,
    target_date: target,
    decide_by_date: decideBy,
    reminders_start_date: remindersStart,
    earliest_delivery_date: '2026-09-25',
    delivery_time_zone: 'America/New_York',
    draft,
  }
}

function draft(number: number, jobs: Job[]): GroceryOrder {
  return {
    book_state: null,
    book_on: null,
    booking: null,
    book_issue: null, can_confirm_absent: false,
    id: 'draft',
    number,
    status: 'draft',
    created_by: { user_id: 'sam', name: 'Sam' },
    created_at: '2026-09-23T12:00:00Z',
    target_date: '2026-09-28',
    decide_by_date: '2026-09-27',
    reminders_start_date: null,
    earliest_delivery_date: '2026-09-25',
    delivery_time_zone: 'America/New_York',
    delivery_date: null,
    delivery_by: null,
    next_delivery_date: null,
    recipe_changes: [], recipes_editable: true, reached_step: 'pick',
    jobs,
    picks: [],
    lock: null,
    shopping_list: null,
    quote: null,

  }
}

function job(status: Job['status'], meals: number): Job {
  return {
    id: `job-${status}`,
    meal_id: null, started_at: null, finished_at: null, kind: 'generate_meals',
    status,
    error: null,
    requested_by: { user_id: 'sam', name: 'Sam' },
    created_at: '2026-09-23T12:00:00Z',
    meals: Array.from({ length: meals }, (_, index) => ({
      id: `meal-${index}`,
      name: `Meal ${index}`,
      description: null,
      active_time_minutes: null,
      total_time_minutes: null,
      revision: 0, ingredient_count: 2,
      picture: null,
      rating: null,
    })),
  }
}

describe('phase', () => {
  const order = { delivery_date: '2026-09-26', next_delivery_date: '2026-09-29' }

  it('follows an order from on the way to finished', () => {
    expect(phase(order, '2026-09-25')).toBe('waiting')
    expect(phase(order, '2026-09-26')).toBe('arriving')
    expect(phase(order, '2026-09-28')).toBe('onhand')
    expect(phase(order, '2026-09-29')).toBe('done')
  })
})

describe('urgency', () => {
  const due = (decideBy: string | null, remindersStart: string | null = null) => ({
    decide_by_date: decideBy,
    reminders_start_date: remindersStart,
  })

  it('is due today or tomorrow, late once the decide-by date passes, and calm before', () => {
    expect(urgency(due(null), TODAY)).toBe('first')
    expect(urgency(due('2026-09-23'), TODAY)).toBe('late')
    expect(urgency(due(TODAY), TODAY)).toBe('soon')
    expect(urgency(due('2026-09-25'), TODAY)).toBe('soon')
    expect(urgency(due('2026-09-26', '2026-09-25'), TODAY)).toBe('calm')
  })

  it('is on reminders once they have started, before it is due', () => {
    expect(urgency(due('2026-09-27', TODAY), TODAY)).toBe('remind')
    expect(urgency(due('2026-09-27', '2026-09-22'), TODAY)).toBe('remind')
    // Due tomorrow says so, reminders or not.
    expect(urgency(due('2026-09-25', '2026-09-22'), TODAY)).toBe('soon')
  })
})

describe('homeCards', () => {
  const kinds = (cards: ReturnType<typeof homeCards>) =>
    cards.map((card) => (card.kind === 'placed' ? `order ${card.order.number}` : 'next') + (card.top ? ' (top)' : ''))

  it('puts the next order first when it is due, with the meals on hand under it', () => {
    const onHand = placed(3, '2026-09-22', '2026-09-26')
    expect(kinds(homeCards([onHand], nextOrder(4, '2026-09-26', '2026-09-25'), TODAY, ME))).toEqual([
      'next (top)',
      'order 3',
    ])
  })

  it('puts groceries on the way before an order not due yet', () => {
    const onHand = placed(3, '2026-09-22', '2026-09-26')
    const waiting = placed(4, '2026-09-26', '2026-10-01')
    expect(kinds(homeCards([onHand, waiting], nextOrder(5, '2026-10-01', '2026-09-30'), TODAY, ME))).toEqual([
      'order 4 (top)',
      'order 3',
      'next',
    ])
  })

  it('puts an approved order the store could not book above everything: it needs someone', () => {
    const onHand = placed(3, '2026-09-22', '2026-09-30')
    const stuck = { ...placed(4, '2026-09-30', '2026-10-03'), book_state: 'needs_time' as const }
    // Above another member placing the next order, too.
    const theirs: GroceryOrder = {
      ...draft(5, []),
      lock: {
        member: { user_id: 'sam', name: 'Sam' },
        session: null,
        since: '2026-09-24T09:00:00Z',
        step: 'pick',
        expires_at: '2026-09-24T09:02:00Z',
      },
    }
    expect(kinds(homeCards([onHand, stuck], nextOrder(5, '2026-10-03', '2026-10-02', theirs), TODAY, ME))).toEqual([
      'order 4 (top)',
      'next',
      'order 3',
    ])
    // Even when its meals are on hand already.
    const late = { ...onHand, book_state: 'check_instacart' as const }
    expect(kinds(homeCards([late], nextOrder(4, '2026-09-30', '2026-09-29'), TODAY, ME))).toEqual([
      'order 3 (top)',
      'next',
    ])
  })

  it('never makes meals on hand the next step', () => {
    const onHand = placed(3, '2026-09-22', '2026-09-30')
    expect(kinds(homeCards([onHand], nextOrder(4, '2026-09-30', '2026-09-29'), TODAY, ME))).toEqual([
      'next (top)',
      'order 3',
    ])
  })

  it('puts a draft with ideas, or ideas on the way, above everything', () => {
    const arriving = placed(3, TODAY, '2026-09-28')
    for (const batch of [job('running', 0), job('succeeded', 20)]) {
      const next = nextOrder(4, '2026-09-28', '2026-09-27', draft(4, [batch]))
      expect(kinds(homeCards([arriving], next, TODAY, ME))).toEqual(['next (top)', 'order 3'])
    }
  })

  it('puts an order on reminders before groceries on the way', () => {
    const waiting = placed(4, '2026-09-26', '2026-10-01')
    const next = nextOrder(5, '2026-10-01', '2026-09-28', null, '2026-09-24')
    expect(kinds(homeCards([waiting], next, TODAY, ME))).toEqual(['next (top)', 'order 4'])
  })

  it('puts another member placing the next order above everything, even ideas on the way', () => {
    const arriving = placed(3, TODAY, '2026-09-28')
    const locked = (user_id: string): GroceryOrder => ({
      ...draft(4, [job('running', 0)]),
      lock: {
        member: { user_id, name: 'Sam' },
        session: null,
        since: '2026-09-24T09:00:00Z',
        step: 'pick',
        expires_at: '2026-09-24T09:02:00Z',
      },
    })
    const theirs = nextOrder(4, '2026-10-05', '2026-10-04', locked('sam'))
    expect(kinds(homeCards([arriving], theirs, TODAY, ME))).toEqual(['next (top)', 'order 3'])
    // The member's own lock (another phone of theirs) ranks as the draft would.
    const calm = nextOrder(4, '2026-10-05', '2026-10-04', { ...locked(ME), jobs: [] })
    expect(kinds(homeCards([arriving], calm, TODAY, ME))).toEqual(['order 3 (top)', 'next'])
  })

  it('leaves out orders whose meals are all behind', () => {
    const finished = placed(2, '2026-09-18', '2026-09-22')
    expect(kinds(homeCards([finished], nextOrder(3, '2026-09-22', '2026-09-21'), TODAY, ME))).toEqual(['next (top)'])
    // Unless the store never booked it: someone still needs to settle it.
    const unsettled = { ...finished, book_state: 'check_instacart' as const }
    expect(kinds(homeCards([unsettled], nextOrder(3, '2026-09-22', '2026-09-21'), TODAY, ME))).toEqual([
      'order 2 (top)',
      'next',
    ])
  })
})

describe('homeStrip', () => {
  it('runs from ten days back to 90 ahead, earlier for an order still covering the days', () => {
    const plain = homeStrip([], nextOrder(1, null, null), TODAY)
    expect([plain[0].date, plain.at(-1)?.date]).toEqual(['2026-09-14', '2026-12-23'])

    const long = homeStrip([placed(1, '2026-09-10', '2026-09-26')], nextOrder(2, '2026-09-26', '2026-09-25'), TODAY)
    expect(long[0].date).toBe('2026-09-10')
  })

  it('marks covered days, deliveries, the decide-by date, and the day an order was placed', () => {
    // The day an order was placed is the phone's calendar day.
    vi.stubEnv('TZ', 'America/New_York')
    const onHand = placed(3, '2026-09-22', '2026-09-26', '2026-09-20T15:00:00Z')
    const waiting = placed(4, '2026-09-26', '2026-10-01')
    const days = homeStrip([onHand, waiting], nextOrder(5, '2026-10-01', '2026-09-30'), TODAY)
    const day = (date: string) => days.find((each) => each.date === date)

    expect(day('2026-09-23')).toMatchObject({ coveredBy: 3, coverAhead: false, past: true, tag: null })
    expect(day(TODAY)).toMatchObject({ coveredBy: 3, past: false, tag: 'today' })
    expect(day('2026-09-26')).toMatchObject({
      coveredBy: 4,
      coverAhead: true,
      marks: [{ kind: 'delivery', order: 4, placed: true }],
    })
    expect(day('2026-09-30')?.marks).toEqual([{ kind: 'decide', late: false }])
    expect(day('2026-10-01')).toMatchObject({ coveredBy: null, marks: [{ kind: 'delivery', order: 5, placed: false }] })
    // Placed at 11 AM on Sep 20 in New York.
    expect(day('2026-09-20')?.marks).toEqual([{ kind: 'decided' }])
  })

  it('marks the days reminders go out: from their start, and after the decide-by date only through today', () => {
    const reminding = (days: ReturnType<typeof homeStrip>) =>
      days.filter((day) => day.marks?.some((mark) => mark.kind === 'reminder')).map((day) => day.date)

    const ahead = homeStrip([], nextOrder(2, '2026-09-29', '2026-09-28', null, '2026-09-26'), TODAY)
    // The decide-by day has its own mark.
    expect(reminding(ahead)).toEqual(['2026-09-26', '2026-09-27'])

    const overdue = homeStrip([], nextOrder(2, '2026-09-22', '2026-09-21', null, '2026-09-19'), TODAY)
    expect(reminding(overdue)).toEqual(['2026-09-19', '2026-09-20', '2026-09-22', '2026-09-23', TODAY])
  })

  it('marks a passed decide-by date as late', () => {
    const days = homeStrip([], nextOrder(2, '2026-09-23', '2026-09-22'), TODAY)
    expect(days.find((each) => each.date === '2026-09-22')?.marks).toEqual([{ kind: 'decide', late: true }])
  })
})

describe('dayCaption', () => {
  const onHand = placed(3, '2026-09-22', '2026-09-26')
  const next = nextOrder(4, '2026-09-26', '2026-09-25')

  it('says which day of an order a covered day is', () => {
    expect(dayCaption([onHand], next, TODAY, TODAY, '8:00 AM')).toEqual({ order: 3, lines: ['Order 3 meals · day 3 of 4'] })
  })

  it('names deliveries and the day to decide by', () => {
    expect(dayCaption([onHand], next, '2026-09-25', TODAY, '8:00 AM')).toEqual({
      order: 3,
      lines: ['Order 3 meals · day 4 of 4', 'Decide Order 4'],
    })
    expect(dayCaption([onHand], next, '2026-09-26', TODAY, '8:00 AM')).toEqual({
      order: 4,
      lines: ['Order 4 target delivery (not placed)'],
    })
  })

  it("says when the member's reminder goes out", () => {
    const reminding = nextOrder(4, '2026-09-26', '2026-09-25', null, '2026-09-23')
    expect(dayCaption([onHand], reminding, TODAY, TODAY, '8:00 AM').lines).toEqual([
      'Order 3 meals · day 3 of 4',
      'Reminder 8:00 AM',
    ])
    expect(dayCaption([onHand], reminding, '2026-09-25', TODAY, '8:00 AM').lines).toEqual([
      'Order 3 meals · day 4 of 4',
      'Decide Order 4',
      'Reminder 8:00 AM',
    ])
  })

  it('says when no meals cover a day, or nothing is planned', () => {
    expect(dayCaption([onHand], next, '2026-10-10', TODAY, '8:00 AM').lines).toEqual(['No meals covered'])
    expect(dayCaption([], nextOrder(1, null, null), TODAY, TODAY, '8:00 AM').lines).toEqual(['Nothing planned yet'])
  })
})

describe('followingOrder', () => {
  const third = placed(3, '2026-09-22', '2026-09-26')
  const fourth = placed(4, '2026-09-26', '2026-10-01')
  const next = nextOrder(5, '2026-10-01', '2026-09-30')

  it('is the placed order after it, or the next order, or none for an older order', () => {
    expect(followingOrder(third, [third, fourth], next)).toEqual({ kind: 'placed', order: fourth })
    expect(followingOrder(fourth, [third, fourth], next)).toEqual({ kind: 'next', next })
    // Order 1 is followed by Order 2, which is no longer on Home.
    expect(followingOrder(placed(1, '2026-09-14', '2026-09-18'), [third, fourth], next)).toBeNull()
  })
})

it('shows meals on hand immediately after a shopping trip without announcing a delivery', () => {
  const trip = { ...placed(3, TODAY, '2026-09-27', TODAY + 'T12:00:00Z'), in_person: true }
  expect(phase(trip, TODAY)).toBe('onhand')
  const next = nextOrder(4, '2026-09-27', '2026-09-26')
  expect(homeStrip([trip], next, TODAY).find((day) => day.date === TODAY)?.marks)
    .not.toContainEqual({ kind: 'delivery', order: 3, placed: true })
  expect(dayCaption([trip], next, TODAY, TODAY, null).lines)
    .toEqual(['Order 3 meals · day 1 of 3', 'Order 3 shopped in person'])
})

describe('in-person trips in another time zone', () => {
  const oneMeal = [{
    id: 'meal-1', name: 'Tacos', description: null, active_time_minutes: 20, total_time_minutes: 30,
    revision: 0, ingredient_count: 2, rating: null, picture: null, servings: 2,
  }]

  it('keeps a just-confirmed one-meal trip on hand when the phone is ahead of the store day', () => {
    // 22:30 in New York on Dec 12 is already 04:30 on Dec 13 in Berlin.
    vi.stubEnv('TZ', 'Europe/Berlin')
    const phoneToday = '2026-12-13'
    const storeToday = '2026-12-12'
    const trip: PlacedOrder = {
      ...placed(3, '2026-12-12', '2026-12-13', '2026-12-13T03:30:00Z'),
      in_person: true,
      meals: oneMeal,
    }
    const next = nextOrder(4, '2026-12-13', '2026-12-12')

    expect(phase(trip, phoneToday, storeToday)).toBe('onhand')
    expect(placedTitle(trip, false, [trip], storeToday)).toBe('1 meal on hand')
    expect(onHand([trip], phoneToday, storeToday)).toEqual({ meals: '1 meal', through: '2026-12-12' })
    expect(homeCards([trip], next, phoneToday, ME, storeToday).map((card) =>
      card.kind === 'placed' ? `order ${card.order.number}` : 'next',
    )).toEqual(['next', 'order 3'])
    expect(homeStrip([trip], next, phoneToday, storeToday).find((day) => day.date === '2026-12-12')).toMatchObject({
      coveredBy: 3,
      coverAhead: false,
    })
    expect(dayCaption([trip], next, '2026-12-12', phoneToday, null).lines).toContain('Order 3 shopped in person')
    expect(dayCaption([trip], next, '2026-12-13', phoneToday, null).lines).not.toContain('Order 3 shopped in person')

    // Once the store reaches Dec 13, the one-meal trip finishes and leaves Home.
    expect(phase(trip, phoneToday, '2026-12-13')).toBe('done')
    expect(homeCards([trip], next, phoneToday, ME, '2026-12-13').map((card) => card.kind)).toEqual(['next'])
  })

  it('shows a just-confirmed trip on hand when the phone is behind the store day', () => {
    // 01:30 in New York on Dec 13 is still 20:30 on Dec 12 in Honolulu.
    vi.stubEnv('TZ', 'Pacific/Honolulu')
    const phoneToday = '2026-12-12'
    const storeToday = '2026-12-13'
    const trip: PlacedOrder = {
      ...placed(3, '2026-12-13', '2026-12-14', '2026-12-13T06:30:00Z'),
      in_person: true,
      meals: oneMeal,
    }
    const next = nextOrder(4, '2026-12-14', '2026-12-13')

    expect(phase(trip, phoneToday, storeToday)).toBe('onhand')
    expect(placedTitle(trip, false, [trip], storeToday)).toBe('1 meal on hand')
    expect(onHand([trip], phoneToday, storeToday)).toEqual({ meals: '1 meal', through: '2026-12-13' })
    expect(homeStrip([trip], next, phoneToday, storeToday).find((day) => day.date === '2026-12-13')).toMatchObject({
      coveredBy: 3,
      coverAhead: false,
    })
  })

  it('preserves phone-local day behavior for regular deliveries', () => {
    vi.stubEnv('TZ', 'Europe/Berlin')
    const phoneToday = '2026-12-13'
    const storeToday = '2026-12-12'
    const finished = placed(2, '2026-12-12', '2026-12-13', '2026-12-10T15:00:00Z')
    const arriving = placed(3, '2026-12-13', '2026-12-16', '2026-12-11T15:00:00Z')
    const next = nextOrder(4, '2026-12-16', '2026-12-15')

    expect(phase(finished, phoneToday, storeToday)).toBe('done')
    expect(phase(arriving, phoneToday, storeToday)).toBe('arriving')
    expect(homeCards([finished, arriving], next, phoneToday, ME, storeToday).map((card) =>
      card.kind === 'placed' ? `order ${card.order.number}` : 'next',
    )).toEqual(['order 3', 'next'])
  })
})
