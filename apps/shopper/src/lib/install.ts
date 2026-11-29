// Add to home screen (SH-04, D-15, canvas F09): offered once, after a completed visit, never during
// payment, and only online. Android/Chrome gives us `beforeinstallprompt` to show the browser's
// own prompt; iPhone Safari has none, so the sheet shows the two Share-menu steps.
import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = (): void => {
  for (const l of listeners) l();
};

/** Call once at start-up: Chrome fires the event early, before any screen asks. */
export function listenForInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    markOffered();
    emit();
  });
}

export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua);
  // Other iOS browsers can't add to the home screen from their own menus in the same way.
  return ios && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

export type InstallPlatform = 'android' | 'ios';

export function installPlatform(): InstallPlatform | null {
  if (isStandalone()) return null;
  if (deferred !== null) return 'android';
  return isIosSafari() ? 'ios' : null;
}

const OFFERED = 'skipa.install.offered';

function offered(): boolean {
  try {
    return localStorage.getItem(OFFERED) !== null;
  } catch {
    return true;
  }
}

function markOffered(): void {
  try {
    localStorage.setItem(OFFERED, new Date().toISOString());
  } catch {
    // ignore
  }
}

/** True when the prompt may be shown now: installable, online, and never offered before. */
export function canOfferInstall(): boolean {
  return navigator.onLine && !offered() && installPlatform() !== null;
}

/** The prompt was shown: never again on this phone. */
export function recordInstallOffered(): void {
  markOffered();
}

/** Android: show the browser's install prompt. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferred;
  if (event === null) return 'unavailable';
  deferred = null;
  emit();
  await event.prompt();
  return (await event.userChoice).outcome;
}

export function useInstallPlatform(): InstallPlatform | null {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, installPlatform);
}

/** Tests only. */
export function forgetInstallPrompt(): void {
  deferred = null;
  emit();
}
