type Period = {status:string; end:string|null; created:string|null; asOf:string; setupFeeDue?:boolean; complimentaryUntil?:string|null};
const day = 86400000;
const when = (t:number) => new Date(t).toLocaleString("en-GB",{timeZone:"Africa/Lagos"}) + " WAT";

// Full access ends at the payment due date. The seven-day grace window is read-only,
// including the first monthly payment following the one-time setup fee.
export function decideAccess(period: Period, trialDays: number) {
  const now = Date.parse(period.asOf);
  let status = period.status;
  let end = Date.parse(period.end || "");
  if (status === "NOT_STARTED" && Number.isInteger(trialDays) && trialDays > 0 && trialDays <= 365) {
    const start = Date.parse(period.created || "");
    end = start + trialDays * day;
    if (start <= now && now < end) status = "TRIAL";
  }
  const setupPaid = status === "SETUP_PAID";
  const monthly = setupPaid || status === "ACTIVE" || status === "GRACE";
  const allowed = ["TRIAL","ACTIVE","SANDBOX","SETUP_PAID"].includes(status) && now < end;
  const inGrace = monthly && end <= now && now < end + 7 * day;
  const fee = status === "TRIAL" && period.setupFeeDue === true;
  const monthlyNotice = (setupPaid ? "First monthly payment" : "Subscription renewal") +
    (inGrace ? " was due " : " due ") + when(end) + ". " +
    "Grace period ends " + when(end + 7 * day) +
    (inGrace
      ? ". Read-only access: you can view and print records, but cannot add or change anything until your administrator renews the plan."
      : ". Access becomes read-only at the payment due date; records stay viewable and printable until your administrator renews the plan.");
  const notice = inGrace ? monthlyNotice :
    !allowed || end - now > 7 * day ? "" :
    fee ? "Free trial ends " + when(end) + ". Pay the one-time setup fee before then to keep full access; otherwise records stay viewable but nothing can be added or changed." :
    monthly ? monthlyNotice :
    (status === "TRIAL" ? "Free trial ends " : "Subscription ends ") + when(end) +
    ". After that, records stay viewable but nothing can be added or changed until your administrator renews the plan.";
  // An audited owner grant is a distinct, temporary entitlement, never a paid period.
  // A suspension or unknown facility status always wins; ordinary paid access may outlast the grant.
  const courtesyEnd = Date.parse(period.complimentaryUntil || "");
  if (["TRIAL","ACTIVE","SANDBOX","SETUP_PAID","GRACE","NOT_STARTED","PAST_DUE","CANCELLED","FUTURE"].includes(status)
      && Number.isFinite(now) && courtesyEnd > now && !allowed) {
    return {allowed:true, notice:"Complimentary access until " + when(courtesyEnd) +
      ". This grant does not settle any invoice or change your payment due date.", status:"COMPLIMENTARY", remainingMs:courtesyEnd-now};
  }
  // Never cache full access across the paid/trial expiry boundary, even for a minute.
  return {allowed, notice, status, remainingMs: allowed ? end - now : 0};
}

/** Read-only explanation shown once access has lapsed. */
export function lapsedNotice(period: Pick<Period,"setupFeeDue">) {
  return period.setupFeeDue ?
    "Your hospital's free trial has ended. You can view and print records, but cannot add or change anything until the one-time setup fee is paid." :
    "Your hospital's subscription has ended. You can view and print records, but cannot add or change anything until your administrator renews the plan.";
}
