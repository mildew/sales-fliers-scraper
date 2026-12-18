'use client';

import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import type { ExternalToast } from 'sonner';

import type { RimVariant } from '@/recipe/components/ui/halo-toast';

/**
 * The app's one toast API.
 *
 * Every user-facing notification goes through here so the whole app renders the
 * same surface (the vendored `@cult-ui/halo-toast` rim card) instead of sonner's
 * default toast markup. The call shapes stay sonner-compatible —
 * `toast.success('Job deleted')`, `toast.error(message, { id })` — so call sites
 * only swap the import:
 *
 *     - import { toast } from 'sonner';
 *     + import { toast } from '@/recipe/lib/toast';
 *
 * What each helper maps to:
 * - `toast(...)` / `toast.info(...)` → default rim
 * - `toast.success(...)`             → green rim
 * - `toast.warning(...)`             → amber rim
 * - `toast.error(...)`               → red rim
 * - `toast.loading(...)`             → spinner icon, no auto-dismiss, no close
 *
 * `id`, `duration`, `onDismiss`, `className` and the rest of sonner's options
 * still pass through, so the existing `id`-dedupe patterns (a progress toast
 * that becomes success/error, the data-saver notice) keep working unchanged.
 *
 * Sonner's own `action` / `icon` slots are not rendered for custom toasts, so
 * this module takes them and hands them to the card, which draws them itself.
 *
 * The card — and with it sonner — is loaded LAZILY (12.4 KB gzip measured on the
 * initial JS of every route; it is only needed once a notification is actually
 * shown). That is why the id is assigned here rather than by sonner: the call
 * returns before the chunk has arrived, so `toast.loading()` still hands back an
 * id that a later `{ id }` call morphs. Type-only imports keep the card's types
 * without putting it back in the initial bundle.
 */
export interface AppToastOptions extends Omit<ExternalToast, 'description' | 'action' | 'icon'> {
  description?: ReactNode;
  icon?: ReactNode;
  /** Rendered under the copy as a centred outline button. */
  action?: { label: string; onClick: () => void; className?: string };
  /** Override the rim palette for this toast (defaults to the helper's own). */
  rimVariant?: RimVariant;
}

let cardPromise: Promise<typeof import('@/recipe/components/ui/halo-toast')> | null = null;

/** The card chunk: fetched by the first toast, or already by the lazily-mounted
 *  <ThemedToaster />. Both import the same module, so sonner sees ONE instance. */
function card() {
  return (cardPromise ??= import('@/recipe/components/ui/halo-toast'));
}

/** Only used when the caller passed no `id`; unique per page load. */
let nextToastId = 0;

function notify(rimVariant: RimVariant, title: ReactNode, options: AppToastOptions = {}) {
  const { rimVariant: override, ...rest } = options;
  const id = rest.id ?? `app-toast-${++nextToastId}`;
  void card().then((m) =>
    m.showPolishedToast({ ...rest, id, title, rimVariant: override ?? rimVariant })
  );
  return id;
}

export const toast = Object.assign(
  (title: ReactNode, options?: AppToastOptions) => notify('default', title, options),
  {
    success: (title: ReactNode, options?: AppToastOptions) => notify('success', title, options),
    error: (title: ReactNode, options?: AppToastOptions) => notify('destructive', title, options),
    warning: (title: ReactNode, options?: AppToastOptions) => notify('warning', title, options),
    info: (title: ReactNode, options?: AppToastOptions) => notify('default', title, options),
    /**
     * Indeterminate / progress notice: spinner, no dismiss affordance, no
     * auto-expiry. Keep the returned id and pass it to the follow-up
     * `toast.success(..., { id })` so the same card morphs instead of stacking.
     */
    loading: (title: ReactNode, options?: AppToastOptions) =>
      notify('default', title, {
        closeButton: false,
        duration: Number.POSITIVE_INFINITY,
        icon: <Loader2 aria-hidden className="size-4 animate-spin text-muted-foreground" />,
        ...options,
      }),
    dismiss: (id?: string | number) => void card().then((m) => m.dismissPolishedToast(id)),
  },
);
