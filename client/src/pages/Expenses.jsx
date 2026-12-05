import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, ArrowRight, CalendarClock, CircleAlert, Receipt, Wallet } from 'lucide-react';
import api from '../lib/api';
import { formatCurrency } from '../utils/format';
import { formatExpenseDate } from '../utils/expenseDate';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Card, { CardBody } from '../components/ui/Card';
import Select from '../components/ui/Select';
import ExpenseModuleNav from '../components/expenses/ExpenseModuleNav';

const chartColors = [
  'var(--sidebar)',
  'var(--gold)',
  'var(--success)',
  'var(--warning)',
  'var(--muted)',
  'var(--danger)',
];
const moneyTick = (value) => new Intl.NumberFormat('en-IN', {
  notation: 'compact',
  maximumFractionDigits: 1,
}).format(value);

function ChartCard({ title, description, children, className = '' }) {
  return (
    <Card className={className}>
      <CardBody className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className="font-semibold text-text">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        </div>
        {children}
      </CardBody>
    </Card>
  );
}

function ExpenseRows({ title, rows = [], dateField = 'date', actionLabel = 'View all' }) {
  return (
    <Card>
      <CardBody className="space-y-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-text">{title}</h2>
          <Link className="text-sm font-medium text-primary hover:underline" to="/expenses/all">
            {actionLabel}
          </Link>
        </div>
        {rows.length ? (
          <div className="divide-y divide-border">
            {rows.map((expense) => (
              <Link
                key={expense._id}
                to={`/expenses/${expense._id}`}
                className="flex min-h-[60px] items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-text">{expense.title || expense.category}</p>
                  <p className="text-xs text-muted">
                    {expense.category} · {formatExpenseDate(expense[dateField] || expense.date)}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-text">
                  {formatCurrency(expense.amount)}
                </p>
              </Link>
            ))}
          </div>
        ) : (
          <p className="py-5 text-center text-sm text-muted">No expenses in this section.</p>
        )}
      </CardBody>
    </Card>
  );
}

