// Browser harness for the Change password window and the new-tab helper (built by run.cjs with esbuild).
import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChangePasswordModal } from "@/components/ChangePasswordModal";
import { openNewTab } from "@/lib/newTab";

function App() {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [menuModal, setMenuModal] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  return <div>
    <button id="before">Before</button>
    <button id="launcher" onClick={() => setOpen(true)}>Change password</button>
    {open && <ChangePasswordModal onClose={() => setOpen(false)} />}
    <button id="menu-button" ref={menuButton} onClick={() => setMenu(m => !m)}>Account</button>
    {menu && <div role="menu"><button id="menu-item" onClick={() => { setMenu(false); setMenuModal(true); }}>Change password (menu)</button></div>}
    {menuModal && <ChangePasswordModal onClose={() => setMenuModal(false)} returnFocusTo={menuButton.current} />}
  </div>;
}
(window as any).openNewTab = openNewTab;
createRoot(document.getElementById("root")!).render(<App />);
