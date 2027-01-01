import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// typescript-eslint's recommended rules, as warnings: they're listed, but don't fail the lint.
const recommendedAsWarnings = tseslint.configs.recommended.map((config) =>
  config.rules ? { ...config, rules: Object.fromEntries(Object.entries(config.rules).map(([rule, setting]) => [rule, asWarning(setting)])) } : config,
);

function asWarning(setting) {
  const [level, ...options] = [setting].flat();
  return level === "off" || level === 0 ? "off" : ["warn", ...options];
}

export default tseslint.config(
  { ignores: ["**/dist/", "**/node_modules/", "e2e/playwright-report/", "e2e/test-results/", "mockups/"] },
  // An eslint-disable comment that's no longer needed has to go.
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  recommendedAsWarnings,
  {
    files: ["client/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    // The two rules about using hooks correctly. The plugin's other rules are for the React Compiler, which
    // this app doesn't use.
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
);
