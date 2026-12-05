import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText, Pencil, Receipt } from 'lucide-react';
import api from '../lib/api';
import { formatCurrency, formatInputDate } from '../utils/format';
import { formatExpenseDate } from '../utils/expenseDate';
import Button from '../components/ui/Button';
import Card, { CardBody } from '../components/ui/Card';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import PageHeader from '../components/ui/PageHeader';
import ExpenseModuleNav from '../components/expenses/ExpenseModuleNav';

const methods = ['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Cheque', 'Other'];
const paymentKey = () => globalThis.crypto?.randomUUID?.() || `payment-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const statusClass = (status) => status === 'paid'
  ? 'bg-success/10 text-success'
  : status === 'overdue'
    ? 'bg-danger/10 text-danger'
    : status === 'partial'
      ? 'bg-warning/10 text-warning'
      : 'bg-page-bg text-muted';

export default function ExpenseDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const paymentKeyRef = React.useRef(paymentKey());
  const [payment, setPayment] = React.useState({
    amount: '',
    date: formatInputDate(new Date()),
    paymentMethod: 'Cash',
    reference: '',
    notes: '',
  });
  const [error, setError] = React.useState('');
  const expenseQuery = useQuery({
    queryKey: ['expense', id],
    queryFn: async () => (await api.get(`/expenses/${id}`)).data.data,
  });
  const expense = expenseQuery.data;

  const refreshExpenseData = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['expense', id] }),
    queryClient.invalidateQueries({ queryKey: ['expenses'] }),
    queryClient.invalidateQueries({ queryKey: ['expense-overview'] }),
    queryClient.invalidateQueries({ queryKey: ['expense-analytics'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
  ]);
  const paymentMutation = useMutation({
    mutationFn: async (paymentData = payment) => {
      setError('');
      return api.post(`/expenses/${id}/payments`, {
        ...paymentData,
        amount: Number(paymentData.amount),
        idempotencyKey: paymentKeyRef.current,
      });
    },
    onSuccess: async () => {
      setPayment((current) => ({ ...current, amount: '', reference: '', notes: '' }));
      paymentKeyRef.current = paymentKey();
      await refreshExpenseData();
    },
    onError: (paymentError) => setError(paymentError.response?.data?.message || paymentError.message || 'Unable to record payment.'),
  });
  const cancelMutation = useMutation({
    mutationFn: () => api.patch(`/expenses/${id}/cancel`),
    onSuccess: async () => {
      await refreshExpenseData();
      navigate('/expenses/all');
    },
    onError: (cancelError) => setError(cancelError.response?.data?.message || cancelError.message || 'Unable to cancel expense.'),
  });

  if (expenseQuery.isLoading) return <p className="p-6 text-center text-muted">Loading expense details…</p>;
  if (expenseQuery.isError || !expense) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <PageHeader title="Expense not found" description={expenseQuery.error?.response?.data?.message || 'This expense record could not be loaded.'} />
        <Button as={Link} to="/expenses/all" variant="secondary"><ArrowLeft className="h-4 w-4" />Back to expenses</Button>
      </div>
    );
  }

  const handleCancel = () => {
    if (window.confirm('Cancel this expense record? It will be retained in audit history and excluded from reports.')) cancelMutation.mutate();
  };
  const updatePayment = (field, value) => {
    setPayment((current) => ({ ...current, [field]: value }));
    paymentKeyRef.current = paymentKey();
  };
  const markRemainingAsPaid = () => {
    if (!window.confirm(`Record ${formatCurrency(expense.remainingAmount)} as a payment for this expense?`)) return;
    paymentKeyRef.current = paymentKey();
    paymentMutation.mutate({ ...payment, amount: String(expense.remainingAmount) });
  };

  return (
    <main className="mx-auto w-full max-w-[1080px] space-y-5 pb-8 sm:space-y-6">
      <PageHeader
        title={expense.title || expense.category}
        description={`${expense.category} · Recorded ${formatExpenseDate(expense.date)}`}
        actions={
          <>
            <Button as={Link} to="/expenses/all" variant="secondary"><ArrowLeft className="h-4 w-4" />All expenses</Button>
            {expense.status === 'active' && <Button as={Link} to={`/expenses/${id}/edit`} variant="secondary"><Pencil className="h-4 w-4" />Edit</Button>}
          </>
        }
      />
      <ExpenseModuleNav />
      {error && <div role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{error}</div>}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardBody className="space-y-5 p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-muted">Expense amount</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-text">{formatCurrency(expense.amount)}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-sm font-medium capitalize ${statusClass(expense.paymentStatus)}`}>
                  {expense.paymentStatus === 'partial' ? 'Partially paid' : expense.paymentStatus}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-3">
                <div><p className="text-sm text-muted">Paid</p><p className="mt-1 font-semibold tabular-nums text-text">{formatCurrency(expense.paidAmount)}</p></div>
                <div><p className="text-sm text-muted">Remaining</p><p className="mt-1 font-semibold tabular-nums text-text">{formatCurrency(expense.remainingAmount)}</p></div>
                <div><p className="text-sm text-muted">Due date</p><p className="mt-1 font-medium text-text">{formatExpenseDate(expense.dueDate)}</p></div>
              </div>
              <dl className="grid gap-x-4 gap-y-3 border-t border-border pt-4 sm:grid-cols-2">
                <div><dt className="text-xs uppercase tracking-wide text-muted">Vendor / payee</dt><dd className="mt-1 font-medium text-text">{expense.payee || '—'}</dd></div>
                <div><dt className="text-xs uppercase tracking-wide text-muted">Payment method</dt><dd className="mt-1 font-medium text-text">{expense.paymentMethod}</dd></div>
                <div><dt className="text-xs uppercase tracking-wide text-muted">Transaction reference</dt><dd className="mt-1 break-words font-medium text-text">{expense.transactionReference || '—'}</dd></div>
                <div><dt className="text-xs uppercase tracking-wide text-muted">Record status</dt><dd className="mt-1 font-medium capitalize text-text">{expense.status}</dd></div>
              </dl>
              {expense.description && <div className="border-t border-border pt-4"><p className="text-xs uppercase tracking-wide text-muted">Description</p><p className="mt-1 whitespace-pre-wrap text-sm text-text">{expense.description}</p></div>}
              {expense.notes && <div><p className="text-xs uppercase tracking-wide text-muted">Notes</p><p className="mt-1 whitespace-pre-wrap text-sm text-text">{expense.notes}</p></div>}
              {expense.receipt?.fileUrl && (
                <a href={expense.receipt.fileUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2 border-t border-border pt-3 font-medium text-primary">
                  {expense.receipt.mimeType === 'application/pdf' ? <FileText className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}
                  View bill / receipt
                </a>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardBody className="space-y-4 p-4 sm:p-6">
              <div>
                <h2 className="font-semibold text-text">Payment history</h2>
                <p className="mt-1 text-sm text-muted">Payments are recorded separately and do not duplicate expense totals.</p>
              </div>
              {expense.payments?.length ? (
                <div className="divide-y divide-border">
                  {expense.payments.map((item) => (
                    <div key={item._id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div>
                        <p className="font-medium text-text">{formatExpenseDate(item.date)} · {item.paymentMethod}</p>
                        <p className="text-sm text-muted">{item.reference || item.notes || 'No reference'}</p>
                      </div>
                      <p className="font-semibold tabular-nums text-text">{formatCurrency(item.amount)}</p>
                    </div>
                  ))}
                </div>
              ) : <p className="py-4 text-sm text-muted">No payments have been recorded.</p>}
            </CardBody>
          </Card>
          {expense.auditTrail?.length > 0 && (
            <Card>
              <CardBody className="space-y-3 p-4 sm:p-6">
                <div>
                  <h2 className="font-semibold text-text">Activity history</h2>
                  <p className="mt-1 text-sm text-muted">Changes and payment actions recorded for this expense.</p>
                </div>
                <div className="divide-y divide-border">
                  {[...expense.auditTrail].reverse().map((entry, index) => (
                    <div key={`${entry.action}-${entry.date}-${index}`} className="flex items-start justify-between gap-3 py-3">
                      <div>
                        <p className="font-medium capitalize text-text">{String(entry.action || '').replace(/_/g, ' ')}</p>
                        <p className="mt-0.5 text-xs text-muted">{formatExpenseDate(entry.date)}</p>
                      </div>
                      {entry.details?.amount != null && <p className="shrink-0 text-sm tabular-nums text-muted">{formatCurrency(entry.details.amount)}</p>}
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>
          )}
        </div>

        <aside className="space-y-4">
          {expense.status === 'active' && Number(expense.remainingAmount) > 0 && (
            <Card>
              <CardBody className="space-y-4 p-4 sm:p-5">
                <div>
                  <h2 className="font-semibold text-text">Record a payment</h2>
                  <p className="mt-1 text-sm text-muted">Pay any amount up to the remaining balance.</p>
                </div>
                <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); paymentMutation.mutate(); }}>
                  <Button type="button" variant="secondary" className="w-full" loading={paymentMutation.isPending} onClick={markRemainingAsPaid}>
                    Mark remaining balance as paid ({formatCurrency(expense.remainingAmount)})
                  </Button>
                  <Input label="Payment amount (₹)" type="number" min="0.01" step="0.01" required value={payment.amount} onChange={(event) => updatePayment('amount', event.target.value)} />
                  <Input label="Payment date" type="date" required value={payment.date} onChange={(event) => updatePayment('date', event.target.value)} />
                  <Select label="Payment method" value={payment.paymentMethod} onChange={(event) => updatePayment('paymentMethod', event.target.value)}>
                    {methods.map((method) => <option key={method} value={method}>{method}</option>)}
                  </Select>
                  <Input label="Reference (optional)" value={payment.reference} onChange={(event) => updatePayment('reference', event.target.value)} maxLength={200} />
                  <Input label="Notes (optional)" value={payment.notes} onChange={(event) => updatePayment('notes', event.target.value)} maxLength={500} />
                  <Button type="submit" className="w-full" loading={paymentMutation.isPending}>Record payment</Button>
                </form>
              </CardBody>
            </Card>
          )}
          {expense.status === 'active' && (
            <Card>
              <CardBody className="space-y-3 p-4 sm:p-5">
                <h2 className="font-semibold text-text">Record actions</h2>
                <Button variant="danger" className="w-full" loading={cancelMutation.isPending} onClick={handleCancel}>Cancel expense</Button>
                <p className="text-xs text-muted">Cancellation preserves the record and payment audit trail.</p>
              </CardBody>
            </Card>
          )}
        </aside>
      </div>
    </main>
  );
}
