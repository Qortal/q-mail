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

  it('while busy, says so, shows progress and ignores the action', () => {
    const onAction = vi.fn()
    render(
      <NoticeBanner
        text="Notice"
        actionLabel="Try again"
        onAction={onAction}
        busy
        busyLabel="Trying…"
      />
    )
    const alert = screen.getByRole('alert')
    expect(alert.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByRole('progressbar', { name: 'Trying…' })).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Trying…' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(onAction).not.toHaveBeenCalled()
  })

  it('is not busy by default', () => {
    render(<NoticeBanner text="Notice" actionLabel="Try again" onAction={() => {}} busyLabel="Trying…" />)
    expect(screen.getByRole('alert').getAttribute('aria-busy')).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByRole('button', { name: 'Try again' }).getAttribute('aria-disabled')).toBeNull()
  })
})
