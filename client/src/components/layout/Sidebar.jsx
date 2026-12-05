import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Warehouse,
  FileSpreadsheet,
  Receipt,
  WalletCards,
  BookOpen,
  Settings,
  LogOut,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
const logoUrl = '/logo-mark.png';

const navItems = [
  { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { name: 'Purchases', path: '/purchases', icon: ShoppingCart },
  { name: 'Inventory', path: '/inventory', icon: Warehouse },
  { name: 'Quotations', path: '/quotations', icon: FileSpreadsheet },
  { name: 'Billing', path: '/billing', icon: Receipt },
  { name: 'Expenses', path: '/expenses', icon: WalletCards },
  { name: 'Ledgers', path: '/ledgers', icon: BookOpen },
  { name: 'Settings', path: '/settings', icon: Settings },
];

export default function Sidebar({ isOpen = false, onClose }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    try {
      setLoggingOut(true);
      await logout();
      onClose?.();
      navigate('/login', { replace: true });
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <>
      {/* Backdrop for mobile drawer */}
      <div
        className={`fixed inset-0 bg-sidebar/60 backdrop-blur-xs z-40 transition-opacity duration-200 lg:hidden ${isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer on mobile, fixed sidebar on lg+ */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[80%] max-w-[288px] flex-shrink-0 bg-sidebar text-sidebar-muted flex flex-col border-r border-sidebar-border transition-transform duration-200 ease-in-out lg:static lg:w-64 lg:translate-x-0 ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
          } print:hidden`}
        role="dialog"
        aria-modal="true"
        aria-label="Main Navigation"
      >
        {/* Brand Header */}

        {/* Sidebar Brand Header */}
        <div className="flex h-[76px] items-center justify-between gap-3 px-4 border-b border-white/10">

          {/* Logo and Brand */}
          <div className="flex items-center gap-3 min-w-0">

            {/* Brand Logo */}
            <div className="flex h-12 w-10 items-center justify-center flex-shrink-0">
              <img
                src={logoUrl}
                alt="Building Junction"
                className="h-full w-full object-contain"
              />
            </div>

            {/* Brand Name */}
            <div className="min-w-0 flex-1">
              <span className="text-[15px] font-bold tracking-tight text-white block truncate">
                Building Junction
              </span>

              <span className="text-[9px] font-semibold tracking-[1.5px] text-[#D2B66F] block mt-1">
                BUSINESS MANAGEMENT
              </span>
            </div>
          </div>

          {/* Mobile Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="lg:hidden flex-shrink-0 rounded-lg p-2 text-slate-300 hover:text-white hover:bg-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-[#C9A34E]"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>


        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.name}
                to={item.path}
                onClick={onClose}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition-colors min-h-[44px] ${isActive
                    ? 'border-l-[3px] border-primary-accent bg-primary-light text-sidebar font-semibold shadow-sm'
                    : 'border-l-[3px] border-transparent text-sidebar-muted hover:bg-card/10 hover:text-card'
                  }`
                }
              >
                <Icon className="h-5 w-5 flex-shrink-0" />
                <span>{item.name}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Logout Footer Button */}
        <div className="p-3 border-t border-sidebar-border print:hidden no-print pb-safe">
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium text-sidebar-muted hover:bg-danger/20 hover:text-card transition-colors group cursor-pointer min-h-[44px] focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <LogOut className="h-5 w-5 flex-shrink-0 text-sidebar-muted group-hover:text-card" />
            <span>{loggingOut ? 'Logging out...' : 'Logout'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
