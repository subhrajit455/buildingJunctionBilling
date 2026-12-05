import React, { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ShoppingBag,
  TrendingUp,
  CheckCircle2,
  Clock,
  Warehouse,
  AlertTriangle,
  Truck,
  CreditCard,
  WalletCards,
  Plus,
  Users,
  Building2,
  Package,
  ArrowRight,
  Eye,
  AlertCircle,
} from 'lucide-react';
import api from '../lib/api';
import { formatCurrency, formatDate } from '../utils/format';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Card, { CardHeader, CardBody } from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import Spinner from '../components/ui/Spinner';
import EmptyState from '../components/ui/EmptyState';
const logoUrl = '/logo-mark.png';
import {
  TableWrapper,
  TableHead,
  TableBody,
  TableRow,
  TableHeader,
  TableCell,
} from '../components/ui/Table';
const loadDashboardCharts = () => import('../components/dashboard/DashboardVisualizations');
const RevenueTrendChart = lazy(() =>
  loadDashboardCharts().then((module) => ({ default: module.RevenueTrendChart }))
);
const PaymentCollectionChart = lazy(() =>
  loadDashboardCharts().then((module) => ({ default: module.PaymentCollectionChart }))
);
const FinancialComparisonChart = lazy(() =>
  loadDashboardCharts().then((module) => ({ default: module.FinancialComparisonChart }))
);
const InventoryHealthChart = lazy(() =>
  loadDashboardCharts().then((module) => ({ default: module.InventoryHealthChart }))
);

const DATE_RANGES = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '6m', label: '6 months' },
  { value: '12m', label: '12 months' },
];

function DashboardChartCard({
  title,
  description,
  actions,
  isLoading,
  isError,
  error,
  onRetry,
  children,
  className = '',
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h2 className="text-sm font-semibold text-text sm:text-base">{title}</h2>
          {description && <p className="mt-1 text-xs text-muted">{description}</p>}
        </div>
        {actions}
      </CardHeader>
      <CardBody className="p-4 pt-0 sm:p-5 sm:pt-0">
        {isLoading ? (
          <ChartLoadingState />
        ) : isError ? (
          <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
            <p className="max-w-md text-sm text-danger">
              {error?.response?.data?.message ||
                error?.message ||
                'Unable to load dashboard analytics.'}
            </p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        ) : (
          children
        )}
      </CardBody>
    </Card>
  );
}

function ChartLoadingState() {
  return (
    <div className="flex h-64 items-center justify-center text-sm text-muted" role="status">
      Loading chart...
    </div>
  );
}

