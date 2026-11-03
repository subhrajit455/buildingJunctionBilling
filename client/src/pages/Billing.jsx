import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, Receipt, AlertCircle } from 'lucide-react';
import api from '../lib/api';
import { formatCurrency, formatDate } from '../utils/format';
import useDebounce from '../hooks/useDebounce';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Card, { CardBody } from '../components/ui/Card';
import Input from '../components/ui/Input';
import EmptyState from '../components/ui/EmptyState';
import ResponsiveList from '../components/ui/ResponsiveList';
import Pagination from '../components/ui/Pagination';
import Badge from '../components/ui/Badge';

export default function Billing() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseInt(searchParams.get('page') || '1', 10);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput, 300);

  // Reset to page 1 on search change
  useEffect(() => {
    if (debouncedSearch && page !== 1) {
      setSearchParams({ page: '1' });
    }
  }, [debouncedSearch]);

  const {
    data: salesResponse,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['sales', debouncedSearch, page],
    queryFn: async () => {
      const res = await api.get('/sales', {
        params: { search: debouncedSearch, page, limit: 20 },
      });
      return res.data;
    },
  });

  const invoices = salesResponse?.data || [];
  const pagination = salesResponse?.pagination || { total: 0, totalPages: 1 };

  const handlePageChange = (newPage) => {
    setSearchParams({ page: String(newPage) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const columns = useMemo(
    () => [
      {
        header: 'Invoice No',
        accessor: (inv) => <span className="font-semibold text-primary">{inv.invoiceNo}</span>,
      },
      {
        header: 'Date',
        accessor: (inv) => <span className="text-muted">{formatDate(inv.date)}</span>,
      },
      {
        header: 'Customer',
        accessor: (inv) => (
          <div>
            <span className="font-medium text-text block">{inv.customerSnapshot?.name || 'Customer'}</span>
            {inv.customerSnapshot?.phone && (
              <span className="text-xs text-muted block">{inv.customerSnapshot.phone}</span>
            )}
          </div>
        ),
      },
      {
        header: 'Grand Total',
        align: 'right',
        isNumeric: true,
        accessor: (inv) => <span className="font-medium tabular-nums">{formatCurrency(inv.grandTotal)}</span>,
      },
      {
        header: 'Paid Amount',
        align: 'right',
        isNumeric: true,
        accessor: (inv) => (
          <span className="font-medium tabular-nums text-success">{formatCurrency(inv.paidAmount)}</span>
        ),
      },
      {
        header: 'Balance Due',
        align: 'right',
        isNumeric: true,
        accessor: (inv) => (
          <span className={`font-bold tabular-nums ${inv.dueAmount > 0 ? 'text-danger' : 'text-slate-500'}`}>
            {formatCurrency(inv.dueAmount)}
          </span>
        ),
      },
    ],
    []
  );

  const renderMobileCard = (inv) => {
    const isSettled = (inv.dueAmount || 0) <= 0;
    return (
      <Card className="hover:border-primary/50 transition-colors shadow-xs">
        <CardBody className="p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="font-bold text-sm text-primary block">{inv.invoiceNo}</span>
              <span className="text-xs text-muted">{formatDate(inv.date)}</span>
            </div>
            <Badge variant={isSettled ? 'success' : 'danger'} size="sm">
              {isSettled ? 'Settled' : 'Payment Due'}
            </Badge>
          </div>

          <div className="text-xs text-text">
            <span className="font-semibold">{inv.customerSnapshot?.name || 'Customer'}</span>
            {inv.customerSnapshot?.phone && (
              <span className="text-muted ml-1.5">({inv.customerSnapshot.phone})</span>
            )}
          </div>

          <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 tabular-nums">
            <div>
              <span className="text-muted block text-[11px]">Total</span>
              <span className="font-semibold text-text">{formatCurrency(inv.grandTotal)}</span>
            </div>
            <div className="text-center">
              <span className="text-muted block text-[11px]">Paid</span>
              <span className="text-success font-medium">{formatCurrency(inv.paidAmount)}</span>
            </div>
            <div className="text-right">
              <span className="text-muted block text-[11px]">Due</span>
              <span className={`font-bold ${inv.dueAmount > 0 ? 'text-danger' : 'text-slate-500'}`}>
                {formatCurrency(inv.dueAmount)}
              </span>
            </div>
          </div>
        </CardBody>
      </Card>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Billing &amp; Invoices"
        description="Create and manage customer GST sales invoices with stock deduction and ledgers."
        actions={
          <Button
            variant="primary"
            onClick={() => navigate('/billing/new')}
            className="gap-2 w-full sm:w-auto min-h-[44px]"
          >
            <Plus className="h-4 w-4" />
            <span>New Invoice</span>
          </Button>
        }
      />

      {/* Filter / Search Card */}
      <Card className="shadow-xs">
        <CardBody className="p-3 sm:p-4">
          <div className="w-full sm:max-w-md">
            <Input
              placeholder="Search by invoice number or customer name..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              rightElement={<Search className="h-4 w-4 text-muted" />}
              className="w-full"
            />
          </div>
        </CardBody>
      </Card>

      {/* Invoices List */}
      {isError ? (
        <div className="p-8 text-center bg-red-50 rounded-lg border border-red-200">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-danger mb-3">
            <AlertCircle className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-danger">
            {error?.response?.data?.message || error?.message || 'Failed to load invoices'}
          </p>
          <Button variant="secondary" size="sm" onClick={() => refetch()} className="mt-3 min-h-[44px]">
            Retry
          </Button>
        </div>
      ) : invoices.length === 0 && !isLoading ? (
        <EmptyState
          icon={Receipt}
          title={searchInput ? 'No matching invoices found' : 'No sales invoices created yet'}
          description={
            searchInput
              ? 'Try modifying your search query to find the invoice.'
              : 'Click "New Invoice" to sell goods to a customer, deduct stock, and generate a GST invoice.'
          }
          action={
            !searchInput && (
              <Button
                variant="primary"
                onClick={() => navigate('/billing/new')}
                className="gap-2 min-h-[44px]"
              >
                <Plus className="h-4 w-4" />
                <span>Create First Invoice</span>
              </Button>
            )
          }
        />
      ) : (
        <>
          <ResponsiveList
            data={invoices}
            columns={columns}
            loading={isLoading}
            renderMobileCard={renderMobileCard}
            onRowClick={(inv) => navigate(`/billing/${inv._id}`)}
          />

          <Pagination
            currentPage={pagination.page || page}
            totalPages={pagination.totalPages || 1}
            total={pagination.total || 0}
            limit={pagination.limit || 20}
            onPageChange={handlePageChange}
          />
        </>
      )}
    </div>
  );
}
