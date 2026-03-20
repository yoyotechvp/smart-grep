const { execSync } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

function runSmartGrep(args) {
  try {
    const output = execSync(`node ${path.join(__dirname, '..', 'index.js')} ${args}`, {
      encoding: 'utf8',
      timeout: 5000
    });
    return { success: true, output };
  } catch (error) {
    return { success: false, error: error.message, stderr: error.stderr?.toString() };
  }
}

function testBasicSearch() {
  console.log('测试: 基础搜索...');
  const result = runSmartGrep('--pattern "helloWorld" --path "./test"');
  assert.ok(result.success, '基础搜索应该成功');
  assert.ok(result.output.includes('helloWorld'), '输出应该包含搜索内容');
  console.log('  ✓ 通过\n');
}

function testCaseInsensitive() {
  console.log('测试: 忽略大小写...');
  const result = runSmartGrep('--pattern "HELLOWORLD" --path "./test" --ignore-case');
  assert.ok(result.success, '忽略大小写搜索应该成功');
  assert.ok(result.output.includes('helloWorld'), '忽略大小写应该匹配');
  console.log('  ✓ 通过\n');
}

function testExtensionFilter() {
  console.log('测试: 文件扩展名过滤...');
  const result = runSmartGrep('--pattern "function" --path "./test" --ext ".js"');
  assert.ok(result.success, '扩展名过滤应该成功');
  console.log('  ✓ 通过\n');
}

function testContext() {
  console.log('测试: 上下文显示...');
  const result = runSmartGrep('--pattern "helloWorld" --path "./test" --context 2');
  assert.ok(result.success, '上下文搜索应该成功');
  console.log('  ✓ 通过\n');
}

function testMissingPattern() {
  console.log('测试: 缺少必填参数...');
  const result = runSmartGrep('--path "./test"');
  assert.ok(!result.success, '缺少pattern应该失败');
  assert.ok(result.error.includes('--pattern'), '错误信息应该提示缺少pattern');
  console.log('  ✓ 通过\n');
}

function testInvalidPath() {
  console.log('测试: 无效路径...');
  const result = runSmartGrep('--pattern "test" --path "/nonexistent/path"');
  assert.ok(!result.success, '无效路径应该失败');
  assert.ok(result.error.includes('不存在'), '错误信息应该提示路径不存在');
  console.log('  ✓ 通过\n');
}

function testNoMatches() {
  console.log('测试: 无匹配结果...');
  const uniquePattern = 'xyz_' + Date.now() + '_nonexistent_' + Math.random().toString(36).substring(7);
  const result = runSmartGrep(`--pattern "${uniquePattern}" --path "./test/sample.js"`);
  assert.ok(result.success, '无匹配时也应该成功执行');
  assert.ok(result.output.includes('0 个匹配') || result.output.includes('找到 0') || !result.output.includes('个匹配'), '应该显示0个匹配或无结果');
  console.log('  ✓ 通过\n');
}

function runAllTests() {
  console.log('='.repeat(50));
  console.log('运行 smart-grep 测试套件');
  console.log('='.repeat(50) + '\n');

  try {
    testBasicSearch();
    testCaseInsensitive();
    testExtensionFilter();
    testContext();
    testMissingPattern();
    testInvalidPath();
    testNoMatches();

    console.log('='.repeat(50));
    console.log('✓ 所有测试通过!');
    console.log('='.repeat(50));
    process.exit(0);
  } catch (error) {
    console.log('='.repeat(50));
    console.log('✗ 测试失败:', error.message);
    console.log('='.repeat(50));
    process.exit(1);
  }
}

runAllTests();