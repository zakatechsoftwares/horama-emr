const fs = require('fs');
const path = require('path');

const walk = (dir) => {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach((file) => {
    file = path.join(dir, file);
    const stat = fs.statSync(file);
    if (stat && stat.isDirectory()) { 
      results = results.concat(walk(file));
    } else { 
      if (file.endsWith('.tsx') || file.endsWith('.ts')) results.push(file);
    }
  });
  return results;
}

const files = walk('./packages/emr-web/src');
let count = 0;

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  if (content.includes('alert(')) {
    let modified = false;
    content = content.replace(/alert\((.*?)\)/g, (match, p1) => {
      modified = true;
      const lower = p1.toLowerCase();
      if (lower.includes('success') || lower.includes('saved') || lower.includes('updated') || lower.includes('recorded')) {
        return `toast.success(${p1})`;
      } else if (lower.includes('error') || lower.includes('fail') || lower.includes('missing') || lower.includes('cannot') || lower.includes('please')) {
        return `toast.error(${p1})`;
      }
      return `toast(${p1})`;
    });

    if (modified) {
      count++;
      if (!content.includes('react-hot-toast')) {
        // Find last import
        const importRegex = /^import .* from ['"].*['"];?$/gm;
        let lastIndex = 0;
        let m;
        while ((m = importRegex.exec(content)) !== null) {
          lastIndex = m.index + m[0].length;
        }
        
        if (lastIndex > 0) {
           content = content.slice(0, lastIndex) + `\nimport toast from "react-hot-toast";` + content.slice(lastIndex);
        } else {
           content = `import toast from "react-hot-toast";\n` + content;
        }
      }
      fs.writeFileSync(file, content);
    }
  }
});

console.log(`Replaced alerts in ${count} files.`);
