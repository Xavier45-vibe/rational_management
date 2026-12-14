"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

type Consent = "unknown" | "pending" | "granted" | "denied";
const sessionStorageKey = "morrow-activity-session";

export function ActivityTracker() {
  const pathname = usePathname();
  const [consent, setConsent] = useState<Consent>("unknown");
  const sessionIdRef = useRef<string | null>(null);
  const lastPathRef = useRef("");
  const pathnameRef = useRef(pathname);

  const recordEvent = useCallback(async (eventType: string, path: string, action?: string) => {
    const sessionId = sessionIdRef.current;
    if (!sessionId) return;
    try {
      const response = await fetch("/api/activity/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          eventType,
          path,
          details: action ? { action } : {},
        }),
        keepalive: true,
      });
      if (!response.ok && response.status !== 409) {
        console.error("Customer activity event could not be recorded.");
      }
    } catch (cause) {
      console.error("Customer activity event could not be recorded.", cause);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/activity/consent")
      .then(async (response) => {
        if (!response.ok) throw new Error("Privacy settings could not be loaded.");
        return response.json() as Promise<{ granted: boolean; chosen: boolean }>;
      })
      .then((result) => {
        if (active) setConsent(result.granted ? "granted" : result.chosen ? "denied" : "pending");
      })
      .catch((cause: unknown) => {
        if (active) console.error("Privacy settings could not be loaded.", cause);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (consent !== "granted") return;
    let closed = false;
    let heartbeat: number | undefined;
    const storedId = window.sessionStorage.getItem(sessionStorageKey);
    const action = storedId ? "resume" : "start";
    void fetch("/api/activity/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        ...(storedId ? { sessionId: storedId } : {}),
        referrer: document.referrer,
      }),
    })
      .then(async (response) => {
        const result = await response.json() as { sessionId?: string; error?: string };
        if (!response.ok || !result.sessionId) throw new Error(result.error || "The activity session could not be started.");
        return result.sessionId;
      })
      .then((sessionId) => {
        if (closed) return;
        sessionIdRef.current = sessionId;
        window.sessionStorage.setItem(sessionStorageKey, sessionId);
        if (lastPathRef.current !== pathnameRef.current) {
          lastPathRef.current = pathnameRef.current;
          void recordEvent("page_view", pathnameRef.current);
        }
        heartbeat = window.setInterval(async () => {
          const currentId = sessionIdRef.current;
          if (!currentId) return;
          try {
            const response = await fetch("/api/activity/session", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "heartbeat", sessionId: currentId }),
            });
            if (response.status === 409) {
              const resumed = await fetch("/api/activity/session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "resume", sessionId: currentId, referrer: document.referrer }),
              });
              const result = await resumed.json() as { sessionId?: string };
              if (resumed.ok && result.sessionId) {
                sessionIdRef.current = result.sessionId;
                window.sessionStorage.setItem(sessionStorageKey, result.sessionId);
              }
            }
          } catch (cause) {
            console.error("Activity heartbeat failed.", cause);
          }
        }, 60_000);
      })
      .catch((cause: unknown) => {
        if (!closed) console.error("The activity session could not be started.", cause);
      });

    const endOnPageHide = () => {
      const currentId = sessionIdRef.current;
      if (!currentId) return;
      const body = JSON.stringify({ action: "end", sessionId: currentId, reason: "tab_close" });
      navigator.sendBeacon("/api/activity/session", new Blob([body], { type: "text/plain;charset=UTF-8" }));
      sessionIdRef.current = null;
      window.sessionStorage.removeItem(sessionStorageKey);
    };
    window.addEventListener("pagehide", endOnPageHide);
    return () => {
      closed = true;
      if (heartbeat) window.clearInterval(heartbeat);
      window.removeEventListener("pagehide", endOnPageHide);
    };
  }, [consent, recordEvent]);

  useEffect(() => {
    pathnameRef.current = pathname;
    if (consent !== "granted" || !sessionIdRef.current || lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;
    void recordEvent("page_view", pathname);
  }, [consent, pathname, recordEvent]);

  useEffect(() => {
    if (consent !== "granted") return;
    let searchTimer: number | undefined;
    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const action = target.closest<HTMLElement>("[data-activity-action]")?.dataset.activityAction;
      if (action && /^[a-z0-9_.-]{1,80}$/i.test(action)) {
        void recordEvent("button_action", window.location.pathname, action);
      }
    };
    const handleInput = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      const action = target.dataset.activitySearch;
      if (!action || !/^[a-z0-9_.-]{1,80}$/i.test(action)) return;
      if (searchTimer) window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        void recordEvent("search", window.location.pathname, action);
      }, 700);
    };
    const handleChange = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const action = target.dataset.activityFilter;
      if (action && /^[a-z0-9_.-]{1,80}$/i.test(action)) {
        void recordEvent("filter", window.location.pathname, action);
      }
    };
    document.addEventListener("click", handleClick, true);
    document.addEventListener("input", handleInput, true);
    document.addEventListener("change", handleChange, true);
    return () => {
      if (searchTimer) window.clearTimeout(searchTimer);
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("input", handleInput, true);
      document.removeEventListener("change", handleChange, true);
    };
  }, [consent, recordEvent]);

  return null;
}

export function ActivityPrivacySettings() {
  const [granted, setGranted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/activity/consent")
      .then(async (response) => {
        const result = await response.json() as { granted?: boolean; error?: string };
        if (!response.ok) throw new Error(result.error || "Privacy settings could not be loaded.");
        return result;
      })
      .then((result) => {
        if (active) setGranted(Boolean(result.granted));
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Privacy settings could not be loaded.");
      });
    return () => { active = false; };
  }, []);

  async function changeConsent(nextValue: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/activity/consent", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ granted: nextValue }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Privacy settings could not be saved.");
      if (!nextValue) {
        window.sessionStorage.removeItem(sessionStorageKey);
        window.location.reload();
      }
      setGranted(nextValue);
      setNotice(nextValue ? "Activity tracking enabled." : "Activity tracking disabled.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Privacy settings could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card settings-data-card" aria-labelledby="activity-privacy-title">
      <div className="section-heading">
        <div><span className="section-kicker">PRIVACY</span><h2 id="activity-privacy-title">Activity tracking</h2></div>
      </div>
      <p>Optional tracking helps us understand session timing and how the site is used. It records no passwords or payment details.</p>
      <p className="settings-data-count" aria-live="polite">
        {granted === null ? "Loading preference…" : granted ? "Enabled" : "Off"}
      </p>
      {error && <p className="auth-message auth-error" role="alert">{error}</p>}
      {notice && <p className="auth-message" role="status">{notice}</p>}
      <button
        className={granted ? "secondary-button" : "primary-button"}
        type="button"
        disabled={busy || granted === null}
        onClick={() => void changeConsent(!granted)}
      >
        {busy ? "Saving…" : granted ? "Turn off activity tracking" : "Allow activity tracking"}
      </button>
    </section>
  );
}
