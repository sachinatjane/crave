'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { triggerHaptic } from '../utils/audioHaptics';
import {
  enableDailyRecipeNotifications,
  isDailyNotifEnabled
} from '../utils/dailyNotifications';
import { copyTextToClipboard, detectInAppBrowser } from '../utils/shareEngine';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type DeviceMode =
  | 'ios-safari'
  | 'ios-other'
  | 'android-firefox'
  | 'android-chrome'
  | 'in-app'
  | 'desktop';

interface InstallPwaButtonProps {
  onToast?: (msg: string, icon?: string) => void;
  variant?: 'header' | 'banner';
}

function detectDeviceMode(): DeviceMode {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const inApp = detectInAppBrowser();
  if (inApp.isInApp || /WhatsApp|Line|Snapchat/i.test(ua)) return 'in-app';

  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) &&
    !(window as unknown as { MSStream?: unknown }).MSStream;
  if (isIOS) {
    const isCriOSOrFxiOS = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    return isCriOSOrFxiOS ? 'ios-other' : 'ios-safari';
  }

  const isAndroid = /Android/i.test(ua);
  if (isAndroid) {
    if (/Firefox/i.test(ua)) return 'android-firefox';
    return 'android-chrome';
  }

  return 'desktop';
}

export const InstallPwaButton: React.FC<InstallPwaButtonProps> = ({
  onToast,
  variant = 'header'
}) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [deviceMode, setDeviceMode] = useState<DeviceMode>('desktop');
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setNotifEnabled(isDailyNotifEnabled());
    setDeviceMode(detectDeviceMode());

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // SW registration failed or unsupported
      });
    }

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) {
      setIsInstalled(true);
      return;
    }

    const win = window as unknown as {
      __deferredPwaPrompt?: BeforeInstallPromptEvent | null;
    };
    if (win.__deferredPwaPrompt) {
      setDeferredPrompt(win.__deferredPwaPrompt);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      win.__deferredPwaPrompt = e as BeforeInstallPromptEvent;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onPromptReady = () => {
      if (win.__deferredPwaPrompt) {
        setDeferredPrompt(win.__deferredPwaPrompt);
      }
    };

    const onAppInstalled = () => {
      win.__deferredPwaPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      onToast?.('Crave Recipes installed! 🎉', 'download_done');
      void enableDailyRecipeNotifications().then((res) => {
        if (res.ok) setNotifEnabled(true);
      });
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('crave-pwa-prompt-ready', onPromptReady);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('crave-pwa-prompt-ready', onPromptReady);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [onToast]);

  if (!mounted) return null;

  const handleEnableNotifications = async () => {
    triggerHaptic(25);
    const res = await enableDailyRecipeNotifications();
    if (res.ok) {
      setNotifEnabled(true);
      onToast?.('Daily meal-time recipe alerts enabled! 🔔', 'notifications_active');
    } else if (res.reason) {
      onToast?.(res.reason, 'notifications_off');
    }
  };

  if (isInstalled) {
    if (variant !== 'banner' || notifEnabled) return null;
    return (
      <button
        type="button"
        onClick={handleEnableNotifications}
        className="w-full p-3.5 rounded-lg bg-gradient-to-r from-primary to-primary-container text-white shadow-md flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]">notifications_active</span>
          </span>
          <div className="text-left min-w-0">
            <p className="font-label-sm text-label-sm text-white/85 uppercase font-extrabold">
              Daily Meal-Time Surprise
            </p>
            <p className="font-title-md text-title-md text-white font-bold truncate">
              Get 1 Random Recipe Alert Daily
            </p>
          </div>
        </div>
        <span className="shrink-0 px-3.5 py-1.5 rounded-full bg-white text-primary font-label-sm text-label-sm font-extrabold">
          Enable
        </span>
      </button>
    );
  }

  const handleInstallClick = async () => {
    triggerHaptic(25);
    const win = window as unknown as {
      __deferredPwaPrompt?: BeforeInstallPromptEvent | null;
    };
    const promptEvent = deferredPrompt || win.__deferredPwaPrompt;
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'accepted') {
          win.__deferredPwaPrompt = null;
          setDeferredPrompt(null);
          setIsInstalled(true);
        }
      } catch {
        // User cancelled or prompt unavailable
      }
      return;
    }

    setCopiedUrl(false);
    setShowGuide(true);
  };

  const handleCopyForBrowser = async () => {
    const ok = await copyTextToClipboard(window.location.href);
    if (ok) {
      setCopiedUrl(true);
      onToast?.('Link copied! Open in Chrome or Safari to install.', 'link');
    }
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={handleInstallClick}
          aria-label="Install Crave Recipes App"
          className="inline-flex items-center gap-1 bg-inverse-surface text-inverse-on-surface px-2.5 py-1.5 rounded-full shadow-sm active:scale-95 transition-transform"
        >
          <span className="material-symbols-outlined text-[15px]">install_mobile</span>
          <span className="font-label-sm text-label-sm font-extrabold uppercase tracking-wider">
            App
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          className="w-full p-3.5 rounded-lg bg-gradient-to-r from-inverse-surface to-[#3e2d25] text-inverse-on-surface shadow-md flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
        >
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icon-192.png"
              alt="Crave Recipes App"
              width={40}
              height={40}
              className="w-10 h-10 rounded-xl shrink-0 shadow-sm"
            />
            <div className="text-left min-w-0">
              <p className="font-label-sm text-label-sm text-tertiary-fixed uppercase font-extrabold">
                1-Tap Home Screen Access
              </p>
              <p className="font-title-md text-title-md text-white font-bold truncate">
                Install Crave Recipes App
              </p>
            </div>
          </div>
          <span className="shrink-0 px-3.5 py-1.5 rounded-full bg-primary-container text-on-primary-container font-label-sm text-label-sm font-extrabold">
            Install
          </span>
        </button>
      )}

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install Crave Recipes App"
            className="fixed inset-0 z-[100] bg-inverse-surface/75 backdrop-blur-md flex flex-col justify-end sm:items-center sm:justify-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowGuide(false);
            }}
          >
            <div className="w-full sm:max-w-sm bg-surface rounded-t-xl sm:rounded-xl p-gutter pb-safe shadow-2xl flex flex-col gap-3">
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/icon-192.png"
                    alt="Crave Recipes"
                    width={40}
                    height={40}
                    className="w-10 h-10 rounded-xl shadow-sm"
                  />
                  <div>
                    <h3 className="font-headline-sm text-headline-sm text-on-surface font-extrabold">
                      Install Crave Recipes
                    </h3>
                    <p className="font-label-sm text-label-sm text-secondary">
                      {deviceMode === 'in-app'
                        ? 'Open in Chrome / Safari first'
                        : 'Add to your Home Screen'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close install instructions"
                  className="w-8 h-8 rounded-full bg-surface-container-high flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              {deviceMode === 'in-app' && (
                <div className="font-body-sm text-body-sm text-on-surface-variant space-y-2.5 bg-surface-container-low p-3.5 rounded-lg">
                  <p>
                    In-app browsers (Instagram, WhatsApp, Facebook, TikTok) block app installation.
                  </p>
                  <p>
                    Tap the <strong>⋮ / ⋯</strong> menu and choose{' '}
                    <strong>&ldquo;Open in Chrome&rdquo;</strong> or{' '}
                    <strong>&ldquo;Open in Safari&rdquo;</strong>, then tap <strong>Install</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyForBrowser}
                    className="w-full py-2 rounded-full bg-surface-container-lowest border border-outline-variant text-on-surface font-label-sm text-label-sm font-bold"
                  >
                    {copiedUrl ? '✓ Link Copied!' : 'Copy Link to Open in Browser'}
                  </button>
                </div>
              )}

              {(deviceMode === 'ios-safari' || deviceMode === 'ios-other') && (
                <ol className="font-body-sm text-body-sm text-on-surface-variant space-y-2 bg-surface-container-low p-3.5 rounded-lg">
                  <li>
                    1. Tap the <strong>Share</strong> icon{' '}
                    <span className="material-symbols-outlined text-[16px] align-middle text-primary">
                      ios_share
                    </span>{' '}
                    ({deviceMode === 'ios-safari' ? 'bottom bar in Safari' : 'top-left of address bar'}).
                  </li>
                  <li>
                    2. Scroll down and tap <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
                  </li>
                  <li>
                    3. Tap <strong>Add</strong> in the top-right corner!
                  </li>
                </ol>
              )}

              {(deviceMode === 'android-chrome' || deviceMode === 'android-firefox') && (
                <ol className="font-body-sm text-body-sm text-on-surface-variant space-y-2 bg-surface-container-low p-3.5 rounded-lg">
                  <li>
                    1. Tap the browser <strong>⋮</strong> menu in the top-right corner.
                  </li>
                  <li>
                    2. Tap <strong>&ldquo;Install app&rdquo;</strong> or{' '}
                    <strong>&ldquo;Add to Home screen&rdquo;</strong>.
                  </li>
                  <li>
                    3. Tap <strong>Install</strong> to add Crave Recipes to your phone!
                  </li>
                </ol>
              )}

              {deviceMode === 'desktop' && (
                <p className="font-body-sm text-body-sm text-on-surface-variant bg-surface-container-low p-3.5 rounded-lg">
                  Click the <strong>Install</strong> icon in your browser&apos;s address bar (or open
                  the ⋮ menu → <strong>&ldquo;Install Crave Recipes&rdquo;</strong>).
                </p>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full h-11 rounded-full bg-primary text-on-primary font-label-md text-label-md font-extrabold"
              >
                Got It
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
