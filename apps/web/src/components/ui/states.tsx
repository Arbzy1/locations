import type { ReactNode } from 'react';
import { AlertTriangle, CircleAlert, Inbox } from 'lucide-react';
import { Button } from './button';
import { cn } from '../../lib/utils';

/** Nothing to show yet: say why and, when there is one, what to do next. */
export function EmptyState({
  title,
  body,
  icon,
  action,
  className,
}: {
  title: string;
  body?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center gap-2 px-4 py-10 text-center', className)}>
      <span className="text-text-muted">{icon ?? <Inbox size={24} />}</span>
      <p className="text-sm font-medium text-text">{title}</p>
      {body && <p className="max-w-sm text-sm text-text-muted">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/**
 * One line about a problem, next to what caused it. The icon means colour is never the
 * only cue. Errors are announced as they appear; pass `live={false}` for ones that are
 * simply part of a list, such as past failed imports.
 */
export function InlineNote({
  tone = 'error',
  live = tone === 'error',
  boxed = false,
  id,
  className,
  children,
}: {
  tone?: 'error' | 'warning';
  live?: boolean;
  /** A tinted box, for a problem with the whole form. */
  boxed?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const Icon = tone === 'error' ? CircleAlert : AlertTriangle;
  return (
    <span
      id={id}
      role={live ? 'alert' : undefined}
      className={cn(
        'flex items-start gap-1.5 text-sm',
        tone === 'error' ? 'text-destructive' : 'text-warning',
        boxed && 'rounded-lg border px-3 py-2',
        boxed && (tone === 'error' ? 'border-destructive/40 bg-destructive/10' : 'border-warning/40 bg-warning/10'),
        className,
      )}
    >
      <Icon size={14} aria-hidden className="mt-0.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/** Something failed: the reason in plain words and a way to try again. */
export function ErrorState({
  title = 'This did not load.',
  message,
  onRetry,
  retryTitle = 'Try loading this again',
  className,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryTitle?: string;
  className?: string;
}) {
  return (
    <div role="alert" className={cn('flex flex-col items-start gap-1 p-4 text-sm', className)}>
      <p className="flex items-center gap-2 font-medium text-text">
        <AlertTriangle size={16} className="text-destructive" />
        {title}
      </p>
      {message && <p className="text-text-muted">{message}</p>}
      {onRetry && (
        <Button type="button" size="sm" className="mt-2" title={retryTitle} onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
