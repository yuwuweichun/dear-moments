import type { ComponentProps } from 'react'

export function TextInput({ className = '', ...props }: ComponentProps<'input'>) {
  return <input {...props} className={`dd-text-input ${className}`.trim()} />
}
