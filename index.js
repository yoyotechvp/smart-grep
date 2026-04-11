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
const MAX_CONCURRENT_FILES = 20;
const BINARY_CHECK_BYTES = 512;

const RESET = '\x1b[0m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const GRAY = '\x1b[90m';

let totalMatchedFiles = 0;
let isFirstFile = true;

function shouldSearchFile(filePath) {
  if (!extensions) return true;
  const ext = path.extname(filePath).toLowerCase();
  return extensions.includes(ext);
}

function isBinaryFileByHeader(filePath) {
  return new Promise((resolve) => {
    const fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(BINARY_CHECK_BYTES);
    const bytesRead = fs.readSync(fd, buffer, 0, BINARY_CHECK_BYTES, 0);
    fs.closeSync(fd);
    
    for (let i = 0; i < bytesRead; i++) {
      if (buffer[i] === 0) {
        resolve(true);
        return;
      }
    }
    resolve(false);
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

function parseGitignore(gitignorePath) {
  if (!fs.existsSync(gitignorePath)) {
    return [];
  }
  
  const content = fs.readFileSync(gitignorePath, 'utf8');
  const lines = content.split('\n');
  const patterns = [];
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      patterns.push(trimmed);
    }
  }
  
  return patterns;
}

function matchGitignorePattern(pattern, targetPath, basePath) {
  const relativePath = path.relative(basePath, targetPath).replace(/\\/g, '/');
  const name = path.basename(targetPath);
  
  let normalizedPattern = pattern.replace(/\\/g, '/');
  
  if (normalizedPattern.startsWith('!')) {
    return false;
  }
  
  if (normalizedPattern.endsWith('/')) {
    normalizedPattern = normalizedPattern.slice(0, -1);
  }
  
  if (normalizedPattern.startsWith('/')) {
    const patternWithoutSlash = normalizedPattern.slice(1);
    if (relativePath === patternWithoutSlash || relativePath.startsWith(patternWithoutSlash + '/')) {
      return true;
    }
    if (name === patternWithoutSlash) {
      return true;
    }
  } else if (normalizedPattern.includes('/')) {
    if (relativePath === normalizedPattern || relativePath.startsWith(normalizedPattern + '/')) {
      return true;
    }
  } else {
    if (name === normalizedPattern) {
      return true;
    }
    if (normalizedPattern.startsWith('*')) {
      const suffix = normalizedPattern.slice(1);
      if (name.endsWith(suffix)) {
        return true;
      }
    }
    if (normalizedPattern.endsWith('*')) {
      const prefix = normalizedPattern.slice(0, -1);
      if (name.startsWith(prefix)) {
        return true;
      }
    }
    if (relativePath.includes('/' + normalizedPattern + '/') || 
        relativePath.startsWith(normalizedPattern + '/') ||
        relativePath.endsWith('/' + normalizedPattern)) {
      return true;
    }
  }
  
  return false;
}

function isIgnored(targetPath, basePath, gitignorePatterns) {
  for (const pattern of gitignorePatterns) {
    if (matchGitignorePattern(pattern, targetPath, basePath)) {
      return true;
    }
  }
  return false;
}

function loadGitignoreForDir(dir) {
  const gitignorePath = path.join(dir, '.gitignore');
  return parseGitignore(gitignorePath);
}

class ConcurrentQueue {
  constructor(concurrency) {
    this.concurrency = concurrency;
    this.running = 0;
    this.queue = [];
  }

  async add(task) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this.process();
    });
  }

  async process() {
    while (this.queue.length > 0 && this.running < this.concurrency) {
      this.running++;
      const { task, resolve, reject } = this.queue.shift();
      
      try {
        const result = await task();
        resolve(result);
      } catch (error) {
        reject(error);
      } finally {
        this.running--;
        this.process();
      }
    }
  }
}

