const {createHash}=require("node:crypto");
async function deliverInvitation(invitation,code,{env=process.env,send=fetch}={}){
 const {recipient,login,slug,hospitalName,staffId,expires}=invitation;
 if(!recipient||!login||!(/^[a-z0-9][a-z0-9-]{1,62}$/).test(slug))throw Error("Invalid invitation details");
 const link=new URL("/activate",env.NEXTAUTH_URL);
 link.searchParams.set("site",slug);
 link.hash=code;
 const subject="Set up your Zakatech EMR staff account";
 const body=`You have been invited to join ${hospitalName} on Zakatech EMR Cloud.

Staff ID: ${login}

Open this link to set your password: ${link.href}

This link works once and expires within 24 hours. If you were not expecting this invitation, contact your hospital administrator.`;
 if(env.RESEND_API_KEY&&env.CLOUD_INVITE_FROM){
  try{
   const response=await send("https://api.resend.com/emails",{
    method:"POST",signal:AbortSignal.timeout(8000),
    headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"cloud-staff-"+createHash("sha256").update(code).digest("hex")},
    body:JSON.stringify({from:env.CLOUD_INVITE_FROM,to:[recipient],subject,text:body})
   });
   if(response.ok)return {staffId,expires,delivery:"queued"};
  }catch{}
 }
 const draft=new URL("https://mail.google.com/mail/");
 for(const [key,value] of Object.entries({view:"cm",fs:"1",to:recipient,su:subject,body}))draft.searchParams.set(key,value);
 return {staffId,expires,delivery:"draft",gmailDraft:draft.href};
}
module.exports={deliverInvitation};
