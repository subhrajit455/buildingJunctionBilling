import React from 'react';
import { BarChart3 } from 'lucide-react';

export default function Reports() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Reports</h1>
          <p className="text-sm text-muted">Sales summaries, GST GSTR-1 data, stock valuation, and profit margins.</p>
        </div>
      </div>

      <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface text-muted">
          <BarChart3 className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-text">Reports Module</h3>
        <p className="mt-1 text-sm text-muted">Empty placeholder page ready for analytics, charts, and exportable financial reports.</p>
      </div>
    </div>
  );
}

