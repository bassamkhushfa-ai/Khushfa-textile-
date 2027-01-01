import test from "node:test";
import assert from "node:assert/strict";
import { validateEmployeeSaleRequest } from "../src/employee-sale-request.mjs";

const valid = () => ({
  requestId: "req_12345678",
  kind: "retail",
  createdAt: 1798272000000,
  customerName: "Customer",
  createdBy: "employee1",
  lines: [{ materialId: "material1", rollId: "roll1", quantity: 3.5, salePrice: 12 }]
});

test("accepts a manager-approvable request ID and returns a frozen allowlisted copy", () => {
  const result = validateEmployeeSaleRequest(valid());
  assert.equal(result.requestId, "req_12345678");
  assert.equal(result.lines[0].quantity, 3.5);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.lines), true);
  assert.equal(Object.isFrozen(result.lines[0]), true);
});

test("uses the same request ID contract as Firestore rules and manager approval", () => {
  for (const requestId of ["request_12345678", "bad-prefix-123456", "req_", "req_" + "x".repeat(73)]) {
    const request = valid();
    request.requestId = requestId;
    assert.throws(() => validateEmployeeSaleRequest(request), { code: "invalid_sale_request_id" });
  }
});

test("rejects cost, profit, stock, invoice-number and unknown fields", () => {
  for (const field of ["cost", "buyPrice", "profit", "margin", "stockAfter", "invoiceNumber", "ownerUid"]) {
    const request = valid();
    request[field] = 1;
    assert.throws(() => validateEmployeeSaleRequest(request));
  }
  const line = valid();
  line.lines[0].cost = 2;
  assert.throws(() => validateEmployeeSaleRequest(line));
});

test("rejects invalid quantities, prices, references and excessive lines", () => {
  for (const value of [0, -1, "NaN", Infinity]) {
    const request = valid();
    request.lines[0].quantity = value;
    assert.throws(() => validateEmployeeSaleRequest(request));
  }
  const badPrice = valid();
  badPrice.lines[0].salePrice = 0;
  assert.throws(() => validateEmployeeSaleRequest(badPrice));
  const badRef = valid();
  badRef.lines[0].rollId = "../other";
  assert.throws(() => validateEmployeeSaleRequest(badRef));
  const tooMany = valid();
  tooMany.lines = Array.from({ length: 21 }, () => valid().lines[0]);
  assert.throws(() => validateEmployeeSaleRequest(tooMany));
});

test("rejects epoch-zero timestamps that the manager approval adapter cannot approve", () => {\n  const request = valid();\n  request.createdAt = 0;\n  assert.throws(() => validateEmployeeSaleRequest(request), { code: "invalid_sale_request_date" });\n});\n\ntest("does not mutate the caller's draft", () => {
  const request = valid();
  const before = JSON.stringify(request);
  validateEmployeeSaleRequest(request);
  assert.equal(JSON.stringify(request), before);
});
