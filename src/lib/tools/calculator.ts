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
 * finite number, such as 1 / 0. It also refuses an expression over
 * MAX_LENGTH characters, or with more than MAX_DEPTH levels of parentheses
 * or unary signs, so the recursion below can never overflow the stack.
 */
const MAX_LENGTH = 1000;
const MAX_DEPTH = 100;

export function calculate(expression: string): number {
  if (expression.length > MAX_LENGTH) {
    throw new Error("The expression is too long.");
  }
  const tokens = tokenise(expression);
  let position = 0;
  let depth = 0;

  const peek = () => tokens[position];
  const take = () => tokens[position++];

  // Runs one level of nested parsing, counting it against MAX_DEPTH.
  function nested(parse: () => number): number {
    depth++;
    if (depth > MAX_DEPTH) {
      throw new Error("The expression is nested too deeply.");
    }
    const value = parse();
    depth--;
    return value;
  }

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
      return -nested(unary);
    }
    if (peek() === "+") {
      take();
      return nested(unary);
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
      const value = nested(sum);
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