export default function Expenses() {
  const [range, setRange] = React.useState('12m');
  const overviewQuery = useQuery({
    queryKey: ['expense-overview', range],
    queryFn: async () => {
      const { data } = await api.get('/expenses/overview', { params: { range } });
      return data.data;
    },
  });
  const overview = overviewQuery.data;
  const kpis = overview?.kpis || {};

  return (
    <main className="mx-auto w-full max-w-[1400px] space-y-5 pb-8 sm:space-y-6">
      <PageHeader
        title="Expense Overview"
        description="Monitor operating expenses, payment obligations, and category trends."
        actions={<Button as={Link} to="/expenses/new">Add expense</Button>}
      />
      <ExpenseModuleNav />

      {overviewQuery.isError ? (
        <div className="rounded border border-danger/30 bg-card p-4 text-sm text-danger" role="alert">
          <AlertCircle className="mr-2 inline h-4 w-4" />
          {overviewQuery.error?.response?.data?.message || 'Could not load expense overview.'}
          <Button variant="secondary" size="sm" onClick={() => overviewQuery.refetch()} className="ml-3">Retry</Button>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ['Total Expenses', formatCurrency(kpis.totalExpenses), Receipt],
              ['Current Month', formatCurrency(kpis.currentMonthExpenses), CalendarClock],
              ['Paid Expenses', formatCurrency(kpis.paidExpenses), Wallet],
              ['Pending Balance', formatCurrency(kpis.pendingExpenses), CalendarClock],
              ['Overdue Balance', formatCurrency(kpis.overdueExpenses), CircleAlert],
              ['Avg. Monthly (12 mo)', formatCurrency(kpis.averageMonthlyExpenses), Receipt],
            ].map(([label, value, Icon]) => (
              <Card key={label}>
                <CardBody className="flex min-h-[100px] items-center gap-3 p-4 sm:p-5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm text-muted">{label}</p>
                    <p className="mt-1 truncate text-xl font-bold tabular-nums text-text">
                      {overviewQuery.isLoading ? '—' : value}
                    </p>
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>

          <section className="grid gap-4 xl:grid-cols-2">
            <ChartCard
              title="Monthly expense trend"
              description="Recorded expenses by period. Cancelled records are excluded."
              className="xl:col-span-2"
            >
              <div className="flex justify-end">
                <Select
                  aria-label="Expense trend date range"
                  value={range}
                  onChange={(event) => setRange(event.target.value)}
                  className="w-full sm:max-w-44"
                >
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="6m">Last 6 months</option>
                  <option value="12m">Last 12 months</option>
                </Select>
              </div>
              <div className="h-64 w-full">
                {overviewQuery.isLoading ? (
                  <div className="flex h-full items-center justify-center text-sm text-muted">Loading expense trend…</div>
                ) : overview?.monthlyTrend?.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={overview.monthlyTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="expenseTrendFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--gold)" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="var(--gold)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: 'var(--muted)', fontSize: 12 }} />
                      <YAxis tickFormatter={moneyTick} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={52} />
                      <Tooltip formatter={(value) => formatCurrency(value)} />
                      <Area type="monotone" dataKey="amount" name="Expenses" stroke="var(--sidebar)" strokeWidth={2.5} fill="url(#expenseTrendFill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted">No expense data for this range.</div>
                )}
              </div>
            </ChartCard>

            <ChartCard title="Category distribution" description="Share of expenses for the selected period.">
              {overviewQuery.isLoading ? <p className="py-12 text-center text-sm text-muted">Loading categories…</p> :
                overview?.categoryDistribution?.length ? (
                  <div className="grid items-center gap-2 sm:grid-cols-[1fr_1fr]">
                    <div className="h-56 min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={overview.categoryDistribution} dataKey="amount" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
                            {overview.categoryDistribution.map((row, index) => <Cell key={row.name} fill={chartColors[index % chartColors.length]} />)}
                          </Pie>
                          <Tooltip formatter={(value) => formatCurrency(value)} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <ul className="space-y-2">
                      {overview.categoryDistribution.slice(0, 6).map((row, index) => (
                        <li key={row.name} className="flex items-center justify-between gap-2 text-sm">
                          <span className="flex min-w-0 items-center gap-2 text-text">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: chartColors[index % chartColors.length] }} />
                            <span className="truncate">{row.name}</span>
                          </span>
                          <span className="shrink-0 tabular-nums text-muted">{formatCurrency(row.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : <p className="py-12 text-center text-sm text-muted">No category data yet.</p>}
            </ChartCard>

            <ChartCard title="Payment status" description="Expense amount by current payment status.">
              {overviewQuery.isLoading ? <p className="py-12 text-center text-sm text-muted">Loading payment status…</p> :
                overview?.paymentStatusDistribution?.length ? (
                  <div className="grid items-center gap-2 sm:grid-cols-[1fr_1fr]">
                    <div className="h-56 min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={overview.paymentStatusDistribution} dataKey="amount" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
                            {overview.paymentStatusDistribution.map((row, index) => <Cell key={row.name} fill={chartColors[index % chartColors.length]} />)}
                          </Pie>
                          <Tooltip formatter={(value) => formatCurrency(value)} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <ul className="space-y-3">
                      {overview.paymentStatusDistribution.map((row, index) => (
                        <li key={row.name} className="flex items-center justify-between gap-2 text-sm">
                          <span className="flex items-center gap-2 capitalize text-text">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: chartColors[index % chartColors.length] }} />
                            {row.name}
                          </span>
                          <span className="tabular-nums text-muted">{formatCurrency(row.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : <p className="py-12 text-center text-sm text-muted">No payment data yet.</p>}
            </ChartCard>

            <ChartCard title="Monthly category comparison" description="Top categories across the selected period." className="xl:col-span-2">
              {overviewQuery.isLoading ? <p className="py-12 text-center text-sm text-muted">Loading comparison…</p> :
                overview?.monthlyCategoryComparison?.length && overview.comparisonCategories?.length ? (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overview.monthlyCategoryComparison} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: 'var(--muted)', fontSize: 12 }} />
                        <YAxis tickFormatter={moneyTick} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={52} />
                        <Tooltip formatter={(value) => formatCurrency(value)} />
                        {overview.comparisonCategories.map((category, index) => (
                          <Bar key={category} dataKey={category} stackId="expenses" fill={chartColors[index % chartColors.length]} radius={index === overview.comparisonCategories.length - 1 ? [3, 3, 0, 0] : 0} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="py-12 text-center text-sm text-muted">No category comparison data.</p>}
            </ChartCard>
          </section>

          <section className="grid gap-4 xl:grid-cols-2">
            <ExpenseRows title="Recent expenses" rows={overview?.recentExpenses} />
            <ExpenseRows title="Upcoming due dates" rows={overview?.upcomingDueDates} dateField="dueDate" />
            <ExpenseRows title="Overdue payment alerts" rows={overview?.overdueAlerts} dateField="dueDate" actionLabel="Manage expenses" />
            <ExpenseRows title="Highest expenses" rows={overview?.highestExpenses} />
          </section>

          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ['Outstanding payments', formatCurrency(kpis.pendingExpenses || 0), '/expenses/all?paymentStatus=pending'],
              ['Overdue payments', formatCurrency(kpis.overdueExpenses || 0), '/expenses/all?paymentStatus=overdue'],
              [
                'Top expense category',
                overview?.topCategories?.[0]
                  ? `${overview.topCategories[0].name} · ${formatCurrency(overview.topCategories[0].amount)}`
                  : 'No category data',
                '/expenses/categories',
              ],
            ].map(([label, value, to]) => (
              <Link key={label} to={to} className="group">
                <Card className="h-full transition-shadow group-hover:shadow-md">
                  <CardBody className="flex min-h-[88px] items-center justify-between gap-3 p-4">
                    <div>
                      <p className="text-sm text-muted">{label}</p>
                      <p className="mt-1 font-semibold text-text">{value}</p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted group-hover:text-primary" />
                  </CardBody>
                </Card>
              </Link>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
