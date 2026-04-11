#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { program } = require('commander');

program
  .requiredOption('--pattern <string>', '要搜索的关键词（必填）')
  .option('--path <dir>', '搜索路径', '.')
  .option('--ignore-case', '忽略大小写', false)
  .option('--context <number>', '显示匹配行的上下文行数', parseInt, 0)
  .option('--ext <extensions>', '只搜索指定扩展名文件，例如 .js,.ts,.py')
  .parse(process.argv);

const options = program.opts();

const searchPattern = options.pattern;
const searchPath = path.resolve(options.path);
const ignoreCase = options.ignoreCase;
const contextLines = options.context;
const extensions = options.ext ? options.ext.split(',').map(ext => ext.trim().toLowerCase()) : null;

const RESET = '\x1b[0m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const GRAY = '\x1b[90m';

const MAX_PARALLEL_FILES = 50;
let activeFileCount = 0;
const pendingFiles = [];

function shouldSearchFile(filePath) {
  if (!extensions) return true;
  const ext = path.extname(filePath).toLowerCase();
  return extensions.includes(ext);
}

async function isBinaryFile(filePath) {
  return new Promise((resolve) => {
    const stream = fs.createReadStream(filePath, { start: 0, end: 511 });
    let isBinary = false;
    
    stream.on('data', (chunk) => {
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] === 0) {
          isBinary = true;
          stream.destroy();
          break;
        }
      }
    });
    
    stream.on('close', () => resolve(isBinary));
    stream.on('error', () => resolve(true));
  });
}

function highlightMatch(line, pattern, ignoreCase) {
  const flags = ignoreCase ? 'gi' : 'g';
  const regex = new RegExp(`(${escapeRegex(pattern)})`, flags);
  return line.replace(regex, `${RED}$1${RESET}`);
}

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function processPending() {
  while (pendingFiles.length > 0 && activeFileCount < MAX_PARALLEL_FILES) {
    const { filePath, resolve } = pendingFiles.shift();
    activeFileCount++;
    searchFile(filePath).then((result) => {
      activeFileCount--;
      resolve(result);
      processPending();
    });
  }
}

function queueSearchFile(filePath) {
  return new Promise((resolve) => {
    pendingFiles.push({ filePath, resolve });
    processPending();
  });
}

function printFileResult(filePath, matchesWithLines) {
  console.log();
  console.log(`${CYAN}${filePath}${RESET}`);

  let lastLineNumber = -2;

  matchesWithLines.forEach(match => {
    if (contextLines > 0 && match.lineNumber > lastLineNumber + 1 && lastLineNumber !== -2) {
      console.log(`${GRAY}--${RESET}`);
    }

    const lineNumberStr = String(match.lineNumber).padStart(6, ' ');
    
    if (match.isMatch) {
      const highlightedLine = highlightMatch(match.line, searchPattern, ignoreCase);
      console.log(`${GREEN}${lineNumberStr}${RESET} ${highlightedLine}`);
    } else {
      console.log(`${GRAY}${lineNumberStr}${RESET} ${GRAY}${match.line}${RESET}`);
    }

    lastLineNumber = match.lineNumber;
  });
}

async function searchFile(filePath) {
  try {
    if (await isBinaryFile(filePath)) {
      return { hasMatch: false, filePath };
    }

    const flags = ignoreCase ? 'i' : '';
    const regex = new RegExp(escapeRegex(searchPattern), flags);
    
    const lineBuffer = [];
    const matchLines = new Set();
    const allLines = [];
    let lineNumber = 0;

    const rl = readline.createInterface({
      input: fs.createReadStream(filePath, 'utf8'),
      crlfDelay: Infinity
    });

    for await (const line of rl) {
      lineNumber++;
      allLines.push({ lineNumber, line });
      
      if (regex.test(line)) {
        matchLines.add(lineNumber);
        
        if (contextLines === 0) {
          const lineNumberStr = String(lineNumber).padStart(6, ' ');
          const highlightedLine = highlightMatch(line, searchPattern, ignoreCase);
          
          if (lineBuffer.length === 0) {
            console.log();
            console.log(`${CYAN}${filePath}${RESET}`);
          }
          
          console.log(`${GREEN}${lineNumberStr}${RESET} ${highlightedLine}`);
          lineBuffer.push({ lineNumber, line, isMatch: true, printed: true });
        }
      }
    }

    if (matchLines.size === 0) {
      return { hasMatch: false, filePath };
    }

    if (contextLines > 0) {
      const resultWithContext = [];
      const addedLines = new Set();
      
      const matchLineArray = Array.from(matchLines).sort((a, b) => a - b);
      
      matchLineArray.forEach(matchLineNum => {
        const startLine = Math.max(1, matchLineNum - contextLines);
        const endLine = Math.min(allLines.length, matchLineNum + contextLines);

        for (let i = startLine; i <= endLine; i++) {
          if (!addedLines.has(i)) {
            addedLines.add(i);
            const lineData = allLines[i - 1];
            resultWithContext.push({
              lineNumber: i,
              line: lineData.line,
              isMatch: matchLines.has(i)
            });
          }
        }
      });

      resultWithContext.sort((a, b) => a.lineNumber - b.lineNumber);
      printFileResult(filePath, resultWithContext);
    }

    return { hasMatch: true, filePath, matchCount: matchLines.size };
  } catch (error) {
    return { hasMatch: false, filePath, error: error.message };
  }
}

async function walkDirectory(dir, onFileFound) {
  return new Promise((resolve, reject) => {
    fs.readdir(dir, { withFileTypes: true }, async (err, entries) => {
      if (err) {
        resolve();
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== '.git' && !entry.name.startsWith('.')) {
            await walkDirectory(fullPath, onFileFound);
          }
        } else if (entry.isFile()) {
          if (shouldSearchFile(fullPath)) {
            await onFileFound(fullPath);
          }
        }
      }
      
      resolve();
    });
  });
}

async function main() {
  try {
    if (!fs.existsSync(searchPath)) {
      console.error(`${RED}错误: 路径不存在: ${searchPath}${RESET}`);
      process.exit(1);
    }

    const stat = fs.statSync(searchPath);
    const matchedFiles = [];

    const processFile = async (filePath) => {
      const result = await queueSearchFile(filePath);
      if (result.hasMatch) {
        matchedFiles.push(result);
      }
    };

    if (stat.isFile()) {
      if (shouldSearchFile(searchPath)) {
        await processFile(searchPath);
      }
    } else if (stat.isDirectory()) {
      await walkDirectory(searchPath, processFile);
    }

    while (pendingFiles.length > 0 || activeFileCount > 0) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    console.log();
    if (matchedFiles.length === 0) {
      console.log(`${YELLOW}未找到匹配结果${RESET}`);
    } else {
      const totalMatches = matchedFiles.reduce((sum, f) => sum + (f.matchCount || 0), 0);
      console.log(`${GREEN}共找到 ${matchedFiles.length} 个文件，${totalMatches} 处匹配${RESET}`);
    }
  } catch (error) {
    console.error(`${RED}错误: ${error.message}${RESET}`);
    process.exit(1);
  }
}

main();
