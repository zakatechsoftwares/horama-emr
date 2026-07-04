"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";

import { PayrollView } from "@/components/PayrollView";

export default function PayrollPage() {
  return <PayrollView />;
}
