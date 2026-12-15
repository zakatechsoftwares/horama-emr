type Period = {status:string; end:string|null; created:string|null; asOf:string};
const day = 86400000;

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
  const allowed = grace ? end <= now && now < end + 7 * day :
    ["TRIAL","ACTIVE","SANDBOX"].includes(status) && now < end;
  const deadline = grace ? end + 7 * day : end;
  const notice = allowed && deadline - now <= 7 * day ?
    (grace ? "Grace period ends " : status === "TRIAL" ? "Free trial ends " : "Subscription ends ") +
    new Date(deadline).toLocaleString("en-GB",{timeZone:"Africa/Lagos"}) +
    " WAT. After that, records stay viewable but nothing can be added or changed until your administrator renews the plan." : "";
  return {allowed, notice, status};
}
