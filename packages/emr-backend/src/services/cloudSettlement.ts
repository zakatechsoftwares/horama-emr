// Compare a trusted internal projection with an independently sourced NGN statement.
// A match is evidence for review only. It cannot authorize a payment or a return.
type Identity = {
  hospitalId:string; provider:string; accountVersion:string; transactionId:string; currency:string;
};
type Ledger = Identity & { amountKobo:number; expectedFeeKobo:number; returnedKobo:number };
type Statement = Identity & { grossKobo:number; feeKobo:number; refundKobo:number; netKobo:number };

export function compareSettlement(book:Ledger, rows:readonly Statement[]) {
  const keys = ["hospitalId","provider","accountVersion","transactionId","currency"] as const;
  if (book.currency!=="NGN" || keys.some(k=>typeof book[k]!=="string" || !book[k].trim())) return "REVIEW";
  const matches=rows.filter(row=>keys.every(k=>row[k]===book[k]));
  if(matches.length!==1)return "REVIEW";
  const [row]=matches;
  const amounts=[book.amountKobo,book.expectedFeeKobo,book.returnedKobo,row.grossKobo,row.feeKobo,row.refundKobo];
  if(amounts.some(n=>!Number.isSafeInteger(n)||n<0)||!Number.isSafeInteger(row.netKobo))return "REVIEW";
  if(!book.amountKobo||book.expectedFeeKobo>book.amountKobo||book.returnedKobo>book.amountKobo)return "REVIEW";
  if(row.grossKobo!==book.amountKobo||row.feeKobo!==book.expectedFeeKobo||row.refundKobo!==book.returnedKobo)return "REVIEW";
  return row.netKobo===book.amountKobo-book.returnedKobo-book.expectedFeeKobo?"MATCH":"REVIEW";
}
