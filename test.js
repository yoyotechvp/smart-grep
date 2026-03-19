#!/usr/bin/env node

const { execSync } = require('child_process');

console.log('Testing smart-grep tool...\n');

// Test 1: Basic search
console.log('Test 1: Basic search for "test"');
try {
  const output = execSync('node smart-grep.js --pattern test', { encoding: 'utf8' });
  console.log(output);
} catch (error) {
  console.error('Error:', error.message);
}

console.log('========================================\n');

// Test 2: Case insensitive search
console.log('Test 2: Case insensitive search for "TEST"');
try {
  const output = execSync('node smart-grep.js --pattern TEST --ignore-case', { encoding: 'utf8' });
  console.log(output);
} catch (error) {
  console.error('Error:', error.message);
}

console.log('========================================\n');

// Test 3: Search with context
console.log('Test 3: Search with context for "test"');
try {
  const output = execSync('node smart-grep.js --pattern test --context 2', { encoding: 'utf8' });
  console.log(output);
} catch (error) {
  console.error('Error:', error.message);
}

console.log('========================================\n');

// Test 4: Search with file extension filter
console.log('Test 4: Search with file extension filter (.js)');
try {
  const output = execSync('node smart-grep.js --pattern test --ext .js', { encoding: 'utf8' });
  console.log(output);
} catch (error) {
  console.error('Error:', error.message);
}

console.log('========================================\n');

// Test 5: Search in specific directory
console.log('Test 5: Search in current directory');
try {
  const output = execSync('node smart-grep.js --pattern test --path .', { encoding: 'utf8' });
  console.log(output);
} catch (error) {
  console.error('Error:', error.message);
}

console.log('All tests completed!');
