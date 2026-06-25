const fs = require('fs');
const glob = require('glob');

// Fix remaining pattern: patient: { name: string; hospitalNumber: string }  (without id: string before it)
const files = glob.sync('src/**/*.{ts,tsx}', { absolute: true, cwd: __dirname });
let totalFixed = 0;

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  let original = content;

  // Catch remaining "name: string; hospitalNumber: string" patterns that didn't match before
  content = content.replace(
    /patient:\s*\{\s*name:\s*string;\s*hospitalNumber:\s*string\s*\}/g,
    'patient: { firstName: string; lastName: string; hospitalNumber: string }'
  );
  
  // requestedBy.name -> .firstName + ' ' + .lastName
  content = content.replace(
    /\.requestedBy\?\.name\b/g,
    ".requestedBy ? requestedBy.firstName + ' ' + requestedBy.lastName : ''"
  );
  
  // approvedBy.name -> .firstName + ' ' + .lastName  
  content = content.replace(
    /ex\.approvedBy\?\.name\b/g,
    "(ex.approvedBy ? ex.approvedBy.firstName + ' ' + ex.approvedBy.lastName : '—')"
  );
  
  // { name: string } interface type for requestedBy 
  content = content.replace(
    /requestedBy:\s*\{\s*name:\s*string\s*\}/g,
    'requestedBy: { firstName: string; lastName: string }'
  );

  if (content !== original) {
    fs.writeFileSync(f, content);
    totalFixed++;
  }
});

console.log('Fixed in ' + totalFixed + ' files');
