"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Eye, EyeOff, KeyRound, Info, X } from "lucide-react";
import s from "./PasswordDialog.module.css";

export function PasswordDialog({ title, account, children, close, busy = false }: {
  title: string; account?: string; children: ReactNode; close: () => void; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={s.dialog} aria-labelledby="password-title"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <div className={s.heading}>
      <span className={s.key}><KeyRound size={23}/></span>
      <div><h2 id="password-title">{title}</h2>{account && <p>{account}</p>}</div>
      <button type="button" aria-label="Close" disabled={busy} onClick={close}><X size={20}/></button>
    </div>
    {children}
  </dialog>;
}

export function PasswordFields({ min }: { min: number }) {
  const [visible, setVisible] = useState(false);
  const [match, setMatch] = useState<boolean | null>(null);
  function check(form: HTMLFormElement) {
    const first = form.elements.namedItem("newPassword") as HTMLInputElement;
    const repeat = form.elements.namedItem("confirm") as HTMLInputElement;
    const same = first.value === repeat.value;
    repeat.setCustomValidity(same ? "" : "The passwords must match.");
    setMatch(repeat.value ? same : null);
  }
  return <>
    {["newPassword","confirm"].map((name,i) => <div key={name}>
      <label htmlFor={name}>{i ? "Confirm new password" : "New password"}</label>
      <div className={s.field}>
        <input name={name} id={name} type={visible ? "text" : "password"} autoComplete="new-password"
          required minLength={min} aria-describedby={i ? "match" : "minimum"}
          onInput={e => check(e.currentTarget.form!)} />
        {!i && <button type="button" aria-label={visible ? "Hide passwords" : "Show passwords"}
          onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>}
      </div>
      {i ? <small id="match" aria-live="polite" className={match ? s.good : s.bad}>
        {match === null ? "" : match ? "Passwords match" : "Passwords don’t match"}
      </small> : <small id="minimum">Use at least {min} characters.</small>}
    </div>)}
  </>;
}

export function StaffReset({ name, close, save }: {
  name: string; close: () => void; save: (password: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return <PasswordDialog title="Reset staff password" account={name} close={close} busy={busy}>
    <form onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      const data = new FormData(e.currentTarget);
      if (data.get("newPassword") !== data.get("confirm")) return setError(true);
      setBusy(true);
      setError(false);
      try { await save(String(data.get("newPassword"))); }
      catch { setError(true); }
      finally { setBusy(false); }
    }}>
      <PasswordFields min={10}/>
      <aside><Info size={18}/>The old password will stop working. Share the new password privately with this staff member.</aside>
      {error && <p role="alert">Couldn’t confirm the reset. Check the passwords and try again.</p>}
      <footer>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" disabled={busy}>{busy ? "Saving…" : "Reset password"}</button>
      </footer>
    </form>
  </PasswordDialog>;
}
