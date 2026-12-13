import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { onlineManager } from '@tanstack/react-query'
import type { GroceryOrder, ShoppingItem } from '../../lib/api/types'
import { elapsed, plural } from '../../lib/format'
import { haptics } from '../../lib/haptics'
import { useNow } from '../../lib/useNow'
import { AgentWork } from '../../ui/AgentWork'
import { PlateArt } from '../../ui/art'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { InfoDialog } from '../../ui/InfoDialog'
import { ShoppingWorkDialog } from '../../ui/ShoppingWorkDialog'
import { Notice } from '../../ui/Notice'
import { RetryNotice } from '../../ui/RetryNotice'
import { logger } from '../../lib/log'
import { FinishShopping } from './FinishShopping'
import { ShoppingList, StoreChecklist } from '../../ui/ShoppingList'
import { Stats } from '../../ui/Stats'
import { useNotifiedOfJob } from '../notifications/notifications'
import { pickedMeals } from './batches'
import { FlowFrame, FooterSummary } from './FlowFrame'
import { FlowNotice } from './flowNotice'
import { type ListState, checklist, itemAmount, hasShoppingWork, listState, mealNames, productTotals, splitList, storeName, totalShown, undecided } from './list'
import styles from './ListStep.module.css'
import { useOrderSession } from './lock'
import { useEditsPending, useSetItem, useSetItemError, useShoppingMode, useShopList, useStartList } from './orders'
import { MAX_COUNT } from './ProductPage'
import { stepIndex } from './steps'
import { RecipeChanges } from './RecipeChanges'
import { recipeBlockers } from './recipeChangesState'

interface ListStepProps {
  order: GroceryOrder
  onOpenMeal: (mealId: string, servings?: number) => void
  /** Opens an item's product (or, for one the store doesn't have, its alternatives) as a page. */
  onOpenProduct: (itemId: string) => void
  onBack: () => void
  onShowProducts: () => void
  onNext: () => void
  onClose: () => void
}

/**
 * The shopping list: waiting while it's made and shopped at the store (it starts
 * as the member leaves Servings; here it starts if it hasn't), then every item's
 * product, by aisle, each of which can be changed; the items the store doesn't
 * have come first, to decide on. Items assumed on hand are behind a button.
 */
export function ListStep({ order, onOpenMeal, onOpenProduct, onBack, onShowProducts, onNext, onClose }: ListStepProps) {
  const session = useOrderSession()
  const startList = useStartList()
  const shopList = useShopList()
  const { mutate: start } = startList
  const { mutate: shop } = shopList
  const state = listState(order.shopping_list)
  const blockers = recipeBlockers(order).map((c) => `${c.job_id}:${c.state}`).sort().join(',')
  const saving: boolean = useEditsPending()
  const [requested, setRequested] = useState<boolean>(false)
  const [dismissed, setDismissed] = useState<boolean>(false)
  const canStart: boolean = order.status === 'draft' && order.lock?.session === session && !blockers
  const pending: boolean = startList.isPending || shopList.isPending
  const failed: string | null = startList.error?.message ?? shopList.error?.message ?? null
  const action: 'build' | 'shop' = state === 'shopFailed' || state === 'shopStart' ? 'shop' : 'build'
  const paused: boolean = hasShoppingWork(order, action) && (requested || state === 'start' || state === 'shopStart')

  const run = (kind: 'build' | 'shop'): void => {
    if (!canStart || saving) return
    const request = { orderId: order.id, jobId: crypto.randomUUID(), session }
    const onSuccess = (): void => { setRequested(false); setDismissed(false) }
    if (kind === 'build') start(request, { onSuccess })
    else shop(request, { onSuccess })
  }
  const request = (kind: 'build' | 'shop'): void => {
    if (!canStart || saving) return
    startList.reset()
    shopList.reset()
    if (hasShoppingWork(order, kind)) { setRequested(true); setDismissed(false) }
    else run(kind)
  }

  // A cancellation is remembered for this mounted step. Returning/undoing is
  // always possible; another automatic effect must never reopen the warning.
  const started = useRef<ListState | null>(null)
  useEffect(() => { started.current = null }, [blockers, order.shopping_list?.job.id, order.shopping_list?.source_current])
  useEffect(() => {
    if (!canStart || saving || paused) return
    if ((state !== 'start' && state !== 'shopStart') || started.current === state) return
    started.current = state
    const kind = state === 'start' ? 'build' : 'shop'
    const payload = { orderId: order.id, jobId: crypto.randomUUID(), session }
    if (kind === 'build') start(payload)
    else shop(payload)
  }, [state, start, shop, order, session, canStart, saving, paused])

  if (blockers) return <FlowFrame step={stepIndex('list')} title="Recipe changes" onBack={onBack} onClose={onClose} footer={null}>
    <RecipeChanges order={order} onOpenMeal={onOpenMeal} />
    <Button variant="secondary" onClick={onBack}>Back to servings</Button>
  </FlowFrame>

  if (paused) return <FlowFrame step={stepIndex('list')} title="Shopping work kept" onBack={onBack} onClose={onClose}
    footer={<Button large disabled={saving || pending || !canStart} onClick={() => request(action)}>Continue shopping</Button>}>
    <p>Your existing work is kept until you choose to replace it. Go back to change your meals or servings.</p>
    <Button variant="secondary" onClick={onBack}>Back to servings</Button>
    <ShoppingWorkDialog action={dismissed ? null : action} onClose={() => setDismissed(true)} onConfirm={() => run(action)}
      busy={pending} saving={saving} allowed={canStart} error={failed} />
  </FlowFrame>

  if (state === 'ready') {
    return <ListReview key={`${order.shopping_list?.shop?.id}-${order.in_person}`} order={order} onOpenMeal={onOpenMeal}
      onOpenProduct={onOpenProduct} onBack={onBack} onShowProducts={onShowProducts} onNext={onNext} onClose={onClose} />
  }
  return (
    <ListWait
      order={order}
      state={state}
      onRetry={() => request(action)}
      retrying={startList.isPending || shopList.isPending}
      startFailed={failed}
      onBack={onBack}
      onClose={onClose}
    />
  )
}

