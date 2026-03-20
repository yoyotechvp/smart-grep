const { execSync } = require('child_process');
const path = require('path');
const { describe, it, test } = require('node:test');
const assert = require('node:assert');

const CLI_PATH = path.join(__dirname, '..', 'smart-grep.js');
const TEST_DATA_DIR = path.join(__dirname, '..', 'test-data');

function runCommand(args) {
  const cmd = `node "${CLI_PATH}" ${args}`;
  try {
    const output = execSync(cmd, { encoding: 'utf-8', cwd: process.cwd() });
    return { success: true, output };
  } catch (error) {
    return { success: false, output: error.stdout || '', error: error.stderr || error.message };
  }
}

// 去除 ANSI 颜色代码
function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, '');
}

describe('smart-grep 基础功能测试', () => {
  test('应该显示帮助信息', () => {
    const result = runCommand('--help');
    assert.strictEqual(result.success, true);
    assert.ok(result.output.includes('Usage:'));
    assert.ok(result.output.includes('--pattern'));
    assert.ok(result.output.includes('--path'));
  });

  test('应该显示版本信息', () => {
    const result = runCommand('--version');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.output.trim(), '1.0.0');
  });

  test('缺少 pattern 参数应该报错', () => {
    const result = runCommand('--path test-data');
    assert.strictEqual(result.success, false);
  });
});

describe('smart-grep 搜索功能测试', () => {
  test('应该能搜索到关键词', () => {
    const result = runCommand(`--pattern "greet" --path "${TEST_DATA_DIR}"`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes('sample.js'));
    assert.ok(cleanOutput.includes('sample.py'));
    assert.ok(cleanOutput.includes('function greet'));
    assert.ok(cleanOutput.includes('def greet'));
  });

  test('应该支持忽略大小写', () => {
    const result = runCommand(`--pattern "GREET" --path "${TEST_DATA_DIR}" --ignore-case`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes('sample.js'));
    assert.ok(cleanOutput.includes('function greet'));
  });

  test('应该支持上下文显示', () => {
    const result = runCommand(`--pattern "Person" --path "${TEST_DATA_DIR}" --context 2`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes('class Person'));
    assert.ok(cleanOutput.includes('constructor'));
  });

  test('应该支持扩展名过滤', () => {
    const result = runCommand(`--pattern "def" --path "${TEST_DATA_DIR}" --ext .py`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes('sample.py'));
  });

  test('应该支持多个扩展名过滤', () => {
    const result = runCommand(`--pattern "greet" --path "${TEST_DATA_DIR}" --ext .js,.py`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes('sample.js'));
    assert.ok(cleanOutput.includes('sample.py'));
  });

  test('搜索不存在的关键词应该返回空结果', () => {
    const result = runCommand(`--pattern "xyznotexist123" --path "${TEST_DATA_DIR}"`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes('匹配文件数: 0'));
    assert.ok(cleanOutput.includes('匹配行数: 0'));
  });
});

describe('smart-grep 输出格式测试', () => {
  test('应该显示文件路径', () => {
    const result = runCommand(`--pattern "greet" --path "${TEST_DATA_DIR}"`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes(TEST_DATA_DIR));
  });

  test('应该显示行号', () => {
    const result = runCommand(`--pattern "greet" --path "${TEST_DATA_DIR}"`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(/\d+:/.test(cleanOutput));
  });

  test('应该显示统计信息', () => {
    const result = runCommand(`--pattern "greet" --path "${TEST_DATA_DIR}"`);
    assert.strictEqual(result.success, true);
    const cleanOutput = stripAnsi(result.output);
    assert.ok(cleanOutput.includes('搜索文件数:'));
    assert.ok(cleanOutput.includes('匹配文件数:'));
    assert.ok(cleanOutput.includes('匹配行数:'));
    assert.ok(cleanOutput.includes('耗时:'));
  });
});
