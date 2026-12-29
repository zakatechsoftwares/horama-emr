import { Router, Response } from "express";
import prisma from "../lib/prisma";
import bcrypt from "bcryptjs";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole, NotificationType } from "@emr/shared";
import { notifyRoles } from "../lib/notify";
import { calculatePAYE2025 } from "../utils/taxCalculator";
import { cloudMode } from "../lib/tenant";
import cloudExternalPaymentController from "./cloudExternalPaymentController";
const router = Router();

router.use(authenticate);
router.use("/cloud/external-payments", cloudExternalPaymentController);

async function externalReceipts(kind: "EXPENSE" | "PAYROLL") {
  const rows = await prisma.$queryRaw<{expense_id:string|null;payroll_id:string|null;method:string;reference:string;recorded_at:Date}[]>`
    SELECT expense_id,payroll_id,method,reference,recorded_at FROM cloud_core.horama_external_payments
    WHERE (${kind}='EXPENSE' AND expense_id IS NOT NULL) OR (${kind}='PAYROLL' AND payroll_id IS NOT NULL)`;
  return new Map(rows.map(row=>[kind==="EXPENSE"?row.expense_id:row.payroll_id,
    {method:row.method,reference:row.reference,recordedAt:row.recorded_at}]));
}

// ----------------------------------------------------------------------
// EXPENSES
// ----------------------------------------------------------------------

