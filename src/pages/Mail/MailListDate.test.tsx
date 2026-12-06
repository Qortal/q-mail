import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ButtonBase } from '@mui/material'
import { HubThemeProvider } from '../../hub-theme'
import { THEME_STORAGE_KEY, themeConfig } from '../../theme/qplus-theme'
import { MailListDate, TAP_DETAIL_MS } from './MailListDate'
import { exactMailTime, mailDateAge, mailDateDetail, readerMailDate } from './readerTime'

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime()
const stamp = at(2026, 8, 2, 8, 58, 20)

function renderRow(onOpen: () => void, onRowTouch: () => void = () => {}) {
  return render(
    <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
      <ButtonBase onClick={onOpen} onTouchStart={onRowTouch} aria-label="Open the message">
        <span>Alice</span>
        <MailListDate timestamp={stamp} detailPrefix="Latest: " />
      </ButtonBase>
    </HubThemeProvider>
  )
}

const date = () => document.querySelector('time') as HTMLElement

/** A finger tap: Chrome sends pointerdown (touch), touchstart, then a click. */
function tap(element: HTMLElement) {
  fireEvent.pointerDown(element, { pointerType: 'touch' })
  fireEvent.touchStart(element)
  fireEvent.click(element)
}

/** A mouse click: pointerdown (mouse), mousedown, click. */
function mouseClick(element: HTMLElement) {
  fireEvent.pointerDown(element, { pointerType: 'mouse' })
  fireEvent.mouseDown(element)
  fireEvent.click(element)
}

describe('MailListDate', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the reader\'s date with a machine-readable datetime and the detail as its title', () => {
    renderRow(() => {})
    expect(date().textContent).toBe(readerMailDate(stamp))
    expect(date().getAttribute('datetime')).toBe(new Date(stamp).toISOString())
    expect(date().getAttribute('title')).toBe(`Latest: ${mailDateDetail(stamp)}`)
  })

  it('never opens a popup, whatever the pointer does (nothing can be left open)', () => {
    renderRow(() => {})
    fireEvent.mouseEnter(date())
    fireEvent.mouseOver(date())
    tap(date())
    fireEvent.mouseLeave(date())
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('with a mouse: a click on the date opens the row and leaves the date as it is', () => {
    const onOpen = vi.fn()
    renderRow(onOpen)
    mouseClick(date())
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(date().textContent).toBe(readerMailDate(stamp))
  })

  it('a tap shows how long ago and the seconds in place for a while, and does not open the row', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onOpen = vi.fn()
    renderRow(onOpen)
    tap(date())
    expect(onOpen).not.toHaveBeenCalled()
    const age = mailDateAge(stamp, Date.now(), true)
    expect(date().textContent).toBe(`${age}, ${exactMailTime(stamp)}`)
    expect(date().hasAttribute('data-showing-age')).toBe(true)
    act(() => {
      vi.advanceTimersByTime(TAP_DETAIL_MS + 100)
    })
    expect(date().textContent).toBe(readerMailDate(stamp))
    expect(date().hasAttribute('data-showing-age')).toBe(false)
    // A tap elsewhere on the row still opens it.
    fireEvent.click(screen.getByText('Alice'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('a second tap puts the date back at once, and a third shows the age again for the full time', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderRow(() => {})
    tap(date())
    expect(date().hasAttribute('data-showing-age')).toBe(true)
    tap(date())
    expect(date().textContent).toBe(readerMailDate(stamp))
    act(() => {
      vi.advanceTimersByTime(TAP_DETAIL_MS - 1000)
    })
    tap(date())
    // The first tap's timer was cleared: this one runs its full time.
    act(() => {
      vi.advanceTimersByTime(TAP_DETAIL_MS - 500)
    })
    expect(date().hasAttribute('data-showing-age')).toBe(true)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(date().hasAttribute('data-showing-age')).toBe(false)
  })

  it('keeps a finger on the date from starting the row\'s long-press menu', () => {
    const onRowTouch = vi.fn()
    renderRow(() => {}, onRowTouch)
    fireEvent.touchStart(date())
    expect(onRowTouch).not.toHaveBeenCalled()
    fireEvent.touchStart(screen.getByText('Alice'))
    expect(onRowTouch).toHaveBeenCalledTimes(1)
  })

  it('a mouse click after a tap goes to the row again (a touch laptop)', () => {
    const onOpen = vi.fn()
    renderRow(onOpen)
    tap(date())
    expect(onOpen).not.toHaveBeenCalled()
    mouseClick(date())
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('clears its timer when the row goes away', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { unmount } = renderRow(() => {})
    tap(date())
    unmount()
    expect(() =>
      act(() => {
        vi.advanceTimersByTime(TAP_DETAIL_MS + 100)
      })
    ).not.toThrow()
  })

  it('renders nothing for a missing stamp', () => {
    const { container } = render(<MailListDate timestamp={undefined} />)
    expect(container.querySelector('time')).toBeNull()
  })
})
