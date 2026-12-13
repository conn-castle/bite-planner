import { onlineManager } from '@tanstack/react-query'
import { useState, useSyncExternalStore } from 'react'
import type { GroceryOrder, ISODate, ShoppingItem } from '../../lib/api/types'
import { addDays, daysBetween, formatDate } from '../../lib/dates'
import { plural } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { Button } from '../../ui/Button'
import { ChoiceCard } from '../../ui/ChoiceCard'
import { DateBar } from '../../ui/DateBar'
import { FieldLabel } from '../../ui/FieldLabel'
import { Group, Row } from '../../ui/Group'
import { Notice } from '../../ui/Notice'
import { useHousehold } from '../settings/settings'
import { defaultNextDeliveryDate, nextDeliveryBar, storeDateTime } from './dates'
import { FlowFrame, FooterSummary } from './FlowFrame'
import { checklist, storeName } from './list'
import styles from './ListStep.module.css'
import { useOrderSession } from './lock'
import { useEditsPending, usePlaceOrder } from './orders'

interface FinishProps {
  order: GroceryOrder
  shopId: string
  items: ShoppingItem[]
  onBack: () => void
  onClose: () => void
}

export function FinishShopping({ order, shopId, items, onBack, onClose }: FinishProps) {
  const household = useHousehold().shown
  const session = useOrderSession()
  const place = usePlaceOrder()
  const saving = useEditsPending()
  const online = useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline(), () => true)
  const today = storeDateTime(useNow(30_000), order.delivery_time_zone).slice(0, 10)
  const meals = order.picks.length
  const suggested = defaultNextDeliveryDate(today, meals)
  const [selected, setSelected] = useState<ISODate | null>(null)
  const next = selected && selected > today ? selected : suggested
  const { left, progress } = checklist(items)
  const days = nextDeliveryBar(order, today, meals, next)
  days[0].tag = 'today'

  function confirm() {
    place.mutate({
      orderId: order.id, session,
      checklist: {
        shop_id: shopId, day: today, next_delivery_date: next,
        checks: Object.fromEntries(items.map((item) => [item.id, !!item.checked])),
      },
    })
  }

  return (
    <FlowFrame
      step={null}
      onBack={place.isPending ? undefined : onBack}
      onClose={onClose}
      title="Finish shopping?"
      lede={`This marks Order ${order.number} as delivered today and clears the draft. Nothing will be ordered through Instacart.`}
      bodyClassName={styles.trip}
      notice={!online ? <Notice>You’re offline. Reconnect to finish shopping.</Notice> : place.isError && <Notice>Couldn't finish shopping: {place.error.message}</Notice>}
      footer={
        <div className={styles.actions}>
          <FooterSummary title={`Order ${order.number + 1}`} detail={household
            ? `Decide by ${formatDate(addDays(next, -household.decide_by_offset_days), 'medium')}`
            : formatDate(next, 'medium')} />
          <Button large variant="accent" disabled={saving || !online} onClick={confirm}>
            {place.isPending ? 'Saving…' : 'Confirm'}
          </Button>
        </div>
      }
    >
      <Group title={storeName(order)}>
        <Row label="Shopping list" detail={progress} chevron onClick={onBack} disabled={place.isPending} />
      </Group>
      {left.length > 0 && (
        <p className={styles.note}>
          <b>{plural(left.length, 'item')} will be skipped</b><br />
          {left.map((item) => item.name).join(', ')}
        </p>
      )}
      <FieldLabel>When do you need groceries next?</FieldLabel>
      <ChoiceCard
        suggested={next === suggested}
        label={next === suggested ? 'Recommended' : 'Your pick'}
        title={formatDate(next, 'long')}
        detail={`${plural(meals, 'meal')} for ${plural(daysBetween(today, next), 'day')} starting today.`}
      />
      <div className={styles.days}>
        <DateBar days={days} selected={next} onChoose={place.isPending ? undefined : setSelected} label="Next order date" />
      </div>
    </FlowFrame>
  )
}
