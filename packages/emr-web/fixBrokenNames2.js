const fs = require('fs');
const glob = require('glob');

const files = glob.sync('src/**/*.{ts,tsx}', { absolute: true, cwd: __dirname });
let totalFixed = 0;

files.forEach(f => {
  let content = fs.readFileSync(f, 'utf8');
  let original = content;

  // Fix pattern: obj.(encounter.patient.firstName + ' ' + encounter.patient.lastName)
  // -> obj.encounter.patient.firstName + ' ' + obj.encounter.patient.lastName
  content = content.replace(/\{?(\w+)\.\((\w+(?:\.\w+)*?)\.firstName \+ ' ' \+ \2\.lastName\)\}?/g, (match, obj, chain) => {
    const isJSX = match.startsWith('{') && match.endsWith('}');
    const result = `${obj}.${chain}.firstName + ' ' + ${obj}.${chain}.lastName`;
    return isJSX ? `{${result}}` : result;
  });

  // Fix pattern: obj.(patient?.firstName ? patient.firstName + ' ' + patient.lastName : '')
  // These need to be: obj.patient ? obj.patient.firstName + ' ' + obj.patient.lastName : ''
  content = content.replace(/\{?(\w+)\.\((\w+)\?\.firstName \? \2\.firstName \+ ' ' \+ \2\.lastName : ''\)\}?/g, (match, obj, rel) => {
    const isJSX = match.startsWith('{') && match.endsWith('}');
    const result = `(${obj}.${rel} ? ${obj}.${rel}.firstName + ' ' + ${obj}.${rel}.lastName : '')`;
    return isJSX ? `{${result}}` : result;
  });

  // Fix template literal variants: `...${obj.(encounter.patient.firstName + ' ' + encounter.patient.lastName)}...`
  content = content.replace(/\$\{(\w+)\.\((\w+(?:\.\w+)*?)\.firstName \+ ' ' \+ \2\.lastName\)\}/g, (match, obj, chain) => {
    return `\${${obj}.${chain}.firstName} \${${obj}.${chain}.lastName}`;
  });

  // Fix: ${obj.(rel?.firstName ? rel.firstName + ' ' + rel.lastName : '')}
  content = content.replace(/\$\{(\w+)\.\((\w+)\?\.firstName \? \2\.firstName \+ ' ' \+ \2\.lastName : ''\)\}/g, (match, obj, rel) => {
    return `\${${obj}.${rel} ? ${obj}.${rel}.firstName + ' ' + ${obj}.${rel}.lastName : ''}`;
  });

  // Fix inline: without braces like: rx.(encounter.patient.firstName ...  
  content = content.replace(/(\w+)\.\((\w+(?:\.\w+)*?)\.firstName \+ ' ' \+ \2\.lastName\)/g, (match, obj, chain) => {
    return `(${obj}.${chain}.firstName + ' ' + ${obj}.${chain}.lastName)`;
  });

  // Fix: encounter?.(patient?.firstName ? ... 
  content = content.replace(/(\w+)\?\.(\w+)\?\.\((\w+)\?\.firstName \? \3\.firstName \+ ' ' \+ \3\.lastName : ''\)/g, (match, obj, rel1, rel2) => {
    return `${obj}?.${rel1}?.${rel2} ? ${obj}.${rel1}.${rel2}.firstName + ' ' + ${obj}.${rel1}.${rel2}.lastName : ''`;
  });

  if (content !== original) {
    fs.writeFileSync(f, content);
    totalFixed++;
  }
});

console.log('Fixed broken name patterns in ' + totalFixed + ' files');
