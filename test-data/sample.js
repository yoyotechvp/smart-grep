// 这是一个 JavaScript 测试文件
function greet(name) {
  console.log(`Hello, ${name}!`);
}

function calculateSum(a, b) {
  return a + b;
}

class Person {
  constructor(name, age) {
    this.name = name;
    this.age = age;
  }

  greet() {
    console.log(`My name is ${this.name}`);
  }
}

const user = new Person('Alice', 30);
user.greet();

greet('World');
