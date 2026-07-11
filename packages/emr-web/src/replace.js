const fs = require('fs');
const glob = require('glob');

const replaceInFile = (file, search, replacement) => {
  const content = fs.readFileSync(file, 'utf8');
  if (content.includes(search)) {
    fs.writeFileSync(file, content.split(search).join(replacement));
    console.log('Updated', file);
  }
};

const files = glob.sync('packages/emr-web/src/**/*.tsx');

files.forEach(file => {
  replaceInFile(file, '"Family / Deferred"', '"Family/Corporate Deferred"');
  replaceInFile(file, '>Family / Deferred<', '>Family/Corporate Deferred<');
  replaceInFile(file, '"📂 Family / Deferred Account"', '"📂 Family/Corporate Deferred"');
  
  replaceInFile(file, '"Receptionist"', '"Health Record Officer"');
  replaceInFile(file, '>Receptionist<', '>Health Record Officer<');
});
