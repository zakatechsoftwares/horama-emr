const fs = require('fs');
const glob = require('glob');
const path = require('path');
const files = glob.sync('src/controllers/**/*.ts', { absolute: true });
let totalReplaced = 0;

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  let original = content;
  
  content = content.replace(/patient\.name/g, '`${patient.firstName} ${patient.lastName}`');
  content = content.replace(/patient:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'patient: { select: { firstName: true, lastName: true');
  content = content.replace(/patient:\s*\{\s*select:\s*\{\s*id:\s*true,\s*name:\s*true/g, 'patient: { select: { id: true, firstName: true, lastName: true');
  
  content = content.replace(/doctor:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'doctor: { select: { firstName: true, lastName: true');
  content = content.replace(/nurse:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'nurse: { select: { firstName: true, lastName: true');
  content = content.replace(/user:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'user: { select: { firstName: true, lastName: true');
  content = content.replace(/processedBy:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'processedBy: { select: { firstName: true, lastName: true');
  content = content.replace(/orderedBy:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'orderedBy: { select: { firstName: true, lastName: true');
  content = content.replace(/tech:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'tech: { select: { firstName: true, lastName: true');
  content = content.replace(/registeredBy:\s*\{\s*select:\s*\{\s*name:\s*true/g, 'registeredBy: { select: { firstName: true, lastName: true');

  content = content.replace(/service:\s*\{\s*select:\s*\{\s*firstName:\s*true,\s*lastName:\s*true/g, 'service: { select: { name: true');
  content = content.replace(/hmoCompany:\s*\{\s*select:\s*\{\s*firstName:\s*true,\s*lastName:\s*true/g, 'hmoCompany: { select: { name: true');
  
  if (content !== original) {
    fs.writeFileSync(f, content);
    totalReplaced++;
  }
});

console.log('Replaced in ' + totalReplaced + ' files');
