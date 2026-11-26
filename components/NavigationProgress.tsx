'use client';

// Thin loading bar at the top of the screen between pages.
import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

const START_WIDTH = 15; // % shown right after the click
const MAX_WAITING_WIDTH = 90; // creeps towards this while the page loads, never reaching 100 by itself
const CREEP_EVERY_MS = 300;
const HIDE_AFTER_MS = 300; // lets the bar reach 100% before it fades out
const GIVE_UP_AFTER_MS = 15_000; // a navigation that never finishes (e.g. a download link) must not leave the bar stuck

// True when clicking this link moves to another page of this app (not a new tab, download, anchor or other site).
function isInternalNavigation(event: MouseEvent, anchor: HTMLAnchorElement): boolean {
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (anchor.target && anchor.target !== '_self') return false;
  if (anchor.hasAttribute('download')) return false;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return false;
  return url.pathname + url.search !== window.location.pathname + window.location.search;
}

// Thin bar at the top of the window from a link click or a filter form submit until the new page has arrived.
export default function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [width, setWidth] = useState(0);
  const [visible, setVisible] = useState(false);
  const creepTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const giveUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearTimers() {
    if (creepTimer.current) clearInterval(creepTimer.current);
    if (giveUpTimer.current) clearTimeout(giveUpTimer.current);
  }

  function finish() {
    clearTimers();
    setWidth(100);
    setTimeout(() => {
      setVisible(false);
      setWidth(0);
    }, HIDE_AFTER_MS);
  }

  function start() {
    clearTimers();
    setVisible(true);
    setWidth(START_WIDTH);
    creepTimer.current = setInterval(() => {
      setWidth((current) => current + (MAX_WAITING_WIDTH - current) * 0.1);
    }, CREEP_EVERY_MS);
    giveUpTimer.current = setTimeout(finish, GIVE_UP_AFTER_MS);
  }

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const anchor = (event.target as Element | null)?.closest?.('a');
      if (anchor && isInternalNavigation(event, anchor)) start();
    }
    // Filter forms (screener, news) submit with GET and only change the query string.
    function onSubmit(event: SubmitEvent) {
      const form = event.target as HTMLFormElement;
      if (form.method.toLowerCase() === 'get') start();
    }
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
      clearTimers();
    };
  }, []);

  // The URL changed: the new page is on screen.
  useEffect(() => {
    if (visible) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams]);

  return <div className="nav-progress" role="progressbar" aria-hidden={!visible} style={{ width: `${width}%`, opacity: visible ? 1 : 0 }} />;
}
