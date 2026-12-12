import assert from "node:assert/strict";
import { test } from "node:test";
import { eveQuoteKey } from "../lib/eve-actions";

const base = { design: { mulch: "cedar" }, photoIds: ["m_a"], note: "gate code" };

test("contact details given in chat make a distinct but stable quote key", () => {
  const plain = eveQuoteKey("s1", base);
  assert.equal(eveQuoteKey("s1", { ...base, contact: {} }), plain, "no contact keeps the old key");
  assert.equal(eveQuoteKey("s1", { ...base, contact: { name: undefined } }), plain);
  const withContact = eveQuoteKey("s1", { ...base, contact: { name: "Pat Doe", email: "pat@example.com" } });
  assert.notEqual(withContact, plain);
  assert.equal(eveQuoteKey("s1", { ...base, contact: { email: "pat@example.com", name: "Pat Doe" } }), withContact);
});
