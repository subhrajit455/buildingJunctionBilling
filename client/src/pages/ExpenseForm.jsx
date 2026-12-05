import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Upload, X } from 'lucide-react';
import api from '../lib/api';
import Button from '../components/ui/Button';
import Card, { CardBody } from '../components/ui/Card';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import PageHeader from '../components/ui/PageHeader';
import ExpenseModuleNav from '../components/expenses/ExpenseModuleNav';
import { formatInputDate } from '../utils/format';
import { formatExpenseDateInput } from '../utils/expenseDate';
import useUnsavedChanges from '../hooks/useUnsavedChanges';

const today = () => formatInputDate(new Date());
const newPaymentKey = () => globalThis.crypto?.randomUUID?.() || `expense-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const emptyValues = () => ({
  title: '',
  category: '',
  amount: '',
  date: today(),
  dueDate: '',
  payee: '',
  paymentMethod: 'Cash',
  paidAmount: '0',
  transactionReference: '',
  description: '',
  notes: '',
});
const methods = ['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Cheque', 'Other'];

export default function ExpenseForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { markDirty, markClean, confirmDiscard } = useUnsavedChanges();
  const isEditing = Boolean(id);
  const [values, setValues] = React.useState(emptyValues);
  const [receipt, setReceipt] = React.useState(null);
  const [receiptFile, setReceiptFile] = React.useState(null);
  const [error, setError] = React.useState('');

  const categoryQuery = useQuery({
    queryKey: ['expense-categories', 'active'],
    queryFn: async () => (await api.get('/expenses/categories', { params: { status: 'active', limit: 200 } })).data.data,
  });
  const expenseQuery = useQuery({
    queryKey: ['expense', id],
    enabled: isEditing,
    queryFn: async () => (await api.get(`/expenses/${id}`)).data.data,
  });
  const categoryOptions = categoryQuery.data || [];
  const currentCategoryIsInactive = isEditing &&
    values.category &&
    !categoryOptions.some((category) => category.name === values.category);

  React.useEffect(() => {
    if (!expenseQuery.data) return;
    const expense = expenseQuery.data;
    setValues({
      title: expense.title || '',
      category: expense.category || '',
      amount: String(expense.amount ?? ''),
      date: formatExpenseDateInput(expense.date),
      dueDate: formatExpenseDateInput(expense.dueDate),
      payee: expense.payee || '',
      paymentMethod: expense.paymentMethod || 'Cash',
      paidAmount: String(expense.paidAmount || 0),
      transactionReference: expense.transactionReference || '',
      description: expense.description || '',
      notes: expense.notes || '',
    });
    setReceipt(expense.receipt?.fileUrl ? expense.receipt : null);
  }, [expenseQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      setError('');
      let savedReceipt = receipt;
      if (receiptFile) {
        const formData = new FormData();
        formData.append('file', receiptFile);
        savedReceipt = (await api.post('/expenses/upload-receipt', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })).data.data;
      }
      const payload = {
        ...values,
        amount: Number(values.amount),
        dueDate: values.dueDate || null,
        receipt: savedReceipt,
      };
      if (isEditing) {
        delete payload.paidAmount;
        return api.put(`/expenses/${id}`, payload);
      }
      return api.post('/expenses', {
        ...payload,
        paidAmount: Number(values.paidAmount || 0),
        initialPaymentKey: newPaymentKey(),
      });
    },
    onSuccess: async (response) => {
      markClean();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expenses'] }),
        queryClient.invalidateQueries({ queryKey: ['expense-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['expense-analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      const saved = response.data.data;
      navigate(`/expenses/${saved._id}`, { replace: true });
    },
    onError: (saveError) => setError(saveError.response?.data?.message || saveError.message || 'Unable to save expense.'),
  });

  const onChange = (event) => setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  const leaveForm = (event, path) => {
    event.preventDefault();
    confirmDiscard(() => navigate(path));
  };
  const onReceiptChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type.toLowerCase())) {
      setError('Choose a JPG, PNG, WEBP, or PDF receipt.');
      event.target.value = '';
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('Receipt files must be 15 MB or smaller.');
      event.target.value = '';
      return;
    }
    setError('');
    setReceiptFile(file);
    setReceipt(null);
    event.target.value = '';
  };

  if (isEditing && expenseQuery.isLoading) return <p className="p-6 text-center text-muted">Loading expense…</p>;
  if (isEditing && (expenseQuery.isError || (expenseQuery.data && expenseQuery.data.status !== 'active'))) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <PageHeader title="Expense unavailable" description={expenseQuery.error?.response?.data?.message || 'Cancelled expenses cannot be edited.'} />
        <Button as={Link} to="/expenses/all" variant="secondary"><ArrowLeft className="h-4 w-4" />Back to expenses</Button>
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1080px] space-y-5 pb-10 sm:space-y-6">
      <PageHeader
        title={isEditing ? 'Edit Expense' : 'Add Expense'}
        description={isEditing ? 'Update expense details without altering recorded payment history.' : 'Record business spending and optionally log an initial payment.'}
        actions={<Button as={Link} to="/expenses/all" onClick={(event) => leaveForm(event, '/expenses/all')} variant="secondary"><ArrowLeft className="h-4 w-4" />All expenses</Button>}
      />
      <ExpenseModuleNav />

      <form
        className="space-y-5"
        onChangeCapture={markDirty}
        onSubmit={(event) => {
          event.preventDefault();
          saveMutation.mutate();
        }}
      >
        {error && <div role="alert" className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{error}</div>}
        {categoryQuery.isError && <div role="alert" className="rounded border border-danger/30 bg-card p-3 text-sm text-danger">Could not load expense categories. {categoryQuery.error?.response?.data?.message}</div>}

        <Card>
          <CardBody className="space-y-4 p-4 sm:p-6">
            <div>
              <h2 className="font-semibold text-text">Expense details</h2>
              <p className="mt-1 text-sm text-muted">Identify the expense and record its due date if applicable.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Expense title" name="title" value={values.title} onChange={onChange} required maxLength={200} placeholder="e.g. Monthly office rent" />
              <Select label="Category" name="category" value={values.category} onChange={onChange} required>
                <option value="">Select a category</option>
                {currentCategoryIsInactive && <option value={values.category}>{values.category} (inactive — existing record)</option>}
                {categoryOptions.map((category) => <option key={category._id} value={category.name}>{category.name}</option>)}
              </Select>
              <Input label="Amount (₹)" name="amount" type="number" min="0.01" step="0.01" value={values.amount} onChange={onChange} required />
              <Input label="Expense date" name="date" type="date" value={values.date} onChange={onChange} required />
              <Input label="Due date (optional)" name="dueDate" type="date" value={values.dueDate} onChange={onChange} />
              <Input label="Vendor / payee" name="payee" value={values.payee} onChange={onChange} maxLength={200} />
              <Select label="Payment method" name="paymentMethod" value={values.paymentMethod} onChange={onChange}>
                {methods.map((method) => <option key={method} value={method}>{method}</option>)}
              </Select>
              <Input label="Transaction reference" name="transactionReference" value={values.transactionReference} onChange={onChange} maxLength={200} />
            </div>
          </CardBody>
        </Card>

        {!isEditing && (
          <Card>
            <CardBody className="space-y-4 p-4 sm:p-6">
              <div>
                <h2 className="font-semibold text-text">Initial payment</h2>
                <p className="mt-1 text-sm text-muted">Leave at zero if unpaid. Any amount entered is recorded as a separate payment.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Paid now (₹)" name="paidAmount" type="number" min="0" step="0.01" value={values.paidAmount} onChange={onChange} />
                <p className="self-end pb-3 text-sm text-muted">Must not exceed the expense amount. The outstanding balance is calculated on the server.</p>
              </div>
            </CardBody>
          </Card>
        )}

        {isEditing && (
          <Card>
            <CardBody className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-6">
              <div>
                <h2 className="font-semibold text-text">Payment history is preserved</h2>
                <p className="mt-1 text-sm text-muted">Paid to date: ₹{Number(values.paidAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</p>
              </div>
              <Button as={Link} to={`/expenses/${id}`} variant="secondary">View payment history</Button>
            </CardBody>
          </Card>
        )}

        <Card>
          <CardBody className="space-y-4 p-4 sm:p-6">
            <div>
              <h2 className="font-semibold text-text">Notes and receipt</h2>
              <p className="mt-1 text-sm text-muted">Add supporting details and attach the bill or receipt.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 sm:col-span-2">
                <span className="block text-sm font-medium text-text">Description</span>
                <textarea name="description" rows="3" maxLength="2000" value={values.description} onChange={onChange} className="w-full rounded border border-border bg-card px-3 py-2.5 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary" />
              </label>
              <label className="space-y-1.5 sm:col-span-2">
                <span className="block text-sm font-medium text-text">Internal notes</span>
                <textarea name="notes" rows="2" maxLength="2000" value={values.notes} onChange={onChange} className="w-full rounded border border-border bg-card px-3 py-2.5 text-[16px] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary" />
              </label>
              <div className="sm:col-span-2">
                <span className="mb-1.5 block text-sm font-medium text-text">Bill / receipt attachment</span>
                <input className="sr-only" id="expense-receipt" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={onReceiptChange} />
                <div className="flex flex-wrap items-center gap-3">
                  <Button as="label" htmlFor="expense-receipt" variant="secondary"><Upload className="h-4 w-4" />Choose file</Button>
                  {receiptFile && <span className="flex items-center gap-2 text-sm text-text">{receiptFile.name}<button type="button" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-muted" aria-label="Remove selected receipt" onClick={() => setReceiptFile(null)}><X className="h-4 w-4" /></button></span>}
                  {!receiptFile && receipt?.fileUrl && <a className="text-sm font-medium text-primary underline" href={receipt.fileUrl} target="_blank" rel="noreferrer">View current receipt</a>}
                  {!receiptFile && !receipt && <span className="text-sm text-muted">JPG, PNG, WEBP, or PDF up to 15 MB</span>}
                </div>
              </div>
            </div>
          </CardBody>
        </Card>

        <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-surface/95 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur sm:mx-0 sm:rounded sm:border sm:p-3">
          <div className="mx-auto flex max-w-[1080px] flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button as={Link} to="/expenses/all" onClick={(event) => leaveForm(event, '/expenses/all')} variant="secondary">Cancel</Button>
            <Button type="submit" loading={saveMutation.isPending} disabled={!categoryOptions.length && !currentCategoryIsInactive}>
              {isEditing ? 'Save changes' : 'Save expense'}
            </Button>
          </div>
        </div>
      </form>
    </main>
  );
}
