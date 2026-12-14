// DashNav (canvas C-Dashboard · DashNav): sidebar (store and super admin; full 248 px or compact
// 72 px), top bar (branch switcher, live status, alerts, name menu) and branch menu. The menus use
// Radix DropdownMenu (focus, keyboard and Escape handled there). Fixed Skipa indigo:
// dashboards are never store-branded. Items and labels come from the app (its i18n/en.ts).
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';

import { Mark, Wordmark } from './Brand.tsx';
import { cx } from './cx.ts';
import { useReturnFocus } from './focus.ts';
import { Icon, type Glyph } from './Icon.tsx';
import { defaultLink, type RenderLink } from './link.tsx';
import { StatusChip } from './StatusChip.tsx';

export interface SidebarItem {
  href: string;
  label: string;
  glyph: Glyph;
  /** Things needing action; `urgent` shows red. */
  count?: number;
  urgent?: boolean;
}

export interface SidebarProps {
  /** Accessible name, e.g. "Store dashboard". */
  label: string;
  /** Under the wordmark, e.g. "for Adunni Mart" or "Super admin". */
  product: string;
  items: SidebarItem[];
  currentHref: string;
  compact?: boolean;
  renderLink?: RenderLink;
  className?: string;
}

export function Sidebar({
  label,
  product,
  items,
  currentHref,
  compact = false,
  renderLink = defaultLink,
  className,
}: SidebarProps) {
  return (
    <nav
      aria-label={label}
      className={cx(
        'sk flex h-full flex-col gap-[2px] bg-(--indigo-700) px-3 py-5 font-ui text-(--white)',
        compact ? 'w-[72px]' : 'w-[248px]',
        className,
      )}
    >
      {compact ? (
        <div className="flex justify-center pt-1 pb-5">
          <Mark size={32} />
        </div>
      ) : (
        <div className="flex items-center gap-2 px-3 pt-1 pb-5">
          <Wordmark height={30} fg="var(--paper)" />
          <span className="t-d-caption pt-[6px] text-(--color-on-dark-muted)">{product}</span>
        </div>
      )}
      {items.map((i) => {
        const on = i.href === currentHref;
        return (
          <span key={i.href} className="relative flex">
            {renderLink({
              href: i.href,
              'aria-current': on ? 'page' : undefined,
              title: compact ? i.label : undefined,
              className: cx(
                'relative flex h-[44px] flex-1 items-center gap-3 rounded-md px-3 text-[14px]/[20px] no-underline outline-none focus-visible:shadow-focus',
                compact ? 'justify-center' : 'justify-start',
                on
                  ? 'bg-(--ochre-500) font-bold text-(--ink)'
                  : 'font-medium text-(--white) hover:bg-[color-mix(in_srgb,var(--white)_10%,transparent)]',
              ),
              children: (
                <>
                  <Icon glyph={i.glyph} size={20} />
                  <span className={compact ? 'sr-only' : 'flex-1 whitespace-nowrap'}>
                    {i.label}
                  </span>
                  {i.count !== undefined && i.count > 0 && (
                    <span
                      className={cx(
                        'min-w-[22px] rounded-[11px] px-[6px] text-center text-[12px]/[22px] font-bold',
                        compact && 'absolute top-[2px] right-1 scale-[0.85]',
                        i.urgent === true
                          ? 'bg-status-error text-status-on-error'
                          : on
                            ? 'bg-(--ink) text-(--white)'
                            : 'bg-(--white) text-(--indigo-700)',
                      )}
                    >
                      {i.count}
                    </span>
                  )}
                </>
              ),
            })}
          </span>
        );
      })}
    </nav>
  );
}

