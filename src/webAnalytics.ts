// PostHog Web Analytics only. No third-party script, autocapture or replay.
const hosts = [
  "unroll.gitreset.dev",
  "trajectory.gitreset.dev",
  "unroll.kushaldhakla.com",
  "trajectory.kushaldhakla.com"
]
const project = "phc_ttrq6RW1W0sybiJy6iXMEc0QexQMOkzmiLewYYLS93y"

// PostHog sessions use UUIDv7 with the start time in the first 48 bits.
function sessionId(now: number) {
  const time = now.toString(16).padStart(12, "0")
  return time.slice(0, 8) + "-" + time.slice(8) + "-7" + crypto.randomUUID().slice(15)
}

function visit(now: number) {
  const key = "site-visits-v1"
  try {
    const previous = JSON.parse(localStorage.getItem(key) || "null")
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    const returning = previous && now < previous.expires && uuid.test(previous.visitor)
    const recent = returning && uuid.test(previous.session) && previous.last <= now && now - previous.last < 30 * 60_000
    const sameSession = recent && now - previous.start < 86_400_000
    const value = {
      visitor: returning ? previous.visitor : crypto.randomUUID(),
      expires: returning ? previous.expires : now + 90 * 86_400_000,
      session: sameSession ? previous.session : sessionId(now),
      start: sameSession ? previous.start : now,
      last: now,
    }
    localStorage.setItem(key, JSON.stringify(value))
    return value
  } catch {
    // Storage can be blocked or full. Never interrupt the app.
    return { visitor: crypto.randomUUID(), session: sessionId(now) }
  }
}

let finishPage: (() => void) | undefined

export function trackPage(path: string) {
  if (window.top !== window || !hosts.includes(location.hostname) ||
      navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return

  finishPage?.()
  const started = Date.now()
  function sendView() {
    const now = Date.now()
    const { visitor, session } = visit(now)
    const referrer = document.referrer ? new URL(document.referrer) : null
    const external = referrer && /^https?:$/.test(referrer.protocol) && referrer.host !== location.host
    const properties = {
      $process_person_profile: false,
      $session_id: session,
      $host: location.host,
      $pathname: path,
      $current_url: location.origin + path,
      $referrer: external ? referrer.origin : "$direct",
      $referring_domain: external ? referrer.hostname : "$direct",
      $raw_user_agent: navigator.userAgent,
    }
    // Simple keepalive POST avoids a CORS preflight. Suppress the browser's
    // Referer header too, since it could carry private URLs.
    function capture(event: string, time: number) {
      void fetch("https://us.i.posthog.com/i/v0/e/", {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer", keepalive: true,
        body: JSON.stringify({
          api_key: project, event, distinct_id: visitor,
          timestamp: new Date(time).toISOString(), properties,
        }),
      }).catch(() => {})
    }
    capture("$pageview", now)
    return () => {
      const end = Date.now()
      if (end - started < 86_400_000) capture("$pageleave", end)
    }
  }

  let pending = true
  let leave: (() => void) | undefined
  function flush() {
    if (!pending) return
    pending = false
    try { leave = sendView() } catch { /* Analytics is optional. */ }
  }
  function finish(event?: PageTransitionEvent) {
    window.removeEventListener("pagehide", finish)
    if (!event?.persisted) window.removeEventListener("pageshow", restore)
    flush()
    leave?.()
    finishPage = undefined
  }
  function schedule() {
    if ("requestIdleCallback" in window) window.requestIdleCallback(flush, { timeout: 1500 })
    else setTimeout(flush, 0)
  }
  finishPage = finish
  window.addEventListener("pagehide", finish, { once: true })
  window.addEventListener("pageshow", restore)
  function restore(event: PageTransitionEvent) {
    if (event.persisted) {
      window.removeEventListener("pageshow", restore)
      trackPage(path)
    }
  }
  if (document.readyState === "complete") schedule()
  else window.addEventListener("load", schedule, { once: true })
}