// GET /api/finance/expenses
router.get("/expenses", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const expenses = await prisma.expense.findMany({
      include: {
        recordedBy: { select: { firstName: true, lastName: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
        comments: {
          include: { user: { select: { firstName: true, lastName: true, role: true } } },
          orderBy: { createdAt: "asc" }
        },
      },
      orderBy: { date: "desc" }
    });

    if (cloudMode) {
      const receipts = await externalReceipts("EXPENSE");
      return res.json(expenses.map(e=>({...e,externalPayment:receipts.get(e.id)??null,receiptFileUrl:null})));
    }
    // Attach receiptFileUrl from linked PurchaseRequisition if it exists
    // Use raw query to bypass stale Prisma client types (schema is correct, run prisma generate to fix types)
    const requisitions = await prisma.$queryRaw<{ expenseId: string; receiptFileUrl: string | null }[]>`
      SELECT "expenseId", "receiptFileUrl" FROM purchase_requisitions
      WHERE "expenseId" = ANY(${expenses.map(e => e.id)}::uuid[])
    `;
    const receiptMap = new Map(requisitions.map(r => [r.expenseId, r.receiptFileUrl]));
    const expensesWithReceipt = expenses.map(e => ({
      ...e,
      receiptFileUrl: receiptMap.get(e.id) ?? null
    }));

    res.json(expensesWithReceipt);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/expenses
router.post("/expenses", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const { amount, category, description, date } = req.body;
    
    if (!amount || !category || !description) {
      return res.status(400).json({ error: "Amount, category, and description are required" });
    }

    const expense = await prisma.expense.create({
      data: {
        amount,
        category,
        description,
        date: date ? new Date(date) : new Date(),
        status: "DRAFT",
        recordedById: req.user!.id
      }
    });

    res.status(201).json(expense);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/expenses/:id/request-otp
// Proprietor requests an OTP sent to their email to authorize an expense
router.post("/expenses/:id/request-otp", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Automatic payouts are unavailable on Cloud. Record payments already made outside the EMR." });
  try {
    const id = req.params.id as string;
    const expense = await prisma.expense.findUnique({ where: { id } });
    if (!expense) return res.status(404).json({ error: "Expense not found" });

    const proprietor = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!proprietor) return res.status(404).json({ error: "User not found" });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const hashedOtp = await bcrypt.hash(otp, 10);
    const expiry = new Date(Date.now() + 5 * 60 * 1000); // 5 mins

    await prisma.user.update({
      where: { id: proprietor.id },
      data: { paymentOtp: hashedOtp, paymentOtpExpiry: expiry }
    });

    const msg = `Your ${await hospitalBrand("Horama")} EMR Expense Authorization OTP for expense "${expense.description}" (₦${expense.amount}) is: ${otp}\n\nIt expires in 5 minutes.`;
    const { sendEmail } = require("../services/emailService");
    await sendEmail(proprietor.email, "Expense Authorization OTP", msg);

    res.json({ success: true, message: "OTP sent to your email." });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/expenses/:id/pay
// Only the Proprietor can authorize and mark an expense as PAID
router.post("/expenses/:id/pay", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Automatic payouts are unavailable on Cloud. Record payments already made outside the EMR." });
  try {
    const id = req.params.id as string;
    
    const expense = await prisma.expense.findUnique({ where: { id } });
    if (!expense) return res.status(404).json({ error: "Expense not found" });
    const { otp } = req.body;
    
    if (!otp) return res.status(400).json({ error: "OTP is required to authorize payouts." });

    const proprietor = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!proprietor?.paymentOtp || !proprietor?.paymentOtpExpiry) {
      return res.status(400).json({ error: "OTP not requested or expired." });
    }

    if (new Date() > proprietor.paymentOtpExpiry) {
      return res.status(400).json({ error: "OTP has expired. Please request a new one." });
    }

    const isMatch = await bcrypt.compare(otp, proprietor.paymentOtp);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid OTP." });
    }

    // Clear OTP after successful validation
    await prisma.user.update({
      where: { id: proprietor.id },
      data: { paymentOtp: null, paymentOtpExpiry: null }
    });

    // Handle actual Moniepoint disbursement if bank details exist
    if (expense.supplierBankCode && expense.supplierAccountNumber) {
      const { disburseFunds } = require("../services/moniepointService");
      try {
        await disburseFunds({
          amount: Number(expense.amount),
          bankCode: expense.supplierBankCode,
          accountNumber: expense.supplierAccountNumber,
          narration: expense.description.substring(0, 50),
          reference: `EXP-${expense.id.substring(0, 8)}`
        });
      } catch (transferError: any) {
        return res.status(400).json({ error: `Transfer failed: ${transferError.message}` });
      }
    }

    const updated = await prisma.expense.update({
      where: { id },
      data: {
        status: "PAID",
        approvedById: req.user!.id
      }
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/expenses/bulk-request-otp
router.post("/expenses/bulk-request-otp", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Automatic payouts are unavailable on Cloud. Record payments already made outside the EMR." });
  try {
    const { expenseIds } = req.body;
    if (!expenseIds || !Array.isArray(expenseIds) || expenseIds.length === 0) {
      return res.status(400).json({ error: "No expenses selected" });
    }

    const expenses = await prisma.expense.findMany({ where: { id: { in: expenseIds } } });
    if (expenses.length === 0) return res.status(404).json({ error: "Expenses not found" });

    const totalAmount = expenses.reduce((sum, exp) => sum + Number(exp.amount), 0);

    const proprietor = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!proprietor) return res.status(404).json({ error: "User not found" });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const hashedOtp = await bcrypt.hash(otp, 10);
    const expiry = new Date(Date.now() + 5 * 60 * 1000); // 5 mins

    await prisma.user.update({
      where: { id: proprietor.id },
      data: { paymentOtp: hashedOtp, paymentOtpExpiry: expiry }
    });

    const msg = `Your ${await hospitalBrand("Horama")} EMR Expense Authorization OTP for ${expenses.length} selected expenses (Total: ₦${totalAmount}) is: ${otp}\n\nIt expires in 5 minutes.`;
    const { sendEmail } = require("../services/emailService");
    await sendEmail(proprietor.email, "Bulk Expense Authorization OTP", msg);

    res.json({ success: true, message: "OTP sent to your email." });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/expenses/bulk-pay
router.post("/expenses/bulk-pay", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Automatic payouts are unavailable on Cloud. Record payments already made outside the EMR." });
  try {
    const { expenseIds, otp } = req.body;
    
    if (!expenseIds || !Array.isArray(expenseIds) || expenseIds.length === 0) {
      return res.status(400).json({ error: "No expenses selected" });
    }
    if (!otp) return res.status(400).json({ error: "OTP is required to authorize payouts." });

    const proprietor = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!proprietor?.paymentOtp || !proprietor?.paymentOtpExpiry) {
      return res.status(400).json({ error: "OTP not requested or expired." });
    }

    if (new Date() > proprietor.paymentOtpExpiry) {
      return res.status(400).json({ error: "OTP has expired. Please request a new one." });
    }

    const isMatch = await bcrypt.compare(otp, proprietor.paymentOtp);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid OTP." });
    }

    // Clear OTP after successful validation
    await prisma.user.update({
      where: { id: proprietor.id },
      data: { paymentOtp: null, paymentOtpExpiry: null }
    });

    const expenses = await prisma.expense.findMany({ where: { id: { in: expenseIds }, status: "DRAFT" } });
    const { disburseFunds } = require("../services/moniepointService");

    let successCount = 0;
    for (const expense of expenses) {
      if (expense.supplierBankCode && expense.supplierAccountNumber) {
        try {
          await disburseFunds(
            Number(expense.amount),
            expense.supplierBankCode,
            expense.supplierAccountNumber,
            expense.description.substring(0, 50),
            `EXP-${expense.id.substring(0, 8)}`
          );
        } catch (transferError: any) {
          console.error(`Transfer failed for expense ${expense.id}: ${transferError.message}`);
          continue; // Skip failing ones or throw error based on preference
        }
      }

      await prisma.expense.update({
        where: { id: expense.id },
        data: {
          status: "PAID",
          approvedById: req.user!.id
        }
      });
      successCount++;
    }

    res.json({ success: true, count: successCount });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/expenses/:id/comments
router.post("/expenses/:id/comments", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { comment } = req.body;
    
    if (!comment) return res.status(400).json({ error: "Comment is required" });

    const expense = await prisma.expense.findUnique({ where: { id } });
    if (!expense) return res.status(404).json({ error: "Expense not found" });

    const newComment = await prisma.expenseComment.create({
      data: {
        expenseId: id,
        userId: req.user!.id,
        comment
      },
      include: { user: { select: { firstName: true, lastName: true, role: true } } }
    });

    res.status(201).json(newComment);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/finance/expenses/:id
router.delete("/expenses/:id", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const expense = await prisma.expense.findUnique({ where: { id } });
    if (!expense) return res.status(404).json({ error: "Expense not found" });
    if (expense.status === "PAID") return res.status(400).json({ error: "Cannot delete a paid expense" });

    if (cloudMode) {
      const removed=await prisma.expense.deleteMany({where:{id,status:{not:"PAID"}}});
      if(removed.count!==1) return res.status(409).json({error:"Expense changed; refresh the record"});
    } else await prisma.expense.delete({ where: { id } });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});


// ----------------------------------------------------------------------
// PAYROLL
// ----------------------------------------------------------------------

// GET /api/finance/payroll
router.get("/payroll", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const payroll = await prisma.payroll.findMany({
      include: {
        user: { select: { firstName: true, lastName: true, role: true } },
        approvedBy: { select: { firstName: true, lastName: true } }
      },
      orderBy: { monthYear: "desc" }
    });
    if (cloudMode) {
      const receipts = await externalReceipts("PAYROLL");
      return res.json(payroll.map(p=>({...p,externalPayment:receipts.get(p.id)??null})));
    }
    res.json(payroll);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/finance/payroll/workers
// Proprietor and Accountant: get all active users with their salary and bank details
router.get("/payroll/workers", authorize(UserRole.PROPRIETOR, UserRole.ACCOUNTANT), async (req: AuthRequest, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, firstName: true, lastName: true, role: true, baseSalary: true, bankCode: true, bankAccountNumber: true },
      orderBy: { firstName: "asc" }
    });
    res.json(users);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/payroll/generate
// Generate draft payroll for all active users for a specific month
router.post("/payroll/generate", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const { monthYear } = req.body; // format: "YYYY-MM"
    if (!monthYear) return res.status(400).json({ error: "monthYear is required (YYYY-MM)" });

    const activeUsers = await prisma.user.findMany({ where: { isActive: true } });
    
    const results = [];
    for (const user of activeUsers) {
      // Create a draft payroll entry if it doesn't exist
      const existing = await prisma.payroll.findUnique({
        where: { userId_monthYear: { userId: user.id, monthYear } }
      });

      if (!existing) {
        const baseSalary = Number(user.baseSalary || 0);
        const tax = calculatePAYE2025(baseSalary);
        const netPay = baseSalary - tax;

        const draft = await prisma.payroll.create({
          data: {
            userId: user.id,
            monthYear,
            baseSalary: baseSalary,
            bonuses: 0,
            deductions: 0,
            tax: tax,
            netPay: netPay,
            status: "DRAFT"
          }
        });
        results.push(draft);
      }
    }

    res.json({ message: "Payroll generation complete", newlyCreated: results.length });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/finance/payroll/:id
// Update salary amounts
router.put("/payroll/:id", authorize(UserRole.ACCOUNTANT, UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.params.id as string;
    const { baseSalary, bonuses, deductions } = req.body;

    const payroll = await prisma.payroll.findUnique({ where: { id } });
    if (!payroll) return res.status(404).json({ error: "Payroll not found" });
    if (payroll.status === "PAID") return res.status(400).json({ error: "Cannot modify a paid payroll entry" });

    const base = Number(baseSalary !== undefined ? baseSalary : payroll.baseSalary);
    const bonus = Number(bonuses !== undefined ? bonuses : payroll.bonuses);
    const deduct = Number(deductions !== undefined ? deductions : payroll.deductions);
    const tax = calculatePAYE2025(base + bonus);
    const netPay = base + bonus - deduct - tax;

    if (cloudMode) {
      const result=await prisma.payroll.updateMany({where:{id,status:{not:"PAID"}},data:{baseSalary:base,bonuses:bonus,deductions:deduct,tax,netPay}});
      if(result.count!==1) return res.status(409).json({error:"Payroll changed; refresh the record"});
      const updated=await prisma.payroll.findUnique({where:{id}});
      return res.json(updated);
    }
    const updated = await prisma.payroll.update({
      where: { id },
      data: {
        baseSalary: base,
        bonuses: bonus,
        deductions: deduct,
        tax: tax,
        netPay: netPay
      }
    });

    await notifyRoles(
      [UserRole.PROPRIETOR, UserRole.ACCOUNTANT],
      NotificationType.GENERAL,
      "Payroll Updated",
      "A staff payroll entry has been updated.",
      { payrollId: updated.id }
    );

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

import { validateAccount } from "../services/moniepointService";

// POST /api/finance/payroll/validate-account
// Validate a bank account (Accountant, Pharmacist, etc)
router.post("/payroll/validate-account", authorize(UserRole.ACCOUNTANT, UserRole.PHARMACIST, UserRole.PROPRIETOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Verify account details directly with your bank. Cloud does not query a shared merchant account." });
  try {
    const { bankName, accountNumber } = req.body;
    if (!bankName || !accountNumber) {
      return res.status(400).json({ error: "bankName and accountNumber are required" });
    }
    
    const result = await validateAccount(bankName, accountNumber);
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

// PUT /api/finance/payroll/salary/:userId
// Set a user's base salary (Proprietor) and bank details (Accountant)
router.put("/payroll/salary/:userId", authorize(UserRole.PROPRIETOR, UserRole.ACCOUNTANT), async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.params.userId as string;
    const { baseSalary, bankCode, bankAccountNumber } = req.body;
    
    // Only Proprietor can update baseSalary
    // Only Accountant can update bank details
    const dataToUpdate: any = {};
    if (req.user!.role === "PROPRIETOR") {
      if (baseSalary !== undefined) dataToUpdate.baseSalary = Number(baseSalary);
    }
    if (req.user!.role === "ACCOUNTANT") {
      if (bankCode !== undefined) dataToUpdate.bankCode = bankCode;
      if (bankAccountNumber !== undefined) dataToUpdate.bankAccountNumber = bankAccountNumber;
    }
    
    const user = await prisma.user.update({
      where: { id: userId },
      data: dataToUpdate
    });
    
    // Auto-update DRAFT payrolls if base salary was changed
    if (dataToUpdate.baseSalary !== undefined) {
      const draftPayrolls = await prisma.payroll.findMany({
        where: { userId, status: "DRAFT" }
      });
      
      for (const draft of draftPayrolls) {
        const bonus = Number(draft.bonuses);
        const deduct = Number(draft.deductions);
        const base = dataToUpdate.baseSalary;
        const tax = calculatePAYE2025(base + bonus);
        const netPay = base + bonus - deduct - tax;

        if(cloudMode) await prisma.payroll.updateMany({
          where:{id:draft.id,status:"DRAFT"},data:{baseSalary:base,tax,netPay}
        });
        else await prisma.payroll.update({
          where: { id: draft.id },
          data: { baseSalary: base, tax, netPay }
        });
      }
    }
    
    if (cloudMode) return res.json({id:user.id,baseSalary:user.baseSalary,bankCode:user.bankCode,bankAccountNumber:user.bankAccountNumber});
    res.json(user);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/set-pin
// Proprietor only: set transaction PIN
router.post("/set-pin", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Cloud does not access a shared merchant wallet." });
  try {
    const { pin } = req.body;
    if (!pin || pin.length < 4) return res.status(400).json({ error: "PIN must be at least 4 characters." });

    const hashedPin = await bcrypt.hash(pin, 10);
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { transactionPin: hashedPin }
    });

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

import { sendEmail } from "../services/emailService";
import { hospitalBrand } from "../lib/hospitalBrand";

// POST /api/finance/payroll/:monthYear/request-otp
// Proprietor requests an OTP sent to their email to authorize payroll
router.post("/payroll/:monthYear/request-otp", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Automatic payouts are unavailable on Cloud. Record payments already made outside the EMR." });
  try {
    const monthYear = req.params.monthYear as string;
    const proprietor = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!proprietor) return res.status(404).json({ error: "User not found" });

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const hashedOtp = await bcrypt.hash(otp, 10);
    const expiry = new Date(Date.now() + 5 * 60 * 1000); // 5 mins

    await prisma.user.update({
      where: { id: proprietor.id },
      data: { paymentOtp: hashedOtp, paymentOtpExpiry: expiry }
    });

    const msg = `Your ${await hospitalBrand("Horama")} EMR Payroll Authorization OTP for ${monthYear} is: ${otp}\n\nIt expires in 5 minutes.`;
    await sendEmail(proprietor.email, "Payroll Authorization OTP", msg);

    res.json({ success: true, message: "OTP sent to your email." });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/finance/payroll/:monthYear/pay
// Only the Proprietor can authorize and mark an entire month's payroll as PAID
router.post("/payroll/:monthYear/pay", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Automatic payouts are unavailable on Cloud. Record payments already made outside the EMR." });
  try {
    const monthYear = req.params.monthYear as string;
    const { otp } = req.body;
    
    if (!otp) return res.status(400).json({ error: "OTP is required to authorize payouts." });

    const proprietor = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!proprietor?.paymentOtp || !proprietor?.paymentOtpExpiry) {
      return res.status(400).json({ error: "OTP not requested or expired." });
    }

    if (new Date() > proprietor.paymentOtpExpiry) {
      return res.status(400).json({ error: "OTP has expired. Please request a new one." });
    }

    const isMatch = await bcrypt.compare(otp, proprietor.paymentOtp);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid OTP." });
    }

    // Clear OTP after successful validation
    await prisma.user.update({
      where: { id: proprietor.id },
      data: { paymentOtp: null, paymentOtpExpiry: null }
    });

    // Find all DRAFT or APPROVED payroll entries for this month
    const entries = await prisma.payroll.findMany({
      where: { monthYear, status: { in: ["DRAFT", "APPROVED"] } },
      include: { user: true }
    });

    if (entries.length === 0) {
      return res.status(400).json({ error: "No pending payroll entries found for this month." });
    }

    // Process disbursements
    let successCount = 0;
    const { disburseFunds } = require("../services/moniepointService");

    for (const entry of entries) {
      // If amount is zero or bank details missing, skip transfer but mark as paid
      if (Number(entry.netPay) > 0 && entry.user.bankAccountNumber && entry.user.bankCode) {
        try {
          const ref = `PAYROLL-${entry.id}-${Date.now()}`;
          await disburseFunds(
            Number(entry.netPay), 
            entry.user.bankCode, 
            entry.user.bankAccountNumber, 
            `Salary ${monthYear}`, 
            ref
          );
        } catch (err: any) {
          console.error(`Failed to disburse to ${entry.user.firstName}: ${err.message}`);
          // Should we fail the entire batch or continue? We'll throw to abort the transaction.
          throw new Error(`Disbursement failed for ${entry.user.firstName}: ${err.message}`);
        }
      }

      await prisma.payroll.update({
        where: { id: entry.id },
        data: {
          status: "PAID",
          approvedById: req.user!.id
        }
      });
      successCount++;
    }

    res.json({ success: true, count: successCount });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/finance/wallet-balance
// Proprietor only: check Moniepoint wallet balance
router.get("/wallet-balance", authorize(UserRole.PROPRIETOR), async (req: AuthRequest, res: Response) => {
  if (cloudMode) return res.status(403).json({ error: "Cloud does not access a shared merchant wallet." });
  try {
    const { getWalletBalance } = require("../services/moniepointService");
    const balance = await getWalletBalance();
    res.json(balance);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;

