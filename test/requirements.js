const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const postcss = require('postcss');
const Plugin = require('..');

const processor = version => ({ version, process() {} });

describe('Supported PostCSS versions', () => {
  ['6.0.23', '7.0.39'].forEach(version => {
    it(`should reject a processor of PostCSS ${version}`, () => {
      assert.throws(
        () => new Plugin({ processor: processor(version) }),
        { message: `PostCSS 8 is required, but the processor comes from PostCSS ${version}` }
      );
    });
  });

  it('should accept a processor of PostCSS 8', () => {
    assert.doesNotThrow(() => new Plugin({ processor: postcss([]) }));
  });

  it('should accept a processor which doesn’t tell its version', () => {
    assert.doesNotThrow(() => new Plugin({ processor: processor(undefined) }));
  });
});
