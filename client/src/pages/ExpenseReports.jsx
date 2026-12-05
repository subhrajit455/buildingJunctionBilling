import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FileDown } from 'lucide-react';
import api from '../lib/api';
import { formatCurrency } from '../utils/format';
import { formatExpenseDate } from '../utils/expenseDate';
import Button from '../components/ui/Button';
import Card, { CardBody } from '../components/ui/Card';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import PageHeader from '../components/ui/PageHeader';
import ExpenseModuleNav from '../components/expenses/ExpenseModuleNav';

const today = () => new Date().toISOString().slice(0, 10);
const yearStart = () => `${new Date().getUTCFullYear()}-01-01`;
const colors = ['var(--sidebar)', 'var(--gold)', 'var(--success)', 'var(--warning)', 'var(--muted)', 'var(--danger)'];
const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const reportCurrency = (value) => `INR ${Number(value || 0).toFixed(2)}`;
const readThemeColor = (token) => {
  const color = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const match = color.match(/^#([0-9a-f]{6})$/i);
  if (!match) throw new Error(`Unable to resolve theme color ${token}.`);
  return [0, 2, 4].map((index) => Number.parseInt(match[1].slice(index, index + 2), 16));
};

function downloadCsv(report) {
  const rows = [
    ['Expense ID', 'Title', 'Category', 'Vendor / Payee', 'Expense Date', 'Due Date', 'Amount', 'Paid Amount', 'Remaining Amount', 'Payment Status', 'Payment Method'],
    ...(report.records || []).map((expense) => [
      expense._id,
      expense.title || '',
      expense.category,
      expense.payee || '',
      expense.date,
      expense.dueDate || '',
      expense.amount,
      expense.paidAmount,
      expense.remainingAmount,
      expense.paymentStatus,
      expense.paymentMethod,
    ]),
  ];
  const content = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'building-junction-expense-report.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function ExpenseReports() {
  const [from, setFrom] = React.useState(yearStart());
  const [to, setTo] = React.useState(today());
  const [category, setCategory] = React.useState('');
  const [payee, setPayee] = React.useState('');
  const [paymentStatus, setPaymentStatus] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState('');
  const [exportError, setExportError] = React.useState('');
  const categoriesQuery = useQuery({
    queryKey: ['expense-categories', 'active'],
    queryFn: async () => (await api.get('/expenses/categories', { params: { status: 'active', limit: 200 } })).data.data,
  });
  const reportQuery = useQuery({
    queryKey: ['expense-report', { from, to, category, payee, paymentStatus, paymentMethod }],
    queryFn: async () => (await api.get('/expenses/reports', {
      params: {
        from: from || undefined,
        to: to || undefined,
        category: category || undefined,
        payee: payee || undefined,
        paymentStatus: paymentStatus || undefined,
        paymentMethod: paymentMethod || undefined,
      },
    })).data.data,
    enabled: Boolean(from && to && from <= to),
  });
  const report = reportQuery.data;

  const exportPdf = async () => {
    if (!report) return;
    setExportError('');
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      doc.setFontSize(16);
      doc.text('Building Junction - Expense Report', 14, 16);
      doc.setFontSize(9);
      doc.text(`Period: ${formatExpenseDate(from)} to ${formatExpenseDate(to)} | Total: ${reportCurrency(report.summary.totalAmount)} | Paid: ${reportCurrency(report.summary.paidAmount)} | Remaining: ${reportCurrency(report.summary.remainingAmount)}`, 14, 23);
      autoTable(doc, {
        startY: 28,
        head: [['Date', 'Title', 'Category', 'Vendor / Payee', 'Amount (INR)', 'Paid (INR)', 'Remaining (INR)', 'Status']],
        body: (report.records || []).map((expense) => [
          formatExpenseDate(expense.date),
          expense.title || expense.category,
          expense.category,
          expense.payee || '—',
          Number(expense.amount || 0).toFixed(2),
          Number(expense.paidAmount || 0).toFixed(2),
          Number(expense.remainingAmount || 0).toFixed(2),
          expense.paymentStatus,
        ]),
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: readThemeColor('--sidebar') },
      });
      doc.save('building-junction-expense-report.pdf');
    } catch (error) {
      setExportError(error.message || 'Unable to export PDF.');
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1400px] space-y-5 pb-8 sm:space-y-6">
      <PageHeader title="Expense Reports" description="Analyze recorded expense totals by period, category, vendor, and payment status." />
      <ExpenseModuleNav />

      <Card>
        <CardBody className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          <Input label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          <Input label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          <Select label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {(categoriesQuery.data || []).map((item) => <option key={item._id} value={item.name}>{item.name}</option>)}
          </Select>
          <Input label="Vendor / payee" value={payee} onChange={(event) => setPayee(event.target.value)} placeholder="Filter by vendor" />
          <Select label="Payment status" value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="partial">Partially paid</option>
            <option value="overdue">Overdue</option>
          </Select>
          <Select label="Payment method" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
            <option value="">All methods</option>
            {['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Card', 'Cheque', 'Other'].map((value) => <option key={value} value={value}>{value}</option>)}
          </Select>
        </CardBody>
      </Card>

      {from && to && from > to && <p role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">The start date must be on or before the end date.</p>}
      {reportQuery.isError && <p role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{reportQuery.error?.response?.data?.message || 'Could not load expense report.'}</p>}
      {categoriesQuery.isError && <p role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{categoriesQuery.error?.response?.data?.message || 'Expense categories could not be loaded.'}</p>}
      {exportError && <p role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{exportError}</p>}

      {reportQuery.isLoading ? (
        <p className="py-10 text-center text-sm text-muted">Loading expense report…</p>
      ) : report && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Total Expenses', report.summary.totalAmount],
              ['Paid Amount', report.summary.paidAmount],
              ['Remaining Balance', report.summary.remainingAmount],
              ['Expense Records', report.summary.expenseCount],
            ].map(([label, value]) => (
              <Card key={label}><CardBody className="p-4"><p className="text-sm text-muted">{label}</p><p className="mt-1 text-xl font-bold tabular-nums text-text">{label === 'Expense Records' ? value : formatCurrency(value)}</p></CardBody></Card>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              Previous period: {formatCurrency(report.previousPeriod.totalAmount)}
              {' · '}
              {report.previousPeriod.changePercent == null ? 'No prior period baseline' : `${report.previousPeriod.changePercent > 0 ? '+' : ''}${report.previousPeriod.changePercent}%`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => downloadCsv(report)} className="gap-2"><Download className="h-4 w-4" />Export CSV</Button>
              <Button variant="secondary" onClick={exportPdf} className="gap-2"><FileDown className="h-4 w-4" />Export PDF</Button>
            </div>
          </div>
          {report.recordsTruncated && <p className="rounded border border-warning/30 bg-warning-soft p-3 text-sm text-warning">This report includes the first 5,000 matching records. Narrow the date range or filters for a complete export.</p>}

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardBody className="space-y-3 p-4 sm:p-5">
                <div><h2 className="font-semibold text-text">Monthly expense summary</h2><p className="text-sm text-muted">Actual expense totals by month.</p></div>
                {report.monthlySummary.length ? (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={report.monthlySummary} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="month" tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                        <YAxis tickFormatter={(value) => new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(value)} tick={{ fill: 'var(--muted)', fontSize: 11 }} width={48} />
                        <Tooltip formatter={(value) => formatCurrency(value)} />
                        <Bar dataKey="amount" name="Expenses" fill="var(--gold)" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="py-10 text-center text-sm text-muted">No monthly expense data in this period.</p>}
              </CardBody>
            </Card>
            <Card>
              <CardBody className="space-y-3 p-4 sm:p-5">
                <div><h2 className="font-semibold text-text">Category-wise spending</h2><p className="text-sm text-muted">Expense count and amount by category.</p></div>
                {report.categorySpending.length ? (
                  <div className="grid items-center gap-2 sm:grid-cols-[1fr_1fr]">
                    <div className="h-56 min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={report.categorySpending} dataKey="amount" nameKey="name" innerRadius={45} outerRadius={78}>
                            {report.categorySpending.map((item, index) => <Cell key={item.name} fill={colors[index % colors.length]} />)}
                          </Pie>
                          <Tooltip formatter={(value) => formatCurrency(value)} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="max-h-56 space-y-2 overflow-auto">
                      {report.categorySpending.map((item, index) => <div key={item.name} className="flex justify-between gap-2 text-sm"><span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors[index % colors.length] }} /><span className="truncate">{item.name}</span></span><span className="shrink-0 tabular-nums">{formatCurrency(item.amount)}</span></div>)}
                    </div>
                  </div>
                ) : <p className="py-10 text-center text-sm text-muted">No category spending in this period.</p>}
              </CardBody>
            </Card>
            <Card>
              <CardBody className="space-y-3 p-4 sm:p-5">
                <h2 className="font-semibold text-text">Vendor-wise expenses</h2>
                {report.vendorSpending.length ? <div className="space-y-3">{report.vendorSpending.slice(0, 10).map((item) => <div key={item.name} className="flex items-center justify-between gap-3 text-sm"><div className="min-w-0"><p className="truncate font-medium text-text">{item.name}</p><p className="text-xs text-muted">{item.count} expense records</p></div><p className="shrink-0 font-semibold tabular-nums">{formatCurrency(item.amount)}</p></div>)}</div> : <p className="py-8 text-center text-sm text-muted">No vendor data in this period.</p>}
              </CardBody>
            </Card>
            <Card>
              <CardBody className="space-y-3 p-4 sm:p-5">
                <h2 className="font-semibold text-text">Payment status report</h2>
                {report.paymentStatusReport.length ? <div className="space-y-3">{report.paymentStatusReport.map((item, index) => <div key={item.name} className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2 capitalize"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors[index % colors.length] }} />{item.name} · {item.count} records</span><span className="font-semibold tabular-nums">{formatCurrency(item.amount)}</span></div>)}</div> : <p className="py-8 text-center text-sm text-muted">No payment status data in this period.</p>}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardBody className="space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h2 className="font-semibold text-text">Expense records</h2><p className="text-sm text-muted">{report.records.length} records shown</p></div>
                <span className="text-sm font-semibold text-text">Total: {formatCurrency(report.summary.totalAmount)}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-muted"><th className="px-2 py-3">Date</th><th className="px-2 py-3">Expense</th><th className="px-2 py-3">Category</th><th className="px-2 py-3">Vendor</th><th className="px-2 py-3 text-right">Amount</th><th className="px-2 py-3 text-right">Paid</th><th className="px-2 py-3 text-right">Remaining</th><th className="px-2 py-3">Status</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {report.records.map((expense) => <tr key={expense._id}><td className="px-2 py-3">{formatExpenseDate(expense.date)}</td><td className="max-w-48 truncate px-2 py-3 font-medium">{expense.title || expense.category}</td><td className="px-2 py-3">{expense.category}</td><td className="px-2 py-3">{expense.payee || '—'}</td><td className="px-2 py-3 text-right tabular-nums">{formatCurrency(expense.amount)}</td><td className="px-2 py-3 text-right tabular-nums">{formatCurrency(expense.paidAmount)}</td><td className="px-2 py-3 text-right tabular-nums">{formatCurrency(expense.remainingAmount)}</td><td className="px-2 py-3 capitalize">{expense.paymentStatus}</td></tr>)}
                    {!report.records.length && <tr><td colSpan="8" className="px-2 py-10 text-center text-muted">No expense records match the selected filters.</td></tr>}
                  </tbody>
                </table>
              </div>
            </CardBody>
          </Card>
        </>
      )}
    </main>
  );
}
