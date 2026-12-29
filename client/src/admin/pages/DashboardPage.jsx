import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import { BoostSpendCard } from '../components/BoostSpendCard.jsx';
import { NewOrderCards } from '../components/NewOrderCards.jsx';
import { Icon } from '../components/icons.jsx';
import { formatDate, formatUsd, statusLabel } from '../format.js';

const STATUS_ORDER = ['pending', 'processing', 'completed', 'partial', 'cancelled'];
const PROVIDER_LABELS = { green_api: 'Green API', meta_cloud: 'Meta Cloud API' };
const bdt = value => `৳${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const shortDate = value => formatDate(value).replace(' (Bangladesh time)', '');

function StatCard({ label, value, note, icon, tone, to }) {
  const body = (
    <>
      <div className="dash-stat-top"><span>{label}</span><Icon name={icon} size={20} /></div>
      <strong className="dash-stat-value">{value}</strong>
      <p className="dash-stat-note">{note}</p>
    </>
  );
  const className = `dash-card dash-stat${tone ? ` tone-${tone}` : ''}`;
  return to ? <Link className={className} to={to}>{body}</Link> : <div className={className}>{body}</div>;
}

function CardHeading({ title, subtitle, link, linkLabel }) {
  return (
    <div className="dash-card-heading">
      <div><h2>{title}</h2><p>{subtitle}</p></div>
      {link && <Link className="dash-link" to={link}>{linkLabel} <Icon name="arrow" size={14} /></Link>}
    </div>
  );
}

export default function DashboardPage() {
  const { request } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await request('/admin/dashboard'));
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load the dashboard.');
    }
  }, [request]);

  useEffect(() => {
    document.title = 'Dashboard | SMMCaptain Admin';
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const orders = data?.orders;
  const total = orders?.total || 0;
  const wa = data?.whatsapp;

  return (
    <div className="dash">
      <div className="dash-heading">
        <div>
          <h1>Dashboard</h1>
        </div>
        <Link className="dash-primary" to="/orders">View orders <Icon name="arrow" size={15} /></Link>
      </div>

      {error && <div className="dash-alert" role="alert"><Icon name="alert" /> {error}</div>}

      <div className="dash-grid dash-stats">
        <StatCard label="Total orders" icon="orders" to="/orders" value={data ? total : '—'}
          note={data ? `${orders.today} today · ${orders.thisMonth} this month` : 'Loading…'} />
        <StatCard label="Pending" icon="clock" tone="amber" to="/orders" value={data ? orders.byStatus.pending : '—'}
          note={data ? `${formatUsd(data.budget.pendingAdBudget)} ad budget waiting` : ' '} />
        <StatCard label="Processing" icon="layers" tone="blue" to="/orders" value={data ? orders.byStatus.processing : '—'}
          note={data ? `${formatUsd(data.budget.processingRemainingBalance)} budget remaining` : ' '} />
        <StatCard label="Completed" icon="check" tone="green" to="/orders" value={data ? orders.byStatus.completed : '—'}
          note={data ? `${orders.byStatus.partial} partial · ${orders.byStatus.cancelled} cancelled` : ' '} />
        <StatCard label="Revenue (online)" icon="wallet" value={data ? bdt(data.revenue.totalBdt) : '—'}
          note={data ? `${bdt(data.revenue.thisMonthBdt)} this month` : ' '} />
        <StatCard label="WhatsApp" icon="chat" tone={wa && !wa.providerReady ? 'red' : undefined} to="/whatsapp?tab=logs"
          value={data ? wa.sentToday : '—'}
          note={data ? `sent today · ${wa.scheduled} scheduled${wa.failedThisWeek ? ` · ${wa.failedThisWeek} failed (7 days)` : ''}` : ' '} />
      </div>

      <NewOrderCards totals={data?.newOrders} />
      <NewOrderCards kind="profit" totals={data?.newOrders} />

      <BoostSpendCard />

      <div className="dash-grid dash-columns">
        <section className="dash-card">
          <CardHeading title="Order status" subtitle="All paid orders by current state" link="/orders" linkLabel="Manage orders" />
          <div className="dash-bars">
            {STATUS_ORDER.map(status => {
              const count = orders?.byStatus[status] ?? 0;
              const width = total ? Math.max((count / total) * 100, count ? 3 : 0) : 0;
              return (
                <div className="dash-bar" key={status}>
                  <div className="dash-bar-label"><span>{statusLabel(status)}</span><strong>{data ? count : '—'}</strong></div>
                  <div className="dash-bar-track"><span className={`dash-bar-fill fill-${status}`} style={{ width: `${width}%` }} /></div>
                </div>
              );
            })}
          </div>

          <div className="dash-provider">
            <span className={`dash-dot${wa?.providerReady ? ' is-ok' : ' is-bad'}`} aria-hidden="true" />
            <div>
              <strong>{wa?.providerReady ? `WhatsApp via ${PROVIDER_LABELS[wa.provider]}` : 'WhatsApp not connected'}</strong>
              <p>{wa?.providerReady
                ? `${wa.queued} waiting to send now · ${wa.scheduled} scheduled`
                : wa?.providerIssue || 'Loading…'}</p>
            </div>
            <Link className="dash-link" to="/whatsapp?tab=settings">Settings <Icon name="arrow" size={14} /></Link>
          </div>
        </section>

        <section className="dash-card">
          <CardHeading title="Recent orders" subtitle="Latest paid and offline orders" link="/orders" linkLabel="View all" />
          <ul className="dash-recent">
            {data && data.recentOrders.length === 0 && <li className="dash-empty">No orders yet.</li>}
            {!data && !error && <li className="dash-empty">Loading…</li>}
            {data?.recentOrders.map(order => (
              <li key={order.id}>
                <div className="dash-recent-copy">
                  <strong>{order.orderNumber}{order.customerName ? ` — ${order.customerName}` : ''}</strong>
                  <span>
                    {order.offline ? 'Offline' : 'Online'}
                    {order.renewed ? ` · Renewed · ${order.renewed.totalDays} days · ${formatUsd(order.renewed.totalUsd)}` : order.days && order.dailyBudgetUsd ? ` · ${order.days} day${Number(order.days) === 1 ? '' : 's'} × $${order.dailyBudgetUsd}` : ''}
                    {' · '}{shortDate(order.createdAt)}
                  </span>
                </div>
                <span className={`dash-pill pill-${order.status}`}>{statusLabel(order.status)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
