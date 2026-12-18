'use client';

/**
 * Sonner-backed polished toasts — vendored from the `@cult-ui/halo-toast`
 * registry item (https://www.cult-ui.com/r/halo-toast.json, fetched 2026-10-19)
 * and reworked locally.
 *
 * Local edits, deliberately kept (see AGENTS.md "shadcn registry"):
 * - No `motion` dependency. The registry item animates the rim blobs, the
 *   travelling border trail and the per-glyph text with `motion/react`; here
 *   every one of those is plain CSS (keyframes live in `app/globals.css` under
 *   "Halo toast"), so a toast costs no animation library in the bundle or the
 *   worker's `npm ci --omit=dev` image.
 * - `Button` is our Base UI primitive from `@/recipe/components/ui/button`. The
 *   registry item lists `button` as a registryDependency, and pulling it with
 *   the shadcn CLI would replace that file with the Radix version.
 * - Dropped `import "sonner/dist/styles.css"`: sonner v2 injects its own CSS at
 *   runtime, so importing it again ships the stylesheet twice.
 * - Focus-visible ring + `aria-label` on the dismiss control.
 * - No nested live region. Sonner's own host is already
 *   `aria-live="polite"`; the registry item's extra `role=status/alert` around
 *   the card makes some screen readers announce every toast twice, so the
 *   surface is presentational and the host announces. Glyph spans are
 *   `aria-hidden` with one `sr-only` copy of the line so the text still reaches
 *   assistive tech as a single string.
 *
 * Mount {@link PolishedToaster} ONCE (app layout, via <ThemedToaster />).
 * App code should call `toast` from `@/recipe/lib/toast` — that module maps the
 * sonner-style helpers (`toast.success/error/warning/info/loading`) onto
 * {@link showPolishedToast}, so every notification in the app is this card.
 */
