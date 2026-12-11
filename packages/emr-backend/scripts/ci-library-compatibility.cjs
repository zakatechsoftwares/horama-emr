// Synthetic library contract tests; no external SMTP or real clinical records.
const assert = require("node:assert/strict");
const dcmjs = require("dcmjs");
const nodemailer = require("nodemailer");
async function main(){
  const {DicomMessage,DicomMetaDictionary,DicomDict}=dcmjs.data;
  const uid="2.25.123456789012345678901234567890";
  const dataset={PatientName:"SYNTHETIC^CI",PatientID:"CI-ONLY",StudyInstanceUID:uid,SeriesInstanceUID:uid+".1",SOPInstanceUID:uid+".2",SOPClassUID:"1.2.840.10008.5.1.4.1.1.7",Modality:"OT"};
  const meta=DicomMetaDictionary.denaturalizeDataset({FileMetaInformationVersion:new Uint8Array([0,1]).buffer,MediaStorageSOPClassUID:dataset.SOPClassUID,MediaStorageSOPInstanceUID:dataset.SOPInstanceUID,TransferSyntaxUID:"1.2.840.10008.1.2.1",ImplementationClassUID:"2.25.987654321"});
  const dict=new DicomDict(meta);
  dict.dict=DicomMetaDictionary.denaturalizeDataset(dataset);
  const decoded=DicomMetaDictionary.naturalizeDataset(DicomMessage.readFile(dict.write()).dict);
  assert.equal(decoded.PatientID,dataset.PatientID);
  assert.equal(decoded.SOPInstanceUID,dataset.SOPInstanceUID);
  assert.equal(decoded.Modality,dataset.Modality);
  console.log("[compat] PASS synthetic DICOM serialization and parser contract");
  const transport=nodemailer.createTransport({streamTransport:true,buffer:true,newline:"unix"});
  try{
    const result=await transport.sendMail({from:"sender@example.invalid",to:"recipient@example.invalid",subject:"CI synthetic message",text:"Synthetic body",attachments:[{filename:"synthetic.txt",content:"Synthetic attachment"}]});
    const mime=result.message.toString("utf8");
    assert.match(mime,/CI synthetic message/);
    assert.match(mime,/synthetic\.txt/);
    assert.match(mime,/recipient@example\.invalid/);
    console.log("[compat] PASS offline mail composition and attachment");
  }finally{transport.close();}
}
main().catch(e=>{console.error("[compat] FAIL:",e.message);process.exitCode=1;});
