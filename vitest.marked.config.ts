/**
 * `npm run test:marked`: every test once more, with a mark at the end of every translated text
 * (src/test/markedTexts.ts). A write that carries one fails: what is published, sent or signed is the
 * same in every language. What the tests themselves look for and compare is read without the mark.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, type Plugin } from 'vitest/config';
import base from './vite.config.ts';

process.env.QSHOP_MARK_TEXTS = '1';

const readWithoutMarks = (): Plugin => ({
  name: 'read-without-marks',
  enforce: 'pre',
  transform(code, id) {
    if (/@testing-library\/dom\/dist\/.*\.js/.test(id)) return code.replaceAll('normalizer(textToMatch)', "normalizer(typeof textToMatch === 'string' ? textToMatch.replace(/\\uFEFF/g, '') : textToMatch)");
    if (/\/src\/.*\.test\.tsx?$/.test(id) && !id.includes('/i18n/')) {
      return `import { unmarkedExpect } from '/src/test/markedTexts.ts';\n${code.replace(/(?<![\w.])expect\(/g, 'unmarkedExpect(')}`;
    }
  },
});

export default mergeConfig(
  base,
  defineConfig({
    plugins: [readWithoutMarks()],
    // The builds as modules: only those go through the plugin above.
    resolve: {
      alias: [
        { find: /^@testing-library\/dom$/, replacement: fileURLToPath(new URL('node_modules/@testing-library/dom/dist/@testing-library/dom.esm.js', import.meta.url)) },
        { find: /^@testing-library\/react$/, replacement: fileURLToPath(new URL('node_modules/@testing-library/react/dist/@testing-library/react.esm.js', import.meta.url)) },
      ],
    },
    test: { server: { deps: { inline: [/@testing-library/] } } },
  })
);
