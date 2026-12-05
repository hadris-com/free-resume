import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildLink } from "../js/utils.js";

describe("buildLink", () => {
  test("links emails with plus addressing and other RFC 5322 local-part characters", () => {
    assert.equal(buildLink("user+tag@gmail.com"), '<a href="mailto:user+tag@gmail.com">user+tag@gmail.com</a>');
    for (const email of ["maria.dev@example.com", "a!#$%*/=?^_`{|}~-z@example.co", "o'neil@example.ie"]) {
      assert.match(buildLink(email), /^<a href="mailto:/, email);
    }
  });

  test("escapes email characters that are special in HTML", () => {
    assert.equal(
      buildLink("o'neil&co@example.com"),
      '<a href="mailto:o&#39;neil&amp;co@example.com">o&#39;neil&amp;co@example.com</a>',
    );
    assert.match(buildLink("a`b@example.com"), /href="mailto:a&#96;b@example.com"/);
  });

  test("does not treat malformed addresses as emails", () => {
    for (const value of [".user@example.com", "user.@example.com", "us..er@example.com", "user@example", "a b@example.com"]) {
      assert.doesNotMatch(buildLink(value), /mailto:/, value);
    }
  });

  test("keeps phone numbers and bare domains working", () => {
    assert.equal(buildLink("+52 999 123 4567"), '<a href="tel:+529991234567">+52 999 123 4567</a>');
    assert.equal(
      buildLink("maria.dev"),
      '<a href="https://maria.dev/" target="_blank" rel="noopener noreferrer">maria.dev</a>',
    );
  });

  test("opens web links in a new tab but not mailto: or tel:", () => {
    assert.match(buildLink("https://example.com"), /target="_blank" rel="noopener noreferrer"/);
    assert.doesNotMatch(buildLink("mailto:me@example.com"), /target=/);
    assert.doesNotMatch(buildLink("tel:+15551234567"), /target=/);
  });
});
