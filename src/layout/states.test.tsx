import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NoticeBanner } from './states'

describe('NoticeBanner', () => {
  it('shows the notice as an alert, with its action and a close button', () => {
    const onAction = vi.fn()
    const onDismiss = vi.fn()
    render(
      <NoticeBanner
        text="Your published Q-Mail state has not loaded."
        actionLabel="Try again"
        onAction={onAction}
        onDismiss={onDismiss}
      />
    )
    expect(screen.getByRole('alert').textContent).toContain('Your published Q-Mail state has not loaded.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('shows no buttons it has no handler for', () => {
    render(<NoticeBanner text="Notice" actionLabel="Try again" />)
    expect(screen.getByRole('alert').textContent).toBe('Notice')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
