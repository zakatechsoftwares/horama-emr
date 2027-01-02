"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { Check, Eye, EyeOff, X } from "lucide-react";
import styles from "./ChangePasswordModal.module.css";

const MIN_LENGTH = 10; // Cloud rule (server: lib/passwordPolicy.ts)
const MAX_BYTES = 72; // the server's limit, counted in UTF-8 bytes
const bytes = (s: string) => new TextEncoder().encode(s).length;

function PasswordField({ id, label, value, onChange, autoComplete, autoFocus, onCaps, inputRef }: {
  id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean; onCaps: (on: boolean) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.inputWrap}>
        <input ref={inputRef} id={id} className="form-control" type={shown ? "text" : "password"} value={value} autoComplete={autoComplete}
          autoFocus={autoFocus} required maxLength={128} spellCheck={false}
          onChange={e => onChange(e.target.value)}
          onKeyUp={e => onCaps(e.getModifierState?.("CapsLock") ?? false)} />
        <button type="button" className={styles.reveal} onClick={() => setShown(s => !s)} aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={shown}>
          {shown ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  );
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';
/** A control focus can really go back to: still on the page, shown, enabled. */
export function canTakeFocus(el: Element | null | undefined): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement) || !el.isConnected || el === document.body) return false;
  if (el.hasAttribute("disabled") || el.getAttribute("aria-hidden") === "true") return false;
  return el.getClientRects().length > 0;
}

/**
 * Change your own password. On success every session ends, so the user signs in again with the new one.
 * returnFocusTo: where focus goes when the window closes if the control that opened it is gone (e.g. a menu
 * item in a menu that closed).
 */
export function ChangePasswordModal({ onClose, returnFocusTo }: { onClose: () => void; returnFocusTo?: HTMLElement | null }) {
  // P4 (second recheck): remember the launcher during the FIRST render, before any field takes focus.
  const [launcher] = useState<HTMLElement | null>(() => (typeof document === "undefined" ? null : document.activeElement as HTMLElement | null));
  const ids = useId();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const currentInput = useRef<HTMLInputElement>(null);
  const errorBox = useRef<HTMLDivElement>(null);
  // Latest values for the one keyboard listener (so it is added once and removed once).
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const lockedRef = useRef(false); lockedRef.current = saving || done;
  const fallbackRef = useRef(returnFocusTo); fallbackRef.current = returnFocusTo;

  const rules = [
    { text: `At least ${MIN_LENGTH} characters`, met: [...next].length >= MIN_LENGTH },
    { text: `No more than ${MAX_BYTES} characters (fewer with accented letters or emoji)`, met: next.length > 0 && bytes(next) <= MAX_BYTES },
    { text: "Different from your current password", met: next.length > 0 && next !== current },
    { text: "Both new passwords match", met: confirm.length > 0 && next === confirm },
  ];
  const ready = current.length > 0 && rules.every(r => r.met);

  // P4: keep keyboard focus inside the window, close on Escape, and return focus to a control that is still there.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); if (!lockedRef.current) closeRef.current(); return; }
      if (e.key !== "Tab" || !dialog.current) return;
      const items = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(canTakeFocus);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1], active = document.activeElement;
      const inside = dialog.current.contains(active);
      if (e.shiftKey && (active === first || !inside)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      // Runs after the window has left the page: prefer the launcher, then the given fallback.
      const target = [launcher, fallbackRef.current].find(canTakeFocus);
      target?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A failed attempt puts focus where the fix is: the current password, or the message explaining the error.
  useEffect(() => {
    if (!error) return;
    if (/current password is not correct/.test(error)) { currentInput.current?.focus(); currentInput.current?.select(); }
    else errorBox.current?.focus();
  }, [error]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true); setError("");
    try {
      await api.post("/auth/change-password", { currentPassword: current, newPassword: next });
      setDone(true);
      setTimeout(async () => {
        try { await useAuthStore.getState().logout(); } finally { window.location.href = "/login"; }
      }, 2200);
    } catch (err: unknown) {
      const r = (err as { response?: { status: number; data?: { error?: string } } })?.response;
      setError(r?.data?.error === "Incorrect current password" ? "Your current password is not correct. Check it and try again."
        : r?.data?.error || (r ? `Your password was not changed (error ${r.status}). Try again.` : "No answer from the server, so we cannot tell if your password changed. Try signing in with the new password; if that fails, use the old one."));
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !saving && !done) onClose(); }}>
      <div ref={dialog} className={`glass modal-content ${styles.dialog}`} role="dialog" aria-modal="true" aria-labelledby={`${ids}-title`}>
        {done ? (
          <div className={styles.done} role="status">
            <div className={styles.doneMark}><Check size={28} strokeWidth={2.5} /></div>
            <h2 id={`${ids}-title`} className={styles.title}>Password changed</h2>
            <p className={styles.lede} style={{ margin: "8px auto 0" }}>Signing you out. Sign in again with your new password.</p>
          </div>
        ) : (
          <>
            <div className={styles.head}>
              <div>
                <h2 id={`${ids}-title`} className={styles.title}>Change your password</h2>
                <p className={styles.lede}>You will be signed out here and on any other device, and asked to sign in with the new password.</p>
              </div>
              <button type="button" className={styles.close} onClick={onClose} disabled={saving} aria-label="Close"><X size={17} /></button>
            </div>
            <form className={styles.form} onSubmit={submit} noValidate>
              <PasswordField id={`${ids}-current`} label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus onCaps={setCaps} inputRef={currentInput} />
              <PasswordField id={`${ids}-new`} label="New password" value={next} onChange={setNext} autoComplete="new-password" onCaps={setCaps} />
              <PasswordField id={`${ids}-confirm`} label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" onCaps={setCaps} />
              {caps && <p className={styles.caps} role="status">Caps Lock is on.</p>}
              <ul className={styles.rules} aria-label="New password requirements">
                {rules.map(r => (
                  <li key={r.text} className={styles.rule} data-met={r.met}>
                    <span className={styles.dot} aria-hidden>{r.met && <Check size={11} strokeWidth={3} />}</span>
                    {r.text}<span className="sr-only">{r.met ? " (done)" : " (not yet)"}</span>
                  </li>
                ))}
              </ul>
              {error && <div ref={errorBox} tabIndex={-1} className={styles.error} role="alert">{error}</div>}
              <div className={styles.actions}>
                <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={!ready || saving}>{saving ? "Changing password…" : "Change password"}</button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
