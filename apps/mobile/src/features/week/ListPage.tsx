import { useParams } from 'react-router-dom'
import type { ShoppingItem } from '../../lib/api/types'
import { useToday } from '../../lib/useNow'
import { Note } from '../../ui/Note'
import { Notice } from '../../ui/Notice'
import { NavPage } from '../../ui/Page'
import { ShoppingList, StoreChecklist } from '../../ui/ShoppingList'
import { Skeleton } from '../../ui/Skeleton'
import { Stats } from '../../ui/Stats'
import { checklist, itemAmount, listCounts, mealNames, splitList } from '../orders/list'
import { usePlacedOrders } from '../orders/orders'
import { coveringFrom } from './home'
import styles from './ListPage.module.css'
import type { OrderTab } from './OrderPage'

/** A placed order's shopping list, read-only: what was ordered, and what was taken off. */
export function ListPage({ tab }: { tab: OrderTab }) {
  const { orderId } = useParams<{ orderId: string }>()
  const today = useToday()
  // The list the tab it's opened from already has: Home's recent orders, or History's.
  const placed = usePlacedOrders(tab.href === '/week' ? coveringFrom(today) : undefined)
  const order = placed.data?.find((each) => each.id === orderId)
  const { toBuy } = splitList(order?.shopping_list ?? [])
  const { active, left, checked } = checklist(toBuy)
  const { ordered, removed } = listCounts(toBuy)
  const names = new Map(order?.meals.map((meal) => [meal.id, meal.name]))
  const forMeals = (item: ShoppingItem) => {
    const meals = mealNames(item, names)
    return meals && `for ${meals}`
  }

  return (
    <NavPage title="Shopping list" tab={{ href: tab.href, backLabel: order ? `Order ${order.number}` : 'Back' }}>
      {placed.isError && (
        <Notice action={<button onClick={() => void placed.refetch()}>Try again</button>}>
          Couldn't load this order: {placed.error.message}
        </Notice>
      )}
      {placed.isPending && !placed.isError && <Skeleton height={220} radius={26} />}
      {placed.data && !order && <Notice>No such order.</Notice>}
      {order && (
        <div className={styles.list}>
          <Stats
            stats={[
              order.in_person ? { value: checked, label: 'checked' } : { value: ordered, label: 'items ordered' },
              order.in_person ? { value: left.length, label: 'skipped' } : { value: removed, label: 'removed' },
              { value: order.meals.length, label: order.meals.length === 1 ? 'meal' : 'meals' },
            ]}
          />
          {order.in_person ? (
            <StoreChecklist items={active} amount={itemAmount} />
          ) : toBuy.some((item) => item.product !== null) ? (
            <ShoppingList items={toBuy} forMeals={forMeals} shop={{}} />
          ) : (
            <ShoppingList items={toBuy} forMeals={forMeals} amount={itemAmount} />
          )}
          <Note icon="lock">Order {order.number} is {order.in_person ? 'complete' : 'placed'}, so its list is read-only.</Note>
        </div>
      )}
    </NavPage>
  )
}
