"use client";
import React from "react";
import Link from "next/link";
import { TopBar } from "@/components/TopBar";

export default function ArchivesPage() {
  return (
    <div className="page-container">
      <TopBar title="Archives & Records" />
      
      <div className="content-area">
        <h2 style={{ marginBottom: 20 }}>Select an Archive</h2>
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
          gap: 20
        }}>
          <Link href="/reception/archives/deliveries" style={{ textDecoration: "none" }}>
            <div className="card" style={{ padding: 24, textAlign: "center", cursor: "pointer", transition: "transform 0.2s" }} 
                 onMouseEnter={e => e.currentTarget.style.transform = "translateY(-5px)"}
                 onMouseLeave={e => e.currentTarget.style.transform = "translateY(0)"}>
              <div style={{ fontSize: "3rem", marginBottom: 12 }}>👶</div>
              <h3 style={{ margin: 0, color: "var(--text-primary)" }}>Delivery Records</h3>
              <p style={{ margin: "8px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>View archive of all labour & delivery outcomes</p>
            </div>
          </Link>
          
          <Link href="/reception/archives/surgeries" style={{ textDecoration: "none" }}>
            <div className="card" style={{ padding: 24, textAlign: "center", cursor: "pointer", transition: "transform 0.2s" }}
                 onMouseEnter={e => e.currentTarget.style.transform = "translateY(-5px)"}
                 onMouseLeave={e => e.currentTarget.style.transform = "translateY(0)"}>
              <div style={{ fontSize: "3rem", marginBottom: 12 }}>✂️</div>
              <h3 style={{ margin: 0, color: "var(--text-primary)" }}>Surgery Records</h3>
              <p style={{ margin: "8px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>View archive of all operation notes</p>
            </div>
          </Link>
          
          <Link href="/reception/archives/admissions" style={{ textDecoration: "none" }}>
            <div className="card" style={{ padding: 24, textAlign: "center", cursor: "pointer", transition: "transform 0.2s" }}
                 onMouseEnter={e => e.currentTarget.style.transform = "translateY(-5px)"}
                 onMouseLeave={e => e.currentTarget.style.transform = "translateY(0)"}>
              <div style={{ fontSize: "3rem", marginBottom: 12 }}>🛏️</div>
              <h3 style={{ margin: 0, color: "var(--text-primary)" }}>Admissions & Discharges</h3>
              <p style={{ margin: "8px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>View archive of all inpatient admissions and final diagnoses</p>
            </div>
          </Link>
          
          <Link href="/reception/archives/mortality" style={{ textDecoration: "none" }}>
            <div className="card" style={{ padding: 24, textAlign: "center", cursor: "pointer", transition: "transform 0.2s" }}
                 onMouseEnter={e => e.currentTarget.style.transform = "translateY(-5px)"}
                 onMouseLeave={e => e.currentTarget.style.transform = "translateY(0)"}>
              <div style={{ fontSize: "3rem", marginBottom: 12 }}>⚰️</div>
              <h3 style={{ margin: 0, color: "var(--text-primary)" }}>Mortality Records</h3>
              <p style={{ margin: "8px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>View archive of patient mortalities and causes</p>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
