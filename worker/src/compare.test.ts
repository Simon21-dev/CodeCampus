import { test } from "node:test";
import assert from "node:assert";
import { outputsMatch } from "./compare";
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
