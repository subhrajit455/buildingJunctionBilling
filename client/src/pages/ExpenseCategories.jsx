import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus, Search, X } from 'lucide-react';
import api from '../lib/api';
import { formatCurrency } from '../utils/format';
import Button from '../components/ui/Button';
import Card, { CardBody } from '../components/ui/Card';
import Input from '../components/ui/Input';
import PageHeader from '../components/ui/PageHeader';
import ExpenseModuleNav from '../components/expenses/ExpenseModuleNav';

const blank = { name: '', description: '' };

export default function ExpenseCategories() {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState('');
  const [status, setStatus] = React.useState('all');
  const [form, setForm] = React.useState(blank);
  const [editing, setEditing] = React.useState(null);
  const [error, setError] = React.useState('');
  const categoriesQuery = useQuery({
    queryKey: ['expense-categories', status, search],
    queryFn: async () => (await api.get('/expenses/categories', {
      params: { status, search: search || undefined, limit: 200 },
    })).data.data,
  });
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['expense-categories'] }),
    queryClient.invalidateQueries({ queryKey: ['expenses'] }),
  ]);
  const saveMutation = useMutation({
    mutationFn: () => editing
      ? api.put(`/expenses/categories/${editing._id}`, form)
      : api.post('/expenses/categories', form),
    onSuccess: async () => {
      setForm(blank);
      setEditing(null);
      setError('');
      await refresh();
    },
    onError: (saveError) => setError(saveError.response?.data?.message || saveError.message || 'Unable to save category.'),
  });
  const statusMutation = useMutation({
    mutationFn: ({ category, isActive }) => api.patch(`/expenses/categories/${category._id}/status`, { isActive }),
    onSuccess: refresh,
    onError: (statusError) => setError(statusError.response?.data?.message || statusError.message || 'Unable to update category status.'),
  });

  const beginEdit = (category) => {
    setEditing(category);
    setForm({ name: category.name, description: category.description || '' });
    setError('');
  };
  const cancelEdit = () => {
    setEditing(null);
    setForm(blank);
    setError('');
  };

  return (
    <main className="mx-auto w-full max-w-[1200px] space-y-5 pb-8 sm:space-y-6">
      <PageHeader title="Expense Categories" description="Organize spending without deleting categories used by historical expenses." />
      <ExpenseModuleNav />

      <Card>
        <CardBody className="space-y-4 p-4 sm:p-6">
          <div>
            <h2 className="font-semibold text-text">{editing ? 'Edit category' : 'Create category'}</h2>
            <p className="mt-1 text-sm text-muted">Category names remain attached to existing expense records when changed.</p>
          </div>
          {error && <p className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">{error}</p>}
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1.5fr_auto_auto] sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              setError('');
              saveMutation.mutate();
            }}
          >
            <Input label="Category name" required maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            <Input label="Description (optional)" maxLength={300} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            <Button type="submit" loading={saveMutation.isPending} className="gap-2">
              {editing ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {editing ? 'Save changes' : 'Add category'}
            </Button>
            {editing && <Button variant="secondary" onClick={cancelEdit}><X className="h-4 w-4" />Cancel</Button>}
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-4 p-4 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-[1fr_13rem]">
            <Input aria-label="Search categories" placeholder="Search category names…" value={search} onChange={(event) => setSearch(event.target.value)} rightElement={<Search className="h-4 w-4 text-muted" />} />
            <div className="flex items-center gap-2">
              {['all', 'active', 'inactive'].map((value) => (
                <button key={value} type="button" onClick={() => setStatus(value)} className={`min-h-[44px] flex-1 rounded px-3 text-sm font-medium capitalize ${status === value ? 'bg-primary text-on-primary' : 'border border-border bg-card text-muted'}`}>{value}</button>
              ))}
            </div>
          </div>
          {categoriesQuery.isError ? (
            <div className="rounded border border-danger/30 bg-danger-soft p-3 text-sm text-danger">{categoriesQuery.error?.response?.data?.message || 'Could not load categories.'}</div>
          ) : categoriesQuery.isLoading ? (
            <p className="py-8 text-center text-sm text-muted">Loading categories…</p>
          ) : (categoriesQuery.data || []).length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">No categories match your search.</p>
          ) : (
            <>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-muted"><th className="px-3 py-3">Category</th><th className="px-3 py-3">Description</th><th className="px-3 py-3 text-right">Expenses</th><th className="px-3 py-3 text-right">Total spending</th><th className="px-3 py-3">Status</th><th className="px-3 py-3 text-right">Actions</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {categoriesQuery.data.map((category) => (
                      <tr key={category._id}>
                        <td className="px-3 py-3 font-medium text-text">{category.name}{category.isSuggested && <span className="ml-2 text-xs text-muted">Default</span>}</td>
                        <td className="px-3 py-3 text-muted">{category.description || '—'}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{category.expenseCount}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(category.totalSpending)}</td>
                        <td className="px-3 py-3"><span className={category.isActive ? 'text-success' : 'text-muted'}>{category.isActive ? 'Active' : 'Inactive'}</span></td>
                        <td className="px-3 py-2">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" onClick={() => beginEdit(category)} aria-label={`Edit ${category.name}`}><Pencil className="h-4 w-4" /></Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={statusMutation.isPending && statusMutation.variables?.category._id === category._id}
                              onClick={() => statusMutation.mutate({ category, isActive: !category.isActive })}
                            >
                              {category.isActive ? 'Deactivate' : 'Activate'}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-3 sm:hidden">
                {categoriesQuery.data.map((category) => (
                  <article key={category._id} className="rounded border border-border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div><h3 className="font-semibold text-text">{category.name}</h3><p className="mt-1 text-sm text-muted">{category.description || 'No description'}</p></div>
                      <span className={`text-xs font-medium ${category.isActive ? 'text-success' : 'text-muted'}`}>{category.isActive ? 'Active' : 'Inactive'}</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm">
                      <span className="text-muted">{category.expenseCount} expenses</span>
                      <span className="font-medium tabular-nums text-text">{formatCurrency(category.totalSpending)}</span>
                    </div>
                    <div className="mt-2 flex justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => beginEdit(category)}><Pencil className="h-4 w-4" />Edit</Button>
                      <Button variant="secondary" size="sm" loading={statusMutation.isPending && statusMutation.variables?.category._id === category._id} onClick={() => statusMutation.mutate({ category, isActive: !category.isActive })}>{category.isActive ? 'Deactivate' : 'Activate'}</Button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </CardBody>
      </Card>
    </main>
  );
}
