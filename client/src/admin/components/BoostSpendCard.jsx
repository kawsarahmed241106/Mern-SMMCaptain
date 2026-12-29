import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatUsd, statusLabel } from '../format.js';

const RANGES = [7, 30];
// Dates are Dhaka calendar days ("YYYY-MM-DD"), so they are formatted without any time zone shift.
const dateFormat = options => {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options });
  return date => format.format(new Date(`${date}T00:00:00Z`));
};
const shortDay = dateFormat({ day: 'numeric', month: 'short' });
const longDay = dateFormat({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** A round axis maximum at or above the largest value. */
function axisMax(value) {
  if (value <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map(factor => factor * step).find(max => max >= value);
}

/** Boost dollars spent per Bangladesh day, with the campaigns behind the selected day. */
export function BoostSpendCard() {
  const { request } = useAuth();
  const [range, setRange] = useState(RANGES[0]);
  const [end, setEnd] = useState(''); // '' = today
  const [selected, setSelected] = useState(''); // '' = the last day shown
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    const load = async () => {
      try {
        const result = await request(`/admin/boost-spend?days=${range}${end ? `&to=${end}` : ''}`);
        if (!current) return;
        setData(result);
        setError('');
      } catch (err) {
        if (current) setError(err.message || 'Could not load the boost spend.');
      }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => { current = false; clearInterval(timer); };
  }, [request, range, end]);

  const days = data?.days ?? [];
  const day = days.find(item => item.date === selected) || days.at(-1);
  const max = axisMax(Math.max(0, ...days.map(item => item.totalUsd)));
  const labelEvery = days.length > 10 ? 5 : 1;

  return (
    <section className="dash-card boost" aria-labelledby="boostSpendTitle">
      <div className="dash-card-heading">
        <div><h2 id="boostSpendTitle">Daily boost spend</h2></div>
        <div className="boost-controls">
          <div className="boost-range" role="group" aria-label="Days shown">
            {RANGES.map(count => (
              <button key={count} type="button" aria-pressed={range === count} onClick={() => setRange(count)}>{count} days</button>
            ))}
          </div>
          <input type="date" aria-label="Show a date" max={data?.today} value={end || data?.today || ''}
            onChange={event => {
              const value = event.target.value;
              setEnd(value && value < data?.today ? value : '');
              setSelected('');
            }} />
        </div>
      </div>

      {error && <p className="boost-error" role="alert">{error}</p>}

      <dl className="boost-totals">
        {[['Today', 'todayUsd'], ['Yesterday', 'yesterdayUsd'], ['This month', 'thisMonthUsd']].map(([label, key]) => (
          <div key={key}><dt>{label}</dt><dd>{data ? formatUsd(data.summary[key]) : '—'}</dd></div>
        ))}
      </dl>

      {day && (
        <div className="boost-body">
          <div className="boost-chart">
            <div className="boost-axis" aria-hidden="true"><span>{formatUsd(max)}</span><span>{formatUsd(max / 2)}</span><span>$0</span></div>
            <div className="boost-plot" role="group" aria-label="Boost spend per day">
              {days.map((item, index) => (
                <button key={item.date} type="button" className="boost-day" aria-pressed={item.date === day.date}
                  aria-label={`${longDay(item.date)}: ${formatUsd(item.totalUsd)}`} onClick={() => setSelected(item.date)}>
                  <span className="boost-bar" style={{ height: `${(item.totalUsd / max) * 100}%` }} />
                  <span className={`boost-tip${index < days.length / 3 ? ' is-start' : index >= (days.length * 2) / 3 ? ' is-end' : ''}`} aria-hidden="true">
                    <strong>{formatUsd(item.totalUsd)}</strong>{shortDay(item.date)}
                  </span>
                  {(days.length - 1 - index) % labelEvery === 0 && <span className="boost-label" aria-hidden="true">{shortDay(item.date)}</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="boost-detail" aria-live="polite">
            <div className="boost-detail-head"><span>{longDay(day.date)}</span><strong>{formatUsd(day.totalUsd)}</strong></div>
            {day.orders.length === 0
              ? <p className="dash-empty">No campaigns ran on this day.</p>
              : (
                <ul>
                  {day.orders.map(order => (
                    <li key={order.id}>
                      <div>
                        <strong>{order.orderNumber}{order.customerName ? ` — ${order.customerName}` : ''}</strong>
                        <span>Day {order.day} of {order.days} · {statusLabel(order.status)}</span>
                      </div>
                      <b>{formatUsd(order.spendUsd)}</b>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </div>
      )}
      {data && <p className="boost-foot">Total for these {days.length} days: <strong>{formatUsd(data.totalUsd)}</strong></p>}
    </section>
  );
}