interface ListWaitProps {
  order: GroceryOrder
  state: Exclude<ListState, 'ready'>
  onRetry: () => void
  retrying: boolean
  startFailed: string | null
  onBack: () => void
  onClose: () => void
}

/** While the list is made and shopped, or why it wasn't. */
function ListWait({ order, state, onRetry, retrying, startFailed, onBack, onClose }: ListWaitProps) {
  const list = order.shopping_list
  const online: boolean = useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline())
  const shopping = state === 'shopStart' || state === 'shopping' || state === 'shopFailed'
  const job = shopping ? (list?.shop ?? undefined) : list?.job
  const now = useNow(1000)
  const working = state !== 'failed' && state !== 'shopFailed'
  const running = state === 'building' || state === 'shopping'
  const notified = useNotifiedOfJob(running && job ? job.requested_by.user_id : null)
  // One problem on screen: the flow's own (the order couldn't be refreshed) comes first.
  const flowProblem = useContext(FlowNotice)
  const meals = pickedMeals(order).length
  const store = storeName(order)

  // Showing a recorded failure is diagnostic; the backend alarms when the job fails.
  const failedJob = (state === 'failed' || state === 'shopFailed') && job?.status === 'failed' ? job : undefined
  const failedId = failedJob?.id
  const failedError = failedJob?.error ?? null
  useEffect(() => {
    if (failedId === undefined) return
    logger.info(shopping ? 'orders.shopping_failure_shown' : 'orders.list_failure_shown', {
      orderId: order.id,
      jobId: failedId,
      error: failedError,
    })
  }, [failedId, failedError, shopping, order.id])

  return (
    <FlowFrame
      step={stepIndex('list')}
      onBack={onBack}
      onClose={onClose}
      footer={
        <>
          <FooterSummary
            title={notified ? 'You can leave' : 'You can close this'}
            detail={
              notified
                ? "We'll notify you when it's ready."
                : 'The draft is saved, and its list will be here when you come back.'
            }
          />
          <Button variant="secondary" large onClick={onClose}>
            {notified ? (
              <>
                <Icon name="bell" />
                Notify me
              </>
            ) : (
              'Close'
            )}
          </Button>
        </>
      }
    >
      <AgentWork
        art={<PlateArt />}
        title={shopping ? `Shopping at ${store}` : 'Making your shopping list'}
        took={working ? (running && job ? elapsed(new Date(job.created_at), now) : 'Starting') : null}
        lede={
          shopping
            ? `Choosing ${store}'s products for your list. This can take several minutes.`
            : `Combining what your ${plural(meals, 'meal')} need into one list, then shopping it at ${store}. This can take several minutes.`
        }
      >
        {!online && retrying && <Notice>You’re offline. Shopping will start when you reconnect. Your draft is saved.</Notice>}
        {!flowProblem && !startFailed && (state === 'failed' || state === 'shopFailed') && (
          <div className={styles.problem}>
            <RetryNotice
              message={
                state === 'failed'
                  ? "We couldn't make your shopping list this time. Your meals and servings are saved."
                  : list?.address_problem ?? `We couldn't finish shopping at ${store} this time. Your list is saved.`
              }
              onRetry={onRetry}
              busy={retrying}
            />
          </div>
        )}
        {!flowProblem && startFailed && (
          <div className={styles.problem}>
            <RetryNotice message={`Couldn't start it: ${startFailed}`} onRetry={onRetry} busy={retrying} />
          </div>
        )}
      </AgentWork>
    </FlowFrame>
  )
}

/**
 * The list, shopped: each item's product, with how many and a × to not buy it
 * (tap it for its page: its alternatives and details); the items the store
 * doesn't have come first, and each needs an alternative or skipping before going on.
 */
