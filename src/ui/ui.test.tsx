import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Button, SegmentedControl, TextInput } from '.'
import { DeskClock } from './DeskClock'

describe('Dear Moments UI', () => {
  it('preserves native button and loading semantics', async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    const onSubmit = vi.fn((event) => event.preventDefault())
    const { rerender } = render(
      <form onSubmit={onSubmit}>
        <Button onClick={onClick}>取消</Button>
        <Button type="submit">保存</Button>
      </form>,
    )

    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onClick).toHaveBeenCalledOnce()
    expect(onSubmit).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(onSubmit).toHaveBeenCalledOnce()

    rerender(<Button loading>保存中</Button>)
    const loadingButton = screen.getByRole('button', { name: '保存中' })
    expect(loadingButton).toBeDisabled()
    expect(loadingButton).toHaveAttribute('aria-busy', 'true')
  })

  it('updates the local date and weekday at midnight and clears its timer on unmount', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 10, 18, 23, 59, 58))
      const { unmount } = render(<DeskClock />)
      const clock = screen.getByRole('time')
      expect(clock).toHaveAttribute('datetime', '2026-11-18T23:59')
      expect(clock).toHaveTextContent('星期三')

      act(() => vi.advanceTimersByTime(2_000))
      expect(clock).toHaveAttribute('datetime', '2026-11-19T00:00')
      expect(clock).toHaveTextContent('星期四')

      unmount()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('exposes segmented selection and input changes to business code', async () => {
    const onModeChange = vi.fn()
    const onInputChange = vi.fn()
    const user = userEvent.setup()
    render(
      <>
        <SegmentedControl
          ariaLabel="模式"
          onChange={onModeChange}
          options={[
            { label: '阅读', value: 'reading' },
            { label: '编辑', value: 'editing' },
          ]}
          value="reading"
        />
        <TextInput aria-label="标题" onChange={onInputChange} />
      </>,
    )

    expect(screen.getByRole('button', { name: '阅读' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '编辑' }))
    expect(onModeChange).toHaveBeenCalledWith('editing')
    await user.type(screen.getByRole('textbox', { name: '标题' }), '纸页')
    expect(onInputChange).toHaveBeenCalled()
  })
})
