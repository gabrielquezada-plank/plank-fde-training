import { describe, expect, it } from "vitest";

import { calculate } from "@/lib/tools/calculator";

describe("calculate", () => {
  it.each([
    ["1234 * 5678", 7006652],
    ["2 + 3 * 4", 14],
    ["(2 + 3) * 4", 20],
    ["10 - 4 - 3", 3],
    ["100 / 10 / 5", 2],
    ["7 % 4 + 1", 4],
    ["2 ^ 3 ^ 2", 512],
    ["-2 ^ 2", -4],
    ["(-2) ^ 2", 4],
    ["2 * -3", -6],
    ["1.5 + .5", 2],
    [" ( ( 1 ) ) ", 1],
  ])("%s = %s", (expression, expected) => {
    expect(calculate(expression)).toBe(expected);
  });

  it.each([
    ["2 + x", /Cannot read "x"/],
    ["2 $ 3", /Cannot read "\$"/],
    ["", /empty/],
    ["2 +", /ends too early/],
    ["(1 + 2", /closing parenthesis/],
    ["1 + 2)", /Unexpected "\)"/],
    ["2 3", /Unexpected "3"/],
    ["1 / 0", /not a finite number/],
    ["0 / 0", /not a finite number/],
    ["10 ^ 400", /not a finite number/],
    ["5 % 0", /not a finite number/],
  ])("refuses %j", (expression, error) => {
    expect(() => calculate(expression)).toThrow(error);
  });

  it("accepts an expression of exactly 1,000 characters", () => {
    expect(calculate("1+".repeat(499) + "11")).toBe(510);
  });

  it("refuses an expression over 1,000 characters", () => {
    expect(() => calculate("1+".repeat(600) + "1")).toThrow(
      "The expression is too long.",
    );
  });

  it("accepts 100 levels of parentheses or unary signs", () => {
    expect(calculate("(".repeat(100) + "1" + ")".repeat(100))).toBe(1);
    expect(calculate("-".repeat(100) + "1")).toBe(1);
  });

  it("refuses more than 100 levels, never with a RangeError", () => {
    expect(() => calculate("(".repeat(101) + "1" + ")".repeat(101))).toThrow(
      /nested too deeply/,
    );
    expect(() => calculate("-".repeat(101) + "1")).toThrow(/nested too deeply/);
  });
});