import {
  forwardRef,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { XIcon } from 'lucide-react';
import type { ExternalToast } from 'sonner';
import { toast as sonnerToast, Toaster as SonnerToaster } from 'sonner';

import { Button } from '@/recipe/components/ui/button';
import { cn } from '@/recipe/lib/utils';

/* ─── Rim palette ─── */

const paddingClass = {
  none: '',
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-8',
} as const;

export type RimVariant = 'default' | 'success' | 'destructive' | 'warning';

const RIM_BLOB_GRADIENTS: Record<
  RimVariant,
  { primary: string; secondary: string; tertiary: string }
> = {
  default: {
    primary: 'linear-gradient(90deg, #ff0080, #7928ca, #00d4ff, #0070f3)',
    secondary: 'linear-gradient(90deg, #ff4d4d, #f9cb28, #ff0080)',
    tertiary: 'linear-gradient(90deg, #0070f3, #00d4ff, #7928ca)',
  },
  success: {
    primary: 'linear-gradient(90deg, #047857, #059669, #10b981, #14b8a6, #0d9488)',
    secondary: 'linear-gradient(90deg, #34d399, #6ee7b7, #2dd4bf, #5eead4)',
    tertiary: 'linear-gradient(90deg, #065f46, #047857, #0f766e)',
  },
  destructive: {
    primary: 'linear-gradient(90deg, #991b1b, #dc2626, #e11d48, #f43f5e, #be123c)',
    secondary: 'linear-gradient(90deg, #fb7185, #fda4af, #f87171, #fecdd3)',
    tertiary: 'linear-gradient(90deg, #7f1d1d, #b91c1c, #dc2626)',
  },
  // Amber, for "degraded but working" notices (metered connection, data saver
  // auto-on) — the app's existing Signal/amber convention.
  warning: {
    primary: 'linear-gradient(90deg, #b45309, #d97706, #f59e0b, #fbbf24, #d97706)',
    secondary: 'linear-gradient(90deg, #fcd34d, #fbbf24, #f59e0b, #fde68a)',
    tertiary: 'linear-gradient(90deg, #78350f, #b45309, #d97706)',
  },
};

interface BorderTrailChrome {
  ambientGradient: string;
  ambientGlow: string;
  coreGradient: string;
  coreGlow: string;
}

const RIM_BORDER_TRAIL: Record<RimVariant, BorderTrailChrome> = {
  default: {
    ambientGradient:
      'linear-gradient(90deg, transparent 0%, rgba(255,0,128,0) 6%, rgba(255,0,128,0.38) 24%, rgba(121,40,202,0.5) 50%, rgba(0,212,255,0.42) 76%, rgba(0,212,255,0) 94%, transparent 100%)',
    coreGradient:
      'linear-gradient(90deg, transparent 0%, rgba(255,0,128,0.72) 20%, rgba(200,140,255,0.92) 50%, rgba(0,212,255,0.78) 80%, transparent 100%)',
    ambientGlow:
      '0 0 22px rgba(121,40,202,0.28), 0 0 44px rgba(0,212,255,0.18), 0 0 2px rgba(255,255,255,0.12)',
    coreGlow:
      '0 0 14px rgba(255,0,128,0.35), 0 0 28px rgba(0,212,255,0.32), inset 0 0 1px rgba(255,255,255,0.22)',
  },
  success: {
    ambientGradient:
      'linear-gradient(90deg, transparent 0%, rgba(5,150,105,0) 6%, rgba(16,185,129,0.36) 24%, rgba(20,184,166,0.48) 50%, rgba(13,148,136,0.4) 76%, rgba(13,148,136,0) 94%, transparent 100%)',
    coreGradient:
      'linear-gradient(90deg, transparent 0%, rgba(5,150,105,0.68) 20%, rgba(52,211,153,0.88) 50%, rgba(20,184,166,0.8) 80%, transparent 100%)',
    ambientGlow:
      '0 0 22px rgba(16,185,129,0.32), 0 0 44px rgba(13,148,136,0.22), 0 0 2px rgba(255,255,255,0.1)',
    coreGlow:
      '0 0 14px rgba(5,150,105,0.42), 0 0 28px rgba(20,184,166,0.4), inset 0 0 1px rgba(255,255,255,0.2)',
  },
  destructive: {
    ambientGradient:
      'linear-gradient(90deg, transparent 0%, rgba(220,38,38,0) 6%, rgba(220,38,38,0.4) 24%, rgba(244,63,94,0.52) 50%, rgba(190,18,60,0.44) 76%, rgba(190,18,60,0) 94%, transparent 100%)',
    coreGradient:
      'linear-gradient(90deg, transparent 0%, rgba(220,38,38,0.75) 20%, rgba(251,113,133,0.9) 50%, rgba(244,63,94,0.82) 80%, transparent 100%)',
    ambientGlow:
      '0 0 22px rgba(220,38,38,0.35), 0 0 44px rgba(244,63,94,0.24), 0 0 2px rgba(255,255,255,0.08)',
    coreGlow:
      '0 0 14px rgba(220,38,38,0.48), 0 0 28px rgba(244,63,94,0.4), inset 0 0 1px rgba(255,255,255,0.16)',
  },
  warning: {
    ambientGradient:
      'linear-gradient(90deg, transparent 0%, rgba(245,158,11,0) 6%, rgba(245,158,11,0.38) 24%, rgba(251,191,36,0.5) 50%, rgba(217,119,6,0.42) 76%, rgba(217,119,6,0) 94%, transparent 100%)',
    coreGradient:
      'linear-gradient(90deg, transparent 0%, rgba(217,119,6,0.72) 20%, rgba(252,211,77,0.92) 50%, rgba(251,191,36,0.78) 80%, transparent 100%)',
    ambientGlow:
      '0 0 22px rgba(245,158,11,0.3), 0 0 44px rgba(217,119,6,0.2), 0 0 2px rgba(255,255,255,0.12)',
    coreGlow:
      '0 0 14px rgba(245,158,11,0.4), 0 0 28px rgba(251,191,36,0.34), inset 0 0 1px rgba(255,255,255,0.2)',
  },
};

/* ─── Reduced-motion signal (replaces `useReducedMotion` from motion) ─── */

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function usePrefersReducedMotion() {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
    () => false,
  );
}

