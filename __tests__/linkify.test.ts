import { describe, expect, it } from '@jest/globals';
import { linkify } from '../lib/linkify';

// Same contract in is-fleet-frontend, is-driver and is-manager — these tests
// also guard that the duplicated files stay in sync.
type Seg = { type: string; text: string; href?: string };
const L = (s: string) =>
  (linkify(s) as Seg[])
    .filter((x) => x.type === "link")
    .map((x) => x.text + " -> " + x.href);
const T = (s: string) => linkify(s).map((x) => x.text).join("") === s;

describe("linkify", () => {
  it("links a plain URL", () => {
    expect(linkify("see https://isfleet.eu/a?b=1 now")).toEqual([
      { type: "text", text: "see " },
      { type: "link", text: "https://isfleet.eu/a?b=1", href: "https://isfleet.eu/a?b=1" },
      { type: "text", text: " now" },
    ]);
  });
  it("strips trailing punctuation", () => {
    expect(L("go to https://a.com/x.")).toEqual(["https://a.com/x -> https://a.com/x"]);
    expect(L("https://a.com/x, ok")).toEqual(["https://a.com/x -> https://a.com/x"]);
    expect(L("really https://a.com?!")).toEqual(["https://a.com -> https://a.com"]);
  });
  it("handles parentheses", () => {
    expect(L("(https://a.com/x)")).toEqual(["https://a.com/x -> https://a.com/x"]);
    expect(L("https://en.wikipedia.org/wiki/Foo_(bar)")).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar) -> https://en.wikipedia.org/wiki/Foo_(bar)",
    ]);
    expect(L("(see https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar) -> https://en.wikipedia.org/wiki/Foo_(bar)",
    ]);
  });
  it("finds several links", () => {
    expect(L("https://a.com і www.b.eu\nhttp://c.org/z")).toHaveLength(3);
  });
  it("adds https to www and bare domains", () => {
    expect(L("www.isfleet.eu")).toEqual(["www.isfleet.eu -> https://www.isfleet.eu"]);
    expect(L("isfleet.eu/path")).toEqual(["isfleet.eu/path -> https://isfleet.eu/path"]);
  });
  it("links e-mail as mailto", () => {
    expect(L("write to info@isfleet.eu.")).toEqual(["info@isfleet.eu -> mailto:info@isfleet.eu"]);
  });
  it("does not link file names, numbers, versions", () => {
    expect(L("photo.jpg report.pdf 3.5 v1.2.3 e.g. 12.30")).toEqual([]);
  });
  it("keeps unicode text intact", () => {
    const s = "Привіт 👋 глянь https://isfleet.eu/ярлик — дякую!";
    expect(T(s)).toBe(true);
    expect(L(s)).toHaveLength(1);
  });
  it("never produces unsafe schemes", () => {
    for (const s of [
      "javascript:alert(1)",
      "data:text/html,<b>x</b>",
      "intent://x#Intent;end",
      "file:///etc/passwd",
      "xhttp://a.com",
      "ftp://a.com",
    ]) {
      for (const x of linkify(s) as Seg[]) {
        if (x.type === "link") expect(x.href).toMatch(/^(https?:\/\/|mailto:)/);
      }
    }
    expect(L("javascript:alert(1)")).toEqual([]);
    expect(L("xhttp://a.com")).toEqual([]);
    expect(L("http://")).toEqual([]);
  });
  it("survives a very long string without spaces", () => {
    const s = "a".repeat(200000) + ".com";
    const t0 = Date.now();
    expect(T(s)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(T("https://a.com/" + "b.".repeat(5000))).toBe(true);
  });
  it("handles empty input", () => {
    expect(linkify("")).toEqual([]);
  });
});
