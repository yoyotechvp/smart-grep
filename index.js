#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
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

function shouldSearchFile(filePath) {
  if (!extensions) return true;
  const ext = path.extname(filePath).toLowerCase();
  return extensions.includes(ext);
}

function isBinaryFile(content) {
  for (let i = 0; i < Math.min(content.length, 8000); i++) {
    if (content[i] === 0) return true;
  }
  return false;
}

function highlightMatch(line, pattern, ignoreCase) {
  const flags = ignoreCase ? 'gi' : 'g';
  const regex = new RegExp(`(${escapeRegex(pattern)})`, flags);
  return line.replace(regex, `${RED}$1${RESET}`);
}

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function searchFile(filePath) {
  return new Promise((resolve) => {
    fs.readFile(filePath, 'utf8', (err, content) => {
      if (err) {
        resolve([]);
        return;
      }

      if (isBinaryFile(content)) {
        resolve([]);
        return;
      }

      const lines = content.split('\n');
      const matches = [];
      const flags = ignoreCase ? 'i' : '';
      const regex = new RegExp(escapeRegex(searchPattern), flags);

      lines.forEach((line, index) => {
        if (regex.test(line)) {
          matches.push({
            lineNumber: index + 1,
            line: line,
            isMatch: true
          });
        }
      });

      if (matches.length === 0) {
        resolve([]);
        return;
      }

      const resultWithContext = [];
      const addedLines = new Set();

      matches.forEach(match => {
        const startLine = Math.max(0, match.lineNumber - contextLines - 1);
        const endLine = Math.min(lines.length - 1, match.lineNumber + contextLines - 1);

        for (let i = startLine; i <= endLine; i++) {
          if (!addedLines.has(i)) {
            addedLines.add(i);
            resultWithContext.push({
              lineNumber: i + 1,
              line: lines[i],
              isMatch: i === match.lineNumber - 1
            });
          }
        }
      });

      resultWithContext.sort((a, b) => a.lineNumber - b.lineNumber);
      resolve(resultWithContext);
    });
  });
}

function walkDirectory(dir) {
  return new Promise((resolve) => {
    const results = [];
    
    fs.readdir(dir, { withFileTypes: true }, async (err, entries) => {
      if (err) {
        resolve(results);
        return;
      }

      const promises = [];

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== '.git' && !entry.name.startsWith('.')) {
            promises.push(walkDirectory(fullPath).then(subResults => {
              results.push(...subResults);
            }));
          }
        } else if (entry.isFile()) {
          if (shouldSearchFile(fullPath)) {
            promises.push(
              searchFile(fullPath).then(matches => {
                if (matches.length > 0) {
                  results.push({
                    filePath: fullPath,
                    matches: matches
                  });
                }
              })
            );
          }
        }
      }

      await Promise.all(promises);
      resolve(results);
    });
  });
}

function formatOutput(results) {
  if (results.length === 0) {
    console.log(`${YELLOW}未找到匹配结果${RESET}`);
    return;
  }

  results.forEach((fileResult, fileIndex) => {
    if (fileIndex > 0) {
      console.log();
    }

    console.log(`${CYAN}${fileResult.filePath}${RESET}`);

    let lastLineNumber = -2;

    fileResult.matches.forEach(match => {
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
  });

  console.log();
  console.log(`${GREEN}共找到 ${results.length} 个文件包含匹配${RESET}`);
}

async function main() {
  try {
    if (!fs.existsSync(searchPath)) {
      console.error(`${RED}错误: 路径不存在: ${searchPath}${RESET}`);
      process.exit(1);
    }

    const stat = fs.statSync(searchPath);
    let results = [];

    if (stat.isFile()) {
      if (shouldSearchFile(searchPath)) {
        const matches = await searchFile(searchPath);
        if (matches.length > 0) {
          results.push({
            filePath: searchPath,
            matches: matches
          });
        }
      }
    } else if (stat.isDirectory()) {
      results = await walkDirectory(searchPath);
    }

    formatOutput(results);
  } catch (error) {
    console.error(`${RED}错误: ${error.message}${RESET}`);
    process.exit(1);
  }
}

main();
