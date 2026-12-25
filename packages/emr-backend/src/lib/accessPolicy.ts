type Period = {status:string; end:string|null; created:string|null; asOf:string; setupFeeDue?:boolean};
const day = 86400000;
const when = (t:number) => new Date(t).toLocaleString("en-GB",{timeZone:"Africa/Lagos"}) + " WAT";

// SETUP_PAID: a self-signed-up hospital paid its one-time setup fee; full access continues until its first
// monthly invoice is due (end) plus the usual 7 days' grace.
export function decideAccess(period: Period, trialDays: number) {
  const now = Date.parse(period.asOf);
  let status = period.status;
  let end = Date.parse(period.end || "");
  if (status === "NOT_STARTED" && Number.isInteger(trialDays) && trialDays > 0 && trialDays <= 365) {
    const start = Date.parse(period.created || "");
    end = start + trialDays * day;
    if (start <= now && now < end) status = "TRIAL";
  }
  const grace = status === "GRACE";
  const setupPaid = status === "SETUP_PAID";
  const allowed = grace ? end <= now && now < end + 7 * day :
    setupPaid ? now < end + 7 * day :
    ["TRIAL","ACTIVE","SANDBOX"].includes(status) && now < end;
  const deadline = grace || (setupPaid && end <= now) ? end + 7 * day : end;
  const fee = status === "TRIAL" && period.setupFeeDue === true;
  const monthly = setupPaid || status === "ACTIVE" || grace;
  const pastDue = now >= end;
  const monthlyNotice = (setupPaid ? "First monthly payment" : "Subscription renewal") +
    (pastDue ? " was due " : " due ") + when(end) + ". " +
    "Grace period ends " + when(end + 7 * day) +
    ". After that, records stay viewable but nothing can be added or changed until your administrator renews the plan.";
  const notice = !allowed || deadline - now > 7 * day ? "" :
    fee ? "Free trial ends " + when(deadline) + ". Pay the one-time setup fee before then to keep full access; otherwise records stay viewable but nothing can be added or changed." :
    monthly ? monthlyNotice :
    (grace ? "Grace period ends " : status === "TRIAL" ? "Free trial ends " : "Subscription ends ") + when(deadline) +
    ". After that, records stay viewable but nothing can be added or changed until your administrator renews the plan.";
  return {allowed, notice, status};
}

/** Read-only explanation shown once access has lapsed. */
export function lapsedNotice(period: Pick<Period,"setupFeeDue">) {
  return period.setupFeeDue ?
    "Your hospital's free trial has ended. You can view and print records, but cannot add or change anything until the one-time setup fee is paid." :
    "Your hospital's subscription has ended. You can view and print records, but cannot add or change anything until your administrator renews the plan.";
}
