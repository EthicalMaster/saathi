def calculate(a, op, b):
    if op == "+":
        return a + b
    if op == "-":
        return a - b
    if op == "*":
        return a * b
    if op == "/":
        if b == 0:
            raise ValueError("Division by zero")
        return a / b
    raise ValueError(f"Unsupported operator: {op}")


def main():
    raw = input("Enter expression (e.g. 25 * 4): ").strip().split()
    if len(raw) != 3:
        print("Expected format: <a> <op> <b>")
        return
    print(calculate(float(raw[0]), raw[1], float(raw[2])))


if __name__ == "__main__":
    main()
