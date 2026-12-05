
import React, { useState, useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  User,
  Menu,
  ChevronDown,
  Settings,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import Sidebar from './Sidebar';

export default function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  const profileRef = useRef(null);

  // Close sidebar and profile dropdown on route change
  useEffect(() => {
    setIsSidebarOpen(false);
    setIsProfileOpen(false);
  }, [location.pathname]);

  // Handle Escape key and lock body scroll when mobile drawer is open
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isSidebarOpen) {
        setIsSidebarOpen(false);
      }
    };

    if (isSidebarOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    } else {
      document.body.style.overflow = '';
    }

    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSidebarOpen]);

  // Close profile dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target)
      ) {
        setIsProfileOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Close profile dropdown on Escape
  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setIsProfileOpen(false);
      }
    };

    window.addEventListener('keydown', handleEscape);

    return () => {
      window.removeEventListener('keydown', handleEscape);
    };
  }, []);

  // Navigate to Settings page
  const handleProfileClick = () => {
    setIsProfileOpen(false);
    navigate('/settings');
  };

  // Handle admin logout
  const handleLogout = async () => {
    setIsProfileOpen(false);

    try {
      await logout();
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  // Map route pathname to title
  const routeTitles = {
    '/dashboard': 'Dashboard',
    '/purchases': 'Purchases',
    '/purchases/new': 'New Purchase',
    '/inventory': 'Inventory',
    '/quotations': 'Quotations',
    '/quotations/new': 'New Quotation',
    '/billing': 'Billing & Invoicing',
    '/billing/new': 'New Invoice',
    '/expenses': 'Expenses & Analytics',
    '/expenses/all': 'All Expenses',
    '/expenses/new': 'New Expense',
    '/expenses/categories': 'Expense Categories',
    '/expenses/recurring': 'Recurring Expenses',
    '/expenses/reports': 'Expense Reports',
    '/ledgers': 'Customer & Vendor Ledgers',
    '/settings': 'Settings',
  };

  const currentTitle =
    routeTitles[location.pathname] ||
    (location.pathname.startsWith('/purchases/')
      ? location.pathname.endsWith('/edit')
        ? 'Edit Purchase'
        : 'Purchase Detail'
      : location.pathname.startsWith('/billing/')
      ? location.pathname.endsWith('/edit')
        ? 'Edit Invoice'
        : 'Invoice Detail'
      : location.pathname.startsWith('/quotations/')
      ? location.pathname.endsWith('/edit')
        ? 'Edit Quotation'
        : 'Quotation Detail'
      : location.pathname.startsWith('/expenses/')
      ? location.pathname.endsWith('/edit')
       ? 'Edit Expense'
       : 'Expense Details'
      : 'Building Junction');

  return (
    <div className="flex min-h-dvh h-dvh overflow-hidden bg-page-bg font-sans text-text print:block print:h-auto print:min-h-0 print:overflow-visible print:bg-card">

      {/* Sidebar */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-hidden min-w-0 print:block print:h-auto print:overflow-visible print:w-full">

        {/* Header */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between border-b border-border bg-card px-4 sm:px-6 shadow-xs flex-shrink-0 print:hidden">

          {/* Left Section */}
          <div className="flex items-center gap-2.5 min-w-0">

            {/* Mobile Hamburger */}
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              className="lg:hidden rounded-lg p-2 text-text hover:bg-primary-light transition-colors -ml-1 min-h-[44px] min-w-[44px] flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-primary"
              aria-label="Open navigation menu"
              aria-expanded={isSidebarOpen}
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Current Page Title */}
            <h1 className="text-base sm:text-lg font-bold text-text truncate">
              {currentTitle}
            </h1>
          </div>

          {/* Right Section */}
          <div className="flex items-center gap-3">

            {/* Admin Profile Dropdown */}
            <div className="relative" ref={profileRef}>

              {/* Profile Trigger Button */}
              <button
                type="button"
                onClick={() => setIsProfileOpen((prev) => !prev)}
                className="flex items-center gap-2 rounded-lg border border-border bg-page-bg px-2.5 py-1.5 sm:px-3 sm:py-2 text-sm hover:bg-primary-light transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
                aria-label="Open admin profile menu"
                aria-expanded={isProfileOpen}
                aria-haspopup="menu"
              >

                {/* Avatar */}
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-sidebar text-primary font-semibold text-xs flex-shrink-0">
                  {user?.name?.trim() ? (
                    user.name.trim().charAt(0).toUpperCase()
                  ) : (
                    <User className="h-4 w-4" />
                  )}
                </div>

                {/* Admin Information */}
                <div className="text-left hidden sm:block">
                  <p className="text-xs font-semibold text-text leading-tight capitalize">
                    {user?.name?.trim() || 'Admin'}
                  </p>

                  <p className="text-[11px] text-muted leading-tight">
                    {user?.email || ''}
                  </p>
                </div>

                {/* Dropdown Arrow */}
                <ChevronDown
                  className={`h-4 w-4 text-muted transition-transform duration-200 ${
                    isProfileOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Dropdown Menu */}
              {isProfileOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-2 w-56 rounded-xl border border-border bg-card shadow-lg py-2 z-50"
                >

                  {/* Profile Header */}
                  <div className="px-4 py-3 border-b border-border">
                    <p className="text-sm font-semibold text-text capitalize">
                      {user?.name?.trim() || 'Admin'}
                    </p>

                    <p className="text-xs text-muted mt-0.5 break-all">
                      {user?.email || ''}
                    </p>
                  </div>

                  {/* Profile Settings */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleProfileClick}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-text hover:bg-primary-light transition-colors"
                  >
                    <Settings className="h-4 w-4 text-muted" />
                    <span>Profile Settings</span>
                  </button>

                  {/* Divider */}
                  <div className="my-1 border-t border-border" />

                  {/* Logout */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Logout</span>
                  </button>

                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-5 lg:p-6 print:block print:p-0 print:overflow-visible print:h-auto print:w-full">
          <div className="mx-auto max-w-[1280px] w-full print:max-w-none">
            <Outlet />
          </div>
        </main>

      </div>
    </div>
  );
}