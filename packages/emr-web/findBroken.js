const fs = require('fs');
const glob = require('glob');

// This script will find ALL remaining broken patterns
const files = glob.sync('src/**/*.{ts,tsx}', { absolute: true, cwd: __dirname });

files.forEach(f => {
  const content = fs.readFileSync(f, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, i) => {
    if (line.includes('.(') && (line.includes('.firstName') || line.includes('.lastName') || line.includes('.name'))) {
      console.log(`${f}:${i+1}: ${line.trim()}`);
    }
  });
});
