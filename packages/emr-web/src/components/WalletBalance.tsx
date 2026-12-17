"use client";

import React, { useEffect, useState } from "react";
import { CLOUD } from "@/lib/hospital";
import { api } from "../lib/api";

export default function WalletBalance() {
  const [balance, setBalance] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchBalance = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get("/finance/wallet-balance");
      setBalance(res.data);
    } catch (err: any) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!CLOUD) fetchBalance();
  }, []);

  if (CLOUD) return null;
  if (loading) {
    return <div className="spinner-border spinner-border-sm text-primary" />;
  }

  if (error) {
    return <div className="text-danger small">Failed to load wallet balance: {error}</div>;
  }

  if (!balance) return null;

  return (
    <div className="card shadow-sm mb-4 border-primary">
      <div className="card-body py-3 d-flex justify-content-between align-items-center">
        <div>
          <h6 className="card-title mb-1 text-muted text-uppercase fw-bold" style={{ fontSize: "0.8rem" }}>Moniepoint Wallet Balance</h6>
          <h4 className="mb-0 fw-bold">₦{Number(balance.availableBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}</h4>
          <div className="small text-muted mt-1">Ledger Balance: ₦{Number(balance.ledgerBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
        </div>
        <button className="btn btn-outline-primary btn-sm" onClick={fetchBalance}>
          <i className="bi bi-arrow-clockwise"></i> Refresh
        </button>
      </div>
    </div>
  );
}
