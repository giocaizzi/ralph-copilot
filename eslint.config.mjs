import { fileURLToPath } from "node:url";
import { defineConfig } from "eslint/config";
import { createNodeResolver, importX } from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
export default defineConfig({
    ignores: ["**/*.mjs", "node_modules/**"],
}, {
    files: ["**/*.mts"],
    extends: [
        tseslint.configs.strictTypeChecked,
        tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
        parserOptions: {
            projectService: true,
            tsconfigRootDir: repoRoot,
        },
    },
}, {
    files: ["**/*.mts"],
    plugins: { "import-x": importX },
    settings: {
        "import-x/resolver-next": [
            createNodeResolver({
                extensions: [".mts", ".mjs"],
                extensionAlias: { ".mjs": [".mts", ".mjs"] },
            }),
        ],
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
});
