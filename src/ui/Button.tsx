import type { ComponentProps, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

export interface ButtonProps extends ComponentProps<'button'> {
  icon?: ReactNode
  loading?: boolean
  size?: 'small'
  variant?: ButtonVariant
}

export function Button({
  children,
  className = '',
  disabled,
  icon,
  loading,
  size,
  type = 'button',
  variant = 'secondary',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      aria-busy={loading || props['aria-busy']}
      className={`dd-button dd-button--${variant} ${className}`.trim()}
      data-size={size}
      disabled={disabled || loading}
      type={type}
    >
      {loading ? <span aria-hidden="true" className="dd-button__spinner" /> : icon}
      {children != null ? <span className="dd-button__label">{children}</span> : null}
    </button>
  )
}
