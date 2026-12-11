import { hasRuntimeImport } from "@/testing/hasRuntimeImport";

const SPEC = "@/services/example";

describe("hasRuntimeImport", () => {
  it("import type と import { type X } は値の import ではない", () => {
    expect(hasRuntimeImport(`import type { Foo } from "${SPEC}";`, SPEC)).toBe(false);
    expect(hasRuntimeImport(`import type Foo from "${SPEC}";`, SPEC)).toBe(false);
    expect(hasRuntimeImport(`import { type Foo, type Bar } from "${SPEC}";`, SPEC)).toBe(false);
    expect(
      hasRuntimeImport(`import {\n  type Foo,\n  type Bar,\n} from "${SPEC}";`, SPEC),
    ).toBe(false);
  });

  it("値の名前・default・namespace・default と type の併記は値の import", () => {
    expect(hasRuntimeImport(`import { Foo } from "${SPEC}";`, SPEC)).toBe(true);
    expect(hasRuntimeImport(`import { type Foo, Bar } from "${SPEC}";`, SPEC)).toBe(true);
    expect(hasRuntimeImport(`import Foo from "${SPEC}";`, SPEC)).toBe(true);
    expect(hasRuntimeImport(`import * as Foo from "${SPEC}";`, SPEC)).toBe(true);
    expect(hasRuntimeImport(`import Foo, { type Bar } from "${SPEC}";`, SPEC)).toBe(true);
  });

  it("別 specifier と動的 import() は、その specifier の静的 import に数えない", () => {
    const source = `
      import { Foo } from "@/other";
      import type { Bar } from "${SPEC}";
      const load = () => import("${SPEC}");
    `;
    expect(hasRuntimeImport(source, SPEC)).toBe(false);
  });

  it("同じ specifier の type と値があれば値がある", () => {
    const source = `
      import type { Foo } from "${SPEC}";
      import { Bar } from "${SPEC}";
    `;
    expect(hasRuntimeImport(source, SPEC)).toBe(true);
  });

  it("値の再エクスポートは、その from の文だけで値の import とみなす", () => {
    expect(hasRuntimeImport(`export { Foo } from "${SPEC}";`, SPEC)).toBe(true);
    expect(hasRuntimeImport(`export * from "${SPEC}";`, SPEC)).toBe(true);
    expect(hasRuntimeImport(`export * as Foo from "${SPEC}";`, SPEC)).toBe(true);
    expect(
      hasRuntimeImport(
        `import type { Foo } from "${SPEC}";\nexport { Bar } from "${SPEC}";`,
        SPEC,
      ),
    ).toBe(true);
    expect(
      hasRuntimeImport(`export { type Foo, Bar } from "${SPEC}";`, SPEC),
    ).toBe(true);
  });

  it("export type と type だけの再エクスポートは値ではない", () => {
    expect(hasRuntimeImport(`export type { Foo } from "${SPEC}";`, SPEC)).toBe(false);
    expect(hasRuntimeImport(`export { type Foo } from "${SPEC}";`, SPEC)).toBe(false);
    expect(
      hasRuntimeImport(
        `import { Foo } from "@/other";\nexport type { Bar } from "${SPEC}";`,
        SPEC,
      ),
    ).toBe(false);
  });
});
