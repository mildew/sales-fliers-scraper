'use client'

import dynamic from 'next/dynamic'

/**
 * The sonner host, same configuration as ~/Applications/music-player
 * (ThemedToaster.tsx): rich colours, dark, top-right, no close button.
 *
 * The host is `PolishedToaster` (the vendored @cult-ui halo-toast card), so
 * `toast.*` from `@/recipe/lib/toast` renders that rim-animated card, not sonner's
 * default markup. Loaded client-side only: nothing renders until a toast fires,
 * and `lib/toast` imports the same module so both resolve to ONE instance (which
 * is what lets a toast raised before this mounts still appear).
 */
const PolishedToaster = dynamic(
  () => import('@/recipe/components/ui/halo-toast').then((mod) => mod.PolishedToaster),
  { ssr: false },
)

export function Toaster() {
  return <PolishedToaster closeButton={false} position="top-right" richColors theme="dark" />
}
