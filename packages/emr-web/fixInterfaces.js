const fs = require('fs');
const glob = require('glob');

const files = glob.sync('src/**/*.{ts,tsx}', { absolute: true, cwd: __dirname });
let totalFixed = 0;

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  let original = content;

  // Fix TypeScript interface { name: string } -> { firstName: string; lastName: string }
  // for patient and user types inside angle brackets or type definitions
  // Pattern: "{ name: string; hospitalNumber: string }" for patient selects
  content = content.replace(
    /\{\s*name:\s*string;\s*hospitalNumber:\s*string;\s*\}/g,
    '{ firstName: string; lastName: string; hospitalNumber: string; }'
  );
  
  // Pattern: "{ id: string; name: string; hospitalNumber: string" for patient
  content = content.replace(
    /\{\s*id:\s*string;\s*hospitalNumber:\s*string;\s*name:\s*string/g,
    '{ id: string; hospitalNumber: string; firstName: string; lastName: string'
  );
  content = content.replace(
    /\{\s*id:\s*string;\s*name:\s*string;\s*hospitalNumber:\s*string/g,
    '{ id: string; firstName: string; lastName: string; hospitalNumber: string'
  );
  
  // Pattern: "{ name: string; hospitalNumber: string; dob: string | null"
  content = content.replace(
    /\{\s*id:\s*string;\s*hospitalNumber:\s*string;\s*name:\s*string;\s*dob:\s*string \| null/g,
    '{ id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null'
  );

  // Pattern: "{ name: string; hospitalNumber: string; paymentType: string"
  content = content.replace(
    /\{\s*id:\s*string;\s*name:\s*string;\s*hospitalNumber:\s*string;\s*paymentType:\s*string/g,
    '{ id: string; firstName: string; lastName: string; hospitalNumber: string; paymentType: string'
  );
  content = content.replace(
    /\{\s*id:\s*string;\s*hospitalNumber:\s*string;\s*name:\s*string;\s*paymentType:\s*string/g,
    '{ id: string; hospitalNumber: string; firstName: string; lastName: string; paymentType: string'
  );

  // Pattern: "{ name: string; hospitalNumber: string; paymentType: string; dateOfBirth"
  content = content.replace(
    /\{\s*name:\s*string;\s*hospitalNumber:\s*string;\s*paymentType:\s*string;\s*dateOfBirth/g,
    '{ firstName: string; lastName: string; hospitalNumber: string; paymentType: string; dateOfBirth'
  );

  // User/Doctor/Nurse type pattern: "{ name: string }" for doctor selects
  // We need to be careful not to change HMO/Service name
  // Let's target specific fields
  content = content.replace(
    /doctor\?:\s*\{\s*name:\s*string\s*\}/g,
    'doctor?: { firstName: string; lastName: string }'
  );
  content = content.replace(
    /doctor:\s*\{\s*name:\s*string\s*\}/g,
    'doctor: { firstName: string; lastName: string }'
  );
  content = content.replace(
    /nurse\?:\s*\{\s*name:\s*string\s*\}/g,
    'nurse?: { firstName: string; lastName: string }'
  );
  content = content.replace(
    /nurse:\s*\{\s*name:\s*string\s*\}/g,
    'nurse: { firstName: string; lastName: string }'
  );
  content = content.replace(
    /processedBy:\s*\{\s*name:\s*string\s*\}/g,
    'processedBy: { firstName: string; lastName: string }'
  );
  content = content.replace(
    /admittedBy:\s*\{\s*name:\s*string\s*\}/g,
    'admittedBy: { firstName: string; lastName: string }'
  );
  content = content.replace(
    /requestedBy\?:\s*\{\s*name:\s*string\s*\}/g,
    'requestedBy?: { firstName: string; lastName: string }'
  );
  content = content.replace(
    /approvedBy:\s*\{\s*name:\s*string\s*\} \| null/g,
    'approvedBy: { firstName: string; lastName: string } | null'
  );
  
  // In interface User type 
  content = content.replace(
    /interface User \{\s*\n\s*id:\s*string;\s*\n\s*staffId:\s*string;\s*\n\s*name:\s*string/g,
    'interface User {\n  id: string;\n  staffId: string;\n  firstName: string;\n  lastName: string'
  );

  if (content !== original) {
    fs.writeFileSync(f, content);
    totalFixed++;
  }
});

console.log('Fixed TypeScript interfaces in ' + totalFixed + ' files');
