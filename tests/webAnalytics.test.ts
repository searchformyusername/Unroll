import { afterEach, expect, it, vi } from "vitest"
import { trackPage } from "../src/webAnalytics"

afterEach(() => vi.unstubAllGlobals())

function browser(host: string, optOut = false) {
  const events = new EventTarget()
  const idle = vi.fn()
  const request = vi.fn().mockResolvedValue({})
  const storage = new Map()
  vi.stubGlobal("window", Object.assign(events, { top: events, requestIdleCallback: idle }))
  vi.stubGlobal("document", { readyState: "loading", referrer: "https://example.org/private?token=hidden" })
  vi.stubGlobal("location", new URL("https://" + host + "/private?token=hidden#secret"))
  vi.stubGlobal("navigator", { globalPrivacyControl: optOut })
  vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) })
  vi.stubGlobal("fetch", request)
  return { events, idle, request, storage }
}

it("waits for idle after load and sends only the public route and referrer origin", () => {
  const { events, idle, request } = browser("trajectory.gitreset.dev")
  trackPage("/")
  expect(idle).not.toHaveBeenCalled()
  events.dispatchEvent(new Event("load"))
  expect(request).not.toHaveBeenCalled()
  idle.mock.calls[0][0]()
  events.dispatchEvent(new Event("pagehide"))
  const payloads = request.mock.calls.map(([, init]) => {
    expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer", keepalive: true })
    expect(init.body).not.toMatch(/private|hidden|secret/)
    return JSON.parse(init.body)
  })
  expect(payloads.map(p => p.event)).toEqual(["$pageview", "$pageleave"])
  expect(payloads[0].properties).toMatchObject({
    $host: "trajectory.gitreset.dev", $current_url: "https://trajectory.gitreset.dev/", $referrer: "https://example.org",
    $session_id: expect.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}-7/),
    $process_person_profile: false,
  })
  expect(payloads[1].properties.$session_id).toBe(payloads[0].properties.$session_id)
})

it("skips preview hosts and privacy opt-outs without touching storage", () => {
  for (const host of ["preview.example", "trajectory.gitreset.dev"]) {
    const { events, idle, request, storage } = browser(host, host === "trajectory.gitreset.dev")
    trackPage("/")
    events.dispatchEvent(new Event("load"))
    events.dispatchEvent(new Event("pagehide"))
    expect(idle).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(storage.size).toBe(0)
  }
})
