import { describe, expect, it } from "vitest";
import { tripAlternatives } from "../tripAlternatives";
import { offer } from "./offerBuilder";

/** formatCzk uses non-breaking spaces as thousand separators. */
const plain = (text: string) => text.replace(/\s/g, " ");

describe("trip alternatives", () => {
  it("states the difference between two real offers in Czech", () => {
    const sunday = offer({ origin: "PRG", dest: "FCO", depart: "2027-02-12", nights: 3, price: 2200 });
    const monday = offer({ origin: "PRG", dest: "FCO", depart: "2027-02-13", nights: 3, price: 1400 });
    const [alt] = tripAlternatives(sunday, [monday]);
    expect(alt).toMatchObject({ kind: "cheaper-date", title: "Odlet o den později, úspora 800 Kč", priceDelta: -800 });
  });

  it("names another arrival airport of the same city", () => {
    const fco = offer({ origin: "PRG", dest: "FCO", depart: "2027-02-04", nights: 4, price: 3184 });
    const cia = offer({ origin: "PRG", dest: "CIA", depart: "2027-02-05", nights: 4, price: 1338 });
    expect(tripAlternatives(fco, [cia])[0].detail).toContain("přílet na CIA místo FCO");
  });

  it("airport alternative counts the estimated ground cost and travel time", () => {
    const prg = offer({ origin: "PRG", dest: "ALC", depart: "2027-01-08", nights: 7, price: 4300 });
    const ped = offer({ origin: "PED", dest: "ALC", depart: "2027-01-08", nights: 7, price: 1325 });
    const [alt] = tripAlternatives(prg, [ped], { allowedOrigins: ["PRG", "PED"] });
    expect(plain(alt.title)).toBe("Z Pardubic o 2 975 Kč levnější letenka");
    expect(plain(alt.detail)).toContain("100 Kč místo 300 Kč, cesta asi 0,5 h");
    expect(plain(alt.detail)).toContain("asi o 3 175 Kč levněji");
  });

  it("never more than three suggestions and one per offer", () => {
    const base = offer({ origin: "PRG", dest: "LIS", depart: "2027-03-10", nights: 5, price: 3000, direct: false });
    const many = [1, 2, 3].flatMap((d) => [offer({ origin: "PRG", dest: "LIS", depart: `2027-03-1${d}`, nights: 5, price: 2000 }), offer({ origin: "PRG", dest: "LIS", depart: `2027-03-1${d}`, nights: 7, price: 3050 })]);
    const alts = tripAlternatives(base, many);
    expect(alts.length).toBeLessThanOrEqual(3);
    expect(new Set(alts.map((a) => a.offer.id)).size).toBe(alts.length);
  });
});
