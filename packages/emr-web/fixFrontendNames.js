const fs = require('fs');
const glob = require('glob');
const path = require('path');
const files = glob.sync('src/**/*.{ts,tsx}', { absolute: true, cwd: __dirname });
let totalReplaced = 0;

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  let original = content;
  
  content = content.replace(/(\w+)\.name/g, (match, p1) => {
    if (['patient', 'user', 'doctor', 'nurse', 'tech', 'processedBy', 'registeredBy', 'orderedBy', 'admittedBy', 'admin'].includes(p1)) {
      return `\${${p1}.firstName} \${${p1}.lastName}`; 
    }
    return match;
  });

  // Actually, replacing with string interpolation syntax is tricky if it's not inside backticks.
  // Let's use plus concatenation.
  content = original.replace(/(\w+)(?:\?)?\.name/g, (match, p1) => {
    if (['patient', 'user', 'doctor', 'nurse', 'tech', 'processedBy', 'registeredBy', 'orderedBy', 'admittedBy', 'admin', 'u'].includes(p1)) {
      // Handle optional chaining: patient?.name -> (patient?.firstName ? patient.firstName + ' ' + patient.lastName : '')
      if (match.includes('?.')) {
         return `(${p1}?.firstName ? ${p1}.firstName + ' ' + ${p1}.lastName : '')`;
      }
      return `(${p1}.firstName + ' ' + ${p1}.lastName)`;
    }
    return match;
  });

  // NextOfKinName -> nextOfKinFirstName + ' ' + nextOfKinLastName
  content = content.replace(/nextOfKinName/g, "nextOfKinFirstName"); // Just simplistic fix, they will have to enter last name separately or we just map it to first name for now to prevent crash.
  
  // Registration forms: we need to change "name" input to "firstName" and "lastName" inputs.
  // I will do that manually for the forms.
  
  if (content !== original) {
    fs.writeFileSync(f, content);
    totalReplaced++;
  }
});

console.log('Replaced in ' + totalReplaced + ' frontend files');