function InsightCard({ icon: Icon, label, value, isCount = false, hint, onClick }) {
  return (
    <Card className="h-full transition-shadow hover:shadow-md">
      <button
        type="button"
        onClick={onClick}
        className="flex h-full min-h-28 w-full items-center gap-3 rounded-lg p-4 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-muted">{label}</span>
          <span className="mt-1 block truncate text-base font-bold tabular-nums text-text">
            {isCount ? value : formatCurrency(value)}
          </span>
          <span className="mt-1 block text-[11px] text-muted">{hint}</span>
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
      </button>
    </Card>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [dateRange, setDateRange] = useState('12m');

  const {
    data: dashboardData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => {
      const res = await api.get('/dashboard');
      return res.data?.data || {};
    },
    refetchInterval: 30000, // refresh every 30 seconds
  });

  const analyticsQuery = useQuery({
    queryKey: ['dashboard-analytics', dateRange],
    queryFn: async () => {
      const res = await api.get('/dashboard/analytics', { params: { range: dateRange } });
      if (!res.data?.data) {
        throw new Error('Dashboard analytics response is missing data');
      }
      return res.data.data;
    },
    enabled: !isLoading && !isError,
    refetchInterval: 30000,
  });

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger mb-3">
          <AlertCircle className="h-6 w-6" />
        </div>
        <p className="text-sm font-semibold text-danger">
          {error?.response?.data?.message || error?.message || 'Failed to load dashboard metrics'}
        </p>
        <Button variant="secondary" size="sm" onClick={() => refetch()} className="mt-4">
          Retry
        </Button>
      </div>
    );
  }

  const stats = dashboardData || {};
  const recentSales = stats.recentSales || [];

  return (
    <div className="space-y-6">
      {/* Brand Header Banner */}
      <div className="flex flex-col gap-4 rounded-xl border border-border border-l-4 border-l-primary-accent bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-12 items-center justify-center rounded-xl border border-primary bg-card p-0.5 shadow-sm flex-shrink-0">
            <img
              src={logoUrl}
              alt="Building Junction logo"
              className="h-full w-full object-contain"
            />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-extrabold tracking-tight text-text">
                Building Junction
              </h1>
              <Badge variant="warning" size="sm" className="font-semibold uppercase tracking-wider text-[10px]">
                Business Control Center
              </Badge>
            </div>
            <p className="text-xs text-muted mt-1">
              Real-time sales performance, customer ledgers, inventory valuation &amp; billing overview.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-shrink-0">
          <Button
            variant="secondary"
            onClick={() => navigate('/purchases/new')}
            className="gap-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            <span>New Purchase</span>
          </Button>
          <Button
            variant="primary"
            onClick={() => navigate('/billing/new')}
            className="gap-2 text-xs font-semibold shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>New Invoice</span>
          </Button>
        </div>
      </div>

      {/* Primary Financial & Sales Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Orders */}
        <Card className="hover:shadow-md transition-shadow">
          <CardBody className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Total Orders
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-light text-primary">
                <ShoppingBag className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3">
              <span className="text-2xl font-bold tracking-tight text-text tabular-nums">
                {stats.totalOrders || 0}
              </span>
            </div>
            <div className="mt-1">
              <span className="text-xs text-muted">Customer sales invoices created</span>
            </div>
          </CardBody>
        </Card>

        {/* Total Revenue */}
        <Card className="hover:shadow-md transition-shadow">
          <CardBody className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Total Revenue
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-warning-soft text-primary">
                <TrendingUp className="h-5 w-5 text-warning" />
              </div>
            </div>
            <div className="mt-3">
              <span className="text-2xl font-bold tracking-tight text-text tabular-nums">
                {formatCurrency(stats.totalRevenue || 0)}
              </span>
            </div>
            <div className="mt-1">
              <span className="text-xs text-muted">Gross sales invoiced to date</span>
            </div>
          </CardBody>
        </Card>

        {/* Total Collected */}
        <Card className="hover:shadow-md transition-shadow">
          <CardBody className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Total Collected
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-light text-primary">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3">
              <span className="text-2xl font-bold tracking-tight text-primary tabular-nums">
                {formatCurrency(stats.totalCollected || 0)}
              </span>
            </div>
            <div className="mt-1">
              <span className="text-xs text-muted">Customer-ledger receipts, including held advances</span>
            </div>
          </CardBody>
        </Card>

        {/* Balance Due (Receivables) */}
        <Card className="hover:shadow-md transition-shadow">
          <CardBody className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Total Receivables
              </span>
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                  (stats.totalDue || 0) > 0
                    ? 'bg-danger-soft text-danger'
                    : 'bg-surface text-muted'
                }`}
              >
                <Clock className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3">
              <span
                className={`text-2xl font-bold tracking-tight tabular-nums ${
                  (stats.totalDue || 0) > 0 ? 'text-danger' : 'text-text'
                }`}
              >
                {formatCurrency(stats.totalDue || 0)}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-muted">
              <span>Outstanding customer dues</span>
              {(stats.totalCustomerAdvance || 0) > 0 && (
                <span className="text-primary font-semibold text-[11px] bg-primary-light px-1.5 py-0.5 rounded border border-primary/30">
                  {formatCurrency(stats.totalCustomerAdvance)} advance held
                </span>
              )}
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Financial Analytics */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <DashboardChartCard
          title="Monthly Revenue Trend"
          description="Invoice revenue by invoice date; cancelled or deleted invoices are excluded."
          isLoading={analyticsQuery.isLoading}
          isError={analyticsQuery.isError}
          error={analyticsQuery.error}
          onRetry={() => analyticsQuery.refetch()}
          className="lg:col-span-2"
          actions={
            <div className="flex flex-wrap gap-1" role="group" aria-label="Revenue date range">
              {DATE_RANGES.map((range) => (
                <button
                  key={range.value}
                  type="button"
                  aria-pressed={dateRange === range.value}
                  onClick={() => setDateRange(range.value)}
                  className={`min-h-[44px] rounded-md px-2.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-primary ${
                    dateRange === range.value
                      ? 'bg-primary text-on-primary'
                      : 'text-muted hover:bg-surface hover:text-text'
                  }`}
                >
                  {range.label}
                </button>
              ))}
            </div>
          }
        >
          <Suspense fallback={<ChartLoadingState />}>
            <RevenueTrendChart data={analyticsQuery.data?.revenueTrend || []} />
          </Suspense>
        </DashboardChartCard>

        <DashboardChartCard
          title="Payment Collection"
          description="Customer-ledger receipts applied to balances; held advances are excluded."
          isLoading={false}
          isError={false}
        >
          <Suspense fallback={<ChartLoadingState />}>
            <PaymentCollectionChart
              collected={stats.collectedSales}
              outstanding={stats.totalDue}
            />
          </Suspense>
        </DashboardChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DashboardChartCard
          title="Financial Performance Comparison"
          description="Sales revenue, procurement spend, and active expenses for the selected period."
          isLoading={analyticsQuery.isLoading}
          isError={analyticsQuery.isError}
          error={analyticsQuery.error}
          onRetry={() => analyticsQuery.refetch()}
        >
          <Suspense fallback={<ChartLoadingState />}>
            <FinancialComparisonChart
              data={analyticsQuery.data?.financialComparison || []}
            />
          </Suspense>
        </DashboardChartCard>

        <DashboardChartCard
          title="Inventory Health"
          description="Active products classified by current stock and minimum stock level."
          isLoading={false}
          isError={false}
        >
          <Suspense fallback={<ChartLoadingState />}>
            <InventoryHealthChart summary={stats.inventoryHealth} />
          </Suspense>
        </DashboardChartCard>
      </div>

      {/* Business Insights */}
      <section aria-labelledby="business-insights-title" className="space-y-3">
        <div>
          <h2 id="business-insights-title" className="text-base font-semibold text-text">
            Business Insights
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Select an item to open its related records.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <InsightCard
            icon={CreditCard}
            label="Outstanding Customer Payments"
            value={stats.totalDue || 0}
            hint="View customer ledgers"
            onClick={() => navigate('/ledgers')}
          />
          <InsightCard
            icon={Truck}
            label="Supplier Payables"
            value={stats.totalSupplierDue ?? stats.totalPurchaseDue ?? 0}
            hint="View purchase records"
            onClick={() => navigate('/purchases')}
          />
          <InsightCard
            icon={WalletCards}
            label="Customer Advances"
            value={stats.totalCustomerAdvance || 0}
            hint="Customer credit balances"
            onClick={() => navigate('/ledgers')}
          />
          <InsightCard
            icon={WalletCards}
            label="Supplier Advances"
            value={stats.totalSupplierAdvance || 0}
            hint="Supplier credit balances"
            onClick={() => navigate('/purchases')}
          />
          <InsightCard
            icon={AlertTriangle}
            label="Low Stock Alerts"
            value={`${stats.lowStockCount || 0} items`}
            isCount
            hint="Review inventory"
            onClick={() => navigate('/inventory')}
          />
        </div>
      </section>

      {/* Operational Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardBody className="p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary">
                <Warehouse className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted">Stock Valuation</p>
                <p className="text-lg font-bold tabular-nums text-text">
                  {formatCurrency(stats.inventoryValuation || 0)}
                </p>
              </div>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary">
                <Truck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted">Procurement Spend</p>
                <p className="text-lg font-bold tabular-nums text-text">
                  {formatCurrency(stats.totalPurchaseSpend || 0)}
                </p>
              </div>
            </div>
          </CardBody>
        </Card>
        <Card>
          <button
            type="button"
            onClick={() => navigate('/expenses')}
            className="min-h-full w-full rounded-lg p-4 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary">
                <WalletCards className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted">Other Expenses</p>
                <p className="text-lg font-bold tabular-nums text-text">
                  {formatCurrency(stats.totalExpenses || 0)}
                </p>
              </div>
              <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-muted" />
            </div>
          </button>
        </Card>
      </div>

      {/* Directory Quick Counts Bar */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div
          onClick={() => navigate('/inventory')}
          className="flex items-center justify-between rounded border border-border bg-card p-4 hover:border-border hover:bg-surface transition cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded bg-surface text-text">
              <Package className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs text-muted">Active Products</p>
              <p className="text-base font-semibold text-text tabular-nums">
                {stats.totalProducts || 0}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-muted" />
        </div>

        <div
          onClick={() => navigate('/ledgers')}
          className="flex items-center justify-between rounded border border-border bg-card p-4 hover:border-border hover:bg-surface transition cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded bg-surface text-text">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs text-muted">Active Customers</p>
              <p className="text-base font-semibold text-text tabular-nums">
                {stats.totalCustomers || 0}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-muted" />
        </div>

        <div
          onClick={() => navigate('/purchases')}
          className="flex items-center justify-between rounded border border-border bg-card p-4 hover:border-border hover:bg-surface transition cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded bg-surface text-text">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs text-muted">Active Suppliers</p>
              <p className="text-base font-semibold text-text tabular-nums">
                {stats.totalSuppliers || 0}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-muted" />
        </div>
      </div>

      {/* Recent Sales Invoices Section */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between py-4">
          <div>
            <h2 className="text-base font-semibold text-text">Recent Sales Invoices</h2>
            <p className="text-xs text-muted mt-0.5">
              Latest transactions, payment progress, and balance dues.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/billing')}
            className="text-primary hover:text-primary-hover gap-1 font-medium"
          >
            <span>View All Invoices</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardBody className="p-0">
          {recentSales.length === 0 ? (
            <div className="py-12">
              <EmptyState
                icon={ShoppingBag}
                title="No sales yet"
                description="Create your first customer sales invoice to start tracking revenue and orders."
                action={
                  <Button
                    variant="primary"
                    onClick={() => navigate('/billing/new')}
                    className="gap-2"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Invoice</span>
                  </Button>
                }
              />
            </div>
          ) : (
            <TableWrapper>
              <TableHead>
                <TableRow>
                  <TableHeader>Invoice No</TableHeader>
                  <TableHeader>Date</TableHeader>
                  <TableHeader>Customer</TableHeader>
                  <TableHeader className="text-right">Grand Total</TableHeader>
                  <TableHeader className="text-right">Paid</TableHeader>
                  <TableHeader className="text-right">Due</TableHeader>
                  <TableHeader className="text-center">Status</TableHeader>
                  <TableHeader className="text-right">Action</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {recentSales.map((sale) => {
                  const grandTotal = Number(sale.grandTotal) || 0;
                  const paid = Number(sale.paidAmount) || 0;
                  const due = Number(sale.dueAmount) || 0;
                  const isPaid = due <= 0;
                  const isPartial = paid > 0 && due > 0;

                  return (
                    <TableRow
                      key={sale._id}
                      onClick={() => navigate(`/billing/${sale._id}`)}
                      className="cursor-pointer hover:bg-surface transition-colors"
                    >
                      <TableCell className="font-semibold text-primary">
                        {sale.invoiceNo}
                      </TableCell>
                      <TableCell className="text-muted text-xs">
                        {formatDate(sale.date || sale.createdAt)}
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium text-text">
                          {sale.customerSnapshot?.name || 'Walk-in / Cash Customer'}
                        </div>
                        {sale.customerSnapshot?.phone && (
                          <div className="text-xs text-muted">
                            {sale.customerSnapshot.phone}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-text">
                        {formatCurrency(grandTotal)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums text-primary">
                        {formatCurrency(paid)}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        <span className={due > 0 ? 'text-danger' : 'text-muted'}>
                          {formatCurrency(due)}
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        {isPaid ? (
                          <Badge variant="success">PAID</Badge>
                        ) : isPartial ? (
                          <Badge variant="warning">PARTIAL</Badge>
                        ) : (
                          <Badge variant="danger">UNPAID</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/billing/${sale._id}`);
                          }}
                          className="h-9 w-9 sm:h-8 sm:w-8 p-0 min-h-0 inline-flex items-center justify-center text-muted hover:text-primary"
                          aria-label={`View invoice ${sale.invoiceNo}`}
                        >
                          <Eye className="h-5 w-5 sm:h-4 sm:w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </TableWrapper>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