/* ─── Rim chrome ─── */

function ToastCardBorderTrail({ rimVariant }: { rimVariant: RimVariant }) {
  const trail = RIM_BORDER_TRAIL[rimVariant];

  // Same geometry as the registry item: a 184×32 pill travelling the rounded
  // rect inset. The travel itself is the `.halo-trail` CSS keyframe, so there
  // is no per-frame JS here.
  const trailBox = {
    height: 32,
    offsetPath: 'rect(0 auto auto 0 round 16px)',
    width: 184,
  } as const;

  return (
    <div className="pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent [mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]">
      <div
        className="halo-trail absolute opacity-95 dark:opacity-[0.98]"
        style={{
          ...trailBox,
          background: trail.ambientGradient,
          boxShadow: trail.ambientGlow,
          filter: 'blur(12px)',
        }}
      />
      <div
        className="halo-trail absolute dark:opacity-[0.94]"
        style={{
          ...trailBox,
          background: trail.coreGradient,
          boxShadow: trail.coreGlow,
          filter: 'blur(4px)',
        }}
      />
    </div>
  );
}

function ToastCardRimBlobs({ rimVariant, opacity }: { rimVariant: RimVariant; opacity: number }) {
  const gradients = RIM_BLOB_GRADIENTS[rimVariant];

  return (
    <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-2xl">
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-[58%] transition-opacity duration-[250ms] ease-out"
        style={{ opacity }}
      >
        <div
          aria-hidden
          className="halo-blob halo-blob-primary -bottom-10 absolute h-32 w-88 blur-2xl"
          style={{ background: gradients.primary }}
        />
        <div
          aria-hidden
          className="halo-blob halo-blob-secondary -bottom-7 absolute h-24 w-52 blur-2xl"
          style={{ background: gradients.secondary }}
        />
        <div
          aria-hidden
          className="halo-blob halo-blob-tertiary -bottom-5 absolute h-20 w-44 blur-xl"
          style={{ background: gradients.tertiary }}
        />
      </div>
    </div>
  );
}

function toastFillBackground(translucent: boolean) {
  if (translucent) {
    return 'linear-gradient(to bottom, color-mix(in oklch, var(--card) 82%, transparent) 0%, color-mix(in oklch, var(--card) 70%, transparent) 100%)';
  }
  return 'linear-gradient(to bottom, var(--card) 0%, color-mix(in oklch, var(--card) 94%, var(--muted)) 100%)';
}

/** The brighter fill that fades in on hover/focus (replaces motion's `animate`). */
function toastEmphasisBackground(translucent: boolean) {
  if (translucent) {
    return 'linear-gradient(to bottom, color-mix(in oklch, var(--card) 88%, transparent) 0%, color-mix(in oklch, var(--card) 74%, transparent) 100%)';
  }
  return 'linear-gradient(to bottom, var(--card) 0%, color-mix(in oklch, var(--card) 90%, var(--muted)) 100%)';
}

interface ToastHaloCardProps extends ComponentProps<'div'> {
  children: ReactNode;
  translucent?: boolean;
  interactive?: boolean;
  padding?: keyof typeof paddingClass;
  rimVariant?: RimVariant;
}

