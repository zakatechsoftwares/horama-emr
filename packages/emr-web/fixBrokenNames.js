const fs = require('fs');
const glob = require('glob');
const path = require('path');

// Fix the broken patterns the previous script created
const files = glob.sync('src/**/*.{ts,tsx}', { absolute: true, cwd: __dirname });
let totalFixed = 0;

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  let original = content;

  // Fix pattern: someObj.(patient.firstName + ' ' + patient.lastName)  -> someObj.patient.firstName} {someObj.patient.lastName
  // The regex created: foo.(patient.firstName + ' ' + patient.lastName)
  // We need: foo.patient.firstName + ' ' + foo.patient.lastName (in JSX or JS)
  
  // Pattern 1: {xxx.(patient.firstName + ' ' + patient.lastName)} -> {xxx.patient.firstName} {xxx.patient.lastName}
  content = content.replace(/\{(\w+)\.\(patient\.firstName \+ ' ' \+ patient\.lastName\)\}/g, 
    (match, obj) => `{${obj}.patient.firstName} {${obj}.patient.lastName}`);

  // Pattern 2: inv.(patient.firstName + ' ' + patient.lastName).toLowerCase()
  content = content.replace(/(\w+)\.\(patient\.firstName \+ ' ' \+ patient\.lastName\)/g, 
    (match, obj) => `(${obj}.patient.firstName + ' ' + ${obj}.patient.lastName)`);

  // Pattern 3: {xxx.(user.firstName + ' ' + user.lastName)} etc for other user types
  const userTypes = ['user', 'doctor', 'nurse', 'tech', 'processedBy', 'registeredBy', 'orderedBy', 'admittedBy', 'admin', 'u'];
  userTypes.forEach(ut => {
    const re = new RegExp(`(\\w+)\\.\\(${ut}\\.firstName \\+ ' ' \\+ ${ut}\\.lastName\\)`, 'g');
    content = content.replace(re, (match, obj) => `(${obj}.${ut}.firstName + ' ' + ${obj}.${ut}.lastName)`);
    
    const re2 = new RegExp(`\\{(\\w+)\\.\\(${ut}\\.firstName \\+ ' ' \\+ ${ut}\\.lastName\\)\\}`, 'g');
    content = content.replace(re2, (match, obj) => `{${obj}.${ut}.firstName} {${obj}.${ut}.lastName}`);
  });

  // Fix: (patient.firstName + ' ' + patient.lastName) standalone when accessed as variable in JS context
  // Also fix patterns like: p.(firstName + ' ' + lastName) -> p.firstName + ' ' + p.lastName
  content = content.replace(/(\w+)\.\(firstName \+ ' ' \+ lastName\)/g,
    (match, obj) => `(${obj}.firstName + ' ' + ${obj}.lastName)`);
  content = content.replace(/\{(\w+)\.\(firstName \+ ' ' \+ lastName\)\}/g,
    (match, obj) => `{${obj}.firstName} {${obj}.lastName}`);

  if (content !== original) {
    fs.writeFileSync(f, content);
    totalFixed++;
  }
});

console.log('Fixed broken name patterns in ' + totalFixed + ' files');
