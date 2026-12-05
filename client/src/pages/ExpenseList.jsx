import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownUp, Download, Eye, FileDown, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import api from '../lib/api';
import { formatCurrency } from '../utils/format';
import { formatExpenseDate } from '../utils/expenseDate';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Card, { CardBody } from '../components/ui/Card';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import EmptyState from '../components/ui/EmptyState';
import ResponsiveList from '../components/ui/ResponsiveList';
import Pagination from '../components/ui/Pagination';
import ExpenseModuleNav from '../components/expenses/ExpenseModuleNav';
import useDebounce from '../hooks/useDebounce';

const paymentStatusLabel = (status) => ({
  paid: 'Paid',
  pending: 'Pending',
  partial: 'Partially paid',
  overdue: 'Overdue',
}[status] || status || 'Pending');
const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const themeRgb = (token) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const match = value.match(/^#([0-9a-f]{6})$/i);
  if (!match) throw new Error(`Unable to resolve theme color ${token}.`);
  return [0, 2, 4].map((index) => Number.parseInt(match[1].slice(index, index + 2), 16));
};

export default function ExpenseList() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState('');
  const [paymentStatus, setPaymentStatus] = React.useState(searchParams.get('paymentStatus') || '');
  const [recordStatus, setRecordStatus] = React.useState('active');
  const [searchText, setSearchText] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [sortBy, setSortBy] = React.useState('date');
  const [sortOrder, setSortOrder] = React.useState('desc');
  const [exporting, setExporting] = React.useState(false);
  const [exportError, setExportError] = React.useState('');
  const search = useDebounce(searchText, 300);
  const categoriesQuery = useQuery({
    queryKey: ['expense-categories', 'active'],
    queryFn: async () => (await api.get('/expenses/categories', { params: { status: 'active', limit: 200 } })).data.data,
  });
  const expensesQuery = useQuery({
    queryKey: ['expenses', { from, to, category, paymentMethod, paymentStatus, recordStatus, search, page, sortBy, sortOrder }],
    queryFn: async () => (await api.get('/expenses', {
      params: {
        from: from || undefined,
        to: to || undefined,
        category: category || undefined,
        paymentMethod: paymentMethod || undefined,
        paymentStatus: paymentStatus || undefined,
        status: recordStatus,
        search: search || undefined,
        page,
        limit: 20,
        sortBy,
        sortOrder,
      },
    })).data,
  });

  const cancelMutation = useMutation({
    mutationFn: (id) => api.patch(`/expenses/${id}/cancel`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['expense-overview'] });
      queryClient.invalidateQueries({ queryKey: ['expense-analytics'] });
    },
  });

  const list = expensesQuery.data?.data || [];
  const pagination = expensesQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 };
  const categories = categoriesQuery.data || [];
  const toggleSort = (field) => {
    setSortOrder(sortBy === field && sortOrder === 'asc' ? 'desc' : 'asc');
    setSortBy(field);
    setPage(1);
  };
  const exportFilteredExpenses = async (format) => {
    setExporting(true);
    setExportError('');
    try {
      const params = {
        from: from || undefined,
        to: to || undefined,
        category: category || undefined,
        paymentMethod: paymentMethod || undefined,
        paymentStatus: paymentStatus || undefined,
        status: recordStatus,
        search: search || undefined,
        sortBy,
        sortOrder,
        page: 1,
        limit: 100,
      };
      const first = (await api.get('/expenses', { params })).data;
      const total = first.pagination?.total || first.data?.length || 0;
      if (total > 5000) throw new Error('More than 5,000 expenses match these filters. Narrow the date range before exporting.');
      const records = [...(first.data || [])];
      for (let nextPage = 2; nextPage <= (first.pagination?.totalPages || 1); nextPage += 1) {
        const pageResult = (await api.get('/expenses', { params: { ...params, page: nextPage } })).data;
        records.push(...(pageResult.data || []));
      }

      if (format === 'csv') {
        const rows = [
          ['Expense ID', 'Title', 'Category', 'Vendor / Payee', 'Expense Date', 'Due Date', 'Amount', 'Paid Amount', 'Remaining Amount', 'Payment Status', 'Payment Method', 'Record Status'],
          ...records.map((expense) => [
            expense._id, expense.title || '', expense.category, expense.payee || '',
            formatExpenseDate(expense.date), formatExpenseDate(expense.dueDate),
            expense.amount, expense.paidAmount, expense.remainingAmount, expense.paymentStatus,
            expense.paymentMethod, expense.status,
          ]),
        ];
        const blobUrl = URL.createObjectURL(new Blob([`\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
        const download = document.createElement('a');
        download.href = blobUrl;
        download.download = 'building-junction-expenses.csv';
        document.body.appendChild(download);
        download.click();
        download.remove();
        URL.revokeObjectURL(blobUrl);
      } else {
        const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        doc.setFontSize(16);
        doc.text('Building Junction - Expenses', 14, 16);
        doc.setFontSize(9);
        doc.text(`${records.length} filtered expense records`, 14, 23);
        autoTable(doc, {
          startY: 28,
          head: [['Date', 'Title', 'Category', 'Vendor / Payee', 'Amount (INR)', 'Paid (INR)', 'Remaining (INR)', 'Payment status']],
          body: records.map((expense) => [
            formatExpenseDate(expense.date), expense.title || expense.category, expense.category,
            expense.payee || '—', Number(expense.amount || 0).toFixed(2),
            Number(expense.paidAmount || 0).toFixed(2), Number(expense.remainingAmount || 0).toFixed(2),
            paymentStatusLabel(expense.paymentStatus),
          ]),
          styles: { fontSize: 8, cellPadding: 2 },
          headStyles: { fillColor: themeRgb('--sidebar') },
        });
        doc.save('building-junction-expenses.pdf');
      }
    } catch (error) {
      setExportError(error.response?.data?.message || error.message || 'Unable to export expenses.');
    } finally {
      setExporting(false);
    }
  };
  const statusClass = (status) => status === 'paid'
    ? 'bg-success/10 text-success'
    : status === 'overdue'
      ? 'bg-danger/10 text-danger'
      : status === 'partial'
        ? 'bg-warning/10 text-warning'
        : 'bg-page-bg text-muted';
  const sortHeader = (label, field) => (
    <button
      type="button"
      onClick={() => toggleSort(field)}
      className="inline-flex min-h-[36px] items-center gap-1 font-medium"
    >
      {label}<ArrowDownUp className="h-3 w-3" />
    </button>
  );

  const columns = [
    { header: sortHeader('Expense', 'title'), accessor: (row) => <span className="font-medium text-text">{row.title || row.category}</span> },
    { header: sortHeader('Category', 'category'), accessor: (row) => row.category },
    { header: sortHeader('Vendor / Payee', 'payee'), accessor: (row) => row.payee || '—' },
    { header: sortHeader('Date', 'date'), accessor: (row) => formatExpenseDate(row.date) },
    {
      header: sortHeader('Amount', 'amount'),
      align: 'right',
      isNumeric: true,
      accessor: (row) => <span className="font-semibold tabular-nums">{formatCurrency(row.amount)}</span>,
    },
    { header: sortHeader('Paid', 'paidAmount'), align: 'right', isNumeric: true, accessor: (row) => formatCurrency(row.paidAmount || 0) },
    { header: 'Remaining', align: 'right', isNumeric: true, accessor: (row) => formatCurrency(row.remainingAmount ?? row.amount) },
    {
      header: 'Payment status',
      accessor: (row) => <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusClass(row.paymentStatus)}`}>{paymentStatusLabel(row.paymentStatus)}</span>,
    },
    {
      header: 'Actions',
      align: 'right',
      accessor: (row) => (
        <div className="flex justify-end gap-1">
          <Button as={Link} to={`/expenses/${row._id}`} variant="ghost" size="sm" aria-label="View expense"><Eye className="h-4 w-4" /></Button>
          {row.status === 'active' && (
            <>
              <Button as={Link} to={`/expenses/${row._id}/edit`} variant="ghost" size="sm" aria-label="Edit expense"><Pencil className="h-4 w-4" /></Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-danger"
                aria-label="Cancel expense"
                loading={cancelMutation.isPending && cancelMutation.variables === row._id}
                onClick={() => {
                  if (window.confirm('Cancel this expense? It will remain in the audit history and be excluded from expense reports.')) {
                    cancelMutation.mutate(row._id);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const renderCard = (row) => (
    <Card key={row._id}>
      <CardBody className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link to={`/expenses/${row._id}`} className="font-semibold text-text hover:text-primary">{row.title || row.category}</Link>
            <p className="mt-1 text-sm text-muted">{row.category} · {formatExpenseDate(row.date)}</p>
            <p className="text-sm text-muted">{row.payee || 'No vendor / payee'}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-semibold tabular-nums text-text">{formatCurrency(row.amount)}</p>
            <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${statusClass(row.paymentStatus)}`}>{paymentStatusLabel(row.paymentStatus)}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-sm">
          <div><p className="text-muted">Paid</p><p className="font-medium tabular-nums">{formatCurrency(row.paidAmount || 0)}</p></div>
          <div><p className="text-muted">Remaining</p><p className="font-medium tabular-nums">{formatCurrency(row.remainingAmount ?? row.amount)}</p></div>
        </div>
        <div className="flex justify-end gap-2 border-t border-border pt-2">
          <Button as={Link} to={`/expenses/${row._id}`} variant="secondary" size="sm"><Eye className="h-4 w-4" />Details</Button>
          {row.status === 'active' && <Button as={Link} to={`/expenses/${row._id}/edit`} variant="secondary" size="sm"><Pencil className="h-4 w-4" />Edit</Button>}
        </div>
      </CardBody>
    </Card>
  );

  return (
    <main className="mx-auto w-full max-w-[1400px] space-y-5 pb-8 sm:space-y-6">
      <PageHeader
        title="All Expenses"
        description="Search, filter, review, and manage expense records and payment balances."
        actions={
          <>
            <Button variant="secondary" loading={exporting} onClick={() => exportFilteredExpenses('csv')} className="gap-2"><Download className="h-4 w-4" />Export CSV</Button>
            <Button variant="secondary" loading={exporting} onClick={() => exportFilteredExpenses('pdf')} className="gap-2"><FileDown className="h-4 w-4" />Export PDF</Button>
            <Button as={Link} to="/expenses/new" className="gap-2"><Plus className="h-4 w-4" />Add expense</Button>
          </>
        }
      />
      <ExpenseModuleNav />
      {exportError && <p role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{exportError}</p>}
      {categoriesQuery.isError && <p role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{categoriesQuery.error?.response?.data?.message || 'Expense categories could not be loaded.'}</p>}

      <Card>
        <CardBody className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <Input
            aria-label="Search expenses"
            placeholder="Search title, category, payee…"
            value={searchText}
            onChange={(event) => { setSearchText(event.target.value); setPage(1); }}
            rightElement={<Search className="h-4 w-4 text-muted" />}
          />
          <Input label="From" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
          <Input label="To" type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
          <Select aria-label="Category" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
            <option value="">All categories</option>
            {categories.map((item) => <option key={item._id} value={item.name}>{item.name}</option>)}
          </Select>
          <Select aria-label="Payment status" value={paymentStatus} onChange={(event) => { setPaymentStatus(event.target.value); setPage(1); }}>
            <option value="">All payment statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="partial">Partially paid</option>
            <option value="overdue">Overdue</option>
          </Select>
          <Select aria-label="Payment method" value={paymentMethod} onChange={(event) => { setPaymentMethod(event.target.value); setPage(1); }}>
            <option value="">All payment methods</option>
            {['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Card', 'Cheque', 'Other'].map((value) => <option key={value} value={value}>{value}</option>)}
          </Select>
          <Select aria-label="Record status" value={recordStatus} onChange={(event) => { setRecordStatus(event.target.value); setPage(1); }}>
            <option value="active">Active expenses</option>
            <option value="cancelled">Cancelled expenses</option>
            <option value="all">All records</option>
          </Select>
          <Button variant="secondary" onClick={() => {
            setFrom(''); setTo(''); setCategory(''); setPaymentMethod(''); setPaymentStatus(''); setRecordStatus('active'); setSearchText(''); setPage(1);
          }}>Clear filters</Button>
        </CardBody>
      </Card>

      {cancelMutation.isError && <p className="rounded border border-danger/30 bg-card p-3 text-sm text-danger" role="alert">{cancelMutation.error?.response?.data?.message || 'Unable to cancel expense.'}</p>}
      {expensesQuery.isError ? (
        <div className="rounded border border-danger/30 bg-card p-5 text-center text-danger" role="alert">
          {expensesQuery.error?.response?.data?.message || 'Could not load expenses.'}
          <Button variant="secondary" onClick={() => expensesQuery.refetch()} className="ml-3">Retry</Button>
        </div>
      ) : list.length === 0 && !expensesQuery.isLoading ? (
        <EmptyState
          icon={Search}
          title="No matching expenses"
          description="Adjust the search or filters, or add an expense record."
          action={<Button as={Link} to="/expenses/new" className="gap-2"><Plus className="h-4 w-4" />Add expense</Button>}
        />
      ) : (
        <>
          <ResponsiveList data={list} columns={columns} loading={expensesQuery.isLoading} renderMobileCard={renderCard} />
          <Pagination
            currentPage={pagination.page || page}
            totalPages={pagination.totalPages || 1}
            total={pagination.total || 0}
            limit={pagination.limit || 20}
            onPageChange={setPage}
          />
        </>
      )}
    </main>
  );
}
