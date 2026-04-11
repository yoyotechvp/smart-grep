#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { program } = require('commander');
const { pipeline } = require('stream/promises');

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

const CONCURRENCY_LIMIT = 50;

function shouldSearchFile(filePath) {
  if (!extensions) return true;
  const ext = path.extname(filePath).toLowerCase();
  return extensions.includes(ext);
}

async function isBinaryFile(filePath) {
  return new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath, { start: 0, end: 1023 });
    let buffer = Buffer.alloc(0);

    stream.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
    });

    stream.on('end', () => {
      for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] === 0) {
          resolve(true);
          return;
        }
      }
      resolve(false);
    });

    stream.on('error', (err) => {
      reject(err);
    });
  });
}

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightMatch(line, pattern, ignoreCase) {
  const flags = ignoreCase ? 'gi' : 'g';
  const regex = new RegExp(`(${escapeRegex(pattern)})`, flags);
  return line.replace(regex, `${RED}$1${RESET}`);
}

async function* walkDirectory(dir) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git' && !entry.name.startsWith('.')) {
        yield* walkDirectory(fullPath);
      }
    } else if (entry.isFile()) {
      if (shouldSearchFile(fullPath)) {
        yield fullPath;
      }
    }
  }
}

async function searchFileStream(filePath, onResult) {
  const flags = ignoreCase ? 'i' : '';
  const regex = new RegExp(escapeRegex(searchPattern), flags);
  
  const isBinary = await isBinaryFile(filePath);
  if (isBinary) {
    return false;
  }

  const fileStream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity
  });

  const lineBuffer = [];
  let lineNumber = 0;
  let hasMatch = false;
  let lastPrintedLine = 0;
  let pendingContextAfter = 0;

  for await (const line of rl) {
    lineNumber++;
    const isMatch = regex.test(line);
    
    lineBuffer.push({
      lineNumber,
      line,
      isMatch
    });

    if (isMatch) {
      hasMatch = true;
      const matchLineIndex = lineBuffer.length - 1;
      
      const contextStartIndex = Math.max(0, matchLineIndex - contextLines);
      
      for (let i = contextStartIndex; i < matchLineIndex; i++) {
        const ctxLine = lineBuffer[i];
        if (ctxLine.lineNumber > lastPrintedLine) {
          if (contextLines > 0 && lastPrintedLine > 0 && ctxLine.lineNumber > lastPrintedLine + 1) {
            onResult({ type: 'separator' });
          }
          onResult({
            type: 'context',
            lineNumber: ctxLine.lineNumber,
            line: ctxLine.line
          });
          lastPrintedLine = ctxLine.lineNumber;
        }
      }
      
      if (lineNumber > lastPrintedLine) {
        if (contextLines > 0 && lastPrintedLine > 0 && lineNumber > lastPrintedLine + 1) {
          onResult({ type: 'separator' });
        }
        onResult({
          type: 'match',
          lineNumber,
          line
        });
        lastPrintedLine = lineNumber;
      }
      
      pendingContextAfter = contextLines;
    } else if (pendingContextAfter > 0) {
      if (lineNumber > lastPrintedLine) {
        onResult({
          type: 'context',
          lineNumber,
          line
        });
        lastPrintedLine = lineNumber;
      }
      pendingContextAfter--;
    }

    const maxBufferSize = contextLines * 2 + 1;
    if (lineBuffer.length > maxBufferSize) {
      lineBuffer.shift();
    }
  }

  return hasMatch;
}

class ConcurrencyLimiter {
  constructor(limit) {
    this.limit = limit;
    this.running = 0;
    this.queue = [];
  }

  async acquire() {
    if (this.running < this.limit) {
      this.running++;
      return;
    }
    return new Promise(resolve => this.queue.push(resolve));
  }

  release() {
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      next();
    } else {
      this.running--;
    }
  }

  async run(fn) {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}

function formatLineNumber(num) {
  return String(num).padStart(6, ' ');
}

async function main() {
  try {
    if (!fs.existsSync(searchPath)) {
      console.error(`${RED}错误: 路径不存在: ${searchPath}${RESET}`);
      process.exit(1);
    }

    const stat = fs.statSync(searchPath);
    let matchFileCount = 0;
    const limiter = new ConcurrencyLimiter(CONCURRENCY_LIMIT);

    if (stat.isFile()) {
      if (shouldSearchFile(searchPath)) {
        let firstOutput = true;
        let hasOutput = false;
        
        const onResult = (result) => {
          if (firstOutput) {
            console.log(`${CYAN}${searchPath}${RESET}`);
            firstOutput = false;
            hasOutput = true;
          }
          
          if (result.type === 'separator') {
            console.log(`${GRAY}--${RESET}`);
          } else if (result.type === 'match') {
            const highlightedLine = highlightMatch(result.line, searchPattern, ignoreCase);
            console.log(`${GREEN}${formatLineNumber(result.lineNumber)}${RESET} ${highlightedLine}`);
          } else if (result.type === 'context') {
            console.log(`${GRAY}${formatLineNumber(result.lineNumber)}${RESET} ${GRAY}${result.line}${RESET}`);
          }
        };

        const hasMatch = await searchFileStream(searchPath, onResult);
        if (hasOutput) {
          matchFileCount++;
          console.log();
        }
      }
    } else if (stat.isDirectory()) {
      const fileQueue = [];
      
      for await (const filePath of walkDirectory(searchPath)) {
        fileQueue.push(filePath);
      }

      const searchPromises = fileQueue.map(filePath => 
        limiter.run(async () => {
          let firstOutput = true;
          let hasOutput = false;
          
          const onResult = (result) => {
            if (firstOutput) {
              if (matchFileCount > 0) {
                console.log();
              }
              console.log(`${CYAN}${filePath}${RESET}`);
              firstOutput = false;
              hasOutput = true;
            }
            
            if (result.type === 'separator') {
              console.log(`${GRAY}--${RESET}`);
            } else if (result.type === 'match') {
              const highlightedLine = highlightMatch(result.line, searchPattern, ignoreCase);
              console.log(`${GREEN}${formatLineNumber(result.lineNumber)}${RESET} ${highlightedLine}`);
            } else if (result.type === 'context') {
              console.log(`${GRAY}${formatLineNumber(result.lineNumber)}${RESET} ${GRAY}${result.line}${RESET}`);
            }
          };

          try {
            const hasMatch = await searchFileStream(filePath, onResult);
            if (hasOutput) {
              matchFileCount++;
              console.log();
            }
          } catch (err) {
          }
        })
      );

      await Promise.all(searchPromises);
    }

    if (matchFileCount === 0) {
      console.log(`${YELLOW}未找到匹配结果${RESET}`);
    } else {
      console.log(`${GREEN}共找到 ${matchFileCount} 个文件包含匹配${RESET}`);
    }
  } catch (error) {
    console.error(`${RED}错误: ${error.message}${RESET}`);
    process.exit(1);
  }
}

main();
