import { describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { useState } from 'react'
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation, useNavigate, type Location } from 'react-router-dom'
import { OVERLAY_STATE_KEY, OverlayBackClose } from './OverlayBackClose'
import { BACK_STATE_KEY, usePhoneBackClose } from './usePhoneBackClose'
import { topBackLayer } from './backStack'

let navigateFn: ReturnType<typeof useNavigate> = () => {}
let lastState: unknown = null
let setOpenFn: (open: boolean) => void = () => {}

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false)
  setOpenFn = setOpen
  navigateFn = useNavigate()
  lastState = useLocation().state
  return (
    <OverlayBackClose
      open={open}
      onClose={() => {
        setOpen(false)
        onClose()
      }}
    />
  )
}

const renderAt = (state: unknown, onClose = vi.fn()) => {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/', state } as any]}>
      <Harness onClose={onClose} />
    </MemoryRouter>
  )
  return onClose
}

describe('OverlayBackClose', () => {
  it('Back closes the overlay and leaves the pane under it (the composer) open', () => {
    const onClose = renderAt({ [BACK_STATE_KEY]: 'compose' })
    act(() => setOpenFn(true))
    expect((lastState as any)[OVERLAY_STATE_KEY]).toBeTruthy()
    expect((lastState as any)[BACK_STATE_KEY]).toBe('compose')
    act(() => navigateFn(-1))
    expect(onClose).toHaveBeenCalledTimes(1)
    // Back landed on the composer's own entry.
    expect((lastState as any)[BACK_STATE_KEY]).toBe('compose')
    expect((lastState as any)[OVERLAY_STATE_KEY]).toBeUndefined()
  })

  it('closed from the UI, its entry loses the overlay id (no history.back)', () => {
    const onClose = renderAt(null)
    act(() => setOpenFn(true))
    act(() => setOpenFn(false))
    expect(onClose).not.toHaveBeenCalled()
    expect(lastState === null || (lastState as any)[OVERLAY_STATE_KEY] === undefined).toBe(true)
  })

  it('an overlay that mounts open stays open, and Back still closes it', () => {
    const onClose = vi.fn()
    let back: ReturnType<typeof useNavigate> = () => {}
    function Mounted() {
      back = useNavigate()
      return <OverlayBackClose open onClose={onClose} />
    }
    render(
      // The app's first entry is a POP, as on a real load.
      <MemoryRouter initialEntries={['/']}>
        <Mounted />
      </MemoryRouter>
    )
    expect(onClose).not.toHaveBeenCalled()
    act(() => back(-1))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closing it while a page opens over a background location (the drawer\'s Settings) keeps that page', () => {
    // App.tsx renders the mail page at Settings' background location, so the
    // drawer there sees the entry it was opened on, not Settings.
    let open: (value: boolean) => void = () => {}
    let openSettings: () => void = () => {}
    function MailPage() {
      const [drawer, setDrawer] = useState(false)
      const navigate = useNavigate()
      const location = useLocation()
      open = setDrawer
      openSettings = () => {
        navigate('/settings', { state: { backgroundLocation: location } })
        setDrawer(false)
      }
      return <OverlayBackClose open={drawer} onClose={() => setDrawer(false)} />
    }
    function App() {
      const location = useLocation()
      const background = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation
      return (
        <>
          <Routes location={background ?? location}>
            <Route path="/" element={<MailPage />} />
          </Routes>
          {background && <Routes><Route path="/settings" element={<p>Settings</p>} /></Routes>}
        </>
      )
    }
    window.history.replaceState(null, '', '/')
    const { getByText } = render(
      <BrowserRouter>
        <App />
      </BrowserRouter>
    )
    act(() => open(true))
    act(() => openSettings())
    expect(window.location.pathname).toBe('/settings')
    expect(getByText('Settings')).toBeTruthy()
  })

  it('a swipe back closes it like its close button: the id comes off, no history step', () => {
    const onClose = renderAt(null)
    expect(topBackLayer()).toBeUndefined()
    act(() => setOpenFn(true))
    const layer = topBackLayer()!
    expect(layer.overlay).toBe(true)
    act(() => layer.close())
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(lastState === null || (lastState as any)[OVERLAY_STATE_KEY] === undefined).toBe(true)
    expect(topBackLayer()).toBeUndefined()
  })

  it('does nothing outside a router', () => {
    expect(() => render(<OverlayBackClose open onClose={() => {}} />)).not.toThrow()
  })

  describe('one on top of another, rendered at a given location as in App', () => {
    let set: (open: { a: boolean; b: boolean }) => void = () => {}
    const closed: string[] = []
    let pane = 0
    function Page() {
      const [open, setOpen] = useState({ a: false, b: false })
      set = setOpen
      navigateFn = useNavigate()
      lastState = useLocation().state
      usePhoneBackClose({ enabled: true, activeKey: 'message', onBack: () => { pane += 1 } })
      const close = (name: 'a' | 'b') => () => {
        closed.push(name)
        setOpen(previous => ({ ...previous, [name]: false }))
      }
      return (
        <>
          <OverlayBackClose open={open.a} onClose={close('a')} />
          <OverlayBackClose open={open.b} onClose={close('b')} />
        </>
      )
    }
    function App() {
      return (
        <Routes location={useLocation()}>
          <Route path="*" element={<Page />} />
        </Routes>
      )
    }
    const back = () => act(() => navigateFn(-1))
    const start = () => {
      closed.length = 0
      pane = 0
      render(<MemoryRouter><App /></MemoryRouter>)
      act(() => set({ a: true, b: false }))
      act(() => set({ a: true, b: true }))
      expect(closed).toEqual([])
    }

    it('Back closes the top one, then the one below, then the pane', () => {
      start()
      back()
      expect(closed).toEqual(['b'])
      back()
      expect(closed).toEqual(['b', 'a'])
      expect(pane).toBe(0)
      back()
      expect(pane).toBe(1)
    })

    it('Back closes the lower one at once after the top one was closed with its button', () => {
      start()
      act(() => set({ a: true, b: false }))
      back()
      expect(closed).toEqual(['a'])
      expect(pane).toBe(0)
    })

    it('leaves no dead Back after both were closed with their buttons', () => {
      start()
      act(() => set({ a: true, b: false }))
      act(() => set({ a: false, b: false }))
      expect((lastState as any)[OVERLAY_STATE_KEY]).toBeUndefined()
      back()
      expect(closed).toEqual([])
      expect(pane).toBe(1)
    })

    it('one that stays open takes every Back, and so does the question it asks', () => {
      let show = () => {}
      let ask: (open: boolean) => void = () => {}
      let asked = 0
      let left = 0
      function Stays() {
        const [open, setOpen] = useState(false)
        const [question, setQuestion] = useState(false)
        show = () => setOpen(true)
        ask = setQuestion
        navigateFn = useNavigate()
        usePhoneBackClose({ enabled: true, activeKey: 'thread', onBack: () => { left += 1 } })
        return (
          <>
            <OverlayBackClose open={open} onClose={() => { asked += 1; setQuestion(true) }} />
            <OverlayBackClose open={question} onClose={() => setQuestion(false)} />
          </>
        )
      }
      render(
        <MemoryRouter>
          <Routes><Route path="*" element={<Stays />} /></Routes>
        </MemoryRouter>
      )
      act(() => show())
      back()
      expect(asked).toBe(1)
      back()
      expect(asked).toBe(1)
      back()
      expect(asked).toBe(2)
      act(() => ask(false))
      back()
      expect(asked).toBe(3)
      expect(left).toBe(0)
    })

    it('leaves no id behind when both go at once', () => {
      start()
      act(() => set({ a: false, b: false }))
      expect((lastState as any)[OVERLAY_STATE_KEY]).toBeUndefined()
      expect(pane).toBe(0)
    })
  })
})
