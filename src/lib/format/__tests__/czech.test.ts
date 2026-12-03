import { describe, expect, it } from "vitest";
import { czechAirlineNames, fromWithNumber } from "../czech";

describe("Czech formatting helpers", () => {
  it("joins Google's English airline lists with +", () => {
    expect(czechAirlineNames("Ryanair and Vueling")).toBe("Ryanair + Vueling");
    expect(czechAirlineNames("Transavia, KLM, and Vueling")).toBe("Transavia + KLM + Vueling");
    expect(czechAirlineNames("Wizz Air")).toBe("Wizz Air");
  });

  it("uses 'ze' before numbers that start with a consonant cluster", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(fromWithNumber)).toEqual(["z", "ze", "ze", "ze", "z", "ze", "ze", "z"]);
  });
});
