import React from 'react';

export default function Badge({
  children,
  variant = 'default',
  size = 'md',
  className = '',
}) {
  const variants = {
    default: 'bg-card text-text border border-border',
    success: 'bg-success-soft text-success-foreground border border-success/30',
    danger: 'bg-danger-soft text-danger-foreground border border-danger/30',
    warning: 'bg-warning-soft text-warning-foreground border border-warning/30',
    info: 'bg-primary-light text-text border border-primary/30',
  };

  const sizes = {
    sm: 'text-[11px] px-2 py-0.5',
    md: 'text-xs px-2.5 py-1',
  };

  return (
    <span
      className={`inline-flex items-center font-medium rounded-full ${
        variants[variant] || variants.default
      } ${sizes[size] || sizes.md} ${className}`}
    >
      {children}
    </span>
  );
}

