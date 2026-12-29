import { describe, expect, it } from "vitest";
import { inBrackets } from "./CartSummary";

describe("why a shop isn't in Check out all, in brackets", () => {
  it.each([
    ["This shop was deleted.", "this shop was deleted"],
    ["Some items have no price in ARRR.", "some items have no price in ARRR"],
    ["Only 1 of Blue Mug is left: lower its quantity.", "only 1 of Blue Mug is left: lower its quantity"],
    ["Getting the ARRR rate…", "getting the ARRR rate…"],
    ["ARRR has no rate.", "ARRR has no rate"],
  ])("%s", (reason, shown) => expect(inBrackets(reason)).toBe(shown));
});
