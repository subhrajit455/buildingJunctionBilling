import React from 'react';
import Spinner from './Spinner';

export default function Button({
  children,
  as: Component = 'button',
  type = 'button',
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  onClick,
  ...props
}) {
  const baseStyles =
    'inline-flex items-center justify-center font-medium rounded transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:ring-offset-surface disabled:opacity-60 disabled:cursor-not-allowed';

  const variants = {
    primary:
      'bg-primary text-on-primary hover:bg-primary-hover shadow-sm',
    secondary:
      'bg-card text-text border border-border hover:bg-card shadow-sm',
    danger:
      'bg-danger text-on-primary hover:bg-danger/90 shadow-sm',
    ghost:
      'bg-transparent text-muted hover:text-text hover:bg-primary-light',
  };

  const sizes = {
    sm: 'text-xs px-3 py-2 min-h-[44px] sm:min-h-[44px] sm:py-1.5 sm:px-2.5 gap-1.5',
    md: 'text-sm px-4 py-2.5 min-h-[44px] sm:min-h-[44px] sm:py-2 gap-2',
    lg: 'text-base px-5 py-3 min-h-[48px] sm:min-h-[44px] sm:py-2.5 gap-2.5',
  };

  const componentProps = Component === 'button'
    ? { type, disabled: disabled || loading, onClick, ...props }
    : { onClick, 'aria-disabled': disabled || loading || undefined, ...props };

  return (
    <Component
      className={`${baseStyles} ${variants[variant] || variants.primary} ${
        sizes[size] || sizes.md
      } ${className}`}
      {...componentProps}
    >
      {loading && <Spinner size="sm" className="mr-1" />}
      {children}
    </Component>
  );
}

