import react from "@vitejs/plugin-react";
import { defineConfig, type PluginOption, lazyPlugins } from "vite-plus";
import { spawn, type ChildProcess } from "child_process";
import { createConnection } from "net";
import { port } from "./common/locations";

// Returns true if something is already listening on the given local port.
function isPortInUse(p: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ port: p, host: "127.0.0.1" });
    const done = (inUse: boolean) => {
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(500);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.once("timeout", () => done(false));
  });
}

// Starts the local API server (the Express app serving /local-collections, which
// makes Art of Reading and other local collections available) whenever the Vite
// dev server runs, so `vp dev` alone brings up both the client and the server.
function localApiServer(): PluginOption {
  let child: ChildProcess | undefined;
  const stop = () => {
    const pid = child?.pid;
    child = undefined;
    if (!pid) return;
    // Kill the whole tree: `pnpm run server` spawns concurrently -> tsc + nodemon -> node.
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"]);
    } else {
      try {
        process.kill(pid);
      } catch {
        // already gone
      }
    }
  };
  return {
    name: "local-api-server",
    apply: "serve",
    async configureServer() {
      if (child) return;
      // If the API is already up (e.g. started manually with `pnpm run server`),
      // don't start a duplicate and collide on the port.
      if (await isPortInUse(port)) return;
      child = spawn("pnpm", ["run", "server"], { stdio: "inherit", shell: true });
      process.once("exit", stop);
      process.once("SIGINT", () => {
        stop();
        process.exit();
      });
      process.once("SIGTERM", () => {
        stop();
        process.exit();
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  fmt: {},
  lint: {
    "plugins": [
      "oxc",
      "typescript",
      "unicorn",
      "react"
    ],
    "categories": {
      "correctness": "warn"
    },
    "env": {
      "builtin": true
    },
    "settings": {
      "react": {
        "runtime": "automatic",
        "jsxImportSource": "@emotion/react"
      }
    },
    "ignorePatterns": [
      "dist/**",
      "serverOutput/**"
    ],
    "rules": {
      "no-array-constructor": "error",
      "no-unused-expressions": "error",
      "no-unused-vars": "error",
      "react/display-name": "error",
      "react/jsx-key": "error",
      "react/jsx-no-comment-textnodes": "error",
      "react/jsx-no-duplicate-props": "error",
      "react/jsx-no-target-blank": "error",
      "react/jsx-no-undef": "error",
      "react/no-children-prop": "error",
      "react/no-danger-with-children": "error",
      "react/no-direct-mutation-state": "error",
      "react/no-find-dom-node": "error",
      "react/no-is-mounted": "error",
      "react/no-render-return-value": "error",
      "react/no-string-refs": "error",
      "react/no-unescaped-entities": "error",
      "react/no-unknown-property": "error",
      "react/no-unsafe": "off",
      "react/react-in-jsx-scope": "error",
      "react/require-render-return": "error",
      "typescript/ban-ts-comment": "error",
      "typescript/no-duplicate-enum-values": "error",
      "typescript/no-empty-object-type": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-extra-non-null-assertion": "error",
      "typescript/no-misused-new": "error",
      "typescript/no-namespace": "error",
      "typescript/no-non-null-asserted-optional-chain": "error",
      "typescript/no-require-imports": "error",
      "typescript/no-this-alias": "error",
      "typescript/no-unnecessary-type-constraint": "error",
      "typescript/no-unsafe-declaration-merging": "error",
      "typescript/no-unsafe-function-type": "error",
      "typescript/no-wrapper-object-types": "error",
      "typescript/prefer-as-const": "error",
      "typescript/prefer-namespace-keyword": "error",
      "typescript/triple-slash-reference": "error",
      "vite-plus/prefer-vite-plus-imports": "error"
    },
    "overrides": [
      {
        "files": [
          "**/*.{js,mjs,cjs,ts,jsx,tsx}"
        ],
        "rules": {
          "prefer-const": "warn",
          "react/no-unescaped-entities": "warn"
        },
        "env": {
          "browser": true
        }
      },
      {
        "files": [
          "**/*.ts",
          "**/*.tsx",
          "**/*.mts",
          "**/*.cts"
        ],
        "rules": {
          "constructor-super": "off",
          "getter-return": "off",
          "no-class-assign": "off",
          "no-const-assign": "off",
          "no-dupe-class-members": "off",
          "no-dupe-keys": "off",
          "no-func-assign": "off",
          "no-import-assign": "off",
          "no-new-native-nonconstructor": "off",
          "no-obj-calls": "off",
          "no-redeclare": "off",
          "no-setter-return": "off",
          "no-this-before-super": "off",
          "no-undef": "off",
          "no-unreachable": "off",
          "no-unsafe-negation": "off",
          "no-var": "error",
          "no-with": "off",
          "prefer-const": "error",
          "prefer-rest-params": "error",
          "prefer-spread": "error"
        }
      },
      {
        "files": [
          "**/*.{ts,tsx}"
        ],
        "rules": {
          "prefer-const": "warn",
          "react/no-unknown-property": [
            "warn",
            {
              "ignore": [
                "css"
              ]
            }
          ],
          "react/jsx-no-literals": [
            "warn",
            {
              "allowedStrings": [
                "x",
                ":"
              ]
            }
          ],
          "no-unused-vars": "warn",
          "typescript/no-explicit-any": "warn",
          "typescript/no-empty-object-type": "warn"
        }
      }
    ],
    "options": {
      "typeAware": true,
      "typeCheck": false
    },
    "jsPlugins": [
      {
        "name": "vite-plus",
        "specifier": "vite-plus/oxlint-plugin"
      }
    ]
  },
  test: {
    // Vitest v4 compatibility: preserve mock call history.
    // Remove after tests no longer rely on calls from setup or earlier tests.
    // https://viteplus.dev/guide/vitest-v5#remove-unneeded-compatibility-settings
    // https://vitest.dev/guide/migration/#clearmocks-is-enabled-by-default
    clearMocks: false
  },
  // Route JSX through Emotion's runtime so the `css` prop works everywhere
  // without per-file pragmas.
  plugins: lazyPlugins(() => [react({ jsxImportSource: "@emotion/react" }), localApiServer()]),
  server: {
    open: true,
  },
  build: {
    target: "esnext",
    // silence the bazillion warnings related to "use client" of react and the materialui 5 library
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE") {
          return;
        }
        warn(warning);
      },
    },
  },
});
