#!/usr/bin/env node

const { Command } = require('commander');
const fs = require('fs');
const path = require('path');

const program = new Command();

program
  .name('smart-grep')
  .description('A smart grep tool for searching text in files')
  .requiredOption('--pattern <string>', 'The pattern to search for')
  .option('--path <dir>', 'The directory to search in', process.cwd())
  .option('--ignore-case', 'Ignore case when searching')
  .option('--context <number>', 'Number of context lines to show', parseInt, 0)
  .option('--ext <extensions>', 'Only search files with specified extensions, e.g., .js,.ts,.py')
  .parse(process.argv);

const options = program.opts();

// Validate and normalize options
options.pattern = options.pattern;
options.path = path.resolve(options.path);
options.context = Math.max(0, options.context);

if (options.ext) {
  options.ext = options.ext.split(',').map(ext => ext.trim());
}

console.log('Searching with options:', options);

// Function to recursively traverse directory and collect files
function traverseDirectory(dir, fileCallback) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      // Skip node_modules and .git directories
      if (entry.isDirectory() && (entry.name === 'node_modules' || entry.name === '.git')) {
        continue;
      }
      if (entry.isDirectory()) {
        traverseDirectory(fullPath, fileCallback);
      } else if (entry.isFile()) {
        // Check if file extension is allowed
        if (options.ext) {
          const ext = path.extname(fullPath);
          if (!options.ext.includes(ext)) {
            continue;
          }
        }
        fileCallback(fullPath);
      }
    }
  } catch (error) {
    console.error(`Error traversing directory ${dir}:`, error.message);
  }
}

// Function to search content in a file
function searchFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');
    const matches = [];
    
    // Create regex pattern
    const flags = options.ignoreCase ? 'gi' : 'g';
    const regex = new RegExp(options.pattern, flags);
    
    // Search for matches
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (regex.test(line)) {
        // Calculate context range
        const start = Math.max(0, i - options.context);
        const end = Math.min(lines.length - 1, i + options.context);
        
        const matchInfo = {
          file: filePath,
          lineNumber: i + 1,
          line: line,
          context: {
            before: lines.slice(start, i),
            after: lines.slice(i + 1, end + 1)
          }
        };
        
        matches.push(matchInfo);
      }
    }
    
    return matches;
  } catch (error) {
    console.error(`Error reading file ${filePath}:`, error.message);
    return [];
  }
}

// Function to format and display search results
function displayResults(results) {
  if (results.length === 0) {
    console.log('No matches found.');
    return;
  }
  
  let currentFile = null;
  
  for (const result of results) {
    // Display file path if it's a new file
    if (result.file !== currentFile) {
      if (currentFile !== null) {
        console.log(''); // Add blank line between files
      }
      console.log(`==> ${result.file} <=`);
      currentFile = result.file;
    }
    
    // Display context lines before match
    if (result.context.before.length > 0) {
      for (let i = 0; i < result.context.before.length; i++) {
        const lineNum = result.lineNumber - result.context.before.length + i;
        console.log(`  ${lineNum}: ${result.context.before[i]}`);
      }
    }
    
    // Display matching line (highlighted)
    console.log(`>>> ${result.lineNumber}: ${result.line}`);
    
    // Display context lines after match
    if (result.context.after.length > 0) {
      for (let i = 0; i < result.context.after.length; i++) {
        const lineNum = result.lineNumber + i + 1;
        console.log(`  ${lineNum}: ${result.context.after[i]}`);
      }
    }
  }
}

// Main execution logic
function main() {
  const allResults = [];
  
  // Traverse directory and search files
  traverseDirectory(options.path, (filePath) => {
    const fileResults = searchFile(filePath);
    if (fileResults.length > 0) {
      allResults.push(...fileResults);
    }
  });
  
  // Display results
  displayResults(allResults);
}

// Run the main function
main();
