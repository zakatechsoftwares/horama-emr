import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

// Reuse only an unbilled labour admission. Never overwrite the admission fee
// or put a second invoice on the same encounter.
export async function deliveryEncounter(tx:Tx, patientId:string, admissionId:string|null, actor:string) {
  if (!admissionId) throw new Error("No delivery admission");
  const stay=await tx.admission.findFirst({where:{id:admissionId,patientId}});
  if (!stay) throw new Error("Delivery admission mismatch");
  const initial=await tx.encounter.findFirst({
    where:{id:stay.encounterId,patientId,type:"INPATIENT",consultationType:"Labour Admission",
      OR:[{admissionId:null},{admissionId}],invoice:null}
  });
  if (initial) return initial.id;
  const delivery=await tx.encounter.create({data:{
    patientId,admissionId,createdById:actor,type:"INPATIENT",consultationType:"Delivery",
    status:"SUBMITTED",submittedAt:new Date(),isObstetric:true
  }});
  return delivery.id;
}

// Legacy HMO bills have no foreign key. Offer only a unique, contemporaneous
// delivery and an unused original labour encounter. Never infer from the current bed.
export async function legacyMatch(tx:Tx,id:string) {
  const invoice=await tx.invoice.findFirst({
    where:{id,encounterId:null,visitId:null,paymentType:"INSURANCE",status:"DRAFT",
      paidAmount:0,isClearedToQueue:false,payments:{none:{}}},
    include:{lines:{include:{service:{select:{category:true}}}}}
  });
  if(!invoice || invoice.lines.length!==1) return null;
  const line=invoice.lines[0];
  if(line.service?.category!=="LABOUR" || Number(line.quantity)!==1 || line.approvalStatus!=="PENDING") return null;
  const {patientId,createdAt}=invoice;
  const nearby=(d:Date)=>({gte:new Date(d.getTime()-60000),lte:new Date(d.getTime()+60000)});
  const guides=await tx.labourRecord.findMany({
    where:{patientId,status:"DELIVERED",deliveryTime:nearby(createdAt),deliveryOutcomes:{some:{}}},
    include:{admission:{include:{ward:{select:{name:true}},bed:{select:{bedNo:true}}}}},take:2
  });
  if(guides.length!==1)return null;
  const guide=guides[0], stay=guide.admission;
  if(!stay || !guide.deliveryTime || stay.patientId!==patientId || stay.status==="DISCHARGED" || stay.dischargeDate) return null;
  const bills=await tx.invoice.findMany({where:{patientId,createdAt:nearby(guide.deliveryTime),
    lines:{some:{service:{category:"LABOUR"}}}},take:2,select:{id:true}});
  if(bills.length!==1 || bills[0].id!==id)return null;
  const encounter=await tx.encounter.findFirst({where:{
    id:stay.encounterId,patientId,type:"INPATIENT",consultationType:"Labour Admission",
    OR:[{admissionId:null},{admissionId:stay.id}],invoice:null
  }});
  if(!encounter)return null;
  return {admissionId:stay.id,encounterId:encounter.id,guideId:guide.id,
    ward:stay.ward?.name,bed:stay.bed?.bedNo,deliveryTime:guide.deliveryTime};
}

export async function attachLegacy(tx:Tx,id:string,expected:string,actor:string){
  const match=await legacyMatch(tx,id);
  if(!match || match.admissionId!==expected)return false;
  const changed=await tx.invoice.updateMany({where:{id,encounterId:null,status:"DRAFT"},
    data:{encounterId:match.encounterId}});
  if(changed.count!==1)return false;
  await tx.auditLog.create({data:{userId:actor,action:"DELIVERY_INVOICE_LINKED",entity:"Invoice",entityId:id,
    before:{encounterId:null},after:{encounterId:match.encounterId,admissionId:expected,guideId:match.guideId}}});
  return true;
}
