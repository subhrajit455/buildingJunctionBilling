import React from 'react';
import { NavLink } from 'react-router-dom';

const links = [
  { to: '/expenses', label: 'Overview', end: true },
  { to: '/expenses/all', label: 'All expenses' },
  { to: '/expenses/categories', label: 'Categories' },
  { to: '/expenses/recurring', label: 'Recurring' },
  { to: '/expenses/reports', label: 'Reports' },
];

export default function ExpenseModuleNav() {
  return (
    <nav aria-label="Expense sections" className="-mx-1 overflow-x-auto px-1">
      <div className="flex min-w-max gap-2 border-b border-border">
        {links.map(({ to, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `min-h-[44px] border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted hover:text-text'
              }`
            }
          >
            {label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
