import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { formatBdt, formatUsd } from '../format.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = value => String(value).padStart(2, '0');
/** "2026-12" → "December 2026" */
const monthName = month => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const sumOf = (days, key) => days.reduce((sum, day) => sum + day[key], 0);

/** Every month from the first order to today, newest first. */
function monthsBetween(firstDate, today) {
  const months = [];
  let [year, month] = today.split('-').map(Number);
  for (const first = firstDate.slice(0, 7); `${year}-${pad(month)}` >= first;) {
    months.push(`${year}-${pad(month)}`);
    month -= 1;
    if (!month) { month = 12; year -= 1; }
  }
  return months;
}

/** One row for each day of the month, up to today. */
function monthRows(month, { days, today }) {
  const byDate = new Map(days.map(day => [day.date, day]));
  const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  return Array.from({ length }, (_, i) => `${month}-${pad(i + 1)}`)
    .filter(date => date <= today)
    .map(date => byDate.get(date) ?? { date, totalUsd: 0, profitBdt: 0 });
}

/** Monthly report: new order dollars and profit for each day. */
export default function ReportsPage() {
  const { request } = useAuth();
  const [chosen, setChosen] = useState(''); // "YYYY-MM"; '' = this month
  const [data, setData] = useState(null); // one year of days, so changing month is instant
  const [error, setError] = useState('');
  const year = chosen.slice(0, 4);

  useEffect(() => { document.title = 'Reports | SMMCaptain Admin'; }, []);
  useEffect(() => {
    let current = true;
    request(`/admin/reports/sales${year ? `?year=${year}` : ''}`)
      .then(result => { if (current) { setData(result); setError(''); } })
      .catch(err => { if (current) setError(err.message || 'Could not load the report.'); });
    return () => { current = false; };
  }, [request, year]);

  const months = useMemo(() => (data ? monthsBetween(data.firstDate, data.today) : []), [data]);
  const month = chosen || data?.today.slice(0, 7) || '';
  const position = months.indexOf(month);
  const rows = data && String(data.year) === month.slice(0, 4) ? monthRows(month, data) : null;

  return (
    <section className="report">
      <div className="page-heading">
        <div><h1>Reports</h1></div>
        {data && (
          <div className="report-controls">
            <button className="button ghost" type="button" aria-label="Previous month" disabled={position >= months.length - 1} onClick={() => setChosen(months[position + 1])}>←</button>
            <select aria-label="Month" value={month} onChange={event => setChosen(event.target.value)}>
              {months.map(value => <option key={value} value={value}>{monthName(value)}</option>)}
            </select>
            <button className="button ghost" type="button" aria-label="Next month" disabled={position <= 0} onClick={() => setChosen(months[position - 1])}>→</button>
          </div>
        )}
      </div>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {!rows && !error && <p className="wa-empty">Loading…</p>}
      {rows && (
        <div className="report-scroll">
          <table className="report-table">
            <caption>{monthName(month)}</caption>
            <thead><tr><th scope="col">Day</th><th scope="col">New orders ($)</th><th scope="col">Daily profit (৳)</th></tr></thead>
            <tbody>
              {rows.map(day => (
                <tr key={day.date} className={day.totalUsd || day.profitBdt ? undefined : 'is-zero'}>
                  <th scope="row">{Number(day.date.slice(8))} {MONTHS[Number(month.slice(5)) - 1].slice(0, 3)}</th>
                  <td>{formatUsd(day.totalUsd)}</td>
                  <td>{formatBdt(day.profitBdt)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><th scope="row">Total</th><td>{formatUsd(sumOf(rows, 'totalUsd'))}</td><td>{formatBdt(sumOf(rows, 'profitBdt'))}</td></tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