function searchFileStreaming(filePath) {
  return new Promise(async (resolve) => {
    try {
      const isBinary = await isBinaryFileByHeader(filePath);
      if (isBinary) {
        resolve(false);
        return;
      }

      const flags = ignoreCase ? 'i' : '';
      const regex = new RegExp(escapeRegex(searchPattern), flags);
      
      const fileStream = fs.createReadStream(filePath, { encoding: 'utf8' });
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
      });

      const matchedLineNumbers = new Set();
      const allLines = new Map();
      let lineNumber = 0;
      let hasMatch = false;

      for await (const line of rl) {
        lineNumber++;
        allLines.set(lineNumber, line);
        
        if (regex.test(line)) {
          matchedLineNumbers.add(lineNumber);
          hasMatch = true;
        }
      }

      rl.close();
      fileStream.destroy();

      if (!hasMatch) {
        resolve(false);
        return;
      }

      const contextLineNumbers = new Set();
      for (const matchLine of matchedLineNumbers) {
        const start = Math.max(1, matchLine - contextLines);
        const end = matchLine + contextLines;
        for (let i = start; i <= end; i++) {
          contextLineNumbers.add(i);
        }
      }

      const sortedLines = Array.from(contextLineNumbers).sort((a, b) => a - b);

      if (!isFirstFile) {
        console.log();
      }
      isFirstFile = false;

      console.log(`${CYAN}${filePath}${RESET}`);

      let lastPrintedLine = -2;
      for (const lineNum of sortedLines) {
        const line = allLines.get(lineNum);
        if (line === undefined) continue;

        if (contextLines > 0 && lineNum > lastPrintedLine + 1 && lastPrintedLine !== -2) {
          console.log(`${GRAY}--${RESET}`);
        }

        const lineNumberStr = String(lineNum).padStart(6, ' ');
        
        if (matchedLineNumbers.has(lineNum)) {
          const highlightedLine = highlightMatch(line, searchPattern, ignoreCase);
          console.log(`${GREEN}${lineNumberStr}${RESET} ${highlightedLine}`);
        } else {
          console.log(`${GRAY}${lineNumberStr}${RESET} ${GRAY}${line}${RESET}`);
        }

        lastPrintedLine = lineNum;
      }

      totalMatchedFiles++;
      resolve(true);
    } catch (error) {
      resolve(false);
    }
  });
}

async function collectFiles(dir, fileList = [], parentGitignorePatterns = []) {
  const localGitignorePatterns = loadGitignoreForDir(dir);
  const allPatterns = [...parentGitignorePatterns, ...localGitignorePatterns];
  
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    
    if (isIgnored(fullPath, searchPath, allPatterns)) {
      continue;
    }
    
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git' && !entry.name.startsWith('.')) {
        await collectFiles(fullPath, fileList, allPatterns);
      }
    } else if (entry.isFile()) {
      if (shouldSearchFile(fullPath)) {
        fileList.push(fullPath);
      }
    }
  }
  
  return fileList;
}

async function main() {
  try {
    if (!fs.existsSync(searchPath)) {
      console.error(`${RED}错误: 路径不存在: ${searchPath}${RESET}`);
      process.exit(1);
    }

    const stat = fs.statSync(searchPath);

    if (stat.isFile()) {
      if (shouldSearchFile(searchPath)) {
        await searchFileStreaming(searchPath);
      }
    } else if (stat.isDirectory()) {
      const files = await collectFiles(searchPath);
      const queue = new ConcurrentQueue(MAX_CONCURRENT_FILES);
      
      const tasks = files.map(file => 
        queue.add(() => searchFileStreaming(file))
      );
      
      await Promise.all(tasks);
    }

    console.log();
    if (totalMatchedFiles > 0) {
      console.log(`${GREEN}共找到 ${totalMatchedFiles} 个文件包含匹配${RESET}`);
    } else {
      console.log(`${YELLOW}未找到匹配结果${RESET}`);
    }
  } catch (error) {
    console.error(`${RED}错误: ${error.message}${RESET}`);
    process.exit(1);
  }
}

main();
