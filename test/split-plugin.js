const assert = require('node:assert/strict');
const fs = require('fs');
const { describe, it } = require('node:test');
const postcss = require('postcss');
const splitPlugin = require('./helpers/postcss-split-plugin');

function split(css, output) {
  return postcss([splitPlugin({ output })])
    .process(css, { from: undefined, map: false })
    .then(result => result.css);
}

const fixture = name => fs.readFileSync(`./test/fixtures/${name}`, 'utf8');

const nested = `@media (min-width: 1px) {
  a {
    color: red;
  }
  /* critical:start */
  b {
    color: blue;
  }
  /* critical:end */
  i {
    top: 0;
    /* critical */
  }
}

@supports (display: grid) {
  /* critical:start */
  p {
    margin: 0;
  }
  /* critical:end */
}
`;

describe('Split plugin helper', () => {
  it('should keep only critical styles', async () => {
    assert.equal(await split(fixture('styles.css'), 'critical'), fixture('styles.critical.css'));
  });

  it('should keep the rest of the styles', async () => {
    assert.equal(await split(fixture('styles.css'), 'rest'), fixture('styles.rest.css'));
  });

  it('should split styles inside at-rules', async () => {
    assert.equal(
      await split(nested, 'critical'),
      '@media (min-width: 1px) {\n  b {\n    color: blue;\n  }\n  i {\n    top: 0;\n  }\n}\n\n@supports (display: grid) {\n  p {\n    margin: 0;\n  }\n}'
    );
    assert.equal(await split(nested, 'rest'), '@media (min-width: 1px) {\n  a {\n    color: red;\n  }\n}\n');
  });

  it('should move the whole block with a critical marker directly inside an at-rule', async () => {
    const css = '@supports (display: grid) {\n  /* critical */\n  @media print {\n    a {\n      color: red;\n    }\n  }\n}';

    assert.equal(await split(css, 'critical'), css.replace('  /* critical */\n', ''));
    assert.equal(await split(css, 'rest'), '');
  });

  it('should ignore a critical marker outside of any block', async () => {
    const css = '@import "a.css";\n/* critical */\np {\n  top: 0;\n}';

    assert.equal(await split(css, 'critical'), '');
    assert.equal(await split(css, 'rest'), '@import "a.css";\np {\n  top: 0;\n}');
  });
});
