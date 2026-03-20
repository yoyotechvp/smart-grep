#!/usr/bin/env node

const { program } = require('commander');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

// Configure CLI options
program
  .requiredOption('--pattern <string>', '要搜索的关键词（必填）')
  .option('--path <dir>', '搜索路径（默认当前目录）', '.')
  .option('--ignore-case', '忽略大小写')
  .option('--context <number>', '显示匹配行的上下文行数', parseInt)
  .option('--ext <extensions>', '只搜索指定扩展名文件，例如 .js,.ts,.py')
  .parse();

const options = program.opts();

// Parse extensions
let extensions = [];
if (options.ext) {
  extensions = options.ext.split(',').map(ext => ext.trim());
}

// Create regex pattern
const flags = options.ignoreCase ? 'gi' : 'g';
const regex = new RegExp(options.pattern, flags);

// ANSI color codes for highlighting
const RED = '\x1b[31m';
const RESET = '\x1b[0m';

/**
 * Check if file should be processed based on extension
 * @param {string} filePath - File path to check
 * @returns {boolean} - True if file should be processed
 */
function shouldProcessFile(filePath) {
  if (extensions.length === 0) return true;
  const ext = path.extname(filePath);
  return extensions.includes(ext);
}

/**
 * Recursively find all files in a directory or return single file
 * @param {string} dir - Directory or file to search
 * @param {Array} results - Array to store results
 * @returns {Array} - Array of file paths
 */
function findFiles(dir, results = []) {
  const stat = fs.statSync(dir);
  
  if (stat.isFile()) {
    if (shouldProcessFile(dir)) {
      results.push(dir);
    }
    return results;
  }
  
  const files = fs.readdirSync(dir);
  
  files.forEach(file => {
    const filePath = path.join(dir, file);
    const fileStat = fs.statSync(filePath);
    
    if (fileStat.isDirectory()) {
      findFiles(filePath, results);
    } else if (fileStat.isFile() && shouldProcessFile(filePath)) {
      results.push(filePath);
    }
  });
  
  return results;
}

/**
 * Highlight matches in a line
 * @param {string} line - Line to process
 * @returns {string} - Line with highlighted matches
 */
function highlightMatches(line) {
  return line.replace(regex, match => `${RED}${match}${RESET}`);
}

/**
 * Search a file for the pattern
 * @param {string} filePath - File to search
 * @returns {Promise} - Promise resolving to search results
 */
function searchFile(filePath) {
  return new Promise((resolve, reject) => {
    const results = [];
    const lines = [];
    
    const rl = readline.createInterface({
      input: fs.createReadStream(filePath),
      crlfDelay: Infinity
    });
    
    let lineNumber = 0;
    
    rl.on('line', line => {
      lineNumber++;
      lines.push({ number: lineNumber, content: line });
      
      if (regex.test(line)) {
        results.push(lineNumber);
      }
      
      // Reset regex lastIndex
      regex.lastIndex = 0;
    });
    
    rl.on('close', () => {
      resolve({ filePath, results, lines });
    });
    
    rl.on('error', reject);
  });
}

/**
 * Print search results with context
 * @param {Object} data - Search results
 */
function printResults(data) {
  const { filePath, results, lines } = data;
  
  if (results.length === 0) return;
  
  console.log(`\n${filePath}`);
  console.log('='.repeat(filePath.length));
  
  results.forEach(lineNumber => {
    const context = options.context || 0;
    const start = Math.max(0, lineNumber - context - 1);
    const end = Math.min(lines.length, lineNumber + context);
    
    for (let i = start; i < end; i++) {
      const line = lines[i];
      const isMatch = line.number === lineNumber;
      const prefix = isMatch ? '>' : ' ';
      const content = isMatch ? highlightMatches(line.content) : line.content;
      
      console.log(`${prefix} ${String(line.number).padStart(4)} | ${content}`);
    }
    
    // Add separator between matches if context is enabled
    if (context > 0 && results.indexOf(lineNumber) < results.length - 1) {
      console.log('  ' + '-'.repeat(50));
    }
  });
}

/**
 * Main function
 */
async function main() {
  try {
    // Validate search path
    if (!fs.existsSync(options.path)) {
      console.error(`错误: 路径 '${options.path}' 不存在`);
      process.exit(1);
    }
    
    // Find all files to search
    const files = findFiles(options.path);
    
    if (files.length === 0) {
      console.log('没有找到要搜索的文件');
      process.exit(0);
    }
    
    // Search each file
    let totalMatches = 0;
    let matchedFiles = 0;
    
    for (const file of files) {
      const result = await searchFile(file);
      if (result.results.length > 0) {
        printResults(result);
        totalMatches += result.results.length;
        matchedFiles++;
      }
    }
    
    // Print summary
    console.log(`\n${'='.repeat(50)}`);
    console.log(`搜索完成: 在 ${matchedFiles} 个文件中找到 ${totalMatches} 个匹配`);
    
  } catch (error) {
    console.error('错误:', error.message);
    process.exit(1);
  }
}

// Run the main function
main();