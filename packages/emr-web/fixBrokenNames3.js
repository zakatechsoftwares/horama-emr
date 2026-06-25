const fs = require('fs');
const glob = require('glob');

const files = glob.sync('src/**/*.{ts,tsx}', { absolute: true, cwd: __dirname });
let totalFixed = 0;

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  let original = content;

  // Fix: obj?.rel?.(patient?.firstName ? ... 
  // -> obj?.rel?.patient ? obj.rel.patient.firstName + ' ' + obj.rel.patient.lastName : ''
  content = content.replace(/\{(\w+)(\?\.)(\w+)\?\.\(patient\?\.firstName \? patient\.firstName \+ ' ' \+ patient\.lastName : ''\)\}/g, 
    (match, obj, oc, rel) => `{${obj}${oc}${rel}?.patient ? ${obj}.${rel}.patient.firstName + ' ' + ${obj}.${rel}.patient.lastName : ''}`);

  content = content.replace(/\$\{(\w+)(\?\.)(\w+)\?\.\(patient\?\.firstName \? patient\.firstName \+ ' ' \+ patient\.lastName : ''\)\}/g, 
    (match, obj, oc, rel) => `\${${obj}${oc}${rel}?.patient ? ${obj}.${rel}.patient.firstName + ' ' + ${obj}.${rel}.patient.lastName : ''}`);

  // Fix: {obj.(encounter.doctor ? encounter.doctor.firstName + ' ' + encounter.doctor.lastName : '') || "—"}
  content = content.replace(/\{(\w+)\.\((\w+)\.(\w+) \? \2\.\3\.firstName \+ ' ' \+ \2\.\3\.lastName : ''\) \|\| \"—\"\}/g,
    (match, obj, chain, rel) => `{${obj}.${chain}?.${rel} ? ${obj}.${chain}.${rel}.firstName + ' ' + ${obj}.${chain}.${rel}.lastName : '—'}`);

  // Fix: invoice?.(patient?.firstName ... 
  content = content.replace(/\{(\w+)(\?\.)(\w+)\?\.\(patient\?\.firstName \? patient\.firstName \+ ' ' \+ patient\.lastName : ''\)\}/g, 
    (match, obj, oc, rel) => `{${obj}${oc}${rel}?.patient ? ${obj}.${rel}.patient.firstName + ' ' + ${obj}.${rel}.patient.lastName : ''}`);

  // Simple: {xxx?.invoice?.(patient?...)  
  content = content.replace(/(\w+)\?\.(\w+)\?\.\(patient\?\.firstName \? patient\.firstName \+ ' ' \+ patient\.lastName : ''\)/g,
    (match, obj, rel) => `${obj}?.${rel}?.patient ? ${obj}.${rel}.patient.firstName + ' ' + ${obj}.${rel}.patient.lastName : ''`);

  if (content !== original) {
    fs.writeFileSync(f, content);
    totalFixed++;
  }
});

console.log('Fixed remaining patterns in ' + totalFixed + ' files');
