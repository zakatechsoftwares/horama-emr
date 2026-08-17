"use client";

import React, { forwardRef, useEffect, useMemo, useRef, useState } from "react";

interface Option {
  value: string;
  label: string;
  disabled: boolean;
}

function optionsFromChildren(children: React.ReactNode): Option[] {
  return React.Children.toArray(children).flatMap((child) => {
    if (!React.isValidElement(child) || child.type !== "option") return [];
    const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
    const label = typeof props.children === "string" || typeof props.children === "number"
      ? String(props.children)
      : String(props.value ?? "");
    const value = props.value !== undefined ? String(props.value) : label;
    return [{ value, label, disabled: !!props.disabled }];
  });
}

/**
 * Drop-in replacement for a native <select className="form-control" value={} onChange={}>
 * with the same children/value/onChange shape, but with a type-to-filter search box
 * instead of the browser's single-keystroke jump-to-option behavior.
 */
interface SearchableSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  placeholder?: string;
}

export const SearchableSelect = forwardRef<HTMLButtonElement, SearchableSelectProps>(
  function SearchableSelect(
    { value, onChange, children, className, style, disabled, required, name, id, placeholder, ...rest },
    forwardedRef
  ) {
    const options = useMemo(() => optionsFromChildren(children), [children]);
    const selected = options.find((o) => o.value === String(value ?? ""));

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [highlight, setHighlight] = useState(0);

    const containerRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);

    const filtered = useMemo(() => {
      const q = query.trim().toLowerCase();
      if (!q) return options;
      return options.filter((o) => o.label.toLowerCase().includes(q));
    }, [options, query]);

    useEffect(() => {
      if (!open) return;
      setQuery("");
      const idx = options.findIndex((o) => o.value === selected?.value);
      setHighlight(idx >= 0 ? idx : 0);
      const t = setTimeout(() => searchRef.current?.focus(), 0);
      return () => clearTimeout(t);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    useEffect(() => {
      if (!open) return;
      function onDocMouseDown(e: MouseEvent) {
        if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      }
      document.addEventListener("mousedown", onDocMouseDown);
      return () => document.removeEventListener("mousedown", onDocMouseDown);
    }, [open]);

    function fireChange(newValue: string) {
      onChange?.({ target: { value: newValue, name } } as unknown as React.ChangeEvent<HTMLSelectElement>);
    }

    function pick(opt: Option) {
      if (opt.disabled) return;
      fireChange(opt.value);
      setOpen(false);
    }

    function onSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight((h) => Math.min(filtered.length - 1, h + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((h) => Math.max(0, h - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const opt = filtered[highlight];
        if (opt) pick(opt);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    }

    return (
      <div ref={containerRef} style={{ position: "relative", ...style }}>
        <button
          type="button"
          ref={forwardedRef}
          id={id}
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          className={className}
          style={{
            width: "100%",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            textAlign: "left",
            cursor: disabled ? "not-allowed" : "pointer",
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: selected ? "inherit" : "var(--text-muted)" }}>
            {selected ? selected.label : (placeholder || "-- Select --")}
          </span>
          <span style={{ opacity: 0.6, fontSize: "0.7rem", flexShrink: 0 }}>▾</span>
        </button>

        {/* Invisible native select mirrors state so HTML5 required/name-based validation & form semantics keep working */}
        <select
          {...rest}
          name={name}
          required={required}
          value={value}
          onChange={(e) => fireChange(e.target.value)}
          tabIndex={-1}
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, pointerEvents: "none", border: 0 }}
        >
          {children}
        </select>

        {open && !disabled && (
          <div
            style={{
              position: "absolute",
              top: "calc(100% + 4px)",
              left: 0,
              right: 0,
              zIndex: 40,
              background: "var(--bg-card, var(--navy-800))",
              border: "1px solid var(--border-color)",
              borderRadius: "var(--radius-md)",
              boxShadow: "0 12px 32px rgba(0,0,0,0.5)",
              display: "flex",
              flexDirection: "column",
              maxHeight: 280,
              overflow: "hidden",
            }}
          >
            <input
              ref={searchRef}
              className="form-control"
              style={{ borderRadius: 0, border: 0, borderBottom: "1px solid var(--border-color)" }}
              placeholder="Type to search..."
              value={query}
              onChange={(e) => { setQuery(e.target.value); setHighlight(0); }}
              onKeyDown={onSearchKeyDown}
            />
            <div style={{ overflowY: "auto" }}>
              {filtered.length === 0 && (
                <div style={{ padding: "10px 14px", color: "var(--text-muted)", fontSize: "0.85rem" }}>No matches</div>
              )}
              {filtered.map((opt, i) => (
                <div
                  key={`${opt.value}-${i}`}
                  onMouseDown={(e) => { e.preventDefault(); pick(opt); }}
                  onMouseEnter={() => setHighlight(i)}
                  style={{
                    padding: "9px 14px",
                    fontSize: "0.875rem",
                    cursor: opt.disabled ? "not-allowed" : "pointer",
                    opacity: opt.disabled ? 0.4 : 1,
                    background: i === highlight ? "rgba(26,94,140,0.25)" : (opt.value === selected?.value ? "rgba(255,255,255,0.06)" : "transparent"),
                    color: "var(--text-primary)",
                  }}
                >
                  {opt.label}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }
);
