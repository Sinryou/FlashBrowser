import js from '@eslint/js';
import globals from 'globals';
import html from 'eslint-plugin-html';

export default [
  {
    ignores: [
      'node_modules/**',
      'release/**',
      'flashver/**',
      'src/renderer/assets/**'
    ]
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        ...globals.node
      }
    }
  },
  {
    // The preload and the shared modules also run in pages that have no Node.js.
    files: ['src/preload/*.js', 'src/shared/*.js'],
    languageOptions: {
      globals: {
        ...globals.browser
      }
    }
  },
  {
    files: ['src/renderer/lib/*.js'],
    languageOptions: {
      globals: {
        ...globals.browser
      }
    }
  },
  {
    files: ['**/*.html'],
    plugins: {
      html
    },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        ...globals.node
      }
    }
  },
  {
    rules: {
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        caughtErrors: 'none'
      }],
      'no-var': 'error',
      'prefer-const': ['error', {
        destructuring: 'all',
        ignoreReadBeforeAssign: false
      }],
      // The V8 8.7 of Electron 11 (Chromium 87) predates these three ES2022
      // constructs, which ecmaVersion 2022 alone lets through.
      'no-restricted-syntax': ['error',
        {
          selector: 'StaticBlock',
          message: 'static {} blocks need Chromium 91; Electron 11 has 87.'
        },
        {
          selector: 'BinaryExpression[operator="in"] > PrivateIdentifier',
          message: '#field in object needs Chromium 91; Electron 11 has 87.'
        },
        {
          selector: 'Literal[regex.flags=/d/]',
          message: 'The /d flag needs Chromium 90; Electron 11 has 87.'
        }
      ]
    }
  }
];