const HaloCard = forwardRef<HTMLDivElement, ToastHaloCardProps>(function HaloCard(
  {
    children,
    className,
    translucent = true,
    interactive = true,
    padding = 'md',
    rimVariant = 'default',
    'aria-label': ariaLabel,
    onBlur,
    onFocus,
    onMouseEnter,
    onMouseLeave,
    ...props
  },
  ref,
) {
  const [isHovered, setIsHovered] = useState(false);
  const [isFocusedWithin, setIsFocusedWithin] = useState(false);
  const reduceMotion = usePrefersReducedMotion();

  const rimEmphasis = interactive && (isHovered || isFocusedWithin);
  // Same idle/emphasis opacities as the registry item, just applied by CSS.
  const glowOpacity = translucent ? (rimEmphasis ? 0.92 : 0.72) : rimEmphasis ? 0.78 : 0.5;

  return (
    // Hover/focus only drives decorative chrome; the focusable controls render
    // in `children`, so the div stays a plain `role="group"` container.
    <div
      aria-label={ariaLabel}
      className={cn('relative w-full max-w-full', className)}
      data-slot="toast-halo-card"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFocusedWithin(false);
        }
        onBlur?.(e);
      }}
      onFocus={(e) => {
        if (interactive) {
          setIsFocusedWithin(true);
        }
        onFocus?.(e);
      }}
      onMouseEnter={(e) => {
        if (interactive) {
          setIsHovered(true);
        }
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        setIsHovered(false);
        onMouseLeave?.(e);
      }}
      ref={ref}
      role="group"
      {...props}
    >
      <div className="relative rounded-2xl p-px">
        <ToastCardRimBlobs opacity={glowOpacity} rimVariant={rimVariant} />

        <div
          className={cn(
            'relative z-0 rounded-[15px] border border-border/90',
            'shadow-[0_1px_0_rgba(255,255,255,0.1)_inset,0_1px_2px_rgba(0,0,0,0.04),0_4px_14px_rgba(0,0,0,0.05)]',
            'dark:border-border dark:shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_1px_2px_rgba(0,0,0,0.35),0_4px_20px_rgba(0,0,0,0.35)]',
            'outline-none transition-[border-color,box-shadow] duration-200 ease-out',
            interactive &&
              'hover:border-ring/50 hover:shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_1px_2px_rgba(0,0,0,0.09),0_4px_14px_rgba(0,0,0,0.11)]',
            interactive &&
              'dark:hover:border-zinc-500/60 dark:hover:shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_1px_2px_rgba(0,0,0,0.42),0_4px_20px_rgba(0,0,0,0.48)]',
            interactive &&
              'focus-within:border-ring/70 focus-within:shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_1px_2px_rgba(0,0,0,0.09),0_4px_14px_rgba(0,0,0,0.11)]',
            interactive &&
              'dark:focus-within:border-zinc-500/55 dark:focus-within:shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_1px_2px_rgba(0,0,0,0.42),0_4px_20px_rgba(0,0,0,0.48)]',
            translucent && 'backdrop-blur-xl backdrop-saturate-150',
            padding !== 'none' && paddingClass[padding],
          )}
          data-slot="toast-halo-card-surface"
          style={{ background: toastFillBackground(translucent) }}
        >
          {/* Emphasis fill cross-fade, under the content. */}
          {interactive ? (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200 ease-out"
              style={{
                background: toastEmphasisBackground(translucent),
                opacity: rimEmphasis ? 1 : 0,
              }}
            />
          ) : null}

          <div className="relative flex flex-col gap-3">{children}</div>
        </div>

        {/* Only mounted while emphasised: an idle-off animation would burn a
            compositor animation on every toast that nobody ever hovers. */}
        {interactive && !reduceMotion && rimEmphasis ? (
          <div className="pointer-events-none absolute inset-0 z-10 rounded-2xl">
            <ToastCardBorderTrail rimVariant={rimVariant} />
          </div>
        ) : null}
      </div>
    </div>
  );
});

HaloCard.displayName = 'HaloCard';

/* ─── Copy ─── */

const GLYPH_STAGGER_SEC = 0.018;

/**
 * Longer copy renders as one plain line instead of per-glyph spans: a 200-char
 * server error would otherwise take ~3.6s to fade in and spawn 200 spans on a
 * toast that is already dismissed in 4s.
 */
