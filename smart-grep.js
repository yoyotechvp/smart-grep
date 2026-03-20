#!/usr/bin/env node

const { Command } = require('commander');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { createReadStream } = require('fs');

const program = new Command();

program
  .name('smart-grep')
  .description('一个增强版的 grep 工具，支持递归搜索、上下文显示等功能')
  .version('1.0.0')
  .requiredOption('-p, --pattern <string>', '要搜索的关键词（必填）')
  .option('--path <dir>', '搜索路径', process.cwd())
  .option('-i, --ignore-case', '忽略大小写', false)
  .option('-c, --context <number>', '显示匹配行的上下文行数', parseInt, 0)
  .option('-e, --ext <extensions>', '只搜索指定扩展名文件，例如 .js,.ts,.py')
  .parse();

const options = program.opts();

const TARGET_PATTERN = options.pattern;
const SEARCH_PATH = path.resolve(options.path);
const IGNORE_CASE = options.ignoreCase;
const CONTEXT_LINES = options.context;
const EXTENSIONS = options.ext ? options.ext.split(',').map(ext => ext.trim().toLowerCase()) : null;

const RESET = '\x1b[0m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const CYAN = '\x1b[36m';
const GRAY = '\x1b[90m';
const YELLOW = '\x1b[33m';

function shouldSearchFile(filePath) {
  if (!EXTENSIONS) return true;
  const ext = path.extname(filePath).toLowerCase();
  return EXTENSIONS.includes(ext);
}

function isBinaryFile(filePath) {
  const binaryExtensions = ['.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.db', '.sqlite', '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.ico', '.pdf', '.zip', '.tar', '.gz', '.rar', '.7z', '.mp3', '.mp4', '.avi', '.mov', '.woff', '.woff2', '.ttf', '.eot'];
  const ext = path.extname(filePath).toLowerCase();
  return binaryExtensions.includes(ext);
}

async function searchFile(filePath) {
  const matches = [];
  const lines = [];

  try {
    const rl = readline.createInterface({
      input: createReadStream(filePath),
      crlfDelay: Infinity
    });

    let lineNumber = 0;
    for await (const line of rl) {
      lineNumber++;
      lines.push(line);
      
      const searchLine = IGNORE_CASE ? line.toLowerCase() : line;
      const searchPattern = IGNORE_CASE ? TARGET_PATTERN.toLowerCase() : TARGET_PATTERN;
      
      if (searchLine.includes(searchPattern)) {
        matches.push({
          lineNumber,
          line,
          matchIndex: searchLine.indexOf(searchPattern)
        });
      }
    }

    return { matches, lines };
  } catch (error) {
    return { matches: [], lines: [], error: error.message };
  }
}

function highlightMatch(line, pattern, ignoreCase) {
  if (ignoreCase) {
    const regex = new RegExp(`(${escapeRegex(pattern)})`, 'gi');
    return line.replace(regex, `${RED}$1${RESET}`);
  } else {
    const regex = new RegExp(`(${escapeRegex(pattern)})`, 'g');
    return line.replace(regex, `${RED}$1${RESET}`);
  }
}

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatLineNumber(num, maxDigits) {
  return num.toString().padStart(maxDigits, ' ');
}

function printResults(filePath, matches, allLines) {
  if (matches.length === 0) return;

  console.log(`\n${CYAN}${filePath}${RESET}`);
  console.log(`${CYAN}${'─'.repeat(filePath.length)}${RESET}`);

  const maxLineNum = Math.min(allLines.length, matches[matches.length - 1].lineNumber + CONTEXT_LINES);
  const maxDigits = maxLineNum.toString().length;

  const printedLines = new Set();

  for (const match of matches) {
    const startLine = Math.max(1, match.lineNumber - CONTEXT_LINES);
    const endLine = Math.min(allLines.length, match.lineNumber + CONTEXT_LINES);

    for (let i = startLine; i <= endLine; i++) {
      if (printedLines.has(i)) continue;
      printedLines.add(i);

      const lineContent = allLines[i - 1];
      const lineNumStr = formatLineNumber(i, maxDigits);

      if (i === match.lineNumber) {
        const highlightedLine = highlightMatch(lineContent, TARGET_PATTERN, IGNORE_CASE);
        console.log(`${GREEN}${lineNumStr}:${RESET} ${highlightedLine}`);
      } else {
        console.log(`${GRAY}${lineNumStr}:${RESET} ${lineContent}`);
      }
    }

    if (matches.indexOf(match) < matches.length - 1) {
      const nextMatch = matches[matches.indexOf(match) + 1];
      if (match.lineNumber + CONTEXT_LINES < nextMatch.lineNumber - CONTEXT_LINES) {
        console.log(`${GRAY}${'─'.repeat(maxDigits + 2)}${RESET}`);
      }
    }
  }
}

async function traverseDirectory(dirPath) {
  const results = [];

  try {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.name.startsWith('.') || entry.name === 'node_modules') {
        continue;
      }

      if (entry.isDirectory()) {
        const subResults = await traverseDirectory(fullPath);
        results.push(...subResults);
      } else if (entry.isFile()) {
        if (shouldSearchFile(fullPath) && !isBinaryFile(fullPath)) {
          results.push(fullPath);
        }
      }
    }
  } catch (error) {
    console.error(`${YELLOW}警告: 无法访问目录 ${dirPath}: ${error.message}${RESET}`);
  }

  return results;
}

async function main() {
  console.log(`${CYAN}🔍 Smart Grep 搜索中...${RESET}`);
  console.log(`${GRAY}搜索路径: ${SEARCH_PATH}${RESET}`);
  console.log(`${GRAY}搜索模式: "${TARGET_PATTERN}"${RESET}`);
  if (IGNORE_CASE) console.log(`${GRAY}忽略大小写: 是${RESET}`);
  if (CONTEXT_LINES > 0) console.log(`${GRAY}上下文行数: ${CONTEXT_LINES}${RESET}`);
  if (EXTENSIONS) console.log(`${GRAY}文件扩展名: ${EXTENSIONS.join(', ')}${RESET}`);
  console.log('');

  const startTime = Date.now();
  let totalMatches = 0;
  let filesWithMatches = 0;
  let filesSearched = 0;

  try {
    const filesToSearch = await traverseDirectory(SEARCH_PATH);
    
    for (const filePath of filesToSearch) {
      filesSearched++;
      const { matches, lines, error } = await searchFile(filePath);
      
      if (error) {
        console.error(`${YELLOW}警告: 无法读取文件 ${filePath}: ${error}${RESET}`);
        continue;
      }

      if (matches.length > 0) {
        filesWithMatches++;
        totalMatches += matches.length;
        printResults(filePath, matches, lines);
      }
    }

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    
    console.log(`\n${CYAN}═`.repeat(50));
    console.log(`搜索完成!`);
    console.log(`搜索文件数: ${filesSearched}`);
    console.log(`匹配文件数: ${filesWithMatches}`);
    console.log(`匹配行数: ${totalMatches}`);
    console.log(`耗时: ${duration} 秒`);
    console.log(`═`.repeat(50) + RESET);

  } catch (error) {
    console.error(`${RED}错误: ${error.message}${RESET}`);
    process.exit(1);
  }
}

main();
