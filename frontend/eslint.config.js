import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "public", "src/types/api.ts", "playwright-report", "test-results"] },
  ...tseslint.configs.strict,
  reactHooks.configs.flat.recommended,
);