const GLYPH_STAGGER_MAX_CHARS = 90;

function approximatePriorLineStaggerEndSec(text: ReactNode, reduceMotion: boolean) {
  if (reduceMotion || typeof text !== 'string' || text.length === 0) {
    return 0;
  }
  // Same estimate as the registry item: the line's own stagger + one glyph fade.
  return Math.max(0, text.length - 1) * GLYPH_STAGGER_SEC + 0.16;
}

/**
 * Per-glyph fade-in with `animation-delay` instead of motion's stagger
 * variants. Only plain strings are split; a JSX line renders as-is.
 *
 * The glyphs are decorative, so they are `aria-hidden` with one `sr-only` copy
 * of the line — that keeps the text in the accessibility tree as a single
 * string (an `aria-label` on a <p> is not reliably announced).
 */
function ToastTextLine({
  as: Tag = 'span',
  className,
  delayChildrenSec = 0,
  messageKey,
  reduceMotion,
  text,
}: {
  as?: 'span' | 'p';
  className?: string;
  delayChildrenSec?: number;
  messageKey: string;
  reduceMotion: boolean;
  text: ReactNode;
}) {
  const isShortPlainText = typeof text === 'string' && text.length <= GLYPH_STAGGER_MAX_CHARS;
  const chars = useMemo(
    () => (isShortPlainText ? Array.from(text) : null),
    [isShortPlainText, text],
  );

  if (reduceMotion || chars === null) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <Tag className={cn(Tag === 'p' && 'block', className)} key={`${messageKey}-${text}`}>
      <span aria-hidden>
        {chars.map((char, index) => (
          <span
            className="halo-glyph"
            key={index}
            style={{
              animationDelay: `${(delayChildrenSec + index * GLYPH_STAGGER_SEC) * 1000}ms`,
            }}
          >
            {char}
          </span>
        ))}
      </span>
      <span className="sr-only">{text}</span>
    </Tag>
  );
}

export interface PolishedToastSurfaceProps {
  /** Plain strings get the per-glyph stagger; JSX renders as-is. */
  title: ReactNode;
  description?: ReactNode;
  /** Leading icon/badge drawn before the copy. Decorative (aria-hidden). */
  icon?: ReactNode;
  /**
   * Action rendered under the copy. Sonner's own `action` slot is NOT rendered
   * inside `toast.custom`, so the card draws its own.
   */
  action?: { label: string; onClick: () => void; className?: string };
  messageKey?: string;
  translucent?: boolean;
  rimVariant?: RimVariant;
  /** Sonner toast id from `toast.custom((id) => …)`; required for the dismiss control. */
  toastId?: number | string;
  /** When true (default with {@link showPolishedToast}), renders a Dismiss control. */
  closeButton?: boolean;
  className?: string;
}

/**
 * Card + staggered title/body — for Sonner `toast.custom`. For a close control,
 * pass `toastId` from the custom renderer and `closeButton` (see {@link showPolishedToast}).
 */
