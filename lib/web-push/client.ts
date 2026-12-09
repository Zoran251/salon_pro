'use client'

export interface PushEnableResult {
  ok: boolean
  status: 'granted' | 'denied' | 'unsupported' | 'unconfigured' | 'error'
  error?: string
}

async function waitForActiveServiceWorker(registration: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
  if (registration.active) return registration
  if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
    try {
      const ready = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<ServiceWorkerRegistration>((_, reject) =>
          window.setTimeout(() => reject(new Error('SW timeout')), 5000),
        ),
      ])
      return ready
    } catch {
      return registration
    }
  }
  return registration
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    return await waitForActiveServiceWorker(registration)
  } catch (err) {
    console.error('[push] Greška pri registraciji SW:', err)
    return null
  }
}

export async function fetchVapidPublicKey(): Promise<string | null> {
  try {
    const res = await fetch('/api/vapid-public-key', { cache: 'no-store' })
    if (!res.ok) return null
    const data = (await res.json()) as { publicKey?: string }
    return typeof data.publicKey === 'string' && data.publicKey.trim() ? data.publicKey.trim() : null
  } catch {
    return null
  }
}

function keysMatch(existing: PushSubscription, expectedKey: Uint8Array): boolean {
  try {
    const currentBuf = existing.options?.applicationServerKey
    if (!currentBuf) return true
    const current = new Uint8Array(currentBuf)
    if (current.length !== expectedKey.length) return false
    for (let i = 0; i < current.length; i++) {
      if (current[i] !== expectedKey[i]) return false
    }
    return true
  } catch {
    return true
  }
}

export async function subscribeToPush(registration: ServiceWorkerRegistration): Promise<PushSubscription | null> {
  try {
    const vapidKey = await fetchVapidPublicKey()
    if (!vapidKey) {
      console.warn('[push] VAPID ključ nije dostupan.')
      return null
    }

    const expectedBytes = urlBase64ToUint8Array(vapidKey)
    const existing = await registration.pushManager.getSubscription()
    if (existing) {
      if (keysMatch(existing, expectedBytes)) {
        return existing
      }
      await existing.unsubscribe().catch(() => {})
    }

    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'denied') {
        return null
      }
      if (Notification.permission === 'default') {
        const perm = await Notification.requestPermission()
        if (perm !== 'granted') return null
      }
    }

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedBytes as BufferSource,
    })

    return subscription
  } catch (err) {
    console.error('[push] Greška pri pretplati:', err)
    return null
  }
}

export async function sendSubscriptionToServer(
  subscription: PushSubscription,
  authToken: string,
  salonId?: string,
): Promise<boolean> {
  try {
    const sub = subscription.toJSON()
    if (!sub.endpoint || !sub.keys?.auth || !sub.keys?.p256dh) {
      console.error('[push] Pretplata nema obavezne Web Push ključeve.')
      return false
    }

    const body: Record<string, unknown> = {
      endpoint: sub.endpoint,
      auth_key: sub.keys.auth,
      p256dh_key: sub.keys.p256dh,
    }
    if (salonId) body.salon_id = salonId

    const res = await fetch('/api/notifications/register-device', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string }
      console.error('[push] Greška pri registraciji na serveru:', json.error || res.status)
      return false
    }
    return true
  } catch (err) {
    console.error('[push] Greška pri slanju pretplate:', err)
    return false
  }
}

export async function enablePushNotifications(
  authToken: string,
  salonId?: string,
): Promise<PushEnableResult> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    typeof Notification === 'undefined'
  ) {
    return {
      ok: false,
      status: 'unsupported',
      error: 'Ovaj preglednik ne podržava push obavještenja.',
    }
  }

  if (Notification.permission === 'denied') {
    return {
      ok: false,
      status: 'denied',
      error: 'Push obavještenja su blokirana u podešavanjima preglednika. Dozvolite ih i pokušajte ponovo.',
    }
  }

  const vapidKey = await fetchVapidPublicKey()
  if (!vapidKey) {
    return {
      ok: false,
      status: 'unconfigured',
      error: 'Push servis trenutno nije podešen na serveru (nedostaju VAPID ključevi).',
    }
  }

  const reg = await registerServiceWorker()
  if (!reg) {
    return {
      ok: false,
      status: 'error',
      error: 'Registracija Service Worker-a nije uspjela.',
    }
  }

  if (Notification.permission === 'default') {
    const perm = await Notification.requestPermission()
    if (perm !== 'granted') {
      return {
        ok: false,
        status: 'denied',
        error: 'Niste dozvolili slanje push obavještenja.',
      }
    }
  }

  const sub = await subscribeToPush(reg)
  if (!sub) {
    return {
      ok: false,
      status: 'error',
      error: 'Pretplata na push obavještenja nije uspjela.',
    }
  }

  const saved = await sendSubscriptionToServer(sub, authToken, salonId)
  if (!saved) {
    return {
      ok: false,
      status: 'error',
      error: 'Uređaj nije sačuvan na serveru. Pokušajte ponovo.',
    }
  }

  return { ok: true, status: 'granted' }
}

export async function unsubscribeFromPush(registration: ServiceWorkerRegistration, authToken: string) {
  try {
    const subscription = await registration.pushManager.getSubscription()
    if (!subscription) return

    const endpoint = subscription.endpoint

    await fetch('/api/notifications/unregister-device', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ endpoint }),
    })

    await subscription.unsubscribe()
  } catch (err) {
    console.error('[push] Greška pri odjavi:', err)
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  return Uint8Array.from(rawData.split('').map((c) => c.charCodeAt(0)))
}
