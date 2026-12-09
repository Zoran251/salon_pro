import webPush from 'web-push'

let initializedKey = ''

function init(): boolean {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || ''
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || ''
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@salonpro.com'

  if (!publicKey || !privateKey) {
    console.warn('[web-push] VAPID ključevi nisu podešeni.')
    return false
  }

  const signature = `${subject}|${publicKey}|${privateKey}`
  if (initializedKey !== signature) {
    webPush.setVapidDetails(subject, publicKey, privateKey)
    initializedKey = signature
  }
  return true
}

export function isPushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim())
}

export async function sendPush(
  subscription: { endpoint: string; keys: { auth: string; p256dh: string } },
  payload: { title: string; body: string; url?: string; tag?: string },
) {
  if (!init()) return { success: false, skipped: true }

  if (!subscription.endpoint || !subscription.keys?.auth || !subscription.keys?.p256dh) {
    return { success: false, error: 'Neispravna push pretplata.' }
  }

  try {
    const result = await webPush.sendNotification(subscription, JSON.stringify(payload), { TTL: 86400 })
    const ok = result.statusCode >= 200 && result.statusCode < 300
    return { success: ok, statusCode: result.statusCode }
  } catch (err: unknown) {
    if (err instanceof webPush.WebPushError) {
      if (err.statusCode === 410 || err.statusCode === 404) {
        return { success: false, expired: true, statusCode: err.statusCode }
      }
      console.warn('[web-push] Slanje neuspješno:', err.statusCode, err.message)
      return { success: false, error: err.message, statusCode: err.statusCode }
    }
    const msg = err instanceof Error ? err.message : String(err)
    console.warn('[web-push] Slanje greška:', msg)
    return { success: false, error: msg }
  }
}

export async function sendPushToSubscriptions(
  subscriptions: Array<{ endpoint: string; auth_key: string; p256dh_key: string }>,
  payload: { title: string; body: string; url?: string; tag?: string },
  onExpired?: (endpoint: string) => void | Promise<void>,
) {
  if (!subscriptions || subscriptions.length === 0) {
    return { sent: 0, expired: [] as string[], skipped: !isPushConfigured() }
  }

  const results = await Promise.allSettled(
    subscriptions.map((sub) =>
      sendPush(
        { endpoint: sub.endpoint, keys: { auth: sub.auth_key, p256dh: sub.p256dh_key } },
        payload,
      ),
    ),
  )

  const expired: string[] = []
  let sent = 0

  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      if (result.value.success) sent++
      if (result.value.expired && subscriptions[i]?.endpoint) {
        expired.push(subscriptions[i].endpoint)
      }
    }
  })

  if (expired.length > 0 && onExpired) {
    await Promise.allSettled(expired.map((ep) => Promise.resolve(onExpired(ep))))
  }

  return { sent, expired, skipped: !isPushConfigured() }
}
