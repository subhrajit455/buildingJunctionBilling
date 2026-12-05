import React from 'react';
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
import { formatCurrency } from '../../utils/format';
import { sumRounded } from '../../lib/money';

const chartColors = {
  navy: 'var(--primary)',
  gold: 'var(--gold)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  muted: 'var(--muted)',
  border: 'var(--border)',
};

const formatAxisCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(Number(value) || 0);

function CurrencyTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
      {label && <p className="mb-1 text-xs font-semibold text-muted">{label}</p>}
      {payload.map((entry) => (
        <div key={entry.dataKey || entry.name} className="flex items-center gap-2 text-sm">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: entry.color || entry.stroke || chartColors.navy }}
          />
          <span className="text-muted">{entry.name || 'Amount'}:</span>
          <span className="font-semibold tabular-nums text-text">
            {formatCurrency(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

function CountTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-lg">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="text-sm font-semibold tabular-nums text-text">
        {payload[0].value} products
      </p>
    </div>
  );
}

function NoChartData({ children }) {
  return (
    <div className="flex h-64 items-center justify-center px-4 text-center text-sm text-muted">
      {children}
    </div>
  );
}

export function RevenueTrendChart({ data = [] }) {
  if (!data.some((point) => point.revenue > 0)) {
    return <NoChartData>No invoice revenue recorded in this period.</NoChartData>;
  }

  return (
    <div className="h-64 w-full" aria-label="Sales revenue trend chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={chartColors.border} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: chartColors.muted, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
            interval="preserveStartEnd"
          />
          <YAxis
            tickFormatter={formatAxisCurrency}
            tick={{ fill: chartColors.muted, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={70}
          />
          <Tooltip content={<CurrencyTooltip />} />
          <Area
            type="monotone"
            dataKey="revenue"
            name="Sales Revenue"
            stroke={chartColors.gold}
            fill={chartColors.gold}
            fillOpacity={0.16}
            strokeWidth={2.5}
            activeDot={{ r: 5, stroke: chartColors.navy, strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PaymentCollectionChart({ collected = 0, outstanding = 0 }) {
  const data = [
    { name: 'Collected', value: Number(collected) || 0, fill: chartColors.success },
    { name: 'Outstanding', value: Number(outstanding) || 0, fill: chartColors.gold },
  ];
  const total = sumRounded(data.map((item) => item.value));

  if (total <= 0) {
    return <NoChartData>No collected sales or outstanding balances to display.</NoChartData>;
  }

  return (
    <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="h-52 min-w-0" aria-label="Payment collection overview chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="88%"
              paddingAngle={3}
              stroke="var(--card)"
              strokeWidth={3}
            >
              {data.map((entry) => (
                <Cell key={entry.name} fill={entry.fill} />
              ))}
            </Pie>
            <Tooltip content={<CurrencyTooltip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="space-y-3">
        {data.map((item) => {
          const percentage = total > 0 ? Math.round((item.value / total) * 100) : 0;
          return (
            <div key={item.name} className="rounded-lg bg-surface p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-medium text-muted">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.fill }} />
                  {item.name}
                </span>
                <span className="text-xs font-semibold text-text">{percentage}%</span>
              </div>
              <p className="mt-1 text-base font-bold tabular-nums text-text">
                {formatCurrency(item.value)}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function FinancialComparisonChart({ data = [] }) {
  if (!data.some((item) => item.amount > 0)) {
    return <NoChartData>No financial activity recorded in this period.</NoChartData>;
  }

  const barColors = [chartColors.navy, chartColors.gold, chartColors.warning];

  return (
    <div className="h-64 w-full" aria-label="Financial performance comparison chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
        >
          <CartesianGrid stroke={chartColors.border} strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            tick={{ fill: chartColors.muted, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={formatAxisCurrency}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={112}
            tick={{ fill: chartColors.muted, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip content={<CurrencyTooltip />} />
          <Bar dataKey="amount" name="Amount" radius={[0, 5, 5, 0]} maxBarSize={34}>
            {data.map((item, index) => (
              <Cell key={item.name} fill={barColors[index % barColors.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function InventoryHealthChart({ summary }) {
  if (!summary) {
    return <NoChartData>Inventory health data is unavailable.</NoChartData>;
  }

  const data = [
    { name: 'In stock', count: Number(summary.inStock) || 0, fill: chartColors.navy },
    { name: 'Low stock', count: Number(summary.lowStock) || 0, fill: chartColors.warning },
    { name: 'Out of stock', count: Number(summary.outOfStock) || 0, fill: chartColors.danger },
  ];

  if (!data.some((item) => item.count > 0)) {
    return <NoChartData>No active products found.</NoChartData>;
  }

  return (
    <div className="h-64 w-full" aria-label="Inventory health chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
        >
          <CartesianGrid stroke={chartColors.border} strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            allowDecimals={false}
            tick={{ fill: chartColors.muted, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={86}
            tick={{ fill: chartColors.muted, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip content={<CountTooltip />} />
          <Bar dataKey="count" name="Products" radius={[0, 5, 5, 0]} maxBarSize={34}>
            {data.map((item) => (
              <Cell key={item.name} fill={item.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