export interface NavDrawerProps extends Omit<SidebarProps, 'compact' | 'className'> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The sidebar on a phone: it slides in from the top bar's menu button and closes on a choice. */
export function NavDrawer({ open, onOpenChange, ...sidebar }: NavDrawerProps) {
  const focus = useReturnFocus();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sk-scrim fixed inset-0 z-40 bg-scrim" />
        <Dialog.Content
          {...focus}
          aria-describedby={undefined}
          className="sk sk-drawer fixed inset-y-0 left-0 z-50 flex shadow-4 outline-none"
          onClick={(e) => {
            if (e.target instanceof Element && e.target.closest('a') !== null) onOpenChange(false);
          }}
        >
          <Dialog.Title className="sr-only">{sidebar.label}</Dialog.Title>
          <Sidebar {...sidebar} className="w-[min(300px,85vw)]! overflow-y-auto" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type BranchLiveStatus = 'live' | 'paused' | 'offline' | 'onboarding';

export interface MenuItem {
  label: string;
  glyph?: Glyph;
  onSelect: () => void;
}

export interface TopBarProps {
  /** Phones: the button that opens the NavDrawer. */
  nav?: { label: string; onOpen: () => void };
  /**
   * The branch in view. With two or more options it opens "Choose branch" (head office also gets
   * "All branches"); with one it is a plain label.
   */
  branch: {
    name: string;
    /** Accessible name of the menu, e.g. "Choose branch". */
    label: string;
    options?: BranchOption[];
    selectedId?: string;
    onSelect?: (id: string) => void;
  };
  /** Omitted until the app knows it: no chip and no dot. */
  status?: BranchLiveStatus;
  /** e.g. "Live · updated 3 s ago" */
  updated?: ReactNode;
  alerts: { count: number; label: string; onOpen: () => void };
  /**
   * The name menu (SD-22): notification settings, the tour again, sign out. `menuHint` is read
   * after the name by screen readers ("account menu"); the visible name and role stay the label.
   */
  user: { name: string; role: string; menuHint?: string; menu?: MenuItem[] };
  className?: string;
}

const DOT: Record<BranchLiveStatus, string> = {
  live: 'bg-status-success',
  paused: 'bg-status-warning',
  offline: 'bg-status-error',
  onboarding: 'bg-status-info',
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

const MENU =
  'sk z-50 min-w-[240px] rounded-md bg-surface p-2 font-ui text-primary shadow-4 outline-none';
const MENU_ITEM =
  'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-sm px-3 py-2 text-[14px]/[20px] font-medium outline-none data-[highlighted]:bg-sunken';

export function TopBar({ nav, branch, status, updated, alerts, user, className }: TopBarProps) {
  const options = branch.options ?? [];
  const branchFace = (
    <>
      <Icon glyph="store" size={20} />
      <span className="max-md:truncate">{branch.name}</span>
    </>
  );
  // Screen readers hear "Choose branch, Lekki Phase 1"; the visible text stays in the name.
  const branchHint = <span className="sr-only">{`${branch.label}, `}</span>;
  const branchClass =
    'inline-flex h-[44px] items-center gap-[10px] rounded-md border-[1.5px] border-default bg-surface px-3 text-[14px]/[20px] font-semibold text-primary max-md:min-w-0 max-md:shrink';
  const userFace = (
    <>
      <span
        aria-hidden
        className="flex size-[36px] items-center justify-center rounded-full bg-(--indigo-100) text-[13px] font-bold leading-none text-(--indigo-700)"
      >
        {initials(user.name)}
      </span>
      {/* Under 1024 px only the initials show; the name and role stay for screen readers. */}
      <span className="sr-only flex-col lg:not-sr-only lg:flex">
        <span className="t-d-label">{user.name}</span>
        <span className="t-d-caption text-muted">{user.role}</span>
      </span>
    </>
  );
  return (
    <header
      className={cx(
        'sk flex h-[64px] items-center gap-4 border-b border-subtle bg-surface px-5 font-ui text-primary max-md:gap-1 max-md:px-2',
        className,
      )}
    >
      {nav !== undefined && (
        <button
          type="button"
          data-nav-menu
          aria-label={nav.label}
          onClick={nav.onOpen}
          className="flex size-[44px] flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-primary outline-none focus-visible:shadow-focus"
        >
          <Icon glyph="menu" size={24} />
        </button>
      )}
      {options.length > 1 ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            data-branch-picker
            // The menu is named by its trigger (Radix): "Choose branch, Lekki Phase 1".
            className={cx(branchClass, 'cursor-pointer outline-none focus-visible:shadow-focus')}
          >
            {branchHint}
            {branchFace}
            <Icon glyph="chevron-down" size={18} />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={6} className={cx(MENU, 'w-[280px]')}>
              <DropdownMenu.RadioGroup
                value={branch.selectedId ?? ''}
                onValueChange={(id) => branch.onSelect?.(id)}
              >
                {options.map((o) => (
                  <DropdownMenu.RadioItem
                    key={o.id}
                    value={o.id}
                    className={cx(MENU_ITEM, 'min-h-[52px] data-[state=checked]:bg-(--indigo-100)')}
                  >
                    <span className="flex flex-1 flex-col">
                      <span className="t-d-label">{o.name}</span>
                      {o.detail !== undefined && (
                        <span className="t-d-caption text-muted">{o.detail}</span>
                      )}
                    </span>
                    <DropdownMenu.ItemIndicator>
                      <Icon glyph="check" size={18} />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : (
        <span data-branch-picker className={branchClass}>
          {branchFace}
        </span>
      )}
      {status !== undefined && (
        <span className="contents max-md:hidden">
          <StatusChip status={status === 'paused' ? 'paused' : status} />
        </span>
      )}
      <span className="flex-1" />
      {updated !== undefined && (
        <span className="t-d-caption inline-flex items-center gap-[6px] whitespace-nowrap text-muted">
          {status !== undefined && <span className={cx('size-[8px] rounded-full', DOT[status])} />}
          {updated}
        </span>
      )}
      <button
        type="button"
        aria-label={alerts.label}
        onClick={alerts.onOpen}
        className="relative flex size-[44px] cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-primary outline-none focus-visible:shadow-focus"
      >
        <Icon glyph="alert" size={22} />
        {alerts.count > 0 && (
          <span className="absolute top-[6px] right-[6px] h-[18px] min-w-[18px] rounded-[9px] bg-status-error px-1 text-center text-[11px]/[18px] font-bold text-status-on-error">
            {alerts.count}
          </span>
        )}
      </button>
      {user.menu === undefined || user.menu.length === 0 ? (
        <span className="inline-flex items-center gap-[10px] text-left text-primary">
          {userFace}
        </span>
      ) : (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            data-name-menu
            className="inline-flex cursor-pointer items-center gap-[10px] rounded-pill border-0 bg-transparent p-0 pr-1 text-left text-primary outline-none focus-visible:shadow-focus"
          >
            {userFace}
            {user.menuHint !== undefined && <span className="sr-only">{`, ${user.menuHint}`}</span>}
            <Icon glyph="chevron-down" size={18} className="max-md:hidden" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={6} className={MENU}>
              <div className="flex flex-col px-3 pt-1 pb-2">
                <span className="t-d-label">{user.name}</span>
                <span className="t-d-caption text-muted">{user.role}</span>
              </div>
              <DropdownMenu.Separator className="my-1 h-px bg-(--color-border-subtle)" />
              {user.menu.map((item) => (
                <DropdownMenu.Item key={item.label} onSelect={item.onSelect} className={MENU_ITEM}>
                  {item.glyph !== undefined && <Icon glyph={item.glyph} size={18} />}
                  {item.label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </header>
  );
}

export interface BranchOption {
  id: string;
  name: string;
  detail?: string;
}

export interface BranchMenuProps {
  label: string;
  options: BranchOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  className?: string;
}

export function BranchMenu({ label, options, selectedId, onSelect, className }: BranchMenuProps) {
  return (
    <div
      role="listbox"
      aria-label={label}
      className={cx(
        'sk w-[280px] rounded-md bg-surface p-2 font-ui text-primary shadow-4',
        className,
      )}
    >
      {options.map((o) => {
        const on = o.id === selectedId;
        return (
          <div
            key={o.id}
            role="option"
            aria-selected={on}
            tabIndex={0}
            onClick={() => {
              onSelect(o.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(o.id);
              }
            }}
            className={cx(
              'flex min-h-[52px] cursor-pointer items-center gap-3 rounded-sm px-3 py-2 outline-none focus-visible:shadow-focus',
              on ? 'bg-(--indigo-100)' : 'hover:bg-sunken',
            )}
          >
            <span className="flex flex-1 flex-col">
              <span className="t-d-label">{o.name}</span>
              {o.detail !== undefined && <span className="t-d-caption text-muted">{o.detail}</span>}
            </span>
            {on && <Icon glyph="check" size={18} />}
          </div>
        );
      })}
    </div>
  );
}