export function PolishedToastSurface({
  title,
  description,
  icon,
  action,
  messageKey: messageKeyProp,
  translucent = true,
  rimVariant = 'default',
  toastId,
  closeButton = false,
  className,
}: PolishedToastSurfaceProps) {
  const reduceMotion = usePrefersReducedMotion();
  const messageKey =
    messageKeyProp ??
    [typeof title === 'string' ? title : null, typeof description === 'string' ? description : null]
      .filter(Boolean)
      .join('\0');

  const bodyDelaySec = useMemo(
    () => approximatePriorLineStaggerEndSec(title, reduceMotion) * 0.35,
    [title, reduceMotion],
  );

  return (
    <div className={cn('w-full', className)}>
      <HaloCard
        className="halo-card-in text-left"
        interactive
        padding="sm"
        rimVariant={rimVariant}
        translucent={translucent}
      >
        <div className="space-y-2">
          <div className="flex items-start gap-2">
            {icon ? (
              <span aria-hidden className="mt-0.5 shrink-0">
                {icon}
              </span>
            ) : null}
            <div className="min-w-0 flex-1 space-y-1.5">
              <ToastTextLine
                as="p"
                className="text-balance font-semibold text-foreground text-sm leading-snug antialiased"
                messageKey={messageKey}
                reduceMotion={reduceMotion}
                text={title}
              />
              {description ? (
                <ToastTextLine
                  as="p"
                  className="text-pretty text-muted-foreground text-sm leading-relaxed"
                  delayChildrenSec={bodyDelaySec}
                  messageKey={messageKey}
                  reduceMotion={reduceMotion}
                  text={description}
                />
              ) : null}
            </div>
            {closeButton && toastId != null ? (
              <Button
                aria-label="Dismiss notification"
                className="-mt-1 -mr-1"
                onClick={() => {
                  sonnerToast.dismiss(toastId);
                }}
                size="xs"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-4" />
              </Button>
            ) : null}
          </div>
          {action ? (
            <div className="flex justify-center">
              <Button
                className={cn('min-w-28', action.className)}
                onClick={action.onClick}
                size="sm"
                type="button"
                variant="outline"
              >
                {action.label}
              </Button>
            </div>
          ) : null}
        </div>
      </HaloCard>
    </div>
  );
}

export type PolishedToastOptions = Omit<ExternalToast, 'description' | 'action' | 'icon'> & {
  /** Plain strings get the per-glyph stagger; JSX renders as-is. */
  title: ReactNode;
  description?: ReactNode;
  /** Leading icon/badge drawn before the copy. Decorative (aria-hidden). */
  icon?: ReactNode;
  /** Action rendered under the copy (sonner does not draw it for custom toasts). */
  action?: { label: string; onClick: () => void; className?: string };
  messageKey?: string;
  rimVariant?: RimVariant;
};

export function showPolishedToast(options: PolishedToastOptions) {
  const {
    title,
    description,
    icon,
    action,
    messageKey,
    rimVariant = 'default',
    duration,
    closeButton = true,
    className: toastClassName,
    ...rest
  } = options;

  const resolvedMessageKey =
    messageKey ??
    [typeof title === 'string' ? title : null, typeof description === 'string' ? description : null]
      .filter(Boolean)
      .join('\0');

  return sonnerToast.custom(
    (id) => (
      <PolishedToastSurface
        action={action}
        closeButton={closeButton}
        description={description}
        icon={icon}
        messageKey={resolvedMessageKey}
        rimVariant={rimVariant}
        title={title}
        toastId={id}
      />
    ),
    {
      duration: duration ?? 4000,
      ...rest,
      className: cn(
        'flex w-full max-w-md border-none bg-transparent p-0 shadow-none',
        '[&_[data-content]]:w-full [&_[data-title]]:w-full',
        toastClassName,
      ),
    },
  );
}

/** Dismiss a toast by id without importing sonner in the caller's chunk:
 *  `lib/toast.tsx` loads this module lazily (see its header). */
export function dismissPolishedToast(id?: string | number) {
  return sonnerToast.dismiss(id);
}

/**
 * Sonner host for polished custom toasts and standard `toast()` calls.
 * Transparent host chrome for {@link showPolishedToast} is applied per toast in
 * {@link showPolishedToast} so default success/error toasts keep normal styling.
 *
 * The `polished-sonner` overrides (slide/height kept, host opacity flash off)
 * live in `app/globals.css`, not in a `<style jsx global>` block, so the CSS is
 * shipped once with the rest of the theme.
 */
export function PolishedToaster({ className, ...props }: ComponentProps<typeof SonnerToaster>) {
  return (
    <SonnerToaster
      className={cn('toaster group polished-sonner', className)}
      closeButton
      gap={12}
      position="bottom-right"
      theme="system"
      {...props}
    />
  );
}
