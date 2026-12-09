/**
 * Evaluates an arithmetic expression with + - * / % ^ and parentheses.
 *
 * A recursive-descent parser: one function per precedence level, each calling
 * the next one up. From lowest to highest:
 *   sum     = product (("+" | "-") product)*
 *   product = unary (("*" | "/" | "%") unary)*
 *   unary   = ("-" | "+") unary | power
 *   power   = atom ("^" unary)?        (right-associative: 2^3^2 = 2^9)
 *   atom    = number | "(" sum ")"
 * So -2^2 is -(2^2) = -4, as in mathematics.
 *
 * It refuses anything it cannot tokenise, and any result that is not a
 * finite number, such as 1 / 0.
 */
export function calculate(expression: string): number {
  const tokens = tokenise(expression);
  let position = 0;

  const peek = () => tokens[position];
  const take = () => tokens[position++];

  function sum(): number {
    let value = product();
    while (peek() === "+" || peek() === "-") {
      value = take() === "+" ? value + product() : value - product();
    }
    return value;
  }

  function product(): number {
    let value = unary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const operator = take();
      const right = unary();
      value =
        operator === "*"
          ? value * right
          : operator === "/"
            ? value / right
            : value % right;
    }
    return value;
  }

  function unary(): number {
    if (peek() === "-") {
      take();
      return -unary();
    }
    if (peek() === "+") {
      take();
      return unary();
    }
    return power();
  }

  function power(): number {
    const base = atom();
    if (peek() === "^") {
      take();
      return base ** unary();
    }
    return base;
  }

  function atom(): number {
    const token = take();
    if (typeof token === "number") return token;
    if (token === "(") {
      const value = sum();
      if (take() !== ")") throw new Error("Missing a closing parenthesis.");
      return value;
    }
    throw new Error(
      token === undefined
        ? "The expression ends too early."
        : `Unexpected "${token}".`,
    );
  }

  const result = sum();
  if (position < tokens.length) {
    throw new Error(`Unexpected "${tokens[position]}".`);
  }
  if (!Number.isFinite(result)) {
    throw new Error("The result is not a finite number.");
  }
  return result;
}

type Token = number | "+" | "-" | "*" | "/" | "%" | "^" | "(" | ")";

function tokenise(expression: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([-+*/%^()]))/y;
  let index = 0;
  while (index < expression.length) {
    if (/^\s*$/.test(expression.slice(index))) break;
    pattern.lastIndex = index;
    const match = pattern.exec(expression);
    if (!match) {
      const character = expression.slice(index).trimStart()[0];
      throw new Error(`Cannot read "${character}" in the expression.`);
    }
    tokens.push(match[1] ? Number(match[1]) : (match[2] as Token));
    index = pattern.lastIndex;
  }
  if (tokens.length === 0) throw new Error("The expression is empty.");
  return tokens;
}
