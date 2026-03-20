# 这是一个 Python 测试文件
def greet(name):
    print(f"Hello, {name}!")

def calculate_sum(a, b):
    return a + b

class Person:
    def __init__(self, name, age):
        self.name = name
        self.age = age

    def greet(self):
        print(f"My name is {self.name}")

if __name__ == "__main__":
    user = Person("Bob", 25)
    user.greet()
    greet("Python")
