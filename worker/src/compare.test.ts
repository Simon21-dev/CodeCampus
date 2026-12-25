import { test } from "node:test";
import assert from "node:assert";
import { anyMatches, decimalsMatch, outputsMatch } from "./compare";
import { javaMainClass } from "./languages";

test("ignores trailing whitespace and blank lines", () => {
  assert.ok(outputsMatch("5 \n\n", "5\n"));
  assert.ok(outputsMatch("a b\r\nc", "a b\nc\n"));
});
test("detects real differences", () => {
  assert.ok(!outputsMatch("5", "6"));
  assert.ok(!outputsMatch("a  b", "a b"));
  assert.ok(!outputsMatch("1\n2", "1 2"));
});
test("java main class detection", () => {
  assert.equal(javaMainClass("public class Solution { }"), "Solution");
  assert.equal(javaMainClass("class X {}"), "Main");
  assert.equal(javaMainClass("public final class Main {}"), "Main");
});
test("decimal answers within the tolerance", () => {
  assert.ok(decimalsMatch("3.14160\n", "3.14159", 1e-4));
  assert.ok(decimalsMatch("1000000.5", "1000000", 1e-6)); // relative for large values
  assert.ok(decimalsMatch("x = 0.333", "x = 0.3333", 1e-3));
  assert.ok(decimalsMatch("1e3", "1000.0", 1e-9));
  assert.ok(!decimalsMatch("3.15", "3.14159", 1e-4));
  assert.ok(!decimalsMatch("3.14159 1", "3.14159", 1e-4));
  assert.ok(!decimalsMatch("nan", "3.14", 1), "NaN never matches");
  assert.ok(!decimalsMatch("Infinity", "3.14", 1));
});
test("several accepted answers", () => {
  assert.ok(anyMatches("2 3\n", "1 4\n---OR---\n2 3\n"));
  assert.ok(anyMatches("1 4", "1 4\r\n---OR---\r\n2 3"));
  assert.ok(!anyMatches("5 0", "1 4\n---OR---\n2 3"));
  assert.ok(!anyMatches("1 4\n2 3", "1 4\n---OR---\n2 3"));
});