function ListReview({ order, onOpenMeal, onOpenProduct, onBack, onShowProducts, onNext, onClose }: ListStepProps) {
  const session = useOrderSession()
  const setItem = useSetItem()
  const setItemError = useSetItemError()
  const saving = useEditsPending()
  const mode = useShoppingMode()
  const online = useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline(), () => true)
  const [finishing, setFinishing] = useState(false)
  const [showOnHand, setShowOnHand] = useState(false)
  const list = order.shopping_list
  const store = storeName(order)
  const meals = pickedMeals(order)
  const names = new Map(meals.map(({ meal }) => [meal.id, meal.name]))
  const servings = new Map(meals.map(({ meal, servings }) => [meal.id, servings]))
  const { toBuy, onHand } = splitList(list?.items ?? [])
  const totals = productTotals(toBuy)
  const toDecide = undecided(toBuy)

  function change(item: ShoppingItem, edit: { checked?: boolean; removed?: boolean; count?: number; alternative?: string }) {
    if (mode.isError) mode.reset()
    haptics.tap()
    setItem.mutate({ kind: 'item', orderId: order.id, itemId: item.id, session, ...edit })
  }

  const staples = onHand.length > 0 && (
    <>
      <button type="button" className={`${styles.onHand} bp-hit`} onClick={() => setShowOnHand(true)}>
        <Icon name="info" />
        {plural(onHand.length, 'item')} assumed on hand
      </button>
      <InfoDialog isOpen={showOnHand} onClose={() => setShowOnHand(false)} icon="check" title="Assumed on hand">
        <p className={styles.onHandLede}>These recipes also use</p>
        <ul className={styles.onHandItems}>
          {onHand.map((item) => (
            <li key={item.id}>
              <Icon name="check" />
              {item.name}
            </li>
          ))}
        </ul>
        <p className={styles.onHandNote}>We assume every kitchen has them, so they're never on the list.</p>
      </InfoDialog>
    </>
  )
  const error = mode.error ?? setItemError
  const notice = !online ? (
    <Notice>You’re offline. Reconnect to save changes and continue.</Notice>
  ) : error && <Notice>Couldn't save that: {error.message}</Notice>
  const shopId = list?.shop?.id
  function switchMode(inPerson: boolean) {
    if (mode.isPending || !shopId || !online) return
    onShowProducts()
    mode.mutate({ orderId: order.id, session, shopId, inPerson })
  }

  if (order.in_person && shopId) {
    const { active, left, checked, progress } = checklist(toBuy)
    if (finishing) {
      return <FinishShopping order={order} shopId={shopId} items={active}
        onBack={() => setFinishing(false)} onClose={onClose} />
    }
    return (
      <FlowFrame
        step={null}
        onBack={mode.isPending || !online ? undefined : () => switchMode(false)}
        onClose={onClose}
        title={`${store} checklist`}
        lede="Tap a circle to check an item off, and again to undo. Tap an item's name to see its recipe."
        notice={notice}
        bodyClassName={styles.trip}
        footer={
          <div className={styles.actions}>
            <FooterSummary title={progress} detail={
              <span className={styles.track}>
                <i style={{ width: `${active.length ? 100 * checked / active.length : 100}%` }} />
              </span>
            } />
            <Button large variant={left.length ? 'primary' : 'accent'} disabled={saving || !online}
              onClick={() => setFinishing(true)}>{mode.isPending ? 'Saving…' : 'Finish'}</Button>
          </div>
        }
      >
        {staples}
        <StoreChecklist disabled={mode.isPending} items={active} amount={itemAmount} onCheck={(item) => change(item, { checked: !item.checked })}
          recipes={{ names, onOpen: (mealId) => onOpenMeal(mealId, servings.get(mealId)) }} />
        {!active.length && <p>No items left to buy. You can finish or go back to restore items.</p>}
        <p className={styles.note}>Prices are Instacart estimates. In-store prices may differ.</p>
      </FlowFrame>
    )
  }

  return (
    <FlowFrame
      step={stepIndex('list')}
      onBack={onBack}
      onClose={onClose}
      notice={notice}
      title="Shopping list"
      lede="Tap a product for alternatives. For delivery, choose or skip any missing items."
      footer={
        <div className={styles.options}>
          <Button large variant="secondary" onClick={() => switchMode(true)} disabled={saving || !shopId || !online}>
            <Icon name="bag" /> {mode.isPending ? 'Opening…' : 'Shop in person'}
          </Button>
          <Button large onClick={onNext} disabled={saving || toDecide.length > 0 || totals.count === 0}>
            <Icon name="truck" /> Delivery
          </Button>
        </div>
      }
    >
      <Stats
        stats={[
          { value: totals.count, label: totals.count === 1 ? 'product' : 'products' },
          { value: totalShown(totals), label: totals.unpriced > 0 ? `before fees; ${totals.unpriced} unpriced` : 'before fees' },
          { value: toDecide.length, label: 'to decide' },
        ]}
      />
      {staples}
      <ShoppingList
        items={toBuy}
        forMeals={(item) => mealNames(item, names)}
        shop={{
          onOpen: (item) => onOpenProduct(item.id),
          edit: {
            onCount: (item, count) => change(item, { count }),
            onRemove: (item, removed) => change(item, { removed }),
            maxCount: MAX_COUNT,
          },
          missing: { store, onSkip: (item) => change(item, { removed: true }) },
        }}
      />
    </FlowFrame>
  )
}
