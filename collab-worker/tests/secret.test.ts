import { isUsableSecret } from "../src/secret";

describe("isUsableSecret", () => {
  it.each([
    [undefined, false],
    [null, false],
    [123, false],
    ["", false],
    ["   ", false],
    ["\t\n", false],
    ["service", true],
    [" padded ", true],
  ])("%p は %p", (value, expected) => {
    expect(isUsableSecret(value)).toBe(expected);
  });
});
