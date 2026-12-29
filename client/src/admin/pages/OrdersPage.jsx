import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import { OrderCard } from '../components/OrderCard.jsx';
import { DeleteOrderDialog, EditOrderDialog, OfflineOrderDialog } from '../components/OrderDialogs.jsx';
import { RenewOrderDialog } from '../components/RenewOrderDialog.jsx';
import { InvoiceView } from '../components/InvoiceView.jsx';
import { formatUsd, normaliseStatus, ORDER_STATUSES } from '../format.js';

const countByStatus = orders => {
  const counts = Object.fromEntries(ORDER_STATUSES.map(item => [item.value, 0]));
  (orders || []).forEach(order => { counts[normaliseStatus(order.status)]++; });
  return counts;
};
const firstNonEmpty = counts => ORDER_STATUSES.find(item => counts[item.value] > 0)?.value || ORDER_STATUSES[0].value;

/** The two search boxes: `param` is the name the server expects. */
const SEARCHES = [
  { param: 'search', id: 'orderSearchInput', label: 'Find an order', hint: 'WhatsApp number or Order ID' },
  { param: 'campaignId', id: 'campaignSearchInput', label: 'Find a campaign', hint: 'Campaign ID' }
];
const NO_SEARCH = { search: '', campaignId: '' };

export default function OrdersPage() {
  const { request } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'invoice' ? 'invoice' : 'orders';
  const setView = next => setParams(next === 'invoice' ? { view: 'invoice' } : {});
  const [orders, setOrders] = useState(null);
  const [notice, setNotice] = useState({ text: 'Loading orders…', error: false });
  const [footer, setFooter] = useState('');
  const [activeStatus, setActiveStatus] = useState('pending');
  const [budget, setBudget] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [search, setSearch] = useState(NO_SEARCH);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [renewing, setRenewing] = useState(null);
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [revisions, setRevisions] = useState({});
  const tabRefs = useRef({});

  const refreshBudget = useCallback(async () => {
    try {
      setBudget(await request('/admin/orders/budget-summary'));
    } catch (error) {
      console.error('Could not refresh the ad budget summary.', error);
    }
  }, [request]);

  const fetchOrders = useCallback(async (query = '', param = 'search') => {
    setLoading(true);
    setFooter('');
    setNotice({ text: query ? 'Searching orders…' : 'Loading orders…', error: false });
    try {
      const { orders: list } = await request(`/admin/orders${query ? `?${param}=${encodeURIComponent(query)}` : ''}`);
      setOrders(list);
      setActiveStatus(firstNonEmpty(countByStatus(list)));
      if (query) {
        setNotice(list.length ? { text: '', error: false } : { text: 'No matching orders were found.', error: false });
        setFooter(list.length ? `Found ${list.length} matching order${list.length === 1 ? '' : 's'}.` : '');
      } else {
        setNotice(list.length ? { text: '', error: false } : { text: 'No orders have been submitted yet.', error: false });
        setFooter('');
        await refreshBudget();
      }
      return list;
    } catch (error) {
      setOrders(null);
      setNotice({ text: query ? error.message : `Could not load orders: ${error.message}`, error: true });
      return null;
    } finally {
      setLoading(false);
    }
  }, [request, refreshBudget]);

  useEffect(() => {
    document.title = 'Campaign orders | SMMCaptain Admin';
    fetchOrders();
  }, [fetchOrders]);

  // Keep remaining balances and the budget summary current.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      refreshBudget();
    }, 30000);
    return () => clearInterval(timer);
  }, [refreshBudget]);

  const counts = countByStatus(orders);

  function handleOrderChange(updated, { moved = false } = {}) {
    setOrders(current => current.map(order => (order.id === updated.id ? updated : order)));
    if (moved) {
      setActiveStatus(normaliseStatus(updated.status));
      refreshBudget();
    }
  }

  function handleEdited(updated) {
    setOrders(current => current.map(order => (order.id === updated.id ? updated : order)));
    setRevisions(current => ({ ...current, [updated.id]: (current[updated.id] || 0) + 1 }));
    setEditing(null);
    setNotice({ text: `Order ${updated.orderNumber} updated.`, error: false });
    refreshBudget();
  }

  function handleRenewed(updated) {
    handleEdited(updated);
    setRenewing(null);
    setActiveStatus(normaliseStatus(updated.status));
    setNow(Date.now());
    setNotice({ text: `Order ${updated.orderNumber} renewed.`, error: false });
  }

  function handleDeleted(deleted) {
    const remaining = orders.filter(order => order.id !== deleted.id);
    setOrders(remaining);
    const remainingCounts = countByStatus(remaining);
    if (!remainingCounts[activeStatus]) setActiveStatus(firstNonEmpty(remainingCounts));
    setDeleting(null);
    setNotice({ text: `Order ${deleted.orderNumber} was deleted.`, error: false });
    setFooter(`${remaining.length} order(s) shown.`);
    refreshBudget();
  }

  async function handleOfflineCreated(order) {
    setOfflineOpen(false);
    setSearch(NO_SEARCH);
    const list = await fetchOrders();
    if (list) {
      setActiveStatus('pending');
      setNotice({ text: `Offline order ${order.orderNumber} created successfully.`, error: false });
    }
  }

  function handleSearch(event, { param, hint }) {
    event.preventDefault();
    const query = search[param].trim();
    if (!query) {
      setNotice({ text: `Enter a ${hint} to search.`, error: true });
      return;
    }
    setSearch({ ...NO_SEARCH, [param]: query }); // one search at a time
    fetchOrders(query, param);
  }

  function showAll() {
    setSearch(NO_SEARCH);
    fetchOrders();
  }

  function handleTabKey(event, value) {
    const index = ORDER_STATUSES.findIndex(item => item.value === value);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % ORDER_STATUSES.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + ORDER_STATUSES.length) % ORDER_STATUSES.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = ORDER_STATUSES.length - 1;
    else return;
    event.preventDefault();
    const nextValue = ORDER_STATUSES[next].value;
    setActiveStatus(nextValue);
    tabRefs.current[nextValue]?.focus();
  }

  return (
    <>
      <section className="orders-page">
        {view === 'invoice' && <InvoiceView onBack={() => setView('orders')} />}
        <section hidden={view !== 'orders'}>
          <div className="page-heading">
            <div><h1>Campaign orders</h1></div>
            <div className="orders-heading-actions">
              <button className="button primary" type="button" onClick={() => setOfflineOpen(true)}>Add offline order</button>
              <button className="button ghost" type="button" disabled={loading} onClick={showAll}>Refresh</button>
            </div>
          </div>

          <div className={`notice${notice.error ? ' notice-error' : ''}`} role="status" hidden={!notice.text}>{notice.text}</div>

          {budget && (
            <section className="order-budget-summary" aria-live="polite">
              <div><span>Pending ad budget</span><strong>{formatUsd(budget.pendingAdBudget)}</strong></div>
              <div><span>Processing remaining balance</span><strong>{formatUsd(budget.processingRemainingBalance)}</strong></div>
              <div className="order-budget-total"><span>Total available ad budget</span><strong>{formatUsd(budget.pendingAdBudget + budget.processingRemainingBalance)}</strong></div>
            </section>
          )}

          {SEARCHES.map(item => (
            <form key={item.param} className="order-search" role="search" aria-label={item.label} onSubmit={event => handleSearch(event, item)}>
              <label htmlFor={item.id}>{item.label}</label>
              <input id={item.id} type="search" autoComplete="off" maxLength={100} placeholder={item.hint} aria-label={`Search by ${item.hint}`}
                value={search[item.param]} onChange={e => setSearch(current => ({ ...current, [item.param]: e.target.value }))} />
              <button className="button primary" type="submit" disabled={loading}>Search</button>
              <button className="button ghost" type="button" onClick={showAll}>Clear</button>
            </form>
          ))}

          {orders?.length > 0 && (
            <>
              <nav className="order-status-nav" role="tablist" aria-label="Filter orders by status">
                {ORDER_STATUSES.map(item => {
                  const active = item.value === activeStatus;
                  return (
                    <button key={item.value} ref={element => { tabRefs.current[item.value] = element; }}
                      className={`order-status-tab order-tab-${item.value}${active ? ' is-active' : ''}`} type="button" id={`orders-tab-${item.value}`}
                      role="tab" aria-selected={active} aria-controls={`orders-panel-${item.value}`} tabIndex={active ? 0 : -1}
                      aria-label={`${item.label}, ${counts[item.value]} order${counts[item.value] === 1 ? '' : 's'}`}
                      onClick={() => setActiveStatus(item.value)} onKeyDown={event => handleTabKey(event, item.value)}>
                      <span className="order-status-tab-label">{item.label}</span>
                      <span className="order-group-count">{counts[item.value]}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="orders-list">
                {ORDER_STATUSES.map(item => {
                  const visible = item.value === activeStatus && counts[item.value] > 0;
                  return (
                    <section key={item.value} className={`order-status-group order-group-${item.value}`} id={`orders-panel-${item.value}`}
                      role="tabpanel" aria-labelledby={`orders-tab-${item.value}`} hidden={!visible}>
                      <div className="order-status-group-list">
                        {visible && orders.filter(order => normaliseStatus(order.status) === item.value).map(order => (
                          <OrderCard key={`${order.id}:${revisions[order.id] || 0}`} order={order} now={now}
                            onOrderChange={handleOrderChange} onEdit={setEditing} onDelete={setDeleting} onRenew={setRenewing} />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </>
          )}
          <p className="orders-footer">{footer}</p>
        </section>
      </section>

      <OfflineOrderDialog open={offlineOpen} onClose={() => setOfflineOpen(false)} onCreated={handleOfflineCreated} />
      <EditOrderDialog order={editing} onClose={() => setEditing(null)} onSaved={handleEdited} />
      <RenewOrderDialog order={renewing} onClose={() => setRenewing(null)} onRenewed={handleRenewed} />
      <DeleteOrderDialog order={deleting} onClose={() => setDeleting(null)} onDeleted={handleDeleted} />
    </>
  );
}
